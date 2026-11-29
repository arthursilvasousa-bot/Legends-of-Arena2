export const MOBILE_BOOTSTRAP_PATH = '/__loa/mobile/bootstrap';

export type MobileServiceAvailability = 'unknown' | 'available' | 'unavailable';

export interface MobileBootstrapPayload {
  ok: true;
  bootstrapToken: string;
  hostInstanceId: string;
  expiresAt: number;
  wsLoopbackUrl: string;
  wsLanUrl: string | null;
  mobilePageLoopbackUrl: string;
  mobilePageLanUrl: string | null;
  gameDevPort: number;
  mobilePort: number;
  lanIPv4: string | null;
}

let availability: MobileServiceAvailability = 'unknown';
let lastFetchMs = 0;
let cached: MobileBootstrapPayload | null = null;

export function getMobileServiceAvailability(): MobileServiceAvailability {
  return availability;
}

export function resetMobileBootstrapCacheForTests(): void {
  availability = 'unknown';
  lastFetchMs = 0;
  cached = null;
}

export async function fetchMobileBootstrap(options?: {
  force?: boolean;
  now?: number;
}): Promise<MobileBootstrapPayload | null> {
  const now = options?.now ?? Date.now();
  if (!options?.force && cached && cached.expiresAt > now + 5_000) {
    return cached;
  }
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    availability = 'unavailable';
    return null;
  }
  try {
    const res = await fetch(MOBILE_BOOTSTRAP_PATH, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      availability = 'unavailable';
      cached = null;
      return null;
    }
    const data = (await res.json()) as MobileBootstrapPayload & { ok?: boolean };
    if (!data.ok || !data.bootstrapToken) {
      availability = 'unavailable';
      return null;
    }
    availability = 'available';
    cached = data;
    lastFetchMs = now;
    return data;
  } catch {
    availability = 'unavailable';
    cached = null;
    return null;
  }
}

export function buildPairQrUrl(baseMobileUrl: string, pairCode: string | null): string | null {
  if (!pairCode) return null;
  try {
    const u = new URL(baseMobileUrl);
    u.hash = `pair=${encodeURIComponent(pairCode)}`;
    return u.toString();
  } catch {
    return null;
  }
}