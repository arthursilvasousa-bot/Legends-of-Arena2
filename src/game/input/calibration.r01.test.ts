import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LogicalInputSession } from './logicalInput';
import { createClassic4Profile } from './profiles/presets';
import { DEFAULT_AXIS_DIRECTION_BINDINGS, padButtons } from './testFixtures';
import { savedProfileToLogicalOptions } from './inputPersistence';
import { CombatInputRouter } from './combatInputRouter';
import type { DeviceRegistryView, DeviceSessionRecord } from './types';
import { PhysicalInputCapture } from './physicalCapture';
import { makeSnapshot } from './testFixtures';
import { applyDirectionCapture } from './directionCaptureApply';
import { validateProfile } from './profiles/validation';
import { DEFAULT_COMBO_OPTIONS, sanitizeComboOptions } from './profiles/types';

const CLASSIC = createClassic4Profile('cal', {
  a: 0,
  b: 1,
  c: 2,
  d: 3,
  ...DEFAULT_AXIS_DIRECTION_BINDINGS,
});

describe('FIX-01 calibration', () => {
  it('custom deadzone suppresses axis movement in logical session', () => {
    const session = new LogicalInputSession('s1', {
      normalization: {
        deadzone: 0.35,
        triggerActivate: 0.55,
        triggerRelease: 0.4,
        triggerButtonIndices: [],
      },
      combo: DEFAULT_COMBO_OPTIONS,
    });
    session.setProfile(CLASSIC);
    session.process(padButtons(8, [], undefined, 's1', 1), 0);
    const snap2 = makeSnapshot({
      sessionId: 's1',
      axes: [0.28, 0],
      buttons: Array.from({ length: 8 }, () => ({})),
      generation: 2,
    });
    session.process(snap2, 5);
    const frame = session.consumeEdges();
    assert.equal(frame.right, false);
    const snap3 = makeSnapshot({
      sessionId: 's1',
      axes: [0.5, 0],
      buttons: Array.from({ length: 8 }, () => ({})),
      generation: 3,
    });
    session.process(snap3, 10);
    assert.equal(session.consumeEdges().right, true);
  });

  it('custom combo window delays special recognition', () => {
    const sessionWide = new LogicalInputSession('s2', {
      normalization: {
        deadzone: 0.2,
        triggerActivate: 0.55,
        triggerRelease: 0.4,
        triggerButtonIndices: [],
      },
      combo: { comboWindowMs: 120 },
    });
    const sessionNarrow = new LogicalInputSession('s2n', {
      normalization: {
        deadzone: 0.2,
        triggerActivate: 0.55,
        triggerRelease: 0.4,
        triggerButtonIndices: [],
      },
      combo: { comboWindowMs: 80 },
    });
    sessionWide.setProfile(CLASSIC);
    sessionNarrow.setProfile(CLASSIC);
    for (const s of [sessionWide, sessionNarrow]) {
      s.process(padButtons(8, [], undefined, s.getSessionId(), 1), 0);
      s.process(padButtons(8, [0], undefined, s.getSessionId(), 2), 0);
    }
    const wide = sessionWide.process(padButtons(8, [0, 1], undefined, 's2', 3), 100);
    const narrow = sessionNarrow.process(padButtons(8, [0, 1], undefined, 's2n', 3), 100);
    assert.equal(wide.frame.special1Pressed, true);
    assert.equal(narrow.frame.special1Pressed, false);
  });

  it('P1 and P2 sessions keep independent calibration', () => {
    const s1 = new LogicalInputSession('p1', {
      normalization: { deadzone: 0.3, triggerActivate: 0.55, triggerRelease: 0.4, triggerButtonIndices: [] },
      combo: { comboWindowMs: 90 },
    });
    const s2 = new LogicalInputSession('p2', {
      normalization: { deadzone: 0.2, triggerActivate: 0.55, triggerRelease: 0.4, triggerButtonIndices: [] },
      combo: { comboWindowMs: 50 },
    });
    s1.setProfile(CLASSIC);
    s2.setProfile(CLASSIC);
    s1.process(padButtons(8, [], undefined, 'p1', 1), 0);
    s2.process(padButtons(8, [], undefined, 'p2', 1), 0);
    const buttons = Array.from({ length: 8 }, () => ({}));
    const mild = makeSnapshot({ sessionId: 'p1', axes: [0.25, 0], generation: 2, buttons });
    s1.process(mild, 5);
    assert.equal(s1.peek().right, false);
    const strong = makeSnapshot({ sessionId: 'p2', axes: [0.25, 0], generation: 2, buttons });
    s2.process(strong, 5);
    assert.equal(s2.peek().right, true);
  });

  it('saved profile options apply on router assignment', () => {
    const router = new CombatInputRouter({ mode: 'versus' });
    router.setAssignmentAllowed(true);
    const sid = 'sess-cal';
    const snap = padButtons(12, [], undefined, sid);
    const reg: DeviceRegistryView = {
      apiStatus: 'available',
      lastQueryMs: 0,
      lastError: null,
      connectedCount: 1,
      sessions: [
        {
          sessionId: sid,
          browserId: 'b',
          kind: 'gamepad',
          connectionState: 'connected',
          browserIndex: 0,
          capabilities: snap.capabilities,
          mapping: snap.mapping,
          connectedAtMs: 0,
          disconnectedAtMs: null,
          latestSnapshot: snap,
          latestSnapshotGeneration: 1,
        } satisfies DeviceSessionRecord,
      ],
      generation: 1,
    };
    const savedOpts = savedProfileToLogicalOptions(
      {
        schemaVersion: 1,
        id: 'c',
        name: 'C',
        kind: 'classic4',
        bindings: CLASSIC.bindings,
        normalization: {
          deadzone: 0.35,
          triggerActivate: 0.55,
          triggerRelease: 0.4,
          triggerButtonIndices: [],
        },
        combo: { comboWindowMs: 120 },
      },
      CLASSIC
    );
    assert.ok(
      router.queueGamepadWithProfile(1, sid, CLASSIC, reg, savedOpts)
    );
    router.confirmPendingAssignment(reg);
    router.onMatchBegin();
    router.ingestRuntimePublication({
      kind: 'snapshot',
      sessionId: sid,
      snapshot: makeSnapshot({ sessionId: sid, axes: [0.28, 0], generation: 2 }),
      timestampMs: 1,
    });
    assert.equal(router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null).right, false);
  });

  it('changing calibration clears residual edges', () => {
    const session = new LogicalInputSession('s3', {
      normalization: {
        deadzone: 0.2,
        triggerActivate: 0.55,
        triggerRelease: 0.4,
        triggerButtonIndices: [],
      },
      combo: DEFAULT_COMBO_OPTIONS,
    });
    session.setProfile(CLASSIC);
    session.process(padButtons(8, [0], undefined, 's3', 1), 0);
    session.setLogicalOptions({
      normalization: {
        deadzone: 0.25,
        triggerActivate: 0.55,
        triggerRelease: 0.4,
        triggerButtonIndices: [],
      },
      combo: sanitizeComboOptions({ comboWindowMs: 100 }),
    });
    assert.equal(session.consumeEdges().punchPressed, false);
  });
});

