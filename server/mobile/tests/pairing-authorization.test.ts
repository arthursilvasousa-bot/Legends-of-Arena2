import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PairingManager } from '../pairing';

describe('pair authorization', () => {
  it('consumes authorization atomically and rejects reuse', () => {
    let t = 0;
    const pm = new PairingManager({
      clock: () => t,
      pairCodeTtlMs: 120_000,
      maxAttempts: 5,
      attemptWindowMs: 60_000,
      maxPending: 4,
    });
    const issued = pm.issueAuthorizedCode(1, 'host-a');
    const ok = pm.consumeAuthorizedPair(issued.code, 'host-a', 'phone', 'c1');
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.authorizedSlot, 1);
    const again = pm.consumeAuthorizedPair(issued.code, 'host-a', 'phone', 'c2');
    assert.equal(again.ok, false);
    if (!again.ok) assert.equal(again.reason, 'UNAVAILABLE');
  });

  it('expires authorization', () => {
    let t = 0;
    const pm = new PairingManager({
      clock: () => t,
      pairCodeTtlMs: 100,
      maxAttempts: 5,
      attemptWindowMs: 60_000,
      maxPending: 4,
    });
    const issued = pm.issueAuthorizedCode(2, 'host-a');
    t = 200;
    const r = pm.consumeAuthorizedPair(issued.code, 'host-a', 'x', 'c1');
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.reason, 'EXPIRED');
  });

  it('cancels active authorization', () => {
    const pm = new PairingManager({
      clock: () => Date.now(),
      pairCodeTtlMs: 120_000,
      maxAttempts: 5,
      attemptWindowMs: 60_000,
      maxPending: 4,
    });
    const issued = pm.issueAuthorizedCode(1, 'host-a');
    pm.cancelAuthorization();
    const r = pm.consumeAuthorizedPair(issued.code, 'host-a', 'x', 'c1');
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.reason, 'UNAVAILABLE');
  });
});