import { isLoopbackRemoteAddress } from './loopback.ts';

/** Vite dev proxy `/__loa/mobile` → mobile `__admin` must not be reachable from LAN clients. */
export function allowViteMobileAdminProxy(clientRemoteAddress: string | undefined | null): boolean {
  return isLoopbackRemoteAddress(clientRemoteAddress);
}