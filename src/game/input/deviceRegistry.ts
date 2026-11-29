import type { RawGamepadData, GamepadQueryResult } from './gamepadSource';
import { createDeviceSnapshot } from './snapshot';
import type {
  DeviceRegistryView,
  DeviceSessionRecord,
  DeviceSessionId,
  GamepadApiStatus,
} from './types';

export type SessionIdFactory = () => DeviceSessionId;

const MAX_RETIRED_SESSIONS = 64;

export interface ReconcileResult {
  readonly connectedCount: number;
  readonly apiStatus: GamepadApiStatus;
  readonly lastError: string | null;
}

interface InternalSession {
  session: DeviceSessionRecord;
  snapshotGeneration: number;
}

export class DeviceRegistry {
  private readonly sessions = new Map<DeviceSessionId, InternalSession>();
  private readonly activeIndexToSession = new Map<number, DeviceSessionId>();
  private registryGeneration = 0;
  private snapshotEpoch = 0;
  private lastQueryMs = 0;
  private lastError: string | null = null;
  private apiStatus: GamepadApiStatus = 'available';
  private readonly createSessionId: SessionIdFactory;
  private readonly clock: () => number;
  private alive = true;

  constructor(createSessionId: SessionIdFactory, clock: () => number) {
    this.createSessionId = createSessionId;
    this.clock = clock;
  }

  invalidate(): void {
    this.alive = false;
  }

  shutdown(timestampMs?: number): void {
    const ts = timestampMs ?? this.clock();
    for (const index of [...this.activeIndexToSession.keys()]) {
      this.disconnectIndex(index, ts);
    }
    this.invalidateActiveSnapshots();
    this.alive = false;
  }

  isAlive(): boolean {
    return this.alive;
  }

  getSnapshotEpoch(): number {
    return this.snapshotEpoch;
  }

  private invalidateActiveSnapshots(): void {
    for (const sessionId of this.activeIndexToSession.values()) {
      const entry = this.sessions.get(sessionId);
      if (entry && entry.session.connectionState === 'connected') {
        entry.session = {
          ...entry.session,
          latestSnapshot: null,
          latestSnapshotGeneration: 0,
        };
      }
    }
    this.snapshotEpoch++;
    this.registryGeneration++;
  }

  private pruneRetiredSessions(): void {
    const retired = [...this.sessions.entries()].filter(
      ([, e]) => e.session.connectionState === 'disconnected'
    );
    if (retired.length <= MAX_RETIRED_SESSIONS) return;
    retired.sort((a, b) => (a[1].session.disconnectedAtMs ?? 0) - (b[1].session.disconnectedAtMs ?? 0));
    const toRemove = retired.length - MAX_RETIRED_SESSIONS;
    for (let i = 0; i < toRemove; i++) {
      this.sessions.delete(retired[i][0]);
    }
  }

  disconnectIndex(browserIndex: number, timestampMs: number): void {
    if (!this.alive) return;
    const sessionId = this.activeIndexToSession.get(browserIndex);
    if (!sessionId) return;
    const entry = this.sessions.get(sessionId);
    if (!entry) return;
    entry.session = {
      ...entry.session,
      connectionState: 'disconnected',
      browserIndex: null,
      disconnectedAtMs: timestampMs,
      latestSnapshot: null,
      latestSnapshotGeneration: 0,
    };
    this.activeIndexToSession.delete(browserIndex);
    this.registryGeneration++;
    this.snapshotEpoch++;
    this.pruneRetiredSessions();
  }

  reconcile(query: GamepadQueryResult, timestampMs: number): ReconcileResult {
    if (!this.alive) {
      return {
        connectedCount: 0,
        apiStatus: this.apiStatus,
        lastError: this.lastError,
      };
    }

    this.lastQueryMs = timestampMs;

    if (!query.ok) {
      this.lastError = query.error;
      this.apiStatus = query.reason === 'unavailable' ? 'unavailable' : 'error';
      this.invalidateActiveSnapshots();
      return {
        connectedCount: this.activeIndexToSession.size,
        apiStatus: this.apiStatus,
        lastError: this.lastError,
      };
    }

    this.lastError = null;
    this.apiStatus = 'available';

    const seenIndices = new Set<number>();
    const pads = query.pads;

    for (let index = 0; index < pads.length; index++) {
      const pad = pads[index];
      if (!pad || !pad.connected) {
        if (this.activeIndexToSession.has(index)) {
          this.disconnectIndex(index, timestampMs);
        }
        continue;
      }

      const data: RawGamepadData = { ...pad, index };
      seenIndices.add(index);

      let sessionId = this.activeIndexToSession.get(index);
      if (sessionId) {
        const existing = this.sessions.get(sessionId);
        if (existing && existing.session.browserId !== data.id) {
          this.disconnectIndex(index, timestampMs);
          sessionId = undefined;
        }
      }

      if (!sessionId) {
        sessionId = this.createSessionId();
        const capabilities = createDeviceSnapshot(sessionId, data, timestampMs, 1, index).capabilities;
        const record: DeviceSessionRecord = {
          sessionId,
          browserId: data.id,
          kind: 'gamepad',
          connectionState: 'connected',
          browserIndex: index,
          capabilities,
          mapping: capabilities.mapping,
          connectedAtMs: timestampMs,
          disconnectedAtMs: null,
          latestSnapshot: null,
          latestSnapshotGeneration: 0,
        };
        this.sessions.set(sessionId, { session: record, snapshotGeneration: 0 });
        this.activeIndexToSession.set(index, sessionId);
        this.registryGeneration++;
      }

      const entry = this.sessions.get(sessionId);
      if (!entry) continue;

      if (entry.session.connectionState !== 'connected') {
        continue;
      }

      const nextGen = entry.snapshotGeneration + 1;
      const snapshot = createDeviceSnapshot(sessionId, data, timestampMs, nextGen, index);
      entry.snapshotGeneration = nextGen;
      entry.session = {
        ...entry.session,
        browserIndex: index,
        browserId: data.id,
        capabilities: snapshot.capabilities,
        mapping: snapshot.mapping,
        latestSnapshot: snapshot,
        latestSnapshotGeneration: nextGen,
      };
    }

    for (const [index] of [...this.activeIndexToSession.entries()]) {
      if (!seenIndices.has(index)) {
        const padAtIndex = index < pads.length ? pads[index] : null;
        if (!padAtIndex || !padAtIndex.connected) {
          this.disconnectIndex(index, timestampMs);
        }
      }
    }

    this.snapshotEpoch++;
    this.registryGeneration++;

    return {
      connectedCount: this.activeIndexToSession.size,
      apiStatus: this.apiStatus,
      lastError: this.lastError,
    };
  }

  getView(): DeviceRegistryView {
    const connectedSessions: DeviceSessionRecord[] = [];
    for (const sessionId of this.activeIndexToSession.values()) {
      const entry = this.sessions.get(sessionId);
      if (entry && entry.session.connectionState === 'connected') {
        connectedSessions.push(Object.freeze({ ...entry.session }));
      }
    }
    connectedSessions.sort((a, b) => (a.browserIndex ?? 99) - (b.browserIndex ?? 99));

    return Object.freeze({
      apiStatus: this.apiStatus,
      lastQueryMs: this.lastQueryMs,
      lastError: this.lastError,
      connectedCount: this.activeIndexToSession.size,
      sessions: Object.freeze(connectedSessions),
      generation: this.registryGeneration,
    });
  }

  getSession(sessionId: DeviceSessionId): DeviceSessionRecord | null {
    const entry = this.sessions.get(sessionId);
    if (!entry) return null;
    return Object.freeze({ ...entry.session });
  }
}