import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatInputRouter, logicalFrameToInputState } from './combatInputRouter';
import { MODERN_PROFILE } from './profiles/presets';
import { padButtons, makeSnapshot } from './testFixtures';
import type { DeviceRegistryView, DeviceSessionRecord, InputRuntimeView } from './types';
import { buildKeyboardP1Input, applyKeyboardKeyDown, type KeyboardQueues } from './keyboardCombatInput';
import { createClassic4Profile, createSixProfile } from './profiles/presets';
import { DEFAULT_AXIS_DIRECTION_BINDINGS } from './testFixtures';
import { LogicalInputSession } from './logicalInput';

function sessionRecord(
  sessionId: string,
  snapshot: ReturnType<typeof makeSnapshot>,
  state: 'connected' | 'disconnected' = 'connected'
): DeviceSessionRecord {
  return {
    sessionId,
    browserId: `bid-${sessionId}`,
    kind: 'gamepad',
    connectionState: state,
    browserIndex: sessionId === 'sess-b' ? 1 : 0,
    capabilities: snapshot.capabilities,
    mapping: snapshot.mapping,
    connectedAtMs: 0,
    disconnectedAtMs: state === 'disconnected' ? 100 : null,
    latestSnapshot: state === 'connected' ? snapshot : null,
    latestSnapshotGeneration: snapshot.snapshotGeneration,
  };
}

function ingestSnap(
  router: CombatInputRouter,
  sessionId: string,
  snapshot: ReturnType<typeof padButtons>,
  timestampMs: number
): void {
  router.ingestRuntimePublication({ kind: 'snapshot', sessionId, snapshot, timestampMs });
}

function runtimeView(sessions: DeviceSessionRecord[], generation = 1): InputRuntimeView {
  const registry: DeviceRegistryView = {
    apiStatus: 'available',
    lastQueryMs: 0,
    lastError: null,
    connectedCount: sessions.filter((s) => s.connectionState === 'connected').length,
    sessions,
    generation,
  };
  return {
    running: true,
    pollingMode: 'active',
    registry,
    snapshotEpoch: 1,
  };
}

test('A01: sem gamepad, P1 mantém teclado', () => {
  const router = new CombatInputRouter({ mode: 'versus' });
  assert.equal(router.getSlotAssignment(1).source, 'keyboard');
  const held = new Set(['KeyD']);
  const queues: KeyboardQueues = { p1: {}, p2: {} };
  const input = router.buildPlayerInput(1, held, queues, null);
  assert.equal(input.right, true);
});

test('A03: Arcade mantém P2 IA (sem input de teclado P2)', () => {
  const router = new CombatInputRouter({ mode: 'arcade' });
  assert.equal(router.buildPlayerInput(2, new Set(), { p1: {}, p2: {} }, null).punchPressed, false);
  assert.equal(router.queueGamepadAssignment(2, 'x', runtimeView([]).registry), false);
});

test('B01-B04: atribuição e conflito de sessão', () => {
  const snapA = padButtons(16, [], undefined, 'sess-a', 1);
  const snapB = padButtons(16, [], undefined, 'sess-b', 1);
  const view = runtimeView([sessionRecord('sess-a', snapA), sessionRecord('sess-b', snapB)]);
  const router = new CombatInputRouter({ mode: 'versus' });
  router.onMatchBegin();
  assert.ok(router.queueGamepadAssignment(1, 'sess-a', view.registry));
  assert.ok(router.confirmPendingAssignment(view.registry));
  assert.equal(router.usesGamepad(1), true);
  assert.ok(router.queueGamepadAssignment(2, 'sess-b', view.registry));
  assert.ok(router.confirmPendingAssignment(view.registry));
  assert.equal(router.queueGamepadAssignment(2, 'sess-a', view.registry), false);
});

