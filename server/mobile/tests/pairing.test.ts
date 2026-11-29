import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PairingManager } from '../pairing';

describe('PairingManager', () => {
  it('expires authorized codes', () => {
    let t = 0;
    const pm = new PairingManager({
      clock: () => t,
      pairCodeTtlMs: 100,
      maxAttempts: 5,
      attemptWindowMs: 60_000,
      maxPending: 4,
    });
    const { code } = pm.issueAuthorizedCode(1, 'host-x');
    t = 200;
    const r = pm.consumeAuthorizedPair(code, 'host-x', 'x', 'conn');
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.reason, 'EXPIRED');
  });

  it('limits attempts per connection', () => {
    const pm = new PairingManager({
      clock: () => 0,
      pairCodeTtlMs: 60_000,
      maxAttempts: 2,
      attemptWindowMs: 60_000,
      maxPending: 4,
    });
    assert.equal(pm.recordAttempt('c', null), true);
    assert.equal(pm.recordAttempt('c', null), true);
    assert.equal(pm.recordAttempt('c', null), false);
    assert.equal(pm.recordAttempt('c2', '10.0.0.1:1'), true);
    assert.equal(pm.recordAttempt('c3', '10.0.0.1:1'), true);
    assert.equal(pm.recordAttempt('c4', '10.0.0.1:1'), false);
  });
});