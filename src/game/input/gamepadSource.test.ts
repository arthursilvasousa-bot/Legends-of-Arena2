import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBrowserGamepadSource,
  createMockGamepadSource,
  normalizeRawGamepad,
} from './gamepadSource';

test('gamepad source: API indisponível no ambiente Node', () => {
  const src = createBrowserGamepadSource(() => undefined);
  const q = src.query();
  assert.equal(src.apiPresent, false);
  assert.equal(q.ok, false);
  assert.equal(q.ok, false);
  if (!q.ok) {
    assert.equal(q.reason, 'unavailable');
    assert.equal(q.error, 'getGamepads_unavailable');
  }
});

test('gamepad source: pressed não é derivado de value > 0.55', () => {
  const pad = normalizeRawGamepad({
    id: 'x',
    index: 0,
    mapping: '',
    connected: true,
    buttons: [{ pressed: false, value: 0.9 }],
    axes: [],
  });
  assert.equal(pad.buttons[0].pressed, false);
  assert.equal(pad.buttons[0].value, 0.9);
});

test('gamepad source: array vazio', () => {
  const src = createMockGamepadSource(() => []);
  const q = src.query();
  assert.equal(q.ok, true);
  assert.ok(q.pads.length >= 16);
  assert.ok(q.pads.every((p) => p === null));
});

test('gamepad source: arrays esparsos e posições nulas', () => {
  const pad = normalizeRawGamepad({
    id: 'x',
    index: 1,
    mapping: '',
    connected: true,
    buttons: [],
    axes: [Number.NaN, 2, -4],
  });
  const src = createMockGamepadSource(() => [null, pad, null]);
  const q = src.query();
  assert.equal(q.ok, true);
  assert.equal(q.pads[1]?.id, 'x');
  assert.deepEqual(q.pads[1]?.axes, [0, 1, -1]);
});

test('gamepad source: exceção não propaga', () => {
  const src = createMockGamepadSource(() => {
    throw new Error('boom');
  });
  const q = src.query();
  assert.equal(q.ok, false);
  assert.equal(q.error, 'boom');
});

test('gamepad source: sem mapping standard', () => {
  const pad = normalizeRawGamepad({
    id: 'generic',
    index: 0,
    mapping: 'vendor',
    connected: true,
    buttons: [{ pressed: true, value: 1 }],
    axes: [],
  });
  assert.equal(pad.mapping, 'vendor');
});

test('gamepad source: formatGamepadDisplayName formata Xbox, PS5 e HID genérico', async () => {
  const { formatGamepadDisplayName } = await import('./gamepadSource');
  assert.equal(
    formatGamepadDisplayName('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', 0),
    'PS5 DualSense'
  );
  assert.equal(
    formatGamepadDisplayName('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', 0),
    'Controle Xbox'
  );
  assert.equal(formatGamepadDisplayName('', 1), 'Controle 2');
});