test('C01-C03: gamepad modern mapeia ao InputState', () => {
  const snap = padButtons(16, [], undefined, 'sess-g', 1);
  const router = new CombatInputRouter({ mode: 'versus' });
  router.onMatchBegin();
  const regG = runtimeView([sessionRecord('sess-g', snap)]).registry;
  router.queueGamepadAssignment(1, 'sess-g', regG);
  router.confirmPendingAssignment(regG);
  router.onMatchBegin();
  ingestSnap(router, 'sess-g', padButtons(16, [], undefined, 'sess-g', 2), 8);
  ingestSnap(router, 'sess-g', padButtons(16, [2], undefined, 'sess-g', 3), 16);
  const input = router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
  assert.equal(input.punchPressed, true);
});

test('C07-C08: snapshot repetido sem duplicar borda, sustentando block', () => {
  const sessionId = 'sess-bl';
  const snap = padButtons(16, [3], undefined, sessionId, 1);
  const router = new CombatInputRouter({ mode: 'versus' });
  router.setProfileOverride(sessionId, MODERN_PROFILE);
  const reg = runtimeView([sessionRecord(sessionId, snap)]).registry;
  router.queueGamepadAssignment(1, sessionId, reg);
  router.confirmPendingAssignment(reg);
  router.onMatchBegin();
  ingestSnap(router, sessionId, padButtons(16, [], undefined, sessionId, 1), 0);
  ingestSnap(router, sessionId, padButtons(16, [3], undefined, sessionId, 2), 5);
  router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
  const held = padButtons(16, [3], undefined, sessionId, 2);
  ingestSnap(router, sessionId, held, 10);
  const input = router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
  assert.equal(input.block, true);
  assert.equal(input.punchPressed, false);
});

test('C11-C12: perfil inválido / sessão alheia não geram comandos', () => {
  const snap = makeSnapshot({ sessionId: 'sess-x', mapping: 'unknown', generation: 1 });
  const router = new CombatInputRouter({ mode: 'versus' });
  assert.equal(router.queueGamepadAssignment(1, 'sess-x', runtimeView([sessionRecord('sess-x', snap)]).registry), false);
  const logical = new LogicalInputSession('other');
  logical.setProfile(MODERN_PROFILE);
  const good = logical.process(padButtons(16, [0], undefined, 'other', 1), 0);
  const wrong = logical.process(padButtons(16, [0], undefined, 'wrong', 2), 0);
  assert.equal(wrong.sessionMatched, false);
  assert.equal(good.frame.punchPressed, false);
});

test('C09: Classic4 especial via roteador', () => {
  const profile = createClassic4Profile('c4', {
    a: 0,
    b: 1,
    c: 2,
    d: 3,
    ...DEFAULT_AXIS_DIRECTION_BINDINGS,
  });
  const sessionId = 'sess-c4';
  const router = new CombatInputRouter({ mode: 'versus' });
  router.setProfileOverride(sessionId, profile);
  const snap = padButtons(16, [0], undefined, sessionId, 1);
  const regC = runtimeView([sessionRecord(sessionId, snap)]).registry;
  router.queueGamepadAssignment(1, sessionId, regC);
  router.confirmPendingAssignment(regC);
  router.onMatchBegin();
  ingestSnap(router, sessionId, padButtons(16, [], undefined, sessionId, 1), 0);
  ingestSnap(router, sessionId, padButtons(16, [0], undefined, sessionId, 2), 0);
  ingestSnap(router, sessionId, padButtons(16, [0, 1], undefined, sessionId, 3), 30);
  const input = router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
  assert.equal(input.special1Pressed, true);
});

test('D01-D02: perda de gamepad ativo neutraliza e solicita pausa', () => {
  const snap = padButtons(16, [], undefined, 'sess-d', 1);
  const router = new CombatInputRouter({ mode: 'versus' });
  const regD = runtimeView([sessionRecord('sess-d', snap)]).registry;
  router.onMatchBegin();
  router.queueGamepadAssignment(1, 'sess-d', regD);
  router.confirmPendingAssignment(regD);
  router.ingestRuntimePublication({ kind: 'sessionDisconnected', sessionId: 'sess-d', timestampMs: 100 });
  assert.ok(router.consumePauseRequest());
  assert.equal(router.getRecoveryStatus()[0]?.slot, 1);
});

