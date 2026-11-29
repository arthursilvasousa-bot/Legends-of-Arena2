import test from 'node:test';
import assert from 'node:assert/strict';
import { MODERN_PROFILE, MODERN_BUTTON_MAP, createClassic4Profile, createSixProfile } from './profiles/presets';
import {
  validateProfile,
  validateProfileForSnapshot,
  recommendModernProfile,
  canOperateWithoutStart,
} from './profiles/validation';
import { mapProfileInput } from './profiles/mapper';
import { normalizePhysicalFrame, createNormalizerState } from './normalization';
import { DEFAULT_AXIS_DIRECTION_BINDINGS, makeSnapshot, padButtons } from './testFixtures';
import { DEFAULT_NORMALIZATION } from './profiles/types';

const CLASSIC = createClassic4Profile('classic-test', {
  a: 0,
  b: 1,
  c: 2,
  d: 3,
  start: 9,
  ...DEFAULT_AXIS_DIRECTION_BINDINGS,
});
const SIX = createSixProfile('six-test', {
  b1: 0,
  b2: 1,
  b3: 2,
  b4: 3,
  b5: 4,
  b6: 5,
  start: 9,
  ...DEFAULT_AXIS_DIRECTION_BINDINGS,
});

test('B01: matriz completa Modern', () => {
  const buttons = Array.from({ length: 16 }, (_, i) => ({
    pressed: [0, 1, 2, 3, 4, 5, 6, 7].includes(i),
    value: 1,
  }));
  const snap = makeSnapshot({ buttons, axes: [0.5, -0.5], generation: 1 });
  const norm = createNormalizerState();
  const mapped = mapProfileInput(MODERN_PROFILE, normalizePhysicalFrame(snap, norm, DEFAULT_NORMALIZATION));
  assert.equal(mapped.kind, 'modern');
  if (mapped.kind !== 'modern') return;
  assert.equal(mapped.punch.held, true);
  assert.equal(mapped.kick.held, true);
  assert.equal(mapped.grab.held, true);
  assert.equal(mapped.block.held, true);
  assert.equal(MODERN_BUTTON_MAP.punch, 2);
});

test('B02: matriz completa Classic4', () => {
  const snap = padButtons(10, [0, 1, 2, 3]);
  const mapped = mapProfileInput(CLASSIC, normalizePhysicalFrame(snap, createNormalizerState(), DEFAULT_NORMALIZATION));
  assert.equal(mapped.kind, 'classic4');
});

test('B03: matriz completa Six', () => {
  const snap = padButtons(10, [0, 1, 2, 3, 4, 5]);
  const mapped = mapProfileInput(SIX, normalizePhysicalFrame(snap, createNormalizerState(), DEFAULT_NORMALIZATION));
  assert.equal(mapped.kind, 'six');
});

test('B04: bindings físicos personalizados', () => {
  const custom = createClassic4Profile('custom-phys', {
    a: 5,
    b: 6,
    c: 7,
    d: 8,
    ...DEFAULT_AXIS_DIRECTION_BINDINGS,
  });
  const v = validateProfile(custom, { buttonCount: 12, axisCount: 2 });
  assert.equal(v.valid, true);
});

test('B05: rejeição de índices inválidos', () => {
  const bad = createClassic4Profile('bad', { a: 0, b: 1, c: 2, d: 99, ...DEFAULT_AXIS_DIRECTION_BINDINGS });
  const v = validateProfile(bad, { buttonCount: 4, axisCount: 2 });
  assert.equal(v.valid, false);
  assert.ok(v.issues.some((i) => i.code === 'index_out_of_range'));
});

test('B06: detecção de conflitos não autorizados', () => {
  const conflict = createClassic4Profile('conflict', {
    a: 0,
    b: 0,
    c: 2,
    d: 3,
    ...DEFAULT_AXIS_DIRECTION_BINDINGS,
  });
  const v = validateProfile(conflict, { buttonCount: 8, axisCount: 2 });
  assert.ok(v.issues.some((i) => i.code === 'binding_conflict'));
});

test('B07: dispositivo sem Start', () => {
  const noStart = createClassic4Profile('ns', { a: 0, b: 1, c: 2, d: 3, ...DEFAULT_AXIS_DIRECTION_BINDINGS });
  assert.equal(canOperateWithoutStart(noStart), true);
  const v = validateProfile(noStart, { buttonCount: 4, axisCount: 2 });
  assert.equal(v.valid, true);
});

test('B08: dispositivo sem Select', () => {
  const v = validateProfile(MODERN_PROFILE, { buttonCount: 10, axisCount: 2 });
  assert.equal(v.valid, true);
});

test('B09: dispositivo com capacidades insuficientes', () => {
  const v = validateProfile(MODERN_PROFILE, { buttonCount: 4, axisCount: 0 });
  assert.equal(v.valid, false);
});

test('B10: dispositivo não padronizado sem bindings conhecidos', () => {
  const snap = makeSnapshot({ mapping: 'unknown', buttons: [{ pressed: false, value: 0 }], generation: 1 });
  assert.equal(recommendModernProfile(snap), null);
});

test('B11: validação de perfil Custom', () => {
  const custom = {
    kind: 'custom' as const,
    id: 'c1',
    bindings: { punch: 2, kick: 3, ...DEFAULT_AXIS_DIRECTION_BINDINGS },
  };
  const v = validateProfile(custom, { buttonCount: 10, axisCount: 2 });
  assert.equal(v.valid, true);
  assert.equal(v.coverage, 'limited');
  assert.equal(v.coverage, 'limited');
  assert.ok(v.unavailable.includes('special1'));
});

test('B12: classificação de cobertura efetiva das ações', () => {
  const full = {
    kind: 'custom' as const,
    id: 'full',
    bindings: {
      punch: 0,
      kick: 1,
      grab: 2,
      block: 3,
      special1: 4,
      special2: 5,
      special3: 6,
      special4: 7,
      ...DEFAULT_AXIS_DIRECTION_BINDINGS,
    },
  };
  const v = validateProfile(full, { buttonCount: 10, axisCount: 2 });
  assert.equal(v.coverage, 'full');
});

test('B01-snapshot: recommend modern on standard', () => {
  const snap = makeSnapshot({ mapping: 'standard', buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })) });
  assert.ok(recommendModernProfile(snap));
  assert.equal(validateProfileForSnapshot(MODERN_PROFILE, snap).valid, true);
});