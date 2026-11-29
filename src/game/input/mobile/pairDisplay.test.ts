import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { pairDisplayFromHostState, secondsRemaining } from './pairDisplay';

describe('pairDisplay', () => {
  it('keeps display valid after two seconds until server expiry', () => {
    const now = 1_000_000;
    const expires = now + 120_000;
    const d0 = pairDisplayFromHostState('ABCD1234', expires, now);
    assert.ok(d0);
    const d2 = pairDisplayFromHostState('ABCD1234', expires, now + 2_500);
    assert.ok(d2);
    assert.equal(d2!.pairCode, 'ABCD1234');
  });

  it('expires when past expiresAtMs', () => {
    const now = 5_000;
    assert.equal(pairDisplayFromHostState('X', 4_999, now), null);
  });

  it('secondsRemaining rounds up', () => {
    assert.equal(secondsRemaining(10_500, 10_000), 1);
    assert.equal(secondsRemaining(10_000, 10_000), 0);
  });
});