test('E01-E02: pausa limpa; retomada com release-to-rearm', () => {
  const snap = padButtons(16, [], undefined, 'sess-e', 1);
  const router = new CombatInputRouter({ mode: 'versus' });
  const regE = runtimeView([sessionRecord('sess-e', snap)]).registry;
  router.queueGamepadAssignment(1, 'sess-e', regE);
  router.confirmPendingAssignment(regE);
  router.onMatchBegin();
  ingestSnap(router, 'sess-e', padButtons(16, [0], undefined, 'sess-e', 2), 0);
  router.onPause();
  router.requestResume();
  ingestSnap(router, 'sess-e', padButtons(16, [0], undefined, 'sess-e', 3), 10);
  const input = router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
  assert.equal(input.punchPressed, false);
});

test('E07: touch desabilitado com P1 em gamepad', () => {
  const snap = padButtons(16, [], undefined, 'sess-t', 1);
  const router = new CombatInputRouter({ mode: 'versus' });
  const regT = runtimeView([sessionRecord('sess-t', snap)]).registry;
  router.queueGamepadAssignment(1, 'sess-t', regT);
  router.confirmPendingAssignment(regT);
  assert.equal(router.p1TouchCombatEnabled(), false);
  const touch = { left: true, right: false, up: false, down: false, block: false, special3: false };
  const kb = buildKeyboardP1Input('versus', new Set(), {}, touch, false);
  assert.equal(kb.left, false);
});

test('logicalFrameToInputState copia todos os campos', () => {
  const frame = {
    left: true,
    right: false,
    up: false,
    down: false,
    block: true,
    punchPressed: true,
    kickPressed: false,
    grabPressed: false,
    special1Pressed: false,
    special2Pressed: false,
    special3Pressed: false,
    special3Held: true,
    special4Pressed: false,
    pausePressed: true,
  };
  const input = logicalFrameToInputState(frame);
  assert.equal(input.block, true);
  assert.equal(input.punchPressed, true);
  assert.equal(input.special3Held, true);
});

test('B07: teclado P2 não interfere quando P1 usa gamepad', () => {
  const queues: KeyboardQueues = { p1: {}, p2: {} };
  applyKeyboardKeyDown('Digit1', 'versus', queues, 2);
  assert.equal(queues.p2.punchPressed, true);
  const snap = padButtons(16, [], undefined, 'sess-p1', 1);
  const router = new CombatInputRouter({ mode: 'versus' });
  const regP = runtimeView([sessionRecord('sess-p1', snap)]).registry;
  router.queueGamepadAssignment(1, 'sess-p1', regP);
  router.confirmPendingAssignment(regP);
  const p1 = router.buildPlayerInput(1, new Set(), queues, null);
  assert.equal(p1.punchPressed, false);
});

test('C10: Six profile special via override', () => {
  const profile = createSixProfile('six', {
    b1: 0,
    b2: 1,
    b3: 2,
    b4: 3,
    b5: 4,
    b6: 5,
    ...DEFAULT_AXIS_DIRECTION_BINDINGS,
  });
  const sessionId = 'sess-six';
  const router = new CombatInputRouter({ mode: 'versus' });
  router.setProfileOverride(sessionId, profile);
  const snap = padButtons(16, [], undefined, sessionId, 1);
  const regS = runtimeView([sessionRecord(sessionId, snap)]).registry;
  router.queueGamepadAssignment(1, sessionId, regS);
  router.confirmPendingAssignment(regS);
  router.onMatchBegin();
  ingestSnap(router, sessionId, padButtons(16, [], undefined, sessionId, 1), 0);
  ingestSnap(router, sessionId, padButtons(16, [4], undefined, sessionId, 2), 0);
  ingestSnap(router, sessionId, padButtons(16, [4, 0], undefined, sessionId, 3), 30);
  const input = router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
  assert.equal(input.special3Held, true);
});