import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeHeldOpposite } from '../validation';

describe('validation', () => {
  it('neutralizes opposite held directions', () => {
    const h = normalizeHeldOpposite({
      left: true,
      right: true,
      up: false,
      down: false,
      block: false,
      special3Held: false,
    });
    assert.equal(h.left, false);
    assert.equal(h.right, false);
    const v = normalizeHeldOpposite({
      left: false,
      right: false,
      up: true,
      down: true,
      block: false,
      special3Held: false,
    });
    assert.equal(v.up, false);
    assert.equal(v.down, false);
  });
});