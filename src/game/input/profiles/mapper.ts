import type { NormalizedPhysicalFrame } from '../normalization';
import type { ControllerProfile } from './types';
import { MODERN_BUTTON_MAP } from './presets';
import type { Classic4PhysicalBindings, SixPhysicalBindings, CustomPhysicalBindings } from './types';

export interface FaceButtonFrame {
  readonly pressed: boolean;
  readonly held: boolean;
  readonly rising: boolean;
  readonly falling: boolean;
}

export interface MappedFaceInput {
  readonly kind: 'classic4';
  readonly a: FaceButtonFrame;
  readonly b: FaceButtonFrame;
  readonly c: FaceButtonFrame;
  readonly d: FaceButtonFrame;
}

export interface MappedSixInput {
  readonly kind: 'six';
  readonly b1: FaceButtonFrame;
  readonly b2: FaceButtonFrame;
  readonly b3: FaceButtonFrame;
  readonly b4: FaceButtonFrame;
  readonly b5: FaceButtonFrame;
  readonly b6: FaceButtonFrame;
}

export interface MappedModernInput {
  readonly kind: 'modern';
  readonly punch: FaceButtonFrame;
  readonly kick: FaceButtonFrame;
  readonly grab: FaceButtonFrame;
  readonly block: FaceButtonFrame;
  readonly special1: FaceButtonFrame;
  readonly special2: FaceButtonFrame;
  readonly special3: FaceButtonFrame;
  readonly special4: FaceButtonFrame;
  readonly pause: FaceButtonFrame;
  readonly select: FaceButtonFrame;
}

export interface MappedCustomInput {
  readonly kind: 'custom';
  readonly bindings: CustomPhysicalBindings;
  readonly buttons: ReadonlyMap<string, FaceButtonFrame>;
}

export type MappedProfileInput = MappedModernInput | MappedFaceInput | MappedSixInput | MappedCustomInput;

function btn(frame: NormalizedPhysicalFrame, index: number): FaceButtonFrame {
  const b = frame.buttons.get(index);
  const pressed = b?.pressed ?? false;
  return Object.freeze({
    pressed,
    held: pressed,
    rising: b?.rising ?? false,
    falling: b?.falling ?? false,
  });
}

function mapClassic4(frame: NormalizedPhysicalFrame, bindings: Classic4PhysicalBindings): MappedFaceInput {
  return Object.freeze({
    kind: 'classic4',
    a: btn(frame, bindings.a),
    b: btn(frame, bindings.b),
    c: btn(frame, bindings.c),
    d: btn(frame, bindings.d),
  });
}

function mapSix(frame: NormalizedPhysicalFrame, bindings: SixPhysicalBindings): MappedSixInput {
  return Object.freeze({
    kind: 'six',
    b1: btn(frame, bindings.b1),
    b2: btn(frame, bindings.b2),
    b3: btn(frame, bindings.b3),
    b4: btn(frame, bindings.b4),
    b5: btn(frame, bindings.b5),
    b6: btn(frame, bindings.b6),
  });
}

function mapModern(frame: NormalizedPhysicalFrame): MappedModernInput {
  const m = MODERN_BUTTON_MAP;
  return Object.freeze({
    kind: 'modern',
    punch: btn(frame, m.punch),
    kick: btn(frame, m.kick),
    grab: btn(frame, m.grab),
    block: btn(frame, m.block),
    special1: btn(frame, m.special1),
    special2: btn(frame, m.special2),
    special3: btn(frame, m.special3),
    special4: btn(frame, m.special4),
    pause: btn(frame, m.pause),
    select: btn(frame, m.select),
  });
}

const CUSTOM_ACTION_KEYS = [
  'punch',
  'kick',
  'grab',
  'block',
  'special1',
  'special2',
  'special3',
  'special4',
  'pause',
  'select',
] as const;

function mapCustom(frame: NormalizedPhysicalFrame, bindings: CustomPhysicalBindings): MappedCustomInput {
  const buttons = new Map<string, FaceButtonFrame>();
  for (const key of CUSTOM_ACTION_KEYS) {
    const index = bindings[key];
    if (index === undefined) continue;
    buttons.set(key, btn(frame, index));
  }
  return Object.freeze({ kind: 'custom', bindings, buttons });
}

export function mapProfileInput(profile: ControllerProfile, frame: NormalizedPhysicalFrame): MappedProfileInput {
  switch (profile.kind) {
    case 'modern':
      return mapModern(frame);
    case 'classic4':
      return mapClassic4(frame, profile.bindings);
    case 'six':
      return mapSix(frame, profile.bindings);
    case 'custom':
      return mapCustom(frame, profile.bindings);
  }
}

export function readPauseButton(
  profile: ControllerProfile,
  frame: NormalizedPhysicalFrame
): FaceButtonFrame {
  if (profile.kind === 'modern') {
    return btn(frame, MODERN_BUTTON_MAP.pause);
  }
  if (profile.kind === 'classic4' && profile.bindings.start !== undefined) {
    return btn(frame, profile.bindings.start);
  }
  if (profile.kind === 'six' && profile.bindings.start !== undefined) {
    return btn(frame, profile.bindings.start);
  }
  if (profile.kind === 'custom' && profile.bindings.pause !== undefined) {
    return btn(frame, profile.bindings.pause);
  }
  return Object.freeze({ pressed: false, held: false, rising: false, falling: false });
}