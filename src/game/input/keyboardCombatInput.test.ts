import test from 'node:test';
import assert from 'node:assert/strict';
import { buildKeyboardP1Input, buildKeyboardP2Input, applyKeyboardKeyDown } from './keyboardCombatInput';

test('A02: P2 teclado versus — setas e block', () => {
  const held = new Set(['ArrowRight', 'Digit3']);
  const input = buildKeyboardP2Input(held, {});
  assert.equal(input.right, true);
  assert.equal(input.block, true);
});

test('A05: build P1 sem gamepad API independe de runtime', () => {
  const input = buildKeyboardP1Input('arcade', new Set(['KeyD']), { special1Pressed: true }, null, true);
  assert.equal(input.right, true);
  assert.equal(input.special1Pressed, true);
});

test('applyKeyboardKeyDown pause', () => {
  const queues = { p1: {}, p2: {} };
  assert.equal(applyKeyboardKeyDown('Escape', 'versus', queues, 1), 'pause');
});