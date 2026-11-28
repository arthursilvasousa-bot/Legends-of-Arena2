import test from 'node:test';
import assert from 'node:assert/strict';
import { DeviceRegistry } from './deviceRegistry';
import { normalizeRawGamepad } from './gamepadSource';

let seq = 0;
const ids = () => `session-${++seq}`;

function pad(index: number, id: string, pressed = false) {
  return normalizeRawGamepad({
    id,
    index,
    mapping: 'standard',
    connected: true,
    buttons: [{ pressed, value: pressed ? 1 : 0 }],
    axes: [0, 0],
  });
}

test('BUG-INPUT-001: falha API invalida snapshots mas preserva sessões', () => {
  seq = 0;
  const reg = new DeviceRegistry(ids, () => 0);
  const epoch0 = reg.getSnapshotEpoch();
  reg.reconcile({ ok: true, pads: [pad(0, 'a', true)] }, 1);
  assert.equal(reg.getView().sessions[0].latestSnapshot?.buttons[0].pressed, true);
  reg.reconcile({ ok: false, reason: 'error', error: 'transient', pads: [] }, 2);
  assert.equal(reg.getView().connectedCount, 1);
  assert.equal(reg.getView().sessions[0].latestSnapshot, null);
  assert.ok(reg.getSnapshotEpoch() > epoch0);
  reg.reconcile({ ok: true, pads: [pad(0, 'a', false)] }, 3);
  assert.equal(reg.getView().sessions[0].latestSnapshot?.buttons[0].pressed, false);
});

test('BUG-INPUT-002: botões congelados profundamente', () => {
  seq = 0;
  const reg = new DeviceRegistry(ids, () => 0);
  reg.reconcile({ ok: true, pads: [pad(0, 'a', true)] }, 1);
  const snap = reg.getView().sessions[0].latestSnapshot!;
  const snapMut = snap as unknown as {
    buttons: unknown[];
    axes: number[];
    capabilities: { buttonCount: number };
  };
  assert.throws(() => {
    snapMut.buttons.push({});
  });
  assert.throws(() => {
    (snap.buttons[0] as unknown as { pressed: boolean }).pressed = false;
  });
  assert.throws(() => {
    snapMut.axes[0] = 9;
  });
  assert.throws(() => {
    snapMut.capabilities.buttonCount = 0;
  });
});

test('BUG-INPUT-003: unavailable vs error por reason', () => {
  seq = 0;
  const reg = new DeviceRegistry(ids, () => 0);
  reg.reconcile({ ok: false, reason: 'unavailable', error: 'no_api', pads: [] }, 1);
  assert.equal(reg.getView().apiStatus, 'unavailable');
  reg.reconcile({ ok: true, pads: [] }, 2);
  assert.equal(reg.getView().apiStatus, 'available');
  reg.reconcile({ ok: false, reason: 'error', error: 'threw', pads: [] }, 3);
  assert.equal(reg.getView().apiStatus, 'error');
});

test('BUG-INPUT-004: troca A→B no mesmo índice nova sessão', () => {
  seq = 0;
  const reg = new DeviceRegistry(ids, () => 0);
  reg.reconcile({ ok: true, pads: [pad(0, 'device-A')] }, 1);
  const firstId = reg.getView().sessions[0].sessionId;
  reg.reconcile({ ok: true, pads: [pad(0, 'device-B')] }, 2);
  const view = reg.getView();
  assert.equal(view.connectedCount, 1);
  assert.notEqual(view.sessions[0].sessionId, firstId);
  assert.equal(view.sessions[0].browserId, 'device-B');
  assert.equal(reg.getSession(firstId)?.connectionState, 'disconnected');
});