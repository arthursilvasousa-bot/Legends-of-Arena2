import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createNormalizerState,
  normalizePhysicalFrame,
  resolveTriggerPressed,
} from './normalization';
import { DEFAULT_NORMALIZATION } from './profiles/types';
import { makeSnapshot } from './testFixtures';

test('A01: snapshot neutro', () => {
  const state = createNormalizerState();
  const snap = makeSnapshot({ axes: [0, 0] });
  const frame = normalizePhysicalFrame(snap, state, DEFAULT_NORMALIZATION);
  assert.equal(frame.directions.left, false);
  assert.equal(frame.directions.right, false);
  assert.equal(frame.directions.up, false);
  assert.equal(frame.directions.down, false);
});

test('A02: eixo horizontal positivo e negativo', () => {
  const state = createNormalizerState();
  let snap = makeSnapshot({ axes: [0.9, 0], generation: 1 });
  let frame = normalizePhysicalFrame(snap, state, DEFAULT_NORMALIZATION);
  assert.equal(frame.directions.right, true);
  snap = makeSnapshot({ axes: [-0.9, 0], generation: 2 });
  frame = normalizePhysicalFrame(snap, state, DEFAULT_NORMALIZATION);
  assert.equal(frame.directions.left, true);
});

test('A03: eixo vertical positivo e negativo', () => {
  const state = createNormalizerState();
  let snap = makeSnapshot({ axes: [0, 0.9], generation: 1 });
  let frame = normalizePhysicalFrame(snap, state, DEFAULT_NORMALIZATION);
  assert.equal(frame.directions.down, true);
  snap = makeSnapshot({ axes: [0, -0.9], generation: 2 });
  frame = normalizePhysicalFrame(snap, state, DEFAULT_NORMALIZATION);
  assert.equal(frame.directions.up, true);
});

test('A04: valor abaixo da deadzone', () => {
  const state = createNormalizerState();
  const snap = makeSnapshot({ axes: [0.1, -0.15], generation: 1 });
  const frame = normalizePhysicalFrame(snap, state, DEFAULT_NORMALIZATION);
  assert.equal(frame.directions.left, false);
  assert.equal(frame.directions.right, false);
  assert.equal(frame.directions.up, false);
  assert.equal(frame.directions.down, false);
});

test('A05: valor no limite da deadzone', () => {
  const state = createNormalizerState();
  const snap = makeSnapshot({ axes: [0.2, -0.2], generation: 1 });
  const frame = normalizePhysicalFrame(snap, state, DEFAULT_NORMALIZATION);
  assert.equal(frame.directions.right, true);
  assert.equal(frame.directions.up, true);
});

test('A06: valor acima da deadzone', () => {
  const state = createNormalizerState();
  const snap = makeSnapshot({ axes: [0.21, 0], generation: 1 });
  const frame = normalizePhysicalFrame(snap, state, DEFAULT_NORMALIZATION);
  assert.equal(frame.directions.right, true);
});

test('A07: eixos inexistentes', () => {
  const state = createNormalizerState();
  const snap = makeSnapshot({ axes: [], generation: 1 });
  const frame = normalizePhysicalFrame(snap, state, DEFAULT_NORMALIZATION);
  assert.equal(frame.directions.left, false);
  assert.equal(frame.directions.right, false);
});

test('A08: valores inválidos', () => {
  const state = createNormalizerState();
  const snap = makeSnapshot({ axes: [Number.NaN, Number.POSITIVE_INFINITY], generation: 1 });
  const frame = normalizePhysicalFrame(snap, state, DEFAULT_NORMALIZATION);
  assert.equal(frame.directions.left, false);
  assert.equal(frame.directions.down, false);
});

test('A09: D-pad e analógico na mesma direção', () => {
  const state = createNormalizerState();
  const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  buttons[14] = { pressed: true, value: 1 };
  const snap = makeSnapshot({ axes: [-0.8, 0], buttons, generation: 1 });
  const frame = normalizePhysicalFrame(snap, state, DEFAULT_NORMALIZATION);
  assert.equal(frame.directions.left, true);
  assert.equal(frame.directions.right, false);
});

test('A10: direções opostas simultâneas neutram eixo', () => {
  const state = createNormalizerState();
  const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  buttons[14] = { pressed: true, value: 1 };
  buttons[15] = { pressed: true, value: 1 };
  const snap = makeSnapshot({ axes: [0, 0], buttons, generation: 1 });
  const frame = normalizePhysicalFrame(snap, state, DEFAULT_NORMALIZATION);
  assert.equal(frame.directions.left, false);
  assert.equal(frame.directions.right, false);
});

test('A11: ativação do gatilho em 55%', () => {
  const latch = new Map<number, boolean>();
  const pressed = resolveTriggerPressed(6, 0.55, false, latch, 0.55, 0.4, true);
  assert.equal(pressed, true);
});

test('A12: manutenção do gatilho entre os limiares', () => {
  const latch = new Map<number, boolean>([[6, true]]);
  const pressed = resolveTriggerPressed(6, 0.45, false, latch, 0.55, 0.4, true);
  assert.equal(pressed, true);
});

test('BUG-01D-001: button 12 produz up', () => {
  const state = createNormalizerState();
  const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  buttons[12] = { pressed: true, value: 1 };
  const snap = makeSnapshot({ axes: [0, 0], buttons, generation: 1 });
  const frame = normalizePhysicalFrame(snap, state, DEFAULT_NORMALIZATION);
  assert.equal(frame.directions.up, true);
  assert.equal(frame.directions.down, false);
});

test('BUG-01D-001: button 13 produz down', () => {
  const state = createNormalizerState();
  const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  buttons[13] = { pressed: true, value: 1 };
  const snap = makeSnapshot({ axes: [0, 0], buttons, generation: 2 });
  const frame = normalizePhysicalFrame(snap, state, DEFAULT_NORMALIZATION);
  assert.equal(frame.directions.down, true);
  assert.equal(frame.directions.up, false);
});

test('BUG-01D-001: analógico up e dpad up alinhados', () => {
  const state = createNormalizerState();
  const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  buttons[12] = { pressed: true, value: 1 };
  const snap = makeSnapshot({ axes: [0, -0.9], buttons, generation: 3 });
  const frame = normalizePhysicalFrame(snap, state, DEFAULT_NORMALIZATION);
  assert.equal(frame.directions.up, true);
  assert.equal(frame.directions.down, false);
});

test('BUG-01D-001: vertical oposto neutraliza', () => {
  const state = createNormalizerState();
  const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  buttons[12] = { pressed: true, value: 1 };
  buttons[13] = { pressed: true, value: 1 };
  const snap = makeSnapshot({ axes: [0, 0], buttons, generation: 4 });
  const frame = normalizePhysicalFrame(snap, state, DEFAULT_NORMALIZATION);
  assert.equal(frame.directions.up, false);
  assert.equal(frame.directions.down, false);
});

test('A13: liberação do gatilho em 40%', () => {
  const latch = new Map<number, boolean>([[6, true]]);
  const pressed = resolveTriggerPressed(6, 0.4, false, latch, 0.55, 0.4, true);
  assert.equal(pressed, false);
});