import { DeviceRegistry, type SessionIdFactory } from './deviceRegistry';
import {
  createBrowserGamepadSource,
  normalizeBrowserGamepad,
  type GamepadQueryResult,
  type GamepadSource,
  type RawGamepadData,
} from './gamepadSource';
import type { Scheduler } from './scheduling';
import { createDefaultScheduler } from './scheduling';
import type { DeviceSessionId, DeviceSnapshot, GamepadApiStatus, InputRuntimeView, PollingMode } from './types';

export const IDLE_POLL_INTERVAL_MS = 250;

export interface InputRuntimeDeps {
  gamepadSource?: GamepadSource;
  scheduler?: Scheduler;
  clock?: () => number;
  sessionIdFactory?: SessionIdFactory;
}

export type InputRuntimeWindowHooks = {
  addEventListener(type: string, listener: EventListener, options?: boolean | AddEventListenerOptions): void;
  removeEventListener(type: string, listener: EventListener, options?: boolean | EventListenerOptions): void;
  document?: {
    addEventListener(type: string, listener: EventListener, options?: boolean | AddEventListenerOptions): void;
    removeEventListener(type: string, listener: EventListener, options?: boolean | EventListenerOptions): void;
  };
};

type GamepadEvent = Event & { gamepad?: Gamepad | null };

export type InputRuntimePublication =
  | {
      readonly kind: 'snapshot';
      readonly sessionId: DeviceSessionId;
      readonly snapshot: DeviceSnapshot;
      readonly timestampMs: number;
    }
  | {
      readonly kind: 'sessionDisconnected';
      readonly sessionId: DeviceSessionId;
      readonly timestampMs: number;
    }
  | {
      readonly kind: 'snapshotCleared';
      readonly sessionId: DeviceSessionId;
      readonly timestampMs: number;
    }
  | {
      readonly kind: 'apiStatus';
      readonly apiStatus: GamepadApiStatus;
      readonly snapshotEpoch: number;
      readonly timestampMs: number;
    };

export type InputRuntimeSubscriber = (publication: InputRuntimePublication) => void;

export class InputRuntime {
  private readonly gamepadSource: GamepadSource;
  private readonly scheduler: Scheduler;
  private readonly clock: () => number;
  private readonly registry: DeviceRegistry;
  private running = false;
  private pollingMode: PollingMode = 'idle';
  private rafHandle: number | null = null;
  private idleHandle: number | null = null;
  private connectedCount = 0;
  private destroyed = false;
  private hooks: InputRuntimeWindowHooks | null = null;
  private readonly boundHandlers: Array<{ type: string; fn: EventListener; target: 'window' | 'document' }> = [];
  private readonly subscribers = new Set<InputRuntimeSubscriber>();

