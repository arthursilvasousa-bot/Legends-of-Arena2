import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createReadStream, existsSync, lstatSync, realpathSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { WebSocketServer, type WebSocket, type RawData } from 'ws';
import type { MobileServerConfig } from './configuration';
import { credentialsMatch } from './authentication';
import { PairingManager } from './pairing';
import { SessionManager } from './sessions';
import {
  applyInputFrame,
  bumpAssignmentGeneration,
  checkInputTimeout,
  neutralizeInputState,
  type InputRelayState,
} from './inputRelay';
import { createEnvelope, parseJsonMessage, PROTOCOL_NAME } from './protocol';
import {
  controllerMessageAllowed,
  hostMessageAllowed,
  parseAssignmentGeneration,
  parseEdges,
  parseHeld,
  validateAssignRevoke,
  validateAssignSlot,
  validateEnvelope,
  validateHostRegister,
  validateInputFrame,
  validatePairRequest,
  validatePairResolve,
  type ErrorCode,
} from './validation';

type RateState = { count: number; windowStart: number };

/**
 * WebSocket upgrade Origin policy (FIX-04):
 * - Loopback bind: any Origin (or none) is accepted.
 * - LAN bind (0.0.0.0): if `MOBILE_HOST_ALLOWED_ORIGINS` is set, only listed Origins are allowed
 *   when the client sends an Origin header; connections with no Origin (typical Node `ws` clients)
 *   are still permitted so automated tests and host tooling work without a browser Origin.
 */
export class MobileHostServer {
  private readonly config: MobileServerConfig;
  private httpServer: Server | null = null;
  private wss: WebSocketServer | null = null;
  private readonly pairing: PairingManager;
  private readonly sessions = new SessionManager();
  private readonly sockets = new Map<string, WebSocket>();
  private readonly rates = new Map<string, RateState>();
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private hostRegistered = false;
  private started = false;
  private stopping = false;

  constructor(config: MobileServerConfig) {
    this.config = config;
    this.pairing = new PairingManager({
      clock: config.clock,
      pairCodeTtlMs: config.pairCodeTtlMs,
      maxAttempts: config.pairMaxAttempts,
      attemptWindowMs: config.pairAttemptWindowMs,
      maxPending: config.maxPendingPairRequests,
    });
  }

  getConfig(): MobileServerConfig {
    return this.config;
  }

  async start(): Promise<{ port: number; hostCredential: string }> {
    if (!this.config.enabled) {
      throw new Error('Mobile host disabled (set MOBILE_HOST_ENABLED=1 or pass enabled: true)');
    }
    if (this.started) {
      const addr = this.httpServer?.address();
      const port = typeof addr === 'object' && addr ? addr.port : this.config.port;
      return { port, hostCredential: this.config.hostCredential };
    }
    return new Promise((resolvePromise, reject) => {
      this.httpServer = createServer((req, res) => this.handleHttp(req, res));
      this.wss = new WebSocketServer({
        noServer: true,
        maxPayload: this.config.maxPayloadBytes,
      });

      this.httpServer.on('upgrade', (req, socket, head) => {
        const url = req.url ?? '';
        let pathname = '/';
        try {
          pathname = new URL(url, 'http://127.0.0.1').pathname;
        } catch {
          socket.destroy();
          return;
        }
        if (pathname !== '/ws') {
          socket.destroy();
          return;
        }
        if (this.config.bindAddress === '0.0.0.0' && this.config.allowedOrigins.length > 0) {
          const origin = req.headers.origin;
          if (origin && !this.config.allowedOrigins.includes(origin)) {
            socket.destroy();
            return;
          }
        }
        if (this.sessions.connectionCount() >= this.config.maxConnections) {
          socket.destroy();
          return;
        }
        this.wss!.handleUpgrade(req, socket, head, (ws) => {
          this.wss!.emit('connection', ws, req);
        });
      });

      this.wss.on('connection', (ws, req) => this.onConnection(ws, req));

      const onListenError = (err: NodeJS.ErrnoException) => {
        this.cleanupTimers();
        if (this.httpServer) {
          this.httpServer.close();
          this.httpServer = null;
        }
        if (this.wss) {
          this.wss.close();
          this.wss = null;
        }
        this.started = false;
        reject(err);
      };

      this.httpServer.once('error', onListenError);

      this.tickTimer = setInterval(() => this.onTick(), this.config.inputSyncIntervalMs);
      this.heartbeatTimer = setInterval(() => this.onHeartbeatTransport(), this.config.heartbeatIntervalMs);

      this.httpServer.listen(this.config.port, this.config.bindAddress, () => {
        this.httpServer!.off('error', onListenError);
        this.started = true;
        const addr = this.httpServer!.address();
        const port = typeof addr === 'object' && addr ? addr.port : this.config.port;
        resolvePromise({ port, hostCredential: this.config.hostCredential });
      });
    });
  }

