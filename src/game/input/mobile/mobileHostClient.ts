import type { MobileHostConnectionPhase, MobileHostPublicState, PlayerSlot } from './types';

const PROTOCOL_VERSION = 1;

function formatHostErrorCode(code: string, detail?: unknown): string {
  const msg = typeof detail === 'string' ? detail : '';
  switch (code) {
    case 'HOST_UNAVAILABLE':
      return 'Host não registrado no servidor — reconecte em Configurações > Celular.';
    case 'UNAUTHORIZED':
      return 'Credencial ou bootstrap inválido.';
    case 'FORBIDDEN':
      return msg || 'Operação não permitida.';
    case 'WebSocket error':
      return 'Falha na conexão WebSocket com o servidor mobile.';
    default:
      return msg ? `${code}: ${msg}` : code;
  }
}

type WireEnvelope = {
  v: number;
  type: string;
  id: string;
  payload: Record<string, unknown>;
};

type StateListener = (state: MobileHostPublicState) => void;

function defaultState(): MobileHostPublicState {
  return {
    phase: 'disconnected',
    wsUrl: '',
    httpMobileUrl: '',
    pairCode: null,
    pairExpiresAt: null,
    pairAuthorizedSlot: null,
    authorizationId: null,
    pendingRequests: [],
    controllers: [],
    lastError: null,
  };
}

export interface MobileHostClientOptions {
  onInputRelay?: (payload: Record<string, unknown>) => void;
  onInputSuspended?: (payload: Record<string, unknown>) => void;
  onInputNeutral?: (payload: Record<string, unknown>) => void;
  onSessionClose?: (payload: Record<string, unknown>) => void;
  onPairPending?: (payload: { pendingId: string; deviceLabel: string; pairCode: string }) => void;
  onPairAccepted?: (payload: { remoteSessionId: string; pendingId?: string }) => void;
  onAssignConfirmed?: (payload: { remoteSessionId: string; slot: PlayerSlot; assignmentGeneration: number }) => void;
  onSessionRecoveryPending?: (payload: Record<string, unknown>) => void;
  onSessionRecoveryResumed?: (payload: Record<string, unknown>) => void;
  onSessionExpired?: (payload: Record<string, unknown>) => void;
}

/**
 * Browser host WebSocket client. Credential is kept in memory only for the active session.
 * Safe under React StrictMode via connectGeneration / hostInstanceId guards.
 */
export class MobileHostClient {
  private ws: WebSocket | null = null;
  private connectGeneration = 0;
  private hostInstanceId: string | null = null;
  private credential: string | null = null;
  private state: MobileHostPublicState = defaultState();
  private readonly listeners = new Set<StateListener>();
  private readonly options: MobileHostClientOptions;
  private readonly controllers = new Map<string, MobileHostPublicState['controllers'][0]>();
  private lastAssignRemoteId: string | null = null;
  private autoIssuePairAfterAuth = false;
  private readonly assignAfterAccept = new Map<string, PlayerSlot>();

  constructor(options: MobileHostClientOptions = {}) {
    this.options = options;
  }