  constructor(deps: InputRuntimeDeps = {}) {
    this.gamepadSource = deps.gamepadSource ?? createBrowserGamepadSource();
    this.scheduler = deps.scheduler ?? createDefaultScheduler();
    this.clock = deps.clock ?? (() =>
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now());
    let sessionCounter = 0;
    const sessionIdFactory =
      deps.sessionIdFactory ??
      (() => {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
          return crypto.randomUUID();
        }
        sessionCounter += 1;
        return `sess_${sessionCounter}_${this.clock()}`;
      });
    this.registry = new DeviceRegistry(sessionIdFactory, this.clock);
  }

  start(hooks?: InputRuntimeWindowHooks): void {
    if (this.destroyed) return;
    if (this.running) return;
    this.running = true;
    this.hooks = hooks ?? null;
    if (this.hooks) {
      this.registerDomListeners(this.hooks);
    }
    this.pollImmediate();
    this.schedulePolling();
  }

  stop(): void {
    if (!this.running && !this.destroyed) return;
    this.running = false;
    this.cancelScheduled();
    if (this.hooks) {
      this.unregisterDomListeners(this.hooks);
      this.hooks = null;
    }
    this.registry.shutdown(this.clock());
    this.destroyed = true;
    this.pollingMode = 'idle';
    this.connectedCount = 0;
  }

  isRunning(): boolean {
    return this.running && !this.destroyed;
  }

  getView(): InputRuntimeView {
    return {
      running: this.isRunning(),
      pollingMode: this.pollingMode,
      registry: this.registry.getView(),
      snapshotEpoch: this.registry.getSnapshotEpoch(),
    };
  }

  subscribe(listener: InputRuntimeSubscriber): () => void {
    this.subscribers.add(listener);
    return () => {
      this.subscribers.delete(listener);
    };
  }

  private captureSessionGenerations(): Map<DeviceSessionId, number> {
    const map = new Map<DeviceSessionId, number>();
    for (const session of this.registry.getView().sessions) {
      map.set(session.sessionId, session.latestSnapshotGeneration);
    }
    return map;
  }

  private emitPublication(publication: InputRuntimePublication): void {
    for (const listener of this.subscribers) {
      listener(publication);
    }
  }

  private publishReconcileDelta(prev: Map<DeviceSessionId, number>, timestampMs: number): void {
    const view = this.registry.getView();
    const epoch = this.registry.getSnapshotEpoch();

    if (view.apiStatus !== 'available') {
      this.emitPublication({
        kind: 'apiStatus',
        apiStatus: view.apiStatus,
        snapshotEpoch: epoch,
        timestampMs,
      });
      return;
    }

    const currentIds = new Set<DeviceSessionId>();
    for (const session of view.sessions) {
      currentIds.add(session.sessionId);
      const prevGen = prev.get(session.sessionId) ?? 0;
      if (session.latestSnapshot && session.latestSnapshotGeneration > prevGen) {
        this.emitPublication({
          kind: 'snapshot',
          sessionId: session.sessionId,
          snapshot: session.latestSnapshot,
          timestampMs,
        });
      } else if (!session.latestSnapshot && prevGen > 0) {
        this.emitPublication({
          kind: 'snapshotCleared',
          sessionId: session.sessionId,
          timestampMs,
        });
      }
    }

    for (const sessionId of prev.keys()) {
      if (!currentIds.has(sessionId)) {
        this.emitPublication({ kind: 'sessionDisconnected', sessionId, timestampMs });
      }
    }
  }

  /** For tests — immediate reconcile without scheduling. */
  pollImmediate(eventGamepad?: Gamepad | null): void {
    if (!this.running || this.destroyed || !this.registry.isAlive()) return;
    const before = this.captureSessionGenerations();
    let result: GamepadQueryResult = this.gamepadSource.query();
    const ts = this.clock();
    if (!result.ok && !this.gamepadSource.apiPresent) {
      if (eventGamepad && eventGamepad.connected !== false) {
        const idx = typeof eventGamepad.index === 'number' && eventGamepad.index >= 0 ? Math.floor(eventGamepad.index) : 0;
        const pads: (RawGamepadData | null)[] = [];
        while (pads.length <= idx) pads.push(null);
        pads[idx] = normalizeBrowserGamepad(eventGamepad, idx);
        const reconcile = this.registry.reconcile({ ok: true, pads }, ts);
        this.connectedCount = reconcile.connectedCount;
        this.applyPollingMode();
        this.publishReconcileDelta(before, ts);
        return;
      }
      void this.registry.reconcile(
        { ok: false, reason: 'unavailable', error: 'api_unavailable', pads: [] },
        ts
      );
      this.connectedCount = 0;
      this.applyPollingMode();
      this.publishReconcileDelta(before, ts);
      return;
    }
    if (result.ok && eventGamepad && eventGamepad.connected !== false) {
      const idx =
        typeof eventGamepad.index === 'number' && eventGamepad.index >= 0
          ? Math.floor(eventGamepad.index)
          : 0;
      const existing = idx < result.pads.length ? result.pads[idx] : null;
      if (!existing || !existing.connected) {
        const pads = [...result.pads];
        while (pads.length <= idx) pads.push(null);
        pads[idx] = normalizeBrowserGamepad(eventGamepad, idx);
        result = { ok: true, pads };
      }
    }
    const reconcile = this.registry.reconcile(result, ts);
    this.connectedCount = reconcile.connectedCount;
    this.applyPollingMode();
    this.publishReconcileDelta(before, ts);
  }

  private registerDomListeners(hooks: InputRuntimeWindowHooks): void {
    const onGamepadConnected: EventListener = (ev) => {
      if (!this.running || this.destroyed) return;
      const pad = ev ? (ev as GamepadEvent).gamepad : null;
      this.pollImmediate(pad);
      this.schedulePolling();
    };
    const onGamepadDisconnected: EventListener = (ev) => {
      if (!this.running || this.destroyed) return;
      const pad = (ev as GamepadEvent).gamepad;
      if (pad && typeof pad.index === 'number') {
        this.registry.disconnectIndex(pad.index, this.clock());
      }
      this.pollImmediate();
      this.schedulePolling();
    };
    const onFocus: EventListener = () => {
      if (!this.running || this.destroyed) return;
      this.pollImmediate();
      this.schedulePolling();
    };
    const onVisibility: EventListener = () => {
      if (!this.running || this.destroyed) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        this.pollImmediate();
        this.schedulePolling();
      }
    };

    hooks.addEventListener('gamepadconnected', onGamepadConnected);
    this.boundHandlers.push({ type: 'gamepadconnected', fn: onGamepadConnected, target: 'window' });
    hooks.addEventListener('gamepaddisconnected', onGamepadDisconnected);
    this.boundHandlers.push({ type: 'gamepaddisconnected', fn: onGamepadDisconnected, target: 'window' });
    hooks.addEventListener('focus', onFocus);
    this.boundHandlers.push({ type: 'focus', fn: onFocus, target: 'window' });
    if (hooks.document) {
      hooks.document.addEventListener('visibilitychange', onVisibility);
      this.boundHandlers.push({ type: 'visibilitychange', fn: onVisibility, target: 'document' });
    }
  }

  private unregisterDomListeners(hooks: InputRuntimeWindowHooks): void {
    for (const h of this.boundHandlers) {
      if (h.target === 'document' && hooks.document) {
        hooks.document.removeEventListener(h.type, h.fn);
      } else {
        hooks.removeEventListener(h.type, h.fn);
      }
    }
    this.boundHandlers.length = 0;
  }

  private cancelScheduled(): void {
    if (this.rafHandle !== null) {
      this.scheduler.cancelAnimationFrame(this.rafHandle);
      this.rafHandle = null;
    }
    if (this.idleHandle !== null) {
      this.scheduler.clearTimeout(this.idleHandle);
      this.idleHandle = null;
    }
  }

  private applyPollingMode(): void {
    const nextMode: PollingMode = this.connectedCount > 0 ? 'active' : 'idle';
    if (nextMode !== this.pollingMode) {
      this.pollingMode = nextMode;
      this.cancelScheduled();
      this.schedulePolling();
    }
  }

  private schedulePolling(): void {
    if (!this.running || this.destroyed) return;
    this.cancelScheduled();
    if (this.pollingMode === 'active') {
      this.rafHandle = this.scheduler.requestAnimationFrame(() => {
        this.rafHandle = null;
        if (!this.running || this.destroyed) return;
        this.pollImmediate();
        this.schedulePolling();
      });
    } else {
      this.idleHandle = this.scheduler.setTimeout(() => {
        this.idleHandle = null;
        if (!this.running || this.destroyed) return;
        this.pollImmediate();
        this.schedulePolling();
      }, IDLE_POLL_INTERVAL_MS);
    }
  }
}

let installedRuntime: InputRuntime | null = null;

export function getInstalledInputRuntime(): InputRuntime | null {
  return installedRuntime;
}

export function installInputRuntime(runtime: InputRuntime): InputRuntime {
  if (installedRuntime && installedRuntime.isRunning()) {
    installedRuntime.stop();
  }
  installedRuntime = runtime;
  return runtime;
}

export function clearInstalledInputRuntime(): void {
  installedRuntime = null;
}