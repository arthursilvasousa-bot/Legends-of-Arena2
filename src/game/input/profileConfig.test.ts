import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createClassic4Profile, createSixProfile, MODERN_PROFILE } from './profiles/presets';
import { DEFAULT_AXIS_DIRECTION_BINDINGS } from './testFixtures';
import { validateProfile, recommendModernProfile } from './profiles/validation';
import { makeSnapshot } from './testFixtures';
import { savedProfileToController, validateSavedForDevice } from './inputPersistence';

describe('profile config presets', () => {
  it('classic4 with non-standard indices validates', () => {
    const p = createClassic4Profile('x', {
      a: 4,
      b: 5,
      c: 6,
      d: 7,
      ...DEFAULT_AXIS_DIRECTION_BINDINGS,
    });
    const v = validateProfile(p, { buttonCount: 12, axisCount: 2 });
    assert.equal(v.valid, true);
  });

  it('six configured correctly', () => {
    const p = createSixProfile('six', {
      b1: 10,
      b2: 11,
      b3: 12,
      b4: 13,
      b5: 14,
      b6: 15,
      ...DEFAULT_AXIS_DIRECTION_BINDINGS,
    });
    const v = validateProfile(p, { buttonCount: 16, axisCount: 2 });
    assert.equal(v.valid, true);
  });

  it('rejects binding conflicts', () => {
    const p = createClassic4Profile('bad', {
      a: 2,
      b: 2,
      c: 3,
      d: 4,
      ...DEFAULT_AXIS_DIRECTION_BINDINGS,
    });
    const v = validateProfile(p, { buttonCount: 8, axisCount: 2 });
    assert.equal(v.valid, false);
  });

  it('identifies limited custom coverage', () => {
    const saved = {
      schemaVersion: 1 as const,
      id: 'lim',
      name: 'Lim',
      kind: 'custom' as const,
      bindings: { punch: 0, kick: 1, ...DEFAULT_AXIS_DIRECTION_BINDINGS },
      normalization: { deadzone: 0.2, triggerActivate: 0.55, triggerRelease: 0.4, triggerButtonIndices: [] },
      combo: { comboWindowMs: 80 },
    };
    const controller = savedProfileToController(saved);
    assert.ok(controller);
    const v = validateSavedForDevice(saved, 4, 2);
    assert.equal(v.coverage, 'limited');
  });

  it('modern not recommended without standard mapping', () => {
    const snap = makeSnapshot({
      mapping: 'unknown',
      buttons: Array.from({ length: 16 }, () => ({})),
      axes: [0, 0],
    });
    assert.equal(recommendModernProfile(snap), null);
    const std = makeSnapshot({
      mapping: 'standard',
      buttons: Array.from({ length: 16 }, () => ({})),
      axes: [0, 0],
    });
    assert.equal(recommendModernProfile(std)?.kind, 'modern');
    assert.equal(MODERN_PROFILE.id, 'modern');
  });
});