  getState(): MobileHostPublicState {
    return {
      ...this.state,
      pendingRequests: [...this.state.pendingRequests],
      controllers: [...this.state.controllers],
    };
  }

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => this.listeners.delete(listener);
  }

  private setState(patch: Partial<MobileHostPublicState>): void {
    this.state = { ...this.state, ...patch };
    const snap = this.getState();
    for (const l of this.listeners) l(snap);
  }

  private send(type: string, payload: Record<string, unknown>, id?: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        type,
        id: id ?? crypto.randomUUID(),
        payload,
      })
    );
  }

  connectWithBootstrap(
    wsUrl: string,
    httpMobileUrl: string,
    bootstrapToken: string,
    hostInstanceId: string
  ): void {
    this.disconnect();
    const gen = ++this.connectGeneration;
    this.credential = null;
    this.hostInstanceId = hostInstanceId;
    this.setState({
      phase: 'connecting',
      wsUrl,
      httpMobileUrl,
      lastError: null,
      pairCode: null,
      pairExpiresAt: null,
      pendingRequests: [],
    });
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch (err) {
      this.setState({ phase: 'error', lastError: String(err) });
      return;
    }
    this.ws = ws;
    ws.addEventListener('open', () => {
      if (gen !== this.connectGeneration) return;
      this.setState({ phase: 'connected' });
      this.send('host.register', { hostInstanceId, bootstrapToken });
    });
    ws.addEventListener('message', (ev) => {
      if (gen !== this.connectGeneration) return;
      this.handleMessage(String(ev.data));
    });
    ws.addEventListener('close', () => {
      if (gen !== this.connectGeneration) return;
      this.controllers.clear();
      this.setState({
        phase: 'disconnected',
        pairCode: null,
        pairExpiresAt: null,
        pendingRequests: [],
        controllers: [],
      });
      this.options.onSessionClose?.({ reason: 'host_socket_closed' });
    });
    ws.addEventListener('error', () => {
      if (gen !== this.connectGeneration) return;
      this.setState({ phase: 'error', lastError: 'WebSocket error' });
    });
  }

  connect(wsUrl: string, credential: string, httpMobileUrl: string): void {
    this.disconnect();
    const gen = ++this.connectGeneration;
    this.credential = credential;
    this.hostInstanceId = crypto.randomUUID();
    this.setState({
      phase: 'connecting',
      wsUrl,
      httpMobileUrl,
      lastError: null,
      pairCode: null,
      pairExpiresAt: null,
      pendingRequests: [],
    });
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch (err) {
      this.setState({ phase: 'error', lastError: String(err) });
      return;
    }
    this.ws = ws;
    ws.addEventListener('open', () => {
      if (gen !== this.connectGeneration) return;
      this.setState({ phase: 'connected' });
      this.send('host.register', {
        hostInstanceId: this.hostInstanceId!,
        credential: this.credential!,
      });
    });
    ws.addEventListener('message', (ev) => {
      if (gen !== this.connectGeneration) return;
      this.handleMessage(String(ev.data));
    });
    ws.addEventListener('close', () => {
      if (gen !== this.connectGeneration) return;
      this.controllers.clear();
      this.setState({
        phase: 'disconnected',
        pairCode: null,
        pairExpiresAt: null,
        pendingRequests: [],
        controllers: [],
      });
      this.options.onSessionClose?.({ reason: 'host_socket_closed' });
    });
    ws.addEventListener('error', () => {
      if (gen !== this.connectGeneration) return;
      this.setState({ phase: 'error', lastError: 'WebSocket error' });
    });
  }

  disconnect(): void {
    this.connectGeneration += 1;
    this.credential = null;
    this.autoIssuePairAfterAuth = true;
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.controllers.clear();
    this.setState({
      phase: 'disconnected',
      pairCode: null,
      pairExpiresAt: null,
      pendingRequests: [],
      controllers: [],
    });
  }

  isAuthenticated(): boolean {
    return this.state.phase === 'authenticated';
  }

  issuePairCode(authorizedSlot: PlayerSlot): void {
    if (!this.isAuthenticated()) return;
    this.send('host.pair.code.issue', { authorizedSlot });
  }

  cancelPairCode(): void {
    if (this.isAuthenticated()) {
      this.send('host.pair.code.cancel', {});
    }
    this.setState({
      pairCode: null,
      pairExpiresAt: null,
      pairAuthorizedSlot: null,
      authorizationId: null,
    });
  }

  setAutoIssuePairOnAuth(enabled: boolean): void {
    this.autoIssuePairAfterAuth = enabled;
  }

  resolvePending(pendingId: string, accept: boolean, assignSlot?: PlayerSlot): void {
    if (accept && assignSlot) {
      this.assignAfterAccept.set(pendingId, assignSlot);
    } else {
      this.assignAfterAccept.delete(pendingId);
    }
    this.send('host.pair.resolve', { pendingId, accept });
    if (!accept) {
      this.setState({
        pendingRequests: this.state.pendingRequests.filter((p) => p.pendingId !== pendingId),
      });
    }
  }

  assignSlot(remoteSessionId: string, slot: PlayerSlot): void {
    this.lastAssignRemoteId = remoteSessionId;
    this.send('assign.slot', { remoteSessionId, slot });
  }

  revoke(remoteSessionId: string): void {
    this.send('assign.revoke', { remoteSessionId });
    const ctrl = this.controllers.get(remoteSessionId);
    if (ctrl) {
      ctrl.slot = null;
      ctrl.assignmentGeneration = 0;
      ctrl.suspended = false;
    }
    this.flushControllers();
  }

  recoverSlot(remoteSessionId: string, slot: PlayerSlot): void {
    this.assignSlot(remoteSessionId, slot);
  }

  private flushControllers(): void {
    this.setState({ controllers: [...this.controllers.values()] });
  }

  private handleMessage(raw: string): void {
    let parsed: WireEnvelope;
    try {
      parsed = JSON.parse(raw) as WireEnvelope;
    } catch {
      return;
    }
    if (parsed.v !== PROTOCOL_VERSION) return;
    const p = parsed.payload;
    switch (parsed.type) {
      case 'host.ack':
        this.setState({ phase: 'authenticated', lastError: null });
        if (this.autoIssuePairAfterAuth) {
          this.autoIssuePairAfterAuth = false;
          this.issuePairCode(1);
        }
        break;
      case 'host.pair.code.issued':
        if (p.cancelled) {
          this.setState({
            pairCode: null,
            pairExpiresAt: null,
            pairAuthorizedSlot: null,
            authorizationId: null,
          });
          break;
        }
        this.setState({
          pairCode: String(p.pairCode ?? ''),
          pairExpiresAt: Number(p.expiresAtHostMs ?? 0),
          pairAuthorizedSlot: p.authorizedSlot === 2 ? 2 : p.authorizedSlot === 1 ? 1 : null,
          authorizationId: typeof p.authorizationId === 'string' ? p.authorizationId : null,
        });
        break;
      case 'pair.auto_assigned': {
        const remoteSessionId = String(p.remoteSessionId);
        const slot: PlayerSlot = p.authorizedSlot === 2 ? 2 : 1;
        const generation = Number(p.assignmentGeneration ?? 0);
        const ctrl = {
          remoteSessionId,
          deviceLabel: String(p.deviceLabel ?? 'controller'),
          pendingId: null,
          paired: true,
          slot,
          assignmentGeneration: generation,
          suspended: false,
          transportConnected: true,
          recoveryReservedUntilMs: null,
        };
        this.controllers.set(remoteSessionId, ctrl);
        this.setState({
          pairCode: null,
          pairExpiresAt: null,
          pairAuthorizedSlot: null,
          authorizationId: null,
          pendingRequests: [],
        });
        this.flushControllers();
        if (generation > 0) {
          this.options.onAssignConfirmed?.({ remoteSessionId, slot, assignmentGeneration: generation });
        }
        break;
      }
      case 'pair.pending': {
        const pendingId = String(p.pendingId);
        const entry = {
          pendingId,
          deviceLabel: String(p.deviceLabel ?? 'controller'),
          pairCode: String(p.pairCode ?? ''),
          expiresAtMs: typeof p.expiresAtMs === 'number' ? Number(p.expiresAtMs) : null,
        };
        this.setState({
          pendingRequests: [
            ...this.state.pendingRequests.filter((x) => x.pendingId !== pendingId),
            entry,
          ],
        });
        this.options.onPairPending?.({
          pendingId,
          deviceLabel: entry.deviceLabel,
          pairCode: entry.pairCode,
        });
        break;
      }
      case 'pair.accepted': {
        const remoteSessionId = String(p.remoteSessionId);
        const pendingId = typeof p.pendingId === 'string' ? p.pendingId : '';
        const ctrl = {
          remoteSessionId,
          deviceLabel:
            this.state.pendingRequests.find((x) => x.pendingId === pendingId)?.deviceLabel ?? 'controller',
          pendingId: null,
          paired: true,
          slot: null,
          assignmentGeneration: 0,
          suspended: false,
          transportConnected: true,
          recoveryReservedUntilMs: null,
        };
        const slotToAssign = pendingId ? this.assignAfterAccept.get(pendingId) : undefined;
        if (pendingId) {
          this.assignAfterAccept.delete(pendingId);
          this.setState({
            pendingRequests: this.state.pendingRequests.filter((x) => x.pendingId !== pendingId),
          });
        }
        this.controllers.set(remoteSessionId, ctrl);
        this.flushControllers();
        this.options.onPairAccepted?.({ remoteSessionId, pendingId: pendingId || undefined });
        if (slotToAssign) {
          this.assignSlot(remoteSessionId, slotToAssign);
        }
        break;
      }
      case 'assign.confirmed': {
        const remoteSessionId = String(
          p.remoteSessionId ?? this.lastAssignRemoteId ?? ''
        );
        const slot = p.slot === 2 ? 2 : p.slot === 1 ? 1 : null;
        const generation = Number(p.assignmentGeneration ?? 0);
        for (const [, c] of this.controllers) {
          if (c.slot === slot && c.remoteSessionId !== remoteSessionId) {
            c.slot = null;
            c.assignmentGeneration = 0;
          }
        }
        let ctrl = remoteSessionId ? this.controllers.get(remoteSessionId) : undefined;
        if (!ctrl) {
          for (const c of this.controllers.values()) {
            if (c.slot === slot) ctrl = c;
          }
        }
        if (ctrl && slot) {
          ctrl.slot = slot;
          ctrl.assignmentGeneration = generation;
          ctrl.suspended = false;
        }
        this.flushControllers();
        if (remoteSessionId && slot && generation > 0) {
          this.options.onAssignConfirmed?.({ remoteSessionId, slot, assignmentGeneration: generation });
        }
        break;
      }
      case 'assign.revoked': {
        const remoteSessionId = String(p.remoteSessionId);
        const ctrl = this.controllers.get(remoteSessionId);
        if (ctrl) {
          ctrl.slot = null;
          ctrl.assignmentGeneration = 0;
        }
        this.flushControllers();
        break;
      }
      case 'input.relay':
        this.options.onInputRelay?.(p);
        break;
      case 'input.suspended': {
        const sid = String(p.remoteSessionId);
        const ctrl = this.controllers.get(sid);
        if (ctrl) ctrl.suspended = true;
        this.flushControllers();
        this.options.onInputSuspended?.(p);
        break;
      }
      case 'input.neutral':
        this.options.onInputNeutral?.(p);
        break;
      case 'session.recovery.pending': {
        const sid = String(p.remoteSessionId);
        const ctrl = this.controllers.get(sid);
        if (ctrl) {
          ctrl.transportConnected = false;
          ctrl.suspended = true;
          ctrl.recoveryReservedUntilMs =
            typeof p.reservedUntil === 'number' ? Number(p.reservedUntil) : null;
        } else {
          this.controllers.set(sid, {
            remoteSessionId: sid,
            deviceLabel: 'controller',
            pendingId: null,
            paired: true,
            slot: p.slot === 2 ? 2 : p.slot === 1 ? 1 : null,
            assignmentGeneration: Number(p.assignmentGeneration ?? 0),
            suspended: true,
            transportConnected: false,
            recoveryReservedUntilMs:
              typeof p.reservedUntil === 'number' ? Number(p.reservedUntil) : null,
          });
        }
        this.flushControllers();
        this.options.onSessionRecoveryPending?.(p);
        break;
      }
      case 'session.recovery.resumed': {
        const sid = String(p.remoteSessionId);
        const ctrl = this.controllers.get(sid);
        if (ctrl) {
          ctrl.transportConnected = true;
          ctrl.suspended = true;
          ctrl.recoveryReservedUntilMs = null;
          ctrl.assignmentGeneration = Number(p.assignmentGeneration ?? ctrl.assignmentGeneration);
          if (p.slot === 1 || p.slot === 2) ctrl.slot = p.slot;
        }
        this.flushControllers();
        this.options.onSessionRecoveryResumed?.(p);
        if (sid && ctrl?.slot) {
          this.options.onAssignConfirmed?.({
            remoteSessionId: sid,
            slot: ctrl.slot,
            assignmentGeneration: ctrl.assignmentGeneration,
          });
        }
        break;
      }
      case 'session.expired': {
        const sid = String(p.remoteSessionId);
        this.controllers.delete(sid);
        this.flushControllers();
        this.options.onSessionExpired?.(p);
        this.options.onSessionClose?.(p);
        break;
      }
      case 'session.close': {
        const sid = String(p.remoteSessionId);
        const reason = String(p.reason ?? '');
        if (reason === 'expired' || reason === 'revoked') {
          this.controllers.delete(sid);
        } else {
          const ctrl = this.controllers.get(sid);
          if (ctrl) {
            ctrl.transportConnected = false;
            ctrl.suspended = true;
          }
        }
        this.flushControllers();
        this.options.onSessionClose?.(p);
        break;
      }
      case 'error':
        this.setState({ lastError: formatHostErrorCode(String(p.code ?? 'error'), p.message) });
        break;
      default:
        break;
    }
  }
}