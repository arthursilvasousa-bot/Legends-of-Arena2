/**
 * Prevents duplicate bootstrap auto-connect when multiple MobileControlSettings instances
 * mount (settings modal + pause panel) or React StrictMode remounts.
 */
let autoConnectLease = false;

export function tryAcquireAutoConnect(): boolean {
  if (autoConnectLease) return false;
  autoConnectLease = true;
  return true;
}

export function releaseAutoConnectLease(): void {
  autoConnectLease = false;
}

export function resetAutoConnectGuardForTests(): void {
  autoConnectLease = false;
}