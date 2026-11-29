import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createReadStream, existsSync, lstatSync, realpathSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { WebSocketServer, type WebSocket, type RawData } from 'ws';
import type { MobileServerConfig } from './configuration';
import { credentialsMatch } from './authentication';
import { HostBootstrapService } from './hostBootstrap';
import { extractClientIp, isLoopbackHttpHost, isLoopbackRemoteAddress, normalizeRemoteAddress } from './loopback';
import { PairingManager } from './pairing';
import { SessionManager } from './sessions';
import {
  applyInputFrame,
  bumpAssignmentGeneration,
  checkInputTimeout,
  isNeutralInput,
  neutralizeInputState,
  type InputRelayState,
} from './inputRelay';
import { mobileServerDiagnostics } from './mobileServerDiagnostics';
import { verifyRecoveryCredential } from './recoveryCredentials';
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
  validatePairCodeIssue,
  validatePairRequest,
  validatePairResolve,
  validateSessionRecoverRequest,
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
  private readonly bootstrap: HostBootstrapService;

  constructor(config: MobileServerConfig) {
    this.config = config;
    mobileServerDiagnostics.setEnabled(
      process.env.MOBILE_HOST_DIAG === '1' || process.env.MOBILE_HOST_DIAG === 'true'
    );
    this.bootstrap = new HostBootstrapService({ clock: config.clock });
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
    if (url === '/__admin/bootstrap') {
      this.handleAdminBootstrap(req, res);
      return;
    }
    if (url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, protocol: PROTOCOL_NAME, mobileEnabled: this.config.enabled }));
      return;
    }
    if (url === '/mobile/diag' || url === '/mobile/diag.json') {
      if (!mobileServerDiagnostics.isEnabled()) {
        res.writeHead(404);
        res.end();
        return;
      }
      this.refreshServerDiagnostics();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(mobileServerDiagnostics.snapshot()));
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

  private handleAdminBootstrap(req: IncomingMessage, res: ServerResponse): void {
    if (req.method !== 'GET') {
      res.writeHead(405, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, code: 'METHOD_NOT_ALLOWED' }));
      return;
    }
    const remote = extractClientIp(req.socket.remoteAddress);
    if (!isLoopbackRemoteAddress(remote) || !isLoopbackHttpHost(req.headers.host)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, code: 'FORBIDDEN' }));
      return;
    }
    const addr = this.httpServer?.address();
    const port = typeof addr === 'object' && addr ? addr.port : this.config.port;
    const lan = this.config.playLanIPv4;
    const issued = this.bootstrap.issueLoopback(remote);
    const body = {
      ok: true,
      bootstrapToken: issued.bootstrapToken,
      hostInstanceId: issued.hostInstanceId,
      expiresAt: issued.expiresAt,
      wsLoopbackUrl: `ws://127.0.0.1:${port}/ws`,
      wsLanUrl: lan ? `ws://${lan}:${port}/ws` : null,
      mobilePageLoopbackUrl: `http://127.0.0.1:${port}/mobile/`,
      mobilePageLanUrl: lan ? `http://${lan}:${port}/mobile/` : null,
      gameDevPort: this.config.gameDevPort,
      mobilePort: port,
      lanIPv4: lan,
    };
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(body));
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
      conn.missedTransportPings = 0;
      conn.lastHeartbeatAt = this.config.clock();
    });
  }

  private onHeartbeatTransport(): void {
    for (const [connectionId, ws] of this.sockets) {
      const conn = this.sessions.getConnection(connectionId);
      if (!conn) continue;
      if (!conn.wsAlive) {
        conn.missedTransportPings += 1;
        if (conn.missedTransportPings >= this.config.maxMissedTransportPings) {
          ws.close(4000, 'transport_timeout');
          continue;
        }
      } else {
        conn.missedTransportPings = 0;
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
      const operatorWindowMs = Math.max(
        this.config.connectionTimeoutMs,
        this.config.pendingPairConnectionTimeoutMs
      );
      const timeoutMs =
        conn.role === 'none'
          ? this.config.anonymousConnectionTimeoutMs
          : conn.role === 'pairing' || conn.role === 'host'
            ? operatorWindowMs
            : this.config.connectionTimeoutMs;
      const lastTransport = Math.max(conn.lastHeartbeatAt, conn.connectedAt);
      if (conn.role === 'none') {
        const absMs = this.config.anonymousConnectionTimeoutMs;
        if (now - conn.connectedAt > absMs || now - lastTransport > absMs) {
          ws.close(4000, 'idle_timeout');
        }
        continue;
      }
      const inactivityMs =
        conn.role === 'pairing' || conn.role === 'host' ? operatorWindowMs : timeoutMs;
      if (now - lastTransport > inactivityMs) {
        ws.close(4000, 'idle_timeout');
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
      const now = this.config.clock();
      if (session?.assignedSlot && session.authorized) {
        neutralizeInputState(session);
        this.sessions.beginTransportLoss(sid, now, this.config.sessionRecoveryReserveMs);
        mobileServerDiagnostics.noteRecoveryPending();
        this.notifyHost('input.neutral', {
          remoteSessionId: sid,
          assignmentGeneration: session.assignmentGeneration,
        });
        this.notifyHost('session.recovery.pending', {
          remoteSessionId: sid,
          slot: session.assignedSlot,
          assignmentGeneration: session.assignmentGeneration,
          reservedUntil: session.recoveryReservedUntil,
          reason: 'transport_lost',
        });
      } else if (session) {
        this.sessions.revokeSession(sid);
        this.sessions.removeSession(sid);
        this.notifyHost('session.close', { remoteSessionId: sid, reason: 'disconnected' });
      }
    }
    if (conn?.role === 'none' || conn?.role === 'pairing') {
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
    for (const sid of this.sessions.listExpiredRecoveries(now)) {
      this.expireRecoverySession(sid);
    }
    if (mobileServerDiagnostics.isEnabled()) {
      this.refreshServerDiagnostics();
    }
  }

  private expireRecoverySession(remoteSessionId: string): void {
    const session = this.sessions.getSession(remoteSessionId);
    const generation = session?.assignmentGeneration ?? 0;
    const slot = session?.assignedSlot ?? null;
    this.notifyHost('session.expired', {
      remoteSessionId,
      slot,
      assignmentGeneration: generation,
      reason: 'recovery_expired',
    });
    this.notifyController(remoteSessionId, 'session.expired', {
      remoteSessionId,
      assignmentGeneration: generation,
      reason: 'recovery_expired',
    });
    mobileServerDiagnostics.noteRecoveryExpired();
    if (session) neutralizeInputState(session);
    this.sessions.revokeSession(remoteSessionId);
    this.sessions.removeSession(remoteSessionId);
    const connId = this.sessions.findControllerConnectionId(remoteSessionId);
    if (connId) {
      const ws = this.sockets.get(connId);
      if (ws && ws.readyState === ws.OPEN) ws.close(4000, 'recovery_expired');
    }
    this.notifyHost('session.close', { remoteSessionId, reason: 'expired', assignmentGeneration: generation });
  }

  private refreshServerDiagnostics(): void {
    let controllers = 0;
    let anonymous = 0;
    for (const [, conn] of this.iterConnections()) {
      if (conn.role === 'controller') controllers += 1;
      else if (conn.role === 'none' || conn.role === 'pairing') anonymous += 1;
    }
    mobileServerDiagnostics.setHostRegistered(this.hostRegistered);
    mobileServerDiagnostics.setConnectionCounts(controllers, anonymous);
    const sessions = this.sessions.getAllSessions();
    let authorized = 0;
    const slots: { slot: 1 | 2; remoteSessionId: string }[] = [];
    for (const s of sessions) {
      if (s.authorized) authorized += 1;
      if (s.assignedSlot) {
        slots.push({ slot: s.assignedSlot, remoteSessionId: s.remoteSessionId });
      }
    }
    mobileServerDiagnostics.setSessionStats(authorized, slots);
  }

  /** Test hook */
  getServerDiagnosticsSnapshot() {
    this.refreshServerDiagnostics();
    return mobileServerDiagnostics.snapshot();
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
      if (envelope.type === 'session.recover.request') {
        return void this.handleSessionRecoverRequest(connectionId, ws, envelope);
      }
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

    if (conn.role === 'pairing') {
      if (envelope.type === 'heartbeat.ping') {
        this.routeControllerMessage(connectionId, ws, envelope);
        return;
      }
      this.sendError(ws, 'FORBIDDEN', 'Awaiting host approval');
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
    const conn = this.sessions.getConnection(connectionId);
    const remote = extractClientIp(conn?.remoteAddress ?? null);
    const bootstrapToken = typeof payload.bootstrapToken === 'string' ? payload.bootstrapToken : null;
    const hostInstanceId = String(payload.hostInstanceId);
    let authorized = false;
    if (bootstrapToken) {
      if (!isLoopbackRemoteAddress(remote)) {
        this.sendError(ws, 'UNAUTHORIZED', 'Bootstrap only from loopback');
        ws.close();
        return;
      }
      authorized = this.bootstrap.consume(bootstrapToken, hostInstanceId, remote);
    } else {
      authorized = credentialsMatch(this.config.hostCredential, String(payload.credential ?? ''));
    }
    if (!authorized) {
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
    mobileServerDiagnostics.setHostRegistered(true);
    if (conn) {
      conn.lastHeartbeatAt = this.config.clock();
      conn.wsAlive = true;
    }
    this.send(ws, createEnvelope('host.ack', randomUUID(), { hostInstanceId }));
  }

  private handlePairRequest(connectionId: string, ws: WebSocket, envelope: import('./protocol').WireEnvelope): void {
    if (!this.hostRegistered || !this.sessions.getHostConnectionId()) {
      this.send(ws, createEnvelope('pair.rejected', envelope.id, {
        reason: 'HOST_UNAVAILABLE',
        errorCode: 'HOST_UNAVAILABLE',
      }));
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
    const hostId = this.sessions.getHostConnectionId()!;
    const consumed = this.pairing.consumeAuthorizedPair(
      String(payload.pairCode),
      hostId,
      deviceLabel,
      connectionId
    );
    if (!consumed.ok) {
      const code: ErrorCode =
        consumed.reason === 'EXPIRED'
          ? 'PAIR_EXPIRED'
          : consumed.reason === 'INVALID' || consumed.reason === 'CONSUMED'
            ? 'PAIR_INVALID'
            : consumed.reason === 'CANCELLED'
              ? 'PAIR_INVALID'
              : consumed.reason === 'HOST_MISMATCH'
                ? 'FORBIDDEN'
                : 'PAIR_INVALID';
      this.send(ws, createEnvelope('pair.rejected', envelope.id, { reason: consumed.reason, errorCode: code }));
      return;
    }
    this.completeAutoPairing(connectionId, ws, envelope.id, consumed);
  }

  private completeAutoPairing(
    connectionId: string,
    ctrlWs: WebSocket,
    requestId: string,
    consumed: import('./pairing').AutoPairOk
  ): void {
    const remoteSessionId = this.sessions.createRemoteSessionId();
    this.sessions.authorizeSession(remoteSessionId, connectionId);
    const now = this.config.clock();
    const assignResult = this.sessions.assignSlot(remoteSessionId, consumed.authorizedSlot, now);
    if (assignResult === 'CONFLICT' || assignResult === 'UNKNOWN' || assignResult === 'RESERVED') {
      this.sessions.revokeSession(remoteSessionId);
      this.sessions.removeSession(remoteSessionId);
      const pConn = this.sessions.getConnection(connectionId);
      if (pConn) pConn.role = 'none';
      this.send(
        ctrlWs,
        createEnvelope('pair.rejected', requestId, {
          reason: 'ASSIGN_CONFLICT',
          errorCode: 'ASSIGN_CONFLICT',
        })
      );
      return;
    }
    const session = this.sessions.getSession(remoteSessionId);
    const generation = session ? bumpAssignmentGeneration(session, now) : 0;
    this.send(ctrlWs, createEnvelope('pair.accepted', randomUUID(), { remoteSessionId }));
    this.sendControllerAssignConfirmed(ctrlWs, remoteSessionId, consumed.authorizedSlot, generation);
    this.notifyHost('pair.auto_assigned', {
      remoteSessionId,
      authorizationId: consumed.authorizationId,
      authorizedSlot: consumed.authorizedSlot,
      assignmentGeneration: generation,
      deviceLabel: consumed.deviceLabel,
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
        if (!validatePairCodeIssue(envelope.payload)) {
          this.sendError(ws, 'INVALID_PAYLOAD', 'authorizedSlot required');
          return;
        }
        const slot = envelope.payload.authorizedSlot === 2 ? 2 : 1;
        const rec = this.pairing.issueAuthorizedCode(slot, connectionId);
        this.send(
          ws,
          createEnvelope('host.pair.code.issued', envelope.id, {
            pairCode: rec.code,
            expiresAtHostMs: rec.expiresAt,
            authorizationId: rec.authorizationId,
            authorizedSlot: rec.authorizedSlot,
          })
        );
        break;
      }
      case 'host.pair.code.cancel': {
        this.pairing.cancelAuthorization();
        this.send(ws, createEnvelope('host.pair.code.issued', envelope.id, { cancelled: true }));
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
          const pConn = this.sessions.getConnection(pending.connectionId);
          if (pConn) pConn.role = 'none';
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
        const now = this.config.clock();
        const result = this.sessions.assignSlot(remoteSessionId, slot, now);
        if (result === 'CONFLICT') {
          this.sendError(ws, 'ASSIGN_CONFLICT', 'Slot assignment conflict');
          return;
        }
        if (result === 'RESERVED') {
          this.sendError(ws, 'SLOT_RESERVED', 'Slot reserved for recovery');
          return;
        }
        if (result === 'UNKNOWN') {
          this.sendError(ws, 'UNAUTHORIZED', 'Unknown session');
          return;
        }
        let generation = session.assignmentGeneration;
        if (!alreadySame || generation === 0) {
          generation = bumpAssignmentGeneration(session, now);
        }
        const ctrlConnId = this.findControllerConnection(remoteSessionId);
        const ctrlWs = ctrlConnId ? this.sockets.get(ctrlConnId) : undefined;
        const confirmPayload = { slot, assignmentGeneration: generation };
        if (ctrlWs) {
          this.sendControllerAssignConfirmed(ctrlWs, remoteSessionId, slot, generation);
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
        const ctrlConnId = this.sessions.findControllerConnectionId(remoteSessionId);
        const ctrlWs = ctrlConnId ? this.sockets.get(ctrlConnId) : undefined;
        if (session) neutralizeInputState(session);
        this.sessions.clearRecoveryCredential(remoteSessionId);
        if (ctrlWs) {
          this.send(ctrlWs, createEnvelope('assign.revoked', randomUUID(), { remoteSessionId, assignmentGeneration: generation }));
          this.send(
            ctrlWs,
            createEnvelope('session.expired', randomUUID(), {
              remoteSessionId,
              assignmentGeneration: generation,
              reason: 'revoked',
            })
          );
        }
        this.sessions.revokeSession(remoteSessionId);
        this.sessions.removeSession(remoteSessionId);
        this.send(ws, createEnvelope('assign.revoked', envelope.id, { remoteSessionId, assignmentGeneration: generation }));
        this.notifyHost('input.neutral', { remoteSessionId, assignmentGeneration: generation });
        mobileServerDiagnostics.noteRecoveryRevoked();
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

    if (envelope.type === 'session.recover.request') {
      this.handleSessionRecoverRequest(connectionId, ws, envelope);
      return;
    }

    if (envelope.type === 'input.frame') {
      mobileServerDiagnostics.noteFrameReceived();
      const remoteSessionId = conn.remoteSessionId;
      if (!remoteSessionId) {
        mobileServerDiagnostics.noteFrameReject('UNAUTHORIZED', null, null);
        this.sendError(ws, 'UNAUTHORIZED', 'Not paired');
        return;
      }
      const session = this.sessions.getSession(remoteSessionId);
      if (!session?.authorized) {
        mobileServerDiagnostics.noteFrameReject('UNAUTHORIZED', null, null);
        this.sendError(ws, 'UNAUTHORIZED', 'Not authorized');
        return;
      }
      if (!session.assignedSlot) {
        mobileServerDiagnostics.noteFrameReject('NOT_ASSIGNED', session.assignmentGeneration, null);
        this.sendError(ws, 'NOT_ASSIGNED', 'No player slot');
        return;
      }
      if (!validateInputFrame(envelope.payload)) {
        mobileServerDiagnostics.noteFrameReject('INVALID_PAYLOAD', session.assignmentGeneration, null);
        this.sendError(ws, 'INVALID_PAYLOAD', 'Invalid input.frame');
        return;
      }
      const generation = parseAssignmentGeneration(envelope.payload)!;
      if (generation !== session.assignmentGeneration) {
        mobileServerDiagnostics.noteFrameReject('GEN_MISMATCH', session.assignmentGeneration, generation);
        this.sendError(ws, 'GEN_MISMATCH', 'Assignment generation mismatch');
        return;
      }
      if (session.inputSuspended && !session.awaitingRearm) {
        mobileServerDiagnostics.noteFrameReject('INPUT_SUSPENDED', session.assignmentGeneration, generation);
        this.sendError(ws, 'INPUT_SUSPENDED', 'Input suspended');
        return;
      }
      const held = parseHeld(envelope.payload)!;
      const edges = parseEdges(envelope.payload)!;
      const hasEdge = Object.values(edges).some(Boolean);
      const result = applyInputFrame(session, generation, envelope.payload.seq as number, held, edges, now, hasEdge);
      if (!result.ok) {
        const code = result.code;
        mobileServerDiagnostics.noteFrameReject(code, session.assignmentGeneration, generation);
        this.sendError(ws, code, 'Rejected input frame');
        return;
      }
      if (now - session.lastInputAt > this.config.inputTimeoutMs && !session.awaitingRearm) {
        if (checkInputTimeout(session, now, this.config.inputTimeoutMs)) {
          mobileServerDiagnostics.noteInputTimeout();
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
        mobileServerDiagnostics.noteFrameReject('INPUT_SUSPENDED', session.assignmentGeneration, generation);
        this.sendError(ws, 'INPUT_SUSPENDED', 'Input expired before frame');
        return;
      }
      const neutral = isNeutralInput(held, edges);
      mobileServerDiagnostics.noteFrameAccepted(session.assignedSlot, result.seq, generation, neutral);
      this.notifyHost('input.relay', {
        remoteSessionId,
        slot: session.assignedSlot,
        seq: result.seq,
        assignmentGeneration: result.assignmentGeneration,
        held: result.held,
        edges: result.edgesFresh,
      });
      mobileServerDiagnostics.noteRelay(session.assignedSlot, result.seq, result.assignmentGeneration);
      for (const k of Object.keys(result.edgesFresh) as (keyof typeof result.edgesFresh)[]) {
        if (result.edgesFresh[k]) session.edges[k] = false;
      }
    }
  }

  private sendControllerAssignConfirmed(
    ctrlWs: WebSocket,
    remoteSessionId: string,
    slot: 1 | 2,
    generation: number
  ): void {
    const token = this.sessions.rotateRecoveryCredential(remoteSessionId);
    const payload: Record<string, unknown> = { slot, assignmentGeneration: generation };
    if (token) payload.recoveryCredential = token;
    mobileServerDiagnostics.noteRecoveryCredentialIssued();
    this.send(ctrlWs, createEnvelope('assign.confirmed', randomUUID(), payload));
  }

  private handleSessionRecoverRequest(
    connectionId: string,
    ws: WebSocket,
    envelope: import('./protocol').WireEnvelope
  ): void {
    if (!validateSessionRecoverRequest(envelope.payload)) {
      this.rejectRecovery(ws, envelope.id, 'INVALID_PAYLOAD');
      return;
    }
    const remoteSessionId = String(envelope.payload.remoteSessionId);
    const credential = String(envelope.payload.recoveryCredential);
    const session = this.sessions.getSession(remoteSessionId);
    const now = this.config.clock();
    mobileServerDiagnostics.noteRecoveryAttempt();
    if (remoteSessionId) this.sessions.noteRecoveryAttempt(remoteSessionId);

    if (!this.hostRegistered) {
      this.rejectRecovery(ws, envelope.id, 'HOST_UNAVAILABLE');
      return;
    }
    if (!session?.authorized || !session.assignedSlot) {
      this.rejectRecovery(ws, envelope.id, 'UNKNOWN');
      return;
    }
    if (session.recoveryReservedUntil !== null && session.recoveryReservedUntil < now) {
      this.rejectRecovery(ws, envelope.id, 'EXPIRED');
      return;
    }
    if (!verifyRecoveryCredential(credential, session.recoveryCredentialDigest)) {
      mobileServerDiagnostics.noteRecoveryRejected();
      this.rejectRecovery(ws, envelope.id, 'INVALID');
      return;
    }
    const existingId = this.sessions.findControllerConnectionId(remoteSessionId);
    if (existingId && existingId !== connectionId) {
      const oldWs = this.sockets.get(existingId);
      if (oldWs && oldWs.readyState === oldWs.OPEN) {
        oldWs.close(4000, 'superseded');
      }
      this.sessions.detachControllerConnection(existingId);
      session.transportConnected = false;
    }
    if (!session.transportConnected && session.assignedSlot && session.recoveryReservedUntil === null) {
      this.sessions.beginTransportLoss(remoteSessionId, now, this.config.sessionRecoveryReserveMs);
    }
    const generation = bumpAssignmentGeneration(session, now);
    this.sessions.authorizeSession(remoteSessionId, connectionId);
    session.recoveryReservedUntil = null;
    const nextToken = this.sessions.rotateRecoveryCredential(remoteSessionId);

    const slot = session.assignedSlot;
    const accepted: Record<string, unknown> = {
      remoteSessionId,
      slot,
      assignmentGeneration: generation,
      reservedUntil: null,
    };
    if (nextToken) accepted.recoveryCredential = nextToken;
    this.send(ws, createEnvelope('session.recover.accepted', envelope.id, accepted));
    const confirm: Record<string, unknown> = { slot, assignmentGeneration: generation };
    if (nextToken) confirm.recoveryCredential = nextToken;
    mobileServerDiagnostics.noteRecoveryCredentialIssued();
    this.send(ws, createEnvelope('assign.confirmed', randomUUID(), confirm));
    this.notifyHost('session.recovery.resumed', {
      remoteSessionId,
      slot,
      assignmentGeneration: generation,
    });
    mobileServerDiagnostics.noteRecoveryAccepted();
  }

  private rejectRecovery(
    ws: WebSocket,
    requestId: string,
    reason: 'INVALID_PAYLOAD' | 'HOST_UNAVAILABLE' | 'UNKNOWN' | 'EXPIRED' | 'INVALID'
  ): void {
    const errorCode: ErrorCode =
      reason === 'EXPIRED'
        ? 'RECOVERY_EXPIRED'
        : reason === 'INVALID'
          ? 'RECOVERY_INVALID'
          : reason === 'HOST_UNAVAILABLE'
            ? 'HOST_UNAVAILABLE'
            : 'UNAUTHORIZED';
    this.send(
      ws,
      createEnvelope('session.recover.rejected', requestId, {
        reason,
        errorCode,
      })
    );
    mobileServerDiagnostics.noteRecoveryRejected();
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