import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatInputRouter } from './combatInputRouter';
import { MODERN_PROFILE } from './profiles/presets';
import { padButtons } from './testFixtures';
import type { DeviceRegistryView, DeviceSessionRecord } from './types';
import type { InputRuntimePublication } from './runtime';

function rec(sessionId: string, snap: ReturnType<typeof padButtons>, state: 'connected' | 'disconnected' = 'connected'): DeviceSessionRecord {
  return {
    sessionId,
    browserId: sessionId,
    kind: 'gamepad',
    connectionState: state,
    browserIndex: sessionId === 'p2' ? 1 : 0,
    capabilities: snap.capabilities,
    mapping: snap.mapping,
    connectedAtMs: 0,
    disconnectedAtMs: state === 'disconnected' ? 1 : null,
    latestSnapshot: state === 'connected' ? snap : null,
    latestSnapshotGeneration: snap.snapshotGeneration,
  };
}

function registry(...sessions: DeviceSessionRecord[]): DeviceRegistryView {
  return {
    apiStatus: 'available',
    lastQueryMs: 0,
    lastError: null,
    connectedCount: sessions.filter((s) => s.connectionState === 'connected').length,
    sessions,
    generation: 1,
  };
}

test('FIX-01 R01: duas publicações antes de consumir preservam borda', () => {
  const router = new CombatInputRouter({ mode: 'versus' });
  const s1 = 'edge-s';
  const idle = padButtons(16, [], undefined, s1, 1);
  router.queueGamepadAssignment(1, s1, registry(rec(s1, idle)));
  router.confirmPendingAssignment(registry(rec(s1, idle)));
  router.onMatchBegin();
  router.ingestRuntimePublication({
    kind: 'snapshot',
    sessionId: s1,
    snapshot: padButtons(16, [], undefined, s1, 2),
    timestampMs: 5,
  });
  router.ingestRuntimePublication({
    kind: 'snapshot',
    sessionId: s1,
    snapshot: padButtons(16, [2], undefined, s1, 3),
    timestampMs: 10,
  });
  router.ingestRuntimePublication({
    kind: 'snapshot',
    sessionId: s1,
    snapshot: padButtons(16, [], undefined, s1, 4),
    timestampMs: 20,
  });
  const input = router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
  assert.equal(input.punchPressed, true);
});

test('FIX-01 R01: republicar mesmo generation não duplica borda', () => {
  const router = new CombatInputRouter({ mode: 'versus' });
  const s1 = 'dup-s';
  const snap = padButtons(16, [2], undefined, s1, 2);
  router.setProfileOverride(s1, MODERN_PROFILE);
  router.queueGamepadAssignment(1, s1, registry(rec(s1, padButtons(16, [], undefined, s1, 1))));
  router.confirmPendingAssignment(registry(rec(s1, snap)));
  router.onMatchBegin();
  router.ingestRuntimePublication({
    kind: 'snapshot',
    sessionId: s1,
    snapshot: padButtons(16, [], undefined, s1, 1),
    timestampMs: 1,
  });
  const pub: InputRuntimePublication = {
    kind: 'snapshot',
    sessionId: s1,
    snapshot: snap,
    timestampMs: 5,
  };
  router.ingestRuntimePublication(pub);
  router.ingestRuntimePublication(pub);
  const input = router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
  assert.equal(input.punchPressed, true);
  const again = router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
  assert.equal(again.punchPressed, false);
});

test('FIX-02: desconexão bloqueia retomada em todos os caminhos', () => {
  const router = new CombatInputRouter({ mode: 'versus' });
  const s1 = 'd-s';
  const snap = padButtons(16, [], undefined, s1, 1);
  router.queueGamepadAssignment(1, s1, registry(rec(s1, snap)));
  router.confirmPendingAssignment(registry(rec(s1, snap)));
  router.onMatchBegin();
  router.onPause();
  router.ingestRuntimePublication({ kind: 'sessionDisconnected', sessionId: s1, timestampMs: 99 });
  assert.equal(router.canResume(), false);
  assert.equal(router.requestResume(), false);
});

test('FIX-02: recuperação P1 por teclado libera retomada', () => {
  const router = new CombatInputRouter({ mode: 'versus' });
  const s1 = 'rk-s';
  const snap = padButtons(16, [], undefined, s1, 1);
  router.queueGamepadAssignment(1, s1, registry(rec(s1, snap)));
  router.confirmPendingAssignment(registry(rec(s1, snap)));
  router.onMatchBegin();
  router.onPause();
  router.ingestRuntimePublication({ kind: 'sessionDisconnected', sessionId: s1, timestampMs: 1 });
  assert.equal(router.canResume(), false);
  router.assignKeyboard(1);
  assert.equal(router.canResume(), true);
  assert.equal(router.requestResume(), true);
});

test('FIX-03: duas desconexões geram pendências independentes', () => {
  const router = new CombatInputRouter({ mode: 'versus' });
  const a = 'pa';
  const b = 'pb';
  const sa = padButtons(16, [], undefined, a, 1);
  const sb = padButtons(16, [], undefined, b, 1);
  const reg = registry(rec(a, sa), rec(b, sb, 'connected'));
  router.queueGamepadAssignment(1, a, reg);
  router.confirmPendingAssignment(reg);
  router.queueGamepadAssignment(2, b, reg);
  router.confirmPendingAssignment(reg);
  router.onMatchBegin();
  router.onPause();
  router.ingestRuntimePublication({ kind: 'sessionDisconnected', sessionId: a, timestampMs: 1 });
  router.ingestRuntimePublication({ kind: 'sessionDisconnected', sessionId: b, timestampMs: 2 });
  const pending = router.getRecoveryStatus();
  assert.equal(pending.length, 2);
  router.assignKeyboard(1);
  assert.equal(router.canResume(), false);
  router.assignKeyboard(2);
  assert.equal(router.canResume(), true);
});

test('FIX-03: desconexão não atribuída não bloqueia retomada', () => {
  const router = new CombatInputRouter({ mode: 'versus' });
  router.onMatchBegin();
  router.onPause();
  router.ingestRuntimePublication({ kind: 'sessionDisconnected', sessionId: 'stranger', timestampMs: 1 });
  assert.equal(router.canResume(), true);
});

test('FIX-03: confirmar atribuição falha se dispositivo sumiu', () => {
  const router = new CombatInputRouter({ mode: 'versus' });
  const s1 = 'lost';
  const snap = padButtons(16, [], undefined, s1, 1);
  router.queueGamepadAssignment(1, s1, registry(rec(s1, snap)));
  assert.equal(router.confirmPendingAssignment(registry()), false);
});

test('FIX-01 R01: api indisponível limpa acúmulo', () => {
  const router = new CombatInputRouter({ mode: 'versus' });
  const s1 = 'api-s';
  const snap = padButtons(16, [], undefined, s1, 1);
  const reg = registry(rec(s1, snap));
  router.queueGamepadAssignment(1, s1, reg);
  router.confirmPendingAssignment(reg);
  router.onMatchBegin();
  router.ingestRuntimePublication({
    kind: 'snapshot',
    sessionId: s1,
    snapshot: padButtons(16, [], undefined, s1, 2),
    timestampMs: 1,
  });
  router.ingestRuntimePublication({
    kind: 'snapshot',
    sessionId: s1,
    snapshot: padButtons(16, [2], undefined, s1, 3),
    timestampMs: 5,
  });
  router.ingestRuntimePublication({
    kind: 'apiStatus',
    apiStatus: 'unavailable',
    snapshotEpoch: 9,
    timestampMs: 6,
  });
  const input = router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
  assert.equal(input.punchPressed, false);
});