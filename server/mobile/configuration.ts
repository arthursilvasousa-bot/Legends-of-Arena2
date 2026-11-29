import { randomBytes } from 'node:crypto';

export const PROTOCOL_VERSION = 1 as const;
export const DEFAULT_PORT = 3001;
export const MAX_PAYLOAD_BYTES = 4096;
export const DEFAULT_PAIR_CODE_TTL_MS = 120_000;
export const DEFAULT_PAIR_MAX_ATTEMPTS = 5;
export const DEFAULT_PAIR_ATTEMPT_WINDOW_MS = 60_000;
export const DEFAULT_MAX_PENDING_PAIR_REQUESTS = 8;
export const DEFAULT_MAX_CONNECTIONS = 32;
export const DEFAULT_MSG_RATE_PER_SEC = 60;
export const DEFAULT_MSG_BURST = 120;
export const DEFAULT_HEARTBEAT_INTERVAL_MS = 3_000;
export const DEFAULT_CONNECTION_TIMEOUT_MS = 10_000;
export const DEFAULT_PENDING_PAIR_CONNECTION_TIMEOUT_MS = DEFAULT_PAIR_CODE_TTL_MS;
export const DEFAULT_MAX_MISSED_TRANSPORT_PINGS = 3;
export const DEFAULT_INPUT_TIMEOUT_MS = 500;
export const DEFAULT_INPUT_SYNC_INTERVAL_MS = 100;
export const DEFAULT_SESSION_RECOVERY_RESERVE_MS = 120_000;

export type Clock = () => number;

export interface MobileServerConfig {
  readonly enabled: boolean;
  readonly port: number;
  readonly bindAddress: string;
  readonly hostCredential: string;
  readonly clock: Clock;
  readonly pairCodeTtlMs: number;
  readonly pairMaxAttempts: number;
  readonly pairAttemptWindowMs: number;
  readonly maxPendingPairRequests: number;
  readonly maxConnections: number;
  readonly maxPayloadBytes: number;
  readonly msgRatePerSec: number;
  readonly msgBurst: number;
  readonly heartbeatIntervalMs: number;
  readonly connectionTimeoutMs: number;
  readonly inputTimeoutMs: number;
  readonly inputSyncIntervalMs: number;
  readonly staticRoot: string | null;
  readonly allowedOrigins: readonly string[];
  readonly anonymousConnectionTimeoutMs: number;
  readonly pendingPairConnectionTimeoutMs: number;
  readonly maxMissedTransportPings: number;
  readonly playLanIPv4: string | null;
  readonly gameDevPort: number;
  readonly sessionRecoveryReserveMs: number;
}

export function generateHostCredential(): string {
  return randomBytes(32).toString('base64url');
}

export function resolveConfigFromEnv(overrides: Partial<MobileServerConfig> = {}): MobileServerConfig {
  const enabled =
    overrides.enabled ??
    (process.env.MOBILE_HOST_ENABLED === '1' || process.env.MOBILE_HOST_ENABLED === 'true');
  const bindAddress =
    overrides.bindAddress ??
    (process.env.MOBILE_HOST_BIND_LAN === '1' || process.env.MOBILE_HOST_BIND_LAN === 'true'
      ? '0.0.0.0'
      : '127.0.0.1');
  const port = overrides.port ?? Number(process.env.MOBILE_HOST_PORT ?? DEFAULT_PORT);
  const hostCredential =
    overrides.hostCredential ??
    (process.env.MOBILE_HOST_CREDENTIAL?.length ? process.env.MOBILE_HOST_CREDENTIAL : generateHostCredential());
  const allowedOrigins =
    overrides.allowedOrigins ??
    (process.env.MOBILE_HOST_ALLOWED_ORIGINS
      ? process.env.MOBILE_HOST_ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)
      : []);
  const anonymousConnectionTimeoutMs =
    overrides.anonymousConnectionTimeoutMs ?? DEFAULT_CONNECTION_TIMEOUT_MS;
  const pendingPairConnectionTimeoutMs =
    overrides.pendingPairConnectionTimeoutMs ?? DEFAULT_PENDING_PAIR_CONNECTION_TIMEOUT_MS;
  const maxMissedTransportPings =
    overrides.maxMissedTransportPings ?? DEFAULT_MAX_MISSED_TRANSPORT_PINGS;
  const playLanIPv4 =
    overrides.playLanIPv4 ??
    (process.env.MOBILE_PLAY_LAN_IPV4?.length ? process.env.MOBILE_PLAY_LAN_IPV4 : null);
  const gameDevPort = overrides.gameDevPort ?? Number(process.env.MOBILE_GAME_DEV_PORT ?? 3000);

  return {
    enabled,
    port: Number.isFinite(port) ? port : DEFAULT_PORT,
    bindAddress,
    hostCredential,
    clock: overrides.clock ?? (() => Date.now()),
    pairCodeTtlMs: overrides.pairCodeTtlMs ?? DEFAULT_PAIR_CODE_TTL_MS,
    pairMaxAttempts: overrides.pairMaxAttempts ?? DEFAULT_PAIR_MAX_ATTEMPTS,
    pairAttemptWindowMs: overrides.pairAttemptWindowMs ?? DEFAULT_PAIR_ATTEMPT_WINDOW_MS,
    maxPendingPairRequests: overrides.maxPendingPairRequests ?? DEFAULT_MAX_PENDING_PAIR_REQUESTS,
    maxConnections: overrides.maxConnections ?? DEFAULT_MAX_CONNECTIONS,
    maxPayloadBytes: overrides.maxPayloadBytes ?? MAX_PAYLOAD_BYTES,
    msgRatePerSec: overrides.msgRatePerSec ?? DEFAULT_MSG_RATE_PER_SEC,
    msgBurst: overrides.msgBurst ?? DEFAULT_MSG_BURST,
    heartbeatIntervalMs: overrides.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS,
    connectionTimeoutMs: overrides.connectionTimeoutMs ?? DEFAULT_CONNECTION_TIMEOUT_MS,
    inputTimeoutMs: overrides.inputTimeoutMs ?? DEFAULT_INPUT_TIMEOUT_MS,
    inputSyncIntervalMs: overrides.inputSyncIntervalMs ?? DEFAULT_INPUT_SYNC_INTERVAL_MS,
    staticRoot: overrides.staticRoot ?? null,
    allowedOrigins,
    anonymousConnectionTimeoutMs,
    pendingPairConnectionTimeoutMs,
    maxMissedTransportPings,
    playLanIPv4,
    gameDevPort,
    sessionRecoveryReserveMs: overrides.sessionRecoveryReserveMs ?? DEFAULT_SESSION_RECOVERY_RESERVE_MS,
  };
}