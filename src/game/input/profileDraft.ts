/**
 * GAME-FEAT-01F — draft bindings helpers for the config UI.
 */

import type { ProfileKind } from './profiles/types';
import { DEFAULT_AXIS_DIRECTION_BINDINGS } from './profiles/presets';
import type { SavedInputProfileV1 } from './inputPersistence';
import { INPUT_STORAGE_SCHEMA_VERSION } from './inputPersistence';
import { MODERN_PROFILE } from './profiles/presets';
import {
  DEFAULT_COMBO_OPTIONS,
  DEFAULT_NORMALIZATION,
} from './profiles/types';

export type BindingField =
  | 'a'
  | 'b'
  | 'c'
  | 'd'
  | 'b1'
  | 'b2'
  | 'b3'
  | 'b4'
  | 'b5'
  | 'b6'
  | 'punch'
  | 'kick'
  | 'grab'
  | 'block'
  | 'special1'
  | 'special2'
  | 'special3'
  | 'special4'
  | 'start'
  | 'pause'
  | 'select'
  | 'dpadUp'
  | 'dpadDown'
  | 'dpadLeft'
  | 'dpadRight'
  | 'left'
  | 'right'
  | 'up'
  | 'down';

export function bindingFieldsForKind(kind: ProfileKind): BindingField[] {
  switch (kind) {
    case 'modern':
      return [];
    case 'classic4':
      return [
        'a',
        'b',
        'c',
        'd',
        'start',
        'select',
        'dpadUp',
        'dpadDown',
        'dpadLeft',
        'dpadRight',
        'left',
        'right',
        'up',
        'down',
      ];
    case 'six':
      return [
        'b1',
        'b2',
        'b3',
        'b4',
        'b5',
        'b6',
        'start',
        'select',
        'dpadUp',
        'dpadDown',
        'dpadLeft',
        'dpadRight',
        'left',
        'right',
        'up',
        'down',
      ];
    case 'custom':
      return [
        'punch',
        'kick',
        'grab',
        'block',
        'special1',
        'special2',
        'special3',
        'special4',
        'pause',
        'dpadUp',
        'dpadDown',
        'dpadLeft',
        'dpadRight',
        'left',
        'right',
        'up',
        'down',
      ];
    default:
      return [];
  }
}

export function createEmptyDraft(kind: ProfileKind, id: string, name: string): SavedInputProfileV1 {
  if (kind === 'modern') {
    return {
      schemaVersion: INPUT_STORAGE_SCHEMA_VERSION,
      id: MODERN_PROFILE.id,
      name,
      kind: 'modern',
      normalization: { ...DEFAULT_NORMALIZATION },
      combo: { ...DEFAULT_COMBO_OPTIONS },
    };
  }
  const base = { ...DEFAULT_AXIS_DIRECTION_BINDINGS };
  if (kind === 'classic4') {
    return {
      schemaVersion: INPUT_STORAGE_SCHEMA_VERSION,
      id,
      name,
      kind: 'classic4',
      bindings: { a: 0, b: 1, c: 2, d: 3, ...base },
      normalization: { ...DEFAULT_NORMALIZATION },
      combo: { ...DEFAULT_COMBO_OPTIONS },
    };
  }
  if (kind === 'six') {
    return {
      schemaVersion: INPUT_STORAGE_SCHEMA_VERSION,
      id,
      name,
      kind: 'six',
      bindings: { b1: 0, b2: 1, b3: 2, b4: 3, b5: 4, b6: 5, ...base },
      normalization: { ...DEFAULT_NORMALIZATION },
      combo: { ...DEFAULT_COMBO_OPTIONS },
    };
  }
  return {
    schemaVersion: INPUT_STORAGE_SCHEMA_VERSION,
    id,
    name,
    kind: 'custom',
    bindings: { punch: 0, kick: 1, ...base },
    normalization: { ...DEFAULT_NORMALIZATION },
    combo: { ...DEFAULT_COMBO_OPTIONS },
  };
}

export function fieldLabel(field: BindingField): string {
  const labels: Record<string, string> = {
    a: 'Soco (A)',
    b: 'Chute (B)',
    c: 'Agarrão (C)',
    d: 'Bloqueio (D)',
    b1: 'Soco (B1)',
    b2: 'Chute (B2)',
    b3: 'Agarrão (B3)',
    b4: 'Bloqueio (B4)',
    b5: 'Especial 1 (B5)',
    b6: 'Especial 2 (B6)',
    punch: 'Soco',
    kick: 'Chute',
    grab: 'Agarrão',
    block: 'Bloqueio',
    special1: 'Especial 1',
    special2: 'Especial 2',
    special3: 'Especial 3',
    special4: 'Especial 4',
    start: 'Start / Pausa',
    pause: 'Start / Pausa',
    select: 'Select',
    dpadUp: 'Cima (botão)',
    dpadDown: 'Baixo (botão)',
    dpadLeft: 'Esquerda (botão)',
    dpadRight: 'Direita (botão)',
    left: 'Esquerda (eixo)',
    right: 'Direita (eixo)',
    up: 'Cima (eixo)',
    down: 'Baixo (eixo)',
  };
  return labels[field] ?? field;
}
