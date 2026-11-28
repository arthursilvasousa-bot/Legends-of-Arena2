import test from 'node:test';
import assert from 'node:assert/strict';
import { DeviceRegistry } from './deviceRegistry';
import { normalizeRawGamepad } from './gamepadSource';

let seq = 0;
const ids = () => `session-${++seq}`;

function pad(
  index: number,
  id: string,
  mapping = 'standard'
): ReturnType<typeof normalizeRawGamepad> {
  return normalizeRawGamepad({
    id,
    index,
    mapping,
    connected: true,
    buttons: [{ pressed: false, value: 0 }],
    axes: [0.1, -0.2],
  });
}

test('registry: controle na inicialização', () => {
  seq = 0;
  const reg = new DeviceRegistry(ids, () => 1000);
  const result = reg.reconcile({ ok: true, pads: [pad(0, 'a')] }, 1000);
  assert.equal(result.connectedCount, 1);
  const view = reg.getView();
  assert.equal(view.sessions.length, 1);
  assert.equal(view.sessions[0].browserId, 'a');
});

test('registry: dois ids iguais, sessões distintas', () => {
  seq = 0;
  const reg = new DeviceRegistry(ids, () => 0);
  reg.reconcile({ ok: true, pads: [pad(0, 'same'), pad(1, 'same')] }, 1);
  const view = reg.getView();
  assert.equal(view.connectedCount, 2);
  assert.notEqual(view.sessions[0].sessionId, view.sessions[1].sessionId);
});

test('registry: identidade estável durante conexão', () => {
  seq = 0;
  const reg = new DeviceRegistry(ids, () => 0);
  reg.reconcile({ ok: true, pads: [pad(0, 'a')] }, 1);
  const id1 = reg.getView().sessions[0].sessionId;
  reg.reconcile({ ok: true, pads: [pad(0, 'a')] }, 2);
  const id2 = reg.getView().sessions[0].sessionId;
  assert.equal(id1, id2);
});

test('registry: desconexão invalida sessão ativa', () => {
  seq = 0;
  const reg = new DeviceRegistry(ids, () => 0);
  reg.reconcile({ ok: true, pads: [pad(0, 'a')] }, 1);
  const sid = reg.getView().sessions[0].sessionId;
  reg.reconcile({ ok: true, pads: [null] }, 2);
  assert.equal(reg.getView().connectedCount, 0);
  const ended = reg.getSession(sid);
  assert.ok(ended);
  assert.equal(ended.connectionState, 'disconnected');
  assert.equal(ended.latestSnapshot, null);
});

test('registry: reconexão com índice reutilizado nova sessão', () => {
  seq = 0;
  const reg = new DeviceRegistry(ids, () => 0);
  reg.reconcile({ ok: true, pads: [pad(0, 'a')] }, 1);
  const first = reg.getView().sessions[0].sessionId;
  reg.reconcile({ ok: true, pads: [null] }, 2);
  reg.reconcile({ ok: true, pads: [pad(0, 'a')] }, 3);
  const second = reg.getView().sessions[0].sessionId;
  assert.notEqual(first, second);
});

test('registry: evento + polling não duplicam', () => {
  seq = 0;
  const reg = new DeviceRegistry(ids, () => 0);
  reg.reconcile({ ok: true, pads: [pad(0, 'a')] }, 1);
  reg.reconcile({ ok: true, pads: [pad(0, 'a')] }, 2);
  assert.equal(reg.getView().connectedCount, 1);
});

test('registry: snapshot imutável', () => {
  seq = 0;
  const reg = new DeviceRegistry(ids, () => 0);
  const p = pad(0, 'a');
  reg.reconcile({ ok: true, pads: [p] }, 1);
  const snap = reg.getView().sessions[0].latestSnapshot;
  assert.ok(snap);
  const axesBefore = [...snap.axes];
  const mutated = normalizeRawGamepad({
    ...p,
    axes: [0.99, p.axes[1] ?? 0],
  });
  reg.reconcile({ ok: true, pads: [mutated] }, 2);
  assert.deepEqual(snap.axes, axesBefore);
});

test('registry: exceção API não desconecta todos', () => {
  seq = 0;
  const reg = new DeviceRegistry(ids, () => 0);
  reg.reconcile({ ok: true, pads: [pad(0, 'a')] }, 1);
  reg.reconcile({ ok: false, reason: 'error', error: 'fail', pads: [] }, 2);
  assert.equal(reg.getView().connectedCount, 1);
  assert.equal(reg.getView().apiStatus, 'error');
  assert.equal(reg.getView().sessions[0].latestSnapshot, null);
});

test('registry: snapshots encerrados não reutilizados', () => {
  seq = 0;
  const reg = new DeviceRegistry(ids, () => 0);
  reg.reconcile({ ok: true, pads: [pad(0, 'a')] }, 1);
  const oldSessionId = reg.getView().sessions[0].sessionId;
  const oldSnap = reg.getView().sessions[0].latestSnapshot;
  reg.disconnectIndex(0, 2);
  assert.equal(reg.getView().connectedCount, 0);
  reg.reconcile({ ok: true, pads: [pad(0, 'a')] }, 3);
  const newSession = reg.getView().sessions[0];
  assert.notEqual(newSession.sessionId, oldSessionId);
  assert.equal(reg.getSession(oldSessionId)?.latestSnapshot, null);
  assert.ok(newSession.latestSnapshot);
  assert.notEqual(oldSnap?.sessionId, newSession.latestSnapshot?.sessionId);
});