  private cleanupTimers(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  async stop(): Promise<void> {
    if (this.stopping) return;
    if (!this.started && !this.httpServer) return;
    this.stopping = true;
    this.cleanupTimers();
    const deadline = this.config.clock() + 2_000;
    for (const ws of this.sockets.values()) {
      ws.close();
    }
    while (this.sockets.size > 0 && this.config.clock() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
    for (const ws of this.sockets.values()) {
      ws.terminate();
    }
    this.sockets.clear();
    await new Promise<void>((res) => {
      if (this.wss) {
        this.wss.close(() => res());
      } else res();
    });
    await new Promise<void>((res) => {
      if (this.httpServer) {
        this.httpServer.close(() => res());
      } else res();
    });
    this.wss = null;
    this.httpServer = null;
    this.hostRegistered = false;
    this.started = false;
    this.stopping = false;
    this.pairing.resetAll();
    this.sessions.clearHost();
    this.rates.clear();
  }

  private staticMime(path: string): string {
    switch (extname(path).toLowerCase()) {
      case '.html':
      case '.htm':
        return 'text/html; charset=utf-8';
      case '.css':
        return 'text/css; charset=utf-8';
      case '.js':
      case '.mjs':
        return 'application/javascript; charset=utf-8';
      case '.json':
        return 'application/json; charset=utf-8';
      default:
        return 'application/octet-stream';
    }
  }

  private handleHttp(req: IncomingMessage, res: ServerResponse): void {
    const url = req.url?.split('?')[0] ?? '/';
    if (url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, protocol: PROTOCOL_NAME, mobileEnabled: this.config.enabled }));
      return;
    }
    if (!this.config.staticRoot) {
      if (url === '/mobile' || url === '/mobile/') {
        res.writeHead(503, { 'Content-Type': 'text/plain' });
        res.end('Mobile UI not bundled in 02B');
        return;
      }
      res.writeHead(404);
      res.end();
      return;
    }
    if (url === '/mobile' || url.startsWith('/mobile/')) {
      this.serveStatic(url, res);
      return;
    }
    res.writeHead(404);
    res.end();
  }

  private serveStatic(url: string, res: ServerResponse): void {
    const root = resolve(this.config.staticRoot!);
    let rootReal: string;
    try {
      rootReal = realpathSync(root);
    } catch {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Static root unavailable');
      return;
    }
    const rel = url.replace(/^\/mobile\/?/, '') || 'index.html';
    const candidate = resolve(join(rootReal, rel));
    const prefix = rootReal.endsWith('/') ? rootReal : `${rootReal}/`;
    if (candidate !== rootReal && !candidate.startsWith(prefix)) {
      res.writeHead(403);
      res.end();
      return;
    }
  let target: string;
    try {
      if (!existsSync(candidate)) {
        res.writeHead(404);
        res.end();
        return;
      }
      const st = lstatSync(candidate);
      if (!st.isFile()) {
        res.writeHead(404);
        res.end();
        return;
      }
      target = realpathSync(candidate);
    } catch {
      res.writeHead(404);
      res.end();
      return;
    }
    if (target !== rootReal && !target.startsWith(prefix)) {
      res.writeHead(403);
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': this.staticMime(target) });
    const stream = createReadStream(target);
    stream.on('error', () => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    stream.pipe(res);
  }

  private remoteKey(req: IncomingMessage): string | null {
    const raw = req.socket.remoteAddress;
    if (!raw) return null;
    const port = req.socket.remotePort;
    return port ? `${raw}:${port}` : raw;
  }

  private onConnection(ws: WebSocket, req: IncomingMessage): void {
    const connectionId = randomUUID();
    if (this.sessions.connectionCount() >= this.config.maxConnections) {
      ws.close();
      return;
    }
    const now = this.config.clock();
    this.sockets.set(connectionId, ws);
    const conn = this.sessions.createConnection(connectionId, this.remoteKey(req), now);

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        this.sendError(ws, 'INVALID_PAYLOAD', 'Binary frames not supported');
        return;
      }
      const raw = typeof data === 'string' ? data : data.toString('utf8');
      if (Buffer.byteLength(raw, 'utf8') > this.config.maxPayloadBytes) {
        this.sendError(ws, 'MESSAGE_TOO_LARGE', 'Payload too large');
        ws.close();
        return;
      }
      if (!this.allowRate(connectionId)) {
        this.sendError(ws, 'RATE_LIMIT', 'Rate limit exceeded');
        return;
      }
      this.handleMessage(connectionId, ws, raw);
    });

    ws.on('close', () => this.onClose(connectionId));
    ws.on('error', () => this.onClose(connectionId));
    ws.on('pong', () => {
      conn.wsAlive = true;
      conn.lastHeartbeatAt = this.config.clock();
    });
  }

  private onHeartbeatTransport(): void {
    for (const [connectionId, ws] of this.sockets) {
      const conn = this.sessions.getConnection(connectionId);
      if (!conn) continue;
      if (!conn.wsAlive) {
        ws.terminate();
        continue;
      }
      conn.wsAlive = false;
      if (ws.readyState === ws.OPEN) {
        ws.ping();
      }
    }
    this.checkTransportTimeouts();
  }

  private checkTransportTimeouts(): void {
    const now = this.config.clock();
    for (const [connectionId, ws] of this.sockets) {
      const conn = this.sessions.getConnection(connectionId);
      if (!conn) continue;
      const timeoutMs =
        conn.role === 'none' ? this.config.anonymousConnectionTimeoutMs : this.config.connectionTimeoutMs;
      const lastTransport = Math.max(conn.lastHeartbeatAt, conn.connectedAt);
      if (now - conn.connectedAt > timeoutMs || now - lastTransport > timeoutMs) {
        ws.terminate();
      }
    }
  }

  private onClose(connectionId: string): void {
    const conn = this.sessions.getConnection(connectionId);
    if (conn?.role === 'host') {
      this.hostRegistered = false;
      for (const session of this.sessions.getAllSessions()) {
        neutralizeInputState(session);
        this.notifyController(session.remoteSessionId, 'session.close', {
          remoteSessionId: session.remoteSessionId,
          reason: 'host_disconnected',
          assignmentGeneration: session.assignmentGeneration,
        });
        this.sessions.revokeSession(session.remoteSessionId);
        this.sessions.removeSession(session.remoteSessionId);
      }
      this.pairing.resetAll();
      this.sessions.clearHost();
    }
    if (conn?.role === 'controller' && conn.remoteSessionId) {
      const sid = conn.remoteSessionId;
      const session = this.sessions.getSession(sid);
      if (session?.assignedSlot) {
        neutralizeInputState(session);
        this.notifyHost('input.neutral', {
          remoteSessionId: sid,
          assignmentGeneration: session.assignmentGeneration,
        });
      }
      this.sessions.revokeSession(sid);
      this.sessions.removeSession(sid);
      this.notifyHost('session.close', { remoteSessionId: sid, reason: 'disconnected' });
    }
    if (conn?.role === 'none') {
      this.pairing.clearConnection(connectionId);
    }
    this.pairing.clearConnection(connectionId);
    this.sockets.delete(connectionId);
    this.rates.delete(connectionId);
    this.sessions.removeConnection(connectionId);
  }

  private onTick(): void {
    const now = this.config.clock();
    for (const session of this.sessions.getAllSessions()) {
      if (checkInputTimeout(session, now, this.config.inputTimeoutMs)) {
        this.notifyHost('input.suspended', {
          remoteSessionId: session.remoteSessionId,
          slot: session.assignedSlot,
          reason: 'input_timeout',
          assignmentGeneration: session.assignmentGeneration,
        });
        this.notifyHost('input.neutral', {
          remoteSessionId: session.remoteSessionId,
          assignmentGeneration: session.assignmentGeneration,
        });
      }
    }
    this.checkTransportTimeouts();
    this.pairing.purgeExpired();
  }

  private iterConnections(): [string, import('./sessions').ConnectionRecord][] {
    const out: [string, import('./sessions').ConnectionRecord][] = [];
    for (const id of this.sockets.keys()) {
      const c = this.sessions.getConnection(id);
      if (c) out.push([id, c]);
    }
    return out;
  }

  private allowRate(connectionId: string): boolean {
    const now = this.config.clock();
    let st = this.rates.get(connectionId);
    if (!st || now - st.windowStart > 1000) {
      st = { count: 0, windowStart: now };
    }
    st.count += 1;
    this.rates.set(connectionId, st);
    const perWindow = Math.min(this.config.msgBurst, this.config.msgRatePerSec);
    return st.count <= perWindow;
  }

  private touchTransport(connectionId: string, type: string): void {
    if (type === 'heartbeat.ping' || type === 'heartbeat.pong') return;
    const conn = this.sessions.getConnection(connectionId);
    if (conn) {
      conn.lastHeartbeatAt = this.config.clock();
      conn.wsAlive = true;
    }
  }

  private handleMessage(connectionId: string, ws: WebSocket, raw: string): void {
    const parsed = parseJsonMessage(raw);
    if (!parsed.ok) {
      this.sendError(ws, 'INVALID_JSON', 'Invalid JSON');
      return;
    }
    const envCheck = validateEnvelope(parsed.value);
    if (!envCheck.ok) {
      this.sendError(ws, envCheck.code, 'Invalid envelope');
      return;
    }
    const envelope = envCheck.envelope;
    const conn = this.sessions.getConnection(connectionId);
    if (!conn) return;
    this.touchTransport(connectionId, envelope.type);

    if (conn.role === 'none') {
      if (envelope.type === 'host.register') return void this.handleHostRegister(connectionId, ws, envelope.payload);
      if (envelope.type === 'pair.request') return void this.handlePairRequest(connectionId, ws, envelope);
      this.sendError(ws, 'UNAUTHORIZED', 'Register as host or request pairing first');
      return;
    }

    if (conn.role === 'host') {
      if (!hostMessageAllowed(envelope.type)) {
        this.sendError(ws, 'FORBIDDEN', 'Message not allowed for host');
        return;
      }
      this.routeHostMessage(connectionId, ws, envelope);
      return;
    }

    if (conn.role === 'controller') {
      if (!controllerMessageAllowed(envelope.type)) {
        this.sendError(ws, 'FORBIDDEN', 'Message not allowed for controller');
        return;
      }
      this.routeControllerMessage(connectionId, ws, envelope);
    }
  }

  private handleHostRegister(connectionId: string, ws: WebSocket, payload: Record<string, unknown>): void {
    if (!validateHostRegister(payload)) {
      this.sendError(ws, 'INVALID_PAYLOAD', 'Invalid host.register payload');
      return;
    }
    if (!credentialsMatch(this.config.hostCredential, String(payload.credential))) {
      this.sendError(ws, 'UNAUTHORIZED', 'Invalid host credential');
      ws.close();
      return;
    }
    if (!this.sessions.setHost(connectionId)) {
      this.sendError(ws, 'FORBIDDEN', 'Host already connected');
      ws.close();
      return;
    }
    this.hostRegistered = true;
    const conn = this.sessions.getConnection(connectionId);
    if (conn) {
      conn.lastHeartbeatAt = this.config.clock();
      conn.wsAlive = true;
    }
    this.send(ws, createEnvelope('host.ack', randomUUID(), { hostInstanceId: payload.hostInstanceId }));
  }

  private handlePairRequest(connectionId: string, ws: WebSocket, envelope: import('./protocol').WireEnvelope): void {
    if (!this.hostRegistered || !this.sessions.getHostConnectionId()) {
      this.sendError(ws, 'HOST_UNAVAILABLE', 'No host registered');
      return;
    }
    const conn = this.sessions.getConnection(connectionId);
    if (!this.pairing.recordAttempt(connectionId, conn?.remoteAddress ?? null)) {
      this.sendError(ws, 'RATE_LIMIT', 'Too many pairing attempts');
      ws.close();
      return;
    }
    const payload = envelope.payload;
    if (!validatePairRequest(payload)) {
      this.sendError(ws, 'INVALID_PAYLOAD', 'Invalid pair.request');
      return;
    }
    const deviceLabel = typeof payload.deviceLabel === 'string' ? payload.deviceLabel : 'controller';
    const result = this.pairing.requestPair(String(payload.pairCode), deviceLabel, connectionId);
    if (!result.ok) {
      const code: ErrorCode =
        result.reason === 'EXPIRED'
          ? 'PAIR_EXPIRED'
          : result.reason === 'INVALID'
            ? 'PAIR_INVALID'
            : result.reason === 'DUPLICATE'
              ? 'PAIR_DUPLICATE'
              : 'FORBIDDEN';
      this.send(ws, createEnvelope('pair.rejected', envelope.id, { reason: result.reason, errorCode: code }));
      return;
    }
    this.send(ws, createEnvelope('pair.pending', envelope.id, { pendingId: result.pending.pendingId }));
    this.notifyHost('pair.pending', {
      pendingId: result.pending.pendingId,
      deviceLabel: result.pending.deviceLabel,
      pairCode: result.pending.pairCode,
    });
  }

  private routeHostMessage(
    connectionId: string,
    ws: WebSocket,
    envelope: import('./protocol').WireEnvelope
  ): void {
    if (!this.hostRegistered || this.sessions.getHostConnectionId() !== connectionId) {
      this.sendError(ws, 'UNAUTHORIZED', 'Host not registered');
      return;
    }
    switch (envelope.type) {
      case 'host.pair.code.issue': {
        const rec = this.pairing.issueCode();
        this.send(
          ws,
          createEnvelope('host.pair.code.issued', envelope.id, {
            pairCode: rec.code,
            expiresAtHostMs: rec.expiresAt,
          })
        );
        break;
      }
      case 'host.pair.resolve': {
        if (!validatePairResolve(envelope.payload)) {
          this.sendError(ws, 'INVALID_PAYLOAD', 'Invalid pair.resolve');
          return;
        }
        const accept = Boolean(envelope.payload.accept);
        const resolved = this.pairing.resolve(String(envelope.payload.pendingId), accept);
        if (!resolved.ok) {
          const code: ErrorCode =
            resolved.reason === 'EXPIRED'
              ? 'PAIR_EXPIRED'
              : resolved.reason === 'ALREADY_RESOLVED'
                ? 'PAIR_INVALID'
                : 'PAIR_INVALID';
          this.sendError(ws, code, resolved.reason);
          return;
        }
        const pending = resolved.pending;
        const ctrlWs = this.sockets.get(pending.connectionId);
        if (!ctrlWs) return;
        if (!accept) {
          this.send(ctrlWs, createEnvelope('pair.rejected', randomUUID(), { reason: 'rejected' }));
          return;
        }
        const remoteSessionId = this.sessions.createRemoteSessionId();
        this.sessions.authorizeSession(remoteSessionId, pending.connectionId);
        this.send(ctrlWs, createEnvelope('pair.accepted', randomUUID(), { remoteSessionId }));
        this.send(ws, createEnvelope('pair.accepted', envelope.id, { remoteSessionId, pendingId: pending.pendingId }));
        break;
      }
      case 'assign.slot': {
        if (!validateAssignSlot(envelope.payload)) {
          this.sendError(ws, 'INVALID_PAYLOAD', 'Invalid assign.slot');
          return;
        }
        const remoteSessionId = String(envelope.payload.remoteSessionId);
        const slot = envelope.payload.slot as 1 | 2;
        const session = this.sessions.getSession(remoteSessionId);
        if (!session?.authorized) {
          this.sendError(ws, 'UNAUTHORIZED', 'Unknown session');
          return;
        }
        const alreadySame = session.assignedSlot === slot;
        const result = this.sessions.assignSlot(remoteSessionId, slot);
        if (result === 'CONFLICT') {
          this.sendError(ws, 'ASSIGN_CONFLICT', 'Slot assignment conflict');
          return;
        }
        if (result === 'UNKNOWN') {
          this.sendError(ws, 'UNAUTHORIZED', 'Unknown session');
          return;
        }
        const now = this.config.clock();
        let generation = session.assignmentGeneration;
        if (!alreadySame || generation === 0) {
          generation = bumpAssignmentGeneration(session, now);
        }
        const ctrlConnId = this.findControllerConnection(remoteSessionId);
        const ctrlWs = ctrlConnId ? this.sockets.get(ctrlConnId) : undefined;
        const confirmPayload = { slot, assignmentGeneration: generation };
        if (ctrlWs) {
          this.send(ctrlWs, createEnvelope('assign.confirmed', randomUUID(), confirmPayload));
        }
        this.send(
          ws,
          createEnvelope('assign.confirmed', envelope.id, { remoteSessionId, ...confirmPayload })
        );
        break;
      }
      case 'assign.revoke': {
        if (!validateAssignRevoke(envelope.payload)) {
          this.sendError(ws, 'INVALID_PAYLOAD', 'Invalid assign.revoke');
          return;
        }
        const remoteSessionId = String(envelope.payload.remoteSessionId);
        const session = this.sessions.getSession(remoteSessionId);
        const generation = session?.assignmentGeneration ?? 0;
        if (session) neutralizeInputState(session);
        this.sessions.revokeSession(remoteSessionId);
        this.notifyController(remoteSessionId, 'assign.revoked', { remoteSessionId, assignmentGeneration: generation });
        this.send(ws, createEnvelope('assign.revoked', envelope.id, { remoteSessionId, assignmentGeneration: generation }));
        this.notifyHost('input.neutral', { remoteSessionId, assignmentGeneration: generation });
        break;
      }
      case 'heartbeat.pong': {
        const conn = this.sessions.getConnection(connectionId);
        if (conn) {
          conn.wsAlive = true;
          conn.lastHeartbeatAt = this.config.clock();
        }
        break;
      }
      default:
        this.sendError(ws, 'UNKNOWN_TYPE', 'Unhandled host message');
    }
  }

  private routeControllerMessage(
    connectionId: string,
    ws: WebSocket,
    envelope: import('./protocol').WireEnvelope
  ): void {
    const conn = this.sessions.getConnection(connectionId)!;
    const now = this.config.clock();

    if (envelope.type === 'heartbeat.ping') {
      this.send(ws, createEnvelope('heartbeat.pong', envelope.id, { hostTick: now }));
      return;
    }

    if (envelope.type === 'pair.request') {
      this.sendError(ws, 'FORBIDDEN', 'Already connected');
      return;
    }

    if (envelope.type === 'input.frame') {
      const remoteSessionId = conn.remoteSessionId;
      if (!remoteSessionId) {
        this.sendError(ws, 'UNAUTHORIZED', 'Not paired');
        return;
      }
      const session = this.sessions.getSession(remoteSessionId);
      if (!session?.authorized) {
        this.sendError(ws, 'UNAUTHORIZED', 'Not authorized');
        return;
      }
      if (!session.assignedSlot) {
        this.sendError(ws, 'NOT_ASSIGNED', 'No player slot');
        return;
      }
      if (!validateInputFrame(envelope.payload)) {
        this.sendError(ws, 'INVALID_PAYLOAD', 'Invalid input.frame');
        return;
      }
      const generation = parseAssignmentGeneration(envelope.payload)!;
      if (generation !== session.assignmentGeneration) {
        this.sendError(ws, 'GEN_MISMATCH', 'Assignment generation mismatch');
        return;
      }
      if (session.inputSuspended && !session.awaitingRearm) {
        this.sendError(ws, 'INPUT_SUSPENDED', 'Input suspended');
        return;
      }
      const held = parseHeld(envelope.payload)!;
      const edges = parseEdges(envelope.payload)!;
      const hasEdge = Object.values(edges).some(Boolean);
      const result = applyInputFrame(session, generation, envelope.payload.seq as number, held, edges, now, hasEdge);
      if (!result.ok) {
        const code = result.code;
        this.sendError(ws, code, 'Rejected input frame');
        return;
      }
      if (now - session.lastInputAt > this.config.inputTimeoutMs && !session.awaitingRearm) {
        if (checkInputTimeout(session, now, this.config.inputTimeoutMs)) {
          this.notifyHost('input.suspended', {
            remoteSessionId,
            slot: session.assignedSlot,
            reason: 'input_timeout',
            assignmentGeneration: session.assignmentGeneration,
          });
          this.notifyHost('input.neutral', {
            remoteSessionId,
            assignmentGeneration: session.assignmentGeneration,
          });
        }
        this.sendError(ws, 'INPUT_SUSPENDED', 'Input expired before frame');
        return;
      }
      this.notifyHost('input.relay', {
        remoteSessionId,
        slot: session.assignedSlot,
        seq: result.seq,
        assignmentGeneration: result.assignmentGeneration,
        held: result.held,
        edges: result.edgesFresh,
      });
      for (const k of Object.keys(result.edgesFresh) as (keyof typeof result.edgesFresh)[]) {
        if (result.edgesFresh[k]) session.edges[k] = false;
      }
    }
  }

  private findControllerConnection(remoteSessionId: string): string | null {
    for (const [id, conn] of this.iterConnections()) {
      if (conn.remoteSessionId === remoteSessionId) return id;
    }
    return null;
  }

  private notifyHost(type: import('./protocol').MessageType, payload: Record<string, unknown>): void {
    const hostId = this.sessions.getHostConnectionId();
    if (!hostId) return;
    const ws = this.sockets.get(hostId);
    if (!ws) return;
    this.send(ws, createEnvelope(type, randomUUID(), payload));
  }

  private notifyController(
    remoteSessionId: string,
    type: import('./protocol').MessageType,
    payload: Record<string, unknown>
  ): void {
    const connId = this.findControllerConnection(remoteSessionId);
    if (!connId) return;
    const ws = this.sockets.get(connId);
    if (!ws) return;
    this.send(ws, createEnvelope(type, randomUUID(), payload));
  }

  private send(ws: WebSocket, envelope: import('./protocol').WireEnvelope): void {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(envelope));
    }
  }

  private sendError(ws: WebSocket, code: ErrorCode, message: string): void {
    this.send(ws, createEnvelope('error', randomUUID(), { code, message }));
  }

  /** Test hook: simulated host credential exposure (never log in production CLI). */
  exposeCredentialForTests(): string {
    return this.config.hostCredential;
  }

  /** Test hook: run periodic maintenance immediately. */
  runMaintenanceTick(): void {
    this.onTick();
  }

  /** Test hook: run transport heartbeat round. */
  runTransportHeartbeat(): void {
    this.onHeartbeatTransport();
  }

  /** Test hook: introspection for FIX-07. */
  getSlotHolder(slot: 1 | 2): string | null {
    return this.sessions.getSlotSessionId(slot);
  }
}