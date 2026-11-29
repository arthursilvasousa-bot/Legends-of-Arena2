import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import {
  INPUT_STORAGE_KEY,
  defaultInputStorage,
  loadInputStorage,
  normalizeStorage,
  saveInputStorage,
  savedProfileToController,
  validateSavedForDevice,
  createNewCustomProfileId,
} from './inputPersistence';
import { createClassic4Profile } from './profiles/presets';
import { DEFAULT_AXIS_DIRECTION_BINDINGS } from './testFixtures';

describe('inputPersistence', () => {
  const mem = new Map<string, string>();
  const original = globalThis.localStorage;

  beforeEach(() => {
    mem.clear();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => mem.set(k, v),
        removeItem: (k: string) => mem.delete(k),
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: original });
  });

  it('round-trips a valid custom profile with parameters', () => {
    const storage = defaultInputStorage();
    const id = createNewCustomProfileId();
    storage.profiles.push({
      schemaVersion: 1,
      id,
      name: 'Meu controle',
      kind: 'custom',
      bindings: { punch: 2, kick: 3, block: 4, ...DEFAULT_AXIS_DIRECTION_BINDINGS },
      normalization: { deadzone: 0.25, triggerActivate: 0.55, triggerRelease: 0.4, triggerButtonIndices: [] },
      combo: { comboWindowMs: 100 },
    });
    assert.equal(saveInputStorage(storage), true);
    const loaded = loadInputStorage();
    const saved = loaded.profiles.find((p) => p.id === id);
    assert.ok(saved);
    assert.equal(saved?.combo.comboWindowMs, 100);
    assert.equal(saved?.normalization.deadzone, 0.25);
  });

  it('recovers from corrupted JSON', () => {
    mem.set(INPUT_STORAGE_KEY, '{not json');
    const loaded = loadInputStorage();
    assert.equal(loaded.profiles.length >= 3, true);
  });

  it('rejects unknown schema version safely', () => {
    const normalized = normalizeStorage({ schemaVersion: 99, profiles: [] });
    assert.equal(normalized.schemaVersion, 1);
    assert.equal(normalized.profiles.length >= 3, true);
  });

  it('drops invalid persisted profile entries', () => {
    const normalized = normalizeStorage({
      schemaVersion: 1,
      profiles: [
        { schemaVersion: 1, id: 'bad', name: 'x', kind: 'classic4' },
        ...defaultInputStorage().profiles,
      ],
    });
    const classic = defaultInputStorage().profiles.find((p) => p.kind === 'classic4');
    assert.ok(normalized.profiles.some((p) => p.id === classic?.id));
    assert.equal(normalized.profiles.some((p) => p.id === 'bad'), false);
  });

  it('validates saved classic4 with non-standard indices', () => {
    const storage = defaultInputStorage();
    const classic = storage.profiles.find((p) => p.kind === 'classic4');
    assert.ok(classic);
    classic!.bindings = { a: 8, b: 9, c: 10, d: 11, ...DEFAULT_AXIS_DIRECTION_BINDINGS };
    const controller = savedProfileToController(classic!);
    assert.ok(controller);
    const validation = validateSavedForDevice(classic!, 16, 2);
    assert.equal(validation.valid, true);
  });

  it('handles storage write failure', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: () => {
          throw new Error('quota');
        },
        removeItem: (k: string) => mem.delete(k),
      },
    });
    assert.equal(saveInputStorage(defaultInputStorage()), false);
  });

  it('does not embed session identity in storage ids', () => {
    const storage = loadInputStorage();
    for (const p of storage.profiles) {
      assert.equal(p.id.includes('session'), false);
    }
  });
});