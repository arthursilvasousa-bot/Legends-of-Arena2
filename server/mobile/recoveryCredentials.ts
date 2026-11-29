import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** Plain recovery token — deliver only over an established WSS/WS session to the controller. */
export function issueRecoveryCredential(): string {
  return randomBytes(32).toString('base64url');
}

export function digestRecoveryCredential(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

export function verifyRecoveryCredential(token: string, digest: Buffer | null | undefined): boolean {
  if (!digest || typeof token !== 'string' || token.length < 16) return false;
  const d = digestRecoveryCredential(token);
  if (d.length !== digest.length) return false;
  return timingSafeEqual(d, digest);
}