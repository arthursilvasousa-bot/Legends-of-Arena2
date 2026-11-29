import test from 'node:test';
import assert from 'node:assert/strict';
import { LogicalInputSession } from './logicalInput';
import { MODERN_PROFILE, createClassic4Profile, createSixProfile } from './profiles/presets';
import { DEFAULT_AXIS_DIRECTION_BINDINGS, padButtons } from './testFixtures';
import { validateProfile } from './profiles/validation';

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

function armAndPress(session: LogicalInputSession, sessionId: string, indices: number[], gen: number, t: number) {
  session.process(padButtons(16, [], undefined, sessionId, gen), 0);
  session.process(padButtons(16, indices, undefined, sessionId, gen + 1), t);
}

test('FIX-01: reset com bloqueio pressionado não ativa block até release', () => {
  const session = new LogicalInputSession('rb');
  session.setProfile(MODERN_PROFILE);
  armAndPress(session, 'rb', [3], 1, 0);
  session.reset();
  session.process(padButtons(16, [3], undefined, 'rb', 2), 10);
  assert.equal(session.peek().block, false);
});

test('FIX-02: Modern block sustentado em snapshot repetido', () => {
  const session = new LogicalInputSession('m1');
  session.setProfile(MODERN_PROFILE);
  armAndPress(session, 'm1', [3], 1, 0);
  const gen = 2;
  session.process(padButtons(16, [3], undefined, 'm1', gen), 10);
  assert.equal(session.peek().block, true);
  session.process(padButtons(16, [3], undefined, 'm1', gen), 20);
  assert.equal(session.peek().block, true);
  assert.equal(session.peek().punchPressed, false);
});

test('FIX-02: Modern special3Held em snapshot repetido', () => {
  const session = new LogicalInputSession('m2');
  session.setProfile(MODERN_PROFILE);
  armAndPress(session, 'm2', [6], 1, 0);
  const gen = 2;
  const values = new Map<number, number>([[6, 0.9]]);
  session.process(padButtons(16, [6], values, 'm2', gen), 10);
  assert.equal(session.peek().special3Held, true);
  session.process(padButtons(16, [6], values, 'm2', gen), 30);
  assert.equal(session.peek().special3Held, true);
});

test('FIX-02: Custom block e special3 sustentados em snapshot repetido', () => {
  const profile = {
    kind: 'custom' as const,
    id: 'cust',
    bindings: {
      block: 3,
      special3: 6,
      ...DEFAULT_AXIS_DIRECTION_BINDINGS,
    },
  };
  const session = new LogicalInputSession('cust');
  session.setProfile(profile);
  armAndPress(session, 'cust', [3, 6], 1, 0);
  const gen = 3;
  const values = new Map<number, number>([[6, 0.9]]);
  session.process(padButtons(16, [3, 6], values, 'cust', gen), 10);
  assert.equal(session.peek().block, true);
  assert.equal(session.peek().special3Held, true);
  session.process(padButtons(16, [3, 6], values, 'cust', gen), 25);
  assert.equal(session.peek().block, true);
  assert.equal(session.peek().special3Held, true);
});

test('FIX-03: Classic4 D seguido de B na janela sem block antecipado', () => {
  const session = new LogicalInputSession('c4b');
  session.setProfile(CLASSIC);
  armAndPress(session, 'c4b', [3], 1, 0);
  session.process(padButtons(16, [3, 1], undefined, 'c4b', 3), 40);
  assert.equal(session.peek().block, false);
});

test('FIX-03: Classic4 D individual após janela ativa block', () => {
  const session = new LogicalInputSession('c4d');
  session.setProfile(CLASSIC);
  armAndPress(session, 'c4d', [3], 1, 0);
  session.process(padButtons(16, [3], undefined, 'c4d', 2), 90);
  assert.equal(session.peek().block, true);
});

test('FIX-04: snapshot alheio retorna frame neutro sem consumir estado interno', () => {
  const session = new LogicalInputSession('own');
  session.setProfile(CLASSIC);
  armAndPress(session, 'own', [0], 1, 0);
  session.process(padButtons(16, [0], undefined, 'own', 2), 90);
  const wrong = padButtons(16, [0], undefined, 'other', 9);
  const view = session.process(wrong, 0);
  assert.equal(view.sessionMatched, false);
  assert.equal(view.frame.punchPressed, false);
  assert.equal(session.consumeEdges().punchPressed, true);
});

test('FIX-04: perfil inválido após entrada válida neutraliza comandos', () => {
  const bad = createClassic4Profile('bad', { a: 0, b: 1, c: 2, d: 99, ...DEFAULT_AXIS_DIRECTION_BINDINGS });
  const session = new LogicalInputSession('bad');
  session.setProfile(CLASSIC);
  armAndPress(session, 'bad', [0], 1, 0);
  session.process(padButtons(16, [0], undefined, 'bad', 2), 90);
  session.setProfile(bad);
  armAndPress(session, 'bad', [0], 10, 100);
  const view = session.process(padButtons(16, [0], undefined, 'bad', 11), 200);
  assert.equal(view.profileAccepted, false);
  assert.equal(view.frame.punchPressed, false);
});

test('FIX-05: Especial 3 Six não reativa com um botão após liberação parcial', () => {
  const session = new LogicalInputSession('s3');
  session.setProfile(SIX);
  armAndPress(session, 's3', [4], 1, 0);
  session.process(padButtons(16, [4, 0], undefined, 's3', 3), 30);
  assert.equal(session.peek().special3Held, true);
  session.process(padButtons(16, [4], undefined, 's3', 4), 50);
  assert.equal(session.peek().special3Held, false);
  armAndPress(session, 's3', [4], 10, 60);
  assert.equal(session.peek().special3Held, false);
});

test('FIX-06: rejeita up e down no mesmo botão', () => {
  const v = validateProfile(
    createClassic4Profile('dc', {
      a: 0,
      b: 1,
      c: 2,
      d: 3,
      dpadUp: 10,
      dpadDown: 10,
      dpadLeft: 11,
      dpadRight: 12,
    }),
    { buttonCount: 16, axisCount: 2 }
  );
  assert.ok(v.issues.some((i) => i.code === 'direction_conflict'));
});