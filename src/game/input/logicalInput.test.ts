import test from 'node:test';
import assert from 'node:assert/strict';
import { LogicalInputSession, LogicalInputAdapter } from './logicalInput';
import { MODERN_PROFILE, createClassic4Profile, createSixProfile } from './profiles/presets';
import { DEFAULT_AXIS_DIRECTION_BINDINGS, makeSnapshot, padButtons } from './testFixtures';

const CLASSIC = createClassic4Profile('c', {
  a: 0,
  b: 1,
  c: 2,
  d: 3,
  start: 9,
  ...DEFAULT_AXIS_DIRECTION_BINDINGS,
});
const SIX = createSixProfile('s', {
  b1: 0,
  b2: 1,
  b3: 2,
  b4: 3,
  b5: 4,
  b6: 5,
  ...DEFAULT_AXIS_DIRECTION_BINDINGS,
});

function pressAfterRearm(
  session: LogicalInputSession,
  sessionId: string,
  indices: number[],
  gen: number,
  t: number
): void {
  session.process(padButtons(16, [], undefined, sessionId, gen), 0);
  session.process(padButtons(16, indices, undefined, sessionId, gen + 1), t);
}

test('D01: sessões independentes para dois controles', () => {
  const adapter = new LogicalInputAdapter();
  const a = adapter.getOrCreateSession('sess-a');
  const b = adapter.getOrCreateSession('sess-b');
  a.setProfile(CLASSIC);
  b.setProfile(SIX);
  const snapB = padButtons(10, [4], undefined, 'sess-b', 1);
  pressAfterRearm(a, 'sess-a', [0], 1, 0);
  const va = a.process(padButtons(16, [0], undefined, 'sess-a', 2), 100);
  const vb = b.process(snapB, 0);
  assert.equal(va.frame.punchPressed, true);
  assert.equal(vb.frame.special1Pressed, false);
});

test('D02: mesmo perfil utilizado por dois dispositivos', () => {
  const adapter = new LogicalInputAdapter();
  const a = adapter.getOrCreateSession('a');
  const b = adapter.getOrCreateSession('b');
  a.setProfile(MODERN_PROFILE);
  b.setProfile(MODERN_PROFILE);
  pressAfterRearm(a, 'a', [2], 1, 0);
  pressAfterRearm(b, 'b', [2], 1, 0);
  const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  buttons[2] = { pressed: true, value: 1 };
  const s1 = makeSnapshot({ buttons, generation: 2, sessionId: 'a' });
  const s2 = makeSnapshot({ buttons, generation: 2, sessionId: 'b' });
  assert.equal(a.process(s1, 0).frame.punchPressed, true);
  assert.equal(b.process(s2, 0).frame.punchPressed, true);
});

test('D03: reset com combinação pendente', () => {
  const session = new LogicalInputSession('x');
  session.setProfile(CLASSIC);
  pressAfterRearm(session, 'x', [0], 1, 0);
  session.reset('disconnect');
  assert.equal(session.peek().punchPressed, false);
});

test('D04: reset com botão sustentado', () => {
  const session = new LogicalInputSession('x');
  session.setProfile(CLASSIC);
  session.process(padButtons(10, [3]), 0);
  session.reset();
  assert.equal(session.peek().block, false);
});

test('D05: troca de perfil sem reaproveitamento de comandos pendentes', () => {
  const session = new LogicalInputSession('x');
  session.setProfile(CLASSIC);
  pressAfterRearm(session, 'x', [0], 1, 0);
  session.setProfile(SIX);
  const frame = session.peek();
  assert.equal(frame.punchPressed, false);
});

test('D06: snapshot invalidado via reset', () => {
  const session = new LogicalInputSession('x');
  session.setProfile(MODERN_PROFILE);
  session.process(padButtons(16, [2]), 0);
  session.reset('invalidated');
  assert.equal(session.peek().punchPressed, false);
});

test('D07: processamento repetido do mesmo snapshot sem duplicar bordas', () => {
  const session = new LogicalInputSession('x');
  session.setProfile(MODERN_PROFILE);
  pressAfterRearm(session, 'x', [2], 1, 0);
  const snap = padButtons(16, [2], undefined, 'x', 2);
  session.process(snap, 0);
  session.process(snap, 0);
  const consumed = session.consumeEdges();
  assert.equal(consumed.punchPressed, true);
  assert.equal(session.peek().punchPressed, false);
});

test('D08: nova sessão sem herdar estado anterior', () => {
  const adapter = new LogicalInputAdapter();
  adapter.getOrCreateSession('old').setProfile(CLASSIC);
  adapter.removeSession('old');
  const fresh = adapter.getOrCreateSession('old');
  fresh.setProfile(CLASSIC);
  assert.equal(fresh.peek().punchPressed, false);
});

test('D09: neutralização de estado após reset', () => {
  const session = new LogicalInputSession('x');
  session.setProfile(MODERN_PROFILE);
  session.process(makeSnapshot({ axes: [0.9, 0], generation: 1 }), 0);
  session.reset();
  const f = session.peek();
  assert.equal(f.left, false);
  assert.equal(f.right, false);
});

test('D10: processamento independente de diferentes frequências', () => {
  const session = new LogicalInputSession('x');
  session.setProfile(CLASSIC);
  pressAfterRearm(session, 'x', [0], 1, 0);
  session.process(padButtons(16, [0], undefined, 'x', 2), 40);
  session.process(padButtons(16, [0], undefined, 'x', 2), 100);
  const edges = session.consumeEdges();
  assert.equal(edges.punchPressed, true);
});

test('E01: snapshots físicos não são modificados', () => {
  const snap = padButtons(16, [2]);
  const before = snap.buttons[2]!.pressed;
  const session = new LogicalInputSession('x');
  session.setProfile(MODERN_PROFILE);
  session.process(snap, 0);
  assert.equal(snap.buttons[2]!.pressed, before);
});

test('E02: ausência de efeitos colaterais durante importação', async () => {
  const mod = await import('./logicalInput');
  assert.ok(mod.LogicalInputSession);
  assert.ok(mod.LogicalInputAdapter);
  assert.equal(typeof mod.createEmptyLogicalFrame, 'function');
});

test('API mínima: processar e consumir bordas', () => {
  const session = new LogicalInputSession('demo');
  session.setProfile(MODERN_PROFILE);
  pressAfterRearm(session, 'demo', [0], 1, 0);
  session.process(padButtons(16, [0], undefined, 'demo', 2), performance.now());
  const held = session.peek();
  assert.equal(held.kickPressed, true);
  const consumed = session.consumeEdges();
  assert.equal(consumed.kickPressed, true);
  assert.equal(session.peek().kickPressed, false);
});
