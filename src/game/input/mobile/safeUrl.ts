/** Reject non-http(s)/ws(s) schemes to avoid Firefox file:/// security errors on links or sockets. */
export function parseHttpUrl(raw: string): URL | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u;
  } catch {
    return null;
  }
}

export function parseWebSocketUrl(raw: string): URL | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'ws:' && u.protocol !== 'wss:') return null;
    return u;
  } catch {
    return null;
  }
}

export function isForbiddenNavigationScheme(raw: string): boolean {
  return /^file:/i.test(raw.trim());
}