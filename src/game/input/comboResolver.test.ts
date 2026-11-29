import test from 'node:test';
import assert from 'node:assert/strict';
import { ComboResolver } from './comboResolver';
import type { MappedFaceInput, MappedSixInput } from './profiles/mapper';
import { DEFAULT_COMBO_OPTIONS } from './profiles/types';

function face(held: Record<string, boolean>, prev: Record<string, boolean> = {}): MappedFaceInput {
  const mk = (id: 'a' | 'b' | 'c' | 'd') => {
    const h = !!held[id];
    const p = !!prev[id];
    return { pressed: h, held: h, rising: h && !p, falling: !h && p };
  };
  return {
    kind: 'classic4',
    a: mk('a'),
    b: mk('b'),
    c: mk('c'),
    d: mk('d'),
  };
}

function six(held: Record<string, boolean>, prev: Record<string, boolean> = {}): MappedSixInput {
  const mk = (id: 'b1' | 'b2' | 'b3' | 'b4' | 'b5' | 'b6') => {
    const h = !!held[id];
    const p = !!prev[id];
    return { pressed: h, held: h, rising: h && !p, falling: !h && p };
  };
  return {
    kind: 'six',
    b1: mk('b1'),
    b2: mk('b2'),
    b3: mk('b3'),
    b4: mk('b4'),
    b5: mk('b5'),
    b6: mk('b6'),
  };
}

test('C01: comando individual não ambíguo imediato (six b3)', () => {
  const r = new ComboResolver('six', DEFAULT_COMBO_OPTIONS);
  const out = r.update(six({ b3: true }), 0);
  assert.equal(out.grabPressed, true);
});

test('C02: comando individual ambíguo após a janela', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ a: true }, {}), 0);
  const out = r.update(face({ a: true }, { a: true }), 80);
  assert.equal(out.punchPressed, true);
  assert.equal(out.special1Pressed, false);
});

test('C03: Especial 1 Classic4', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ a: true }), 0);
  const out = r.update(face({ a: true, b: true }, { a: true, b: false }), 40);
  assert.equal(out.special1Pressed, true);
  assert.equal(out.punchPressed, false);
  assert.equal(out.kickPressed, false);
});

test('C04: Especial 2 Classic4', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ a: true }), 0);
  const out = r.update(face({ a: true, c: true }, { a: true, c: false }), 40);
  assert.equal(out.special2Pressed, true);
});

test('C05: Especial 3 Classic4', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ b: true }), 0);
  const out = r.update(face({ b: true, d: true }, { b: true, d: false }), 40);
  assert.equal(out.special3Pressed, true);
  assert.equal(out.special3Held, true);
});

test('C06: Especial 4 Classic4', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ c: true }), 0);
  const out = r.update(face({ c: true, d: true }, { c: true, d: false }), 40);
  assert.equal(out.special4Pressed, true);
});

test('C07: Especial 3 Six', () => {
  const r = new ComboResolver('six', DEFAULT_COMBO_OPTIONS);
  r.update(six({ b5: true }), 0);
  const out = r.update(six({ b5: true, b1: true }, { b5: true, b1: false }), 40);
  assert.equal(out.special3Pressed, true);
  assert.equal(out.special3Held, true);
});

test('C08: Especial 4 Six', () => {
  const r = new ComboResolver('six', DEFAULT_COMBO_OPTIONS);
  r.update(six({ b6: true }), 0);
  const out = r.update(six({ b6: true, b2: true }, { b6: true, b2: false }), 40);
  assert.equal(out.special4Pressed, true);
});

test('C09: consumo dos comandos individuais', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ a: true }), 0);
  const out = r.update(face({ a: true, b: true }, { a: true, b: false }), 40);
  assert.equal(out.special1Pressed, true);
  assert.equal(out.punchPressed, false);
});

test('C10: ordem inversa de pressionamento', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ b: true }), 0);
  const out = r.update(face({ a: true, b: true }, { a: false, b: true }), 50);
  assert.equal(out.special1Pressed, true);
});

test('C11: combinação no limite temporal', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ a: true }), 0);
  const out = r.update(face({ a: true, b: true }, { a: true, b: false }), 40);
  assert.equal(out.special1Pressed, true);
});

test('C12: combinação fora do limite temporal', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ a: true }), 0);
  r.update(face({ a: false }, { a: true }), 100);
  r.update(face({ b: true }, { a: false, b: false }), 110);
  const out = r.update(face({ b: true }, { b: true }), 200);
  assert.equal(out.special1Pressed, false);
  assert.equal(out.kickPressed, true);
});

test('C13: toque rápido sem perda do comando individual', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ a: true }), 0);
  const out = r.update(face({ a: false }, { a: true }), 30);
  assert.equal(out.punchPressed, true);
});

test('C14: ausência de sobreposição física', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ a: true }), 0);
  r.update(face({ a: false }, { a: true }), 100);
  const out = r.update(face({ b: true }, { b: false }), 200);
  assert.equal(out.special1Pressed, false);
});

test('C15: ausência de reconhecimento retroativo', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ a: true }), 0);
  const early = r.update(face({ a: true }, { a: true }), 80);
  assert.equal(early.punchPressed, true);
  const late = r.update(face({ a: true, b: true }, { a: true, b: false }), 81);
  assert.equal(late.special1Pressed, false);
});

test('C16: combinação sustentada', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ b: true }), 0);
  r.update(face({ b: true, d: true }, { b: true, d: false }), 5);
  const held = r.update(face({ b: true, d: true }, { b: true, d: true }), 10);
  assert.equal(held.special3Held, true);
  assert.equal(held.special3Pressed, false);
});

test('C17: liberação parcial da combinação sustentada', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ b: true }), 0);
  r.update(face({ b: true, d: true }, { b: true, d: false }), 5);
  const out = r.update(face({ b: true, d: false }, { b: true, d: true }), 20);
  assert.equal(out.special3Held, false);
});

test('C18: rearme após liberação', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ a: true }), 0);
  r.update(face({ a: true, b: true }, { a: true, b: false }), 10);
  r.update(face({ a: false, b: false }, { a: true, b: true }), 50);
  r.update(face({ a: true }, { a: false, b: false }), 55);
  const out = r.update(face({ a: true, b: true }, { a: true, b: false }), 60);
  assert.equal(out.special1Pressed, true);
});

test('C19: três botões com combinações concorrentes', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ a: true, b: true, c: true }), 0);
  const out = r.update(face({ a: true, b: true, c: true }, {}), 5);
  assert.equal(out.special1Pressed, false);
  assert.equal(out.special2Pressed, false);
});

test('C20: preservação dos comandos direcionais', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ a: true }), 0);
  const out = r.update(face({ a: true, b: true }, { a: true, b: false }), 40);
  assert.equal(out.special1Pressed, true);
});

test('C21: ausência de vazamento de bloqueio consumido', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ b: true }), 0);
  const out = r.update(face({ b: true, d: true }, { b: true, d: false }), 40);
  assert.equal(out.special3Pressed, true);
  assert.equal(out.blockPressed, false);
});

test('C22: ausência de repetição de especiais', () => {
  const r = new ComboResolver('classic4', DEFAULT_COMBO_OPTIONS);
  r.update(face({ a: true }), 0);
  r.update(face({ a: true, b: true }, { a: true, b: false }), 10);
  const again = r.update(face({ a: true, b: true }, { a: true, b: true }), 15);
  assert.equal(again.special1Pressed, false);
});