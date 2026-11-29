import test from 'node:test';
import assert from 'node:assert/strict';
import { createDirectionRepeatState, tickDirectionRepeat } from './directionRepeat';
import { NAV_REPEAT_INITIAL_DELAY_MS, NAV_REPEAT_INTERVAL_MS } from './types';

test('directionRepeat fires immediately on first hold', () => {
  const st = createDirectionRepeatState();
  assert.equal(tickDirectionRepeat(st, 'down', 1000), true);
  assert.equal(tickDirectionRepeat(st, 'down', 1100), false);
});

test('directionRepeat honors delay and interval', () => {
  const st = createDirectionRepeatState();
  const t0 = 5000;
  assert.equal(tickDirectionRepeat(st, 'up', t0), true);
  assert.equal(tickDirectionRepeat(st, 'up', t0 + NAV_REPEAT_INITIAL_DELAY_MS - 1), false);
  assert.equal(tickDirectionRepeat(st, 'up', t0 + NAV_REPEAT_INITIAL_DELAY_MS), true);
  assert.equal(tickDirectionRepeat(st, 'up', t0 + NAV_REPEAT_INITIAL_DELAY_MS + NAV_REPEAT_INTERVAL_MS), true);
});

test('directionRepeat resets when direction released', () => {
  const st = createDirectionRepeatState();
  assert.equal(tickDirectionRepeat(st, 'left', 0), true);
  assert.equal(tickDirectionRepeat(st, null, 50), false);
  assert.equal(tickDirectionRepeat(st, 'left', 100), true);
});