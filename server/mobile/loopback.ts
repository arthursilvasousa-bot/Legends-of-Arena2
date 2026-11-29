export function normalizeRemoteAddress(raw: string | undefined | null): string {
  if (!raw) return '';
  if (raw.startsWith('::ffff:')) return raw.slice(7);
  return raw;
}

export function isLoopbackRemoteAddress(raw: string | undefined | null): boolean {
  const n = normalizeRemoteAddress(raw);
  return n === '127.0.0.1' || n === '::1';
}

export function isLoopbackHttpHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const host = hostHeader.split(':')[0]?.toLowerCase() ?? '';
  return host === '127.0.0.1' || host === 'localhost';
}

/** Extract client IPv4/loopback from stored remote key (`ip` or `ip:port`). */
export function extractClientIp(remoteKey: string | undefined | null): string {
  if (!remoteKey) return '';
  const n = normalizeRemoteAddress(remoteKey);
  if (n.includes('.') && n.includes(':')) return n.slice(0, n.lastIndexOf(':'));
  return n;
}