describe('FIX-02 directional capture', () => {
  it('captures positive axis deflection', () => {
    const cap = new PhysicalInputCapture(0.2);
    const idle = makeSnapshot({ sessionId: 's', axes: [0, 0] });
    cap.start('s', idle, { kind: 'axis_direction', field: 'right' });
    cap.forceListen();
    const pos = makeSnapshot({ sessionId: 's', axes: [0.9, 0], generation: 2 });
    const r = cap.onSnapshot(pos);
    assert.deepEqual(r, { kind: 'axis', axis: 0, direction: 'positive', invert: false });
  });

  it('captures negative axis deflection', () => {
    const cap = new PhysicalInputCapture(0.2);
    cap.start('s', makeSnapshot({ sessionId: 's', axes: [0, 0] }), { kind: 'axis_direction', field: 'left' });
    cap.forceListen();
    const r = cap.onSnapshot(makeSnapshot({ sessionId: 's', axes: [-0.85, 0], generation: 2 }));
    assert.deepEqual(r, { kind: 'axis', axis: 0, direction: 'negative', invert: false });
  });

  it('maps inverted stick to invertHorizontal', () => {
    const b = applyDirectionCapture(
      { ...DEFAULT_AXIS_DIRECTION_BINDINGS },
      'right',
      { kind: 'axis', axis: 0, direction: 'negative', invert: false }
    );
    assert.equal(b.invertHorizontal, true);
    assert.equal(b.axisHorizontal, 0);
  });

  it('persists polarity through bindings merge', () => {
    const b = applyDirectionCapture(
      { ...DEFAULT_AXIS_DIRECTION_BINDINGS },
      'up',
      { kind: 'axis', axis: 1, direction: 'positive', invert: false }
    );
    assert.equal(b.axisVertical, 1);
    assert.equal(b.invertVertical, true);
  });

  it('allows opposite directions on same axis index', () => {
    let b = applyDirectionCapture({ ...DEFAULT_AXIS_DIRECTION_BINDINGS }, 'left', {
      kind: 'axis',
      axis: 0,
      direction: 'negative',
      invert: false,
    });
    b = applyDirectionCapture(b, 'right', {
      kind: 'axis',
      axis: 0,
      direction: 'positive',
      invert: false,
    });
    assert.equal(b.axisHorizontal, 0);
    const p = createClassic4Profile('axis-ok', { a: 0, b: 1, c: 2, d: 3, ...b });
    assert.equal(validateProfile(p, { buttonCount: 8, axisCount: 2 }).valid, true);
  });

  it('rejects conflicting dpad directions in validation', () => {
    const p = createClassic4Profile('bad', {
      a: 0,
      b: 1,
      c: 2,
      d: 3,
      dpadUp: 5,
      dpadDown: 5,
      ...DEFAULT_AXIS_DIRECTION_BINDINGS,
    });
    const v = validateProfile(p, { buttonCount: 12, axisCount: 2 });
    assert.equal(v.valid, false);
  });
});