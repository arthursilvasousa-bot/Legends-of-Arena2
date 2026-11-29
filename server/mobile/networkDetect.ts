import os from 'node:os';

const SKIP_IFACE = /^(lo|docker\d*|veth|br-|virbr|vmnet|tun|tap|wg|tailscale|zt)/i;

/** RFC1918 / link-local eligible for LAN game + mobile pages. */
export function isEligibleLanIPv4(address: string): boolean {
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(address)) return false;
  const [a, b] = address.split('.').map(Number);
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

export function listEligibleIPv4(interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces()): string[] {
  const out: string[] = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    if (!entries || SKIP_IFACE.test(name)) continue;
    for (const entry of entries) {
      const fam = String(entry.family);
      if (fam !== 'IPv4' && fam !== '4') continue;
      if (entry.internal) continue;
      if (!isEligibleLanIPv4(entry.address)) continue;
      if (!out.includes(entry.address)) out.push(entry.address);
    }
  }
  return out.sort();
}

export function pickPrimaryLanIPv4(candidates = listEligibleIPv4()): string | null {
  return candidates[0] ?? null;
}