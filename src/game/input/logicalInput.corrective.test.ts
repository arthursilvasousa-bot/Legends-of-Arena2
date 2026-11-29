import test from 'node:test';
import assert from 'node:assert/strict';
import { LogicalInputSession } from './logicalInput';
import { createClassic4Profile, MODERN_PROFILE } from './profiles/presets';
import { DEFAULT_AXIS_DIRECTION_BINDINGS, padButtons } from './testFixtures';
import { resolveTriggerPressed } from './normalization';
import { normalizationOptionsForProfile } from './profiles/types';

const CLASSIC = createClassic4Profile('c', {
  a: 0,
  b: 1,
  c: 2,
  d: 3,
  ...DEFAULT_AXIS_DIRECTION_BINDINGS,
});

function armAndPress(session: LogicalInputSession, sessionId: string, indices: number[], gen: number, t: number) {
  session.process(padButtons(16, [], undefined, sessionId, gen), 0);
  session.process(padButtons(16, indices, undefined, sessionId, gen + 1), t);
}

test('BUG-01D-003: mesmo snapshot gen avança relógio de combo e emite soco em t=80', () => {
  const session = new LogicalInputSession('snap-dup');
  session.setProfile(CLASSIC);
  const gen = 1;
  armAndPress(session, 'snap-dup', [0], gen, 0);
  session.process(padButtons(16, [0], undefined, 'snap-dup', gen), 80);
  const edges = session.consumeEdges();
  assert.equal(edges.punchPressed, true);
  assert.equal(session.consumeEdges().punchPressed, false);
  session.process(padButtons(16, [0], undefined, 'snap-dup', gen), 160);
  assert.equal(session.peek().punchPressed, false);
});

test('BUG-01D-004: reset com soco pressionado não emite até liberação', () => {
  const session = new LogicalInputSession('rearm');
  session.setProfile(CLASSIC);
  armAndPress(session, 'rearm', [0], 1, 0);
  session.process(padButtons(16, [0], undefined, 'rearm', 2), 80);
  assert.equal(session.consumeEdges().punchPressed, true);
  session.reset();
  session.process(padButtons(16, [0], undefined, 'rearm', 2), 10);
  assert.equal(session.peek().punchPressed, false);
  session.process(padButtons(16, [], undefined, 'rearm', 3), 20);
  armAndPress(session, 'rearm', [0], 4, 30);
  session.process(padButtons(16, [0], undefined, 'rearm', 5), 110);
  assert.equal(session.consumeEdges().punchPressed, true);
});

test('BUG-01D-002: B+D Especial 3 sem bloqueio indevido', () => {
  const session = new LogicalInputSession('blk');
  session.setProfile(CLASSIC);
  armAndPress(session, 'blk', [1], 1, 0);
  session.process(padButtons(16, [1, 3], undefined, 'blk', 2), 40);
  assert.equal(session.peek().special3Held, true);
  assert.equal(session.peek().block, false);
});

test('BUG-01D-002: D individual mantém block após janela', () => {
  const session = new LogicalInputSession('blk2');
  session.setProfile(CLASSIC);
  armAndPress(session, 'blk2', [3], 1, 0);
  session.process(padButtons(16, [3], undefined, 'blk2', 2), 90);
  assert.equal(session.peek().block, true);
});

test('BUG-01D-006: browserPressed não ativa abaixo de 0.55', () => {
  const latch = new Map<number, boolean>();
  const opts = normalizationOptionsForProfile(MODERN_PROFILE);
  const pressed = resolveTriggerPressed(6, 0.5, true, latch, 0.55, 0.4, true);
  assert.equal(pressed, false);
  assert.equal(resolveTriggerPressed(6, 0.55, false, latch, 0.55, 0.4, true), true);
  assert.equal(opts.triggerButtonIndices.length, 2);
});

test('BUG-01D-008: snapshot em sessão incorreta não contamina', () => {
  const session = new LogicalInputSession('sess-a');
  session.setProfile(CLASSIC);
  armAndPress(session, 'sess-a', [0], 1, 0);
  session.process(padButtons(16, [0], undefined, 'sess-a', 2), 90);
  const wrong = padButtons(16, [0], undefined, 'sess-b', 9);
  const view = session.process(wrong, 0);
  assert.equal(view.sessionMatched, false);
  assert.equal(view.frame.punchPressed, false);
  assert.equal(session.consumeEdges().punchPressed, true);
});

test('BUG-01D-008: perfil estruturalmente inválido não gera comandos', () => {
  const bad = createClassic4Profile('bad', { a: 0, b: 1, c: 2, d: 99, ...DEFAULT_AXIS_DIRECTION_BINDINGS });
  const session = new LogicalInputSession('bad-sess');
  session.setProfile(bad);
  armAndPress(session, 'bad-sess', [0], 1, 0);
  const view = session.process(padButtons(16, [0], undefined, 'bad-sess', 2), 100);
  assert.equal(view.profileAccepted, false);
  assert.equal(session.peek().punchPressed, false);
});