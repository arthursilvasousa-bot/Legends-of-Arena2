import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CombatInputRouter } from './combatInputRouter';
import { createClassic4Profile, createSixProfile, MODERN_PROFILE } from './profiles/presets';
import { savedProfileToController } from './inputPersistence';
import { DEFAULT_AXIS_DIRECTION_BINDINGS, makeSnapshot, padButtons } from './testFixtures';
import { recommendModernProfile } from './profiles/validation';
import type { DeviceRegistryView, DeviceSessionRecord } from './types';

function sessionRecord(
  sessionId: string,
  snapshot: ReturnType<typeof makeSnapshot>,
  state: 'connected' | 'disconnected' = 'connected'
): DeviceSessionRecord {
  return {
    sessionId,
    browserId: `bid-${sessionId}`,
    kind: 'gamepad',
    connectionState: state,
    browserIndex: 0,
    capabilities: snapshot.capabilities,
    mapping: snapshot.mapping,
    connectedAtMs: 0,
    disconnectedAtMs: state === 'disconnected' ? 100 : null,
    latestSnapshot: state === 'connected' ? snapshot : null,
    latestSnapshotGeneration: snapshot.snapshotGeneration,
  };
}

function registryView(sessions: DeviceSessionRecord[]): DeviceRegistryView {
  return {
    apiStatus: 'available',
    lastQueryMs: 0,
    lastError: null,
    connectedCount: sessions.length,
    sessions,
    generation: 1,
  };
}

describe('gamepad config integration', () => {
  it('assigns saved classic4 to P1 when paused', () => {
    const router = new CombatInputRouter({ mode: 'versus' });
    router.onMatchBegin();
    router.setAssignmentAllowed(true);
    const sid = 'sess-c4';
    const snap = padButtons(12, [], undefined, sid);
    const reg = registryView([sessionRecord(sid, snap)]);
    const profile = createClassic4Profile('saved-c4', {
      a: 8,
      b: 9,
      c: 10,
      d: 11,
      ...DEFAULT_AXIS_DIRECTION_BINDINGS,
    });
    assert.equal(router.queueGamepadWithProfile(1, sid, profile, reg), true);
    assert.equal(router.confirmPendingAssignment(reg), true);
    assert.equal(router.getSlotAssignment(1).profile?.id, 'saved-c4');
  });

  it('assigns saved profile to P2 in versus', () => {
    const router = new CombatInputRouter({ mode: 'versus' });
    router.setAssignmentAllowed(true);
    const sid = 'sess-p2';
    const reg = registryView([sessionRecord(sid, padButtons(12, [], undefined, sid))]);
    const profile = createSixProfile('six-save', {
      b1: 0,
      b2: 1,
      b3: 2,
      b4: 3,
      b5: 4,
      b6: 5,
      ...DEFAULT_AXIS_DIRECTION_BINDINGS,
    });
    assert.equal(router.queueGamepadWithProfile(2, sid, profile, reg), true);
    router.confirmPendingAssignment(reg);
    assert.equal(router.getSlotAssignment(2).source, 'gamepad');
  });

  it('blocks P2 gamepad in arcade', () => {
    const router = new CombatInputRouter({ mode: 'arcade' });
    router.setAssignmentAllowed(true);
    const sid = 'sess-arc';
    const reg = registryView([sessionRecord(sid, padButtons(16, [], undefined, sid))]);
    assert.equal(
      router.queueGamepadWithProfile(2, sid, MODERN_PROFILE, reg),
      false
    );
  });

  it('suspends combat ingestion during configuration', () => {
    const router = new CombatInputRouter({ mode: 'versus' });
    router.onMatchBegin();
    router.setInputSuspended(true);
    const sid = 'sess-ingest';
    const reg = registryView([sessionRecord(sid, padButtons(16, [], undefined, sid))]);
    void reg;
    router.applyProfileToSlotAfterConfig(1, sid, MODERN_PROFILE);
    router.ingestRuntimePublication({
      kind: 'snapshot',
      sessionId: sid,
      snapshot: padButtons(16, [9], undefined, sid, 2),
      timestampMs: 10,
    });
    const input = router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
    assert.equal(input.punchPressed, false);
    router.setInputSuspended(false);
  });

  it('modern recommended only with standard mapping and capabilities', () => {
    const std = makeSnapshot({ mapping: 'standard', buttons: Array.from({ length: 16 }, () => ({})), axes: [0, 0] });
    assert.ok(recommendModernProfile(std));
    const unk = makeSnapshot({ mapping: 'unknown', buttons: Array.from({ length: 16 }, () => ({})), axes: [0, 0] });
    assert.equal(recommendModernProfile(unk), null);
  });

  it('savedProfileToController builds custom profile', () => {
    const profile = savedProfileToController({
      schemaVersion: 1,
      id: 'custom-1',
      name: 'Custom',
      kind: 'custom',
      bindings: { punch: 0, kick: 1, ...DEFAULT_AXIS_DIRECTION_BINDINGS },
      normalization: { deadzone: 0.2, triggerActivate: 0.55, triggerRelease: 0.4, triggerButtonIndices: [] },
      combo: { comboWindowMs: 80 },
    });
    assert.equal(profile?.kind, 'custom');
  });

  it('applyProfileToSlotAfterConfig clears pending combat edges', () => {
    const router = new CombatInputRouter({ mode: 'versus' });
    router.onMatchBegin();
    const sid = 'sess-rearm';
    const profile = createClassic4Profile('c', { a: 0, b: 1, c: 2, d: 3, ...DEFAULT_AXIS_DIRECTION_BINDINGS });
    router.applyProfileToSlotAfterConfig(1, sid, profile);
    router.ingestRuntimePublication({
      kind: 'snapshot',
      sessionId: sid,
      snapshot: padButtons(12, [0], undefined, sid, 1),
      timestampMs: 1,
    });
    router.applyProfileToSlotAfterConfig(1, sid, profile);
    const input = router.buildPlayerInput(1, new Set(), { p1: {}, p2: {} }, null);
    assert.equal(input.punchPressed, false);
  });

  it('keyboard remains available when P1 uses gamepad', () => {
    const router = new CombatInputRouter({ mode: 'versus' });
    router.setAssignmentAllowed(true);
    const sid = 'sess-kb';
    const reg = registryView([sessionRecord(sid, padButtons(12, [], undefined, sid))]);
    router.queueGamepadWithProfile(1, sid, createClassic4Profile('c', { a: 0, b: 1, c: 2, d: 3, ...DEFAULT_AXIS_DIRECTION_BINDINGS }), reg);
    router.confirmPendingAssignment(reg);
    assert.equal(router.usesGamepad(1), true);
    router.assignKeyboard(1);
    assert.equal(router.usesGamepad(1), false);
    const queues = { p1: { punchPressed: true }, p2: {} };
    const kb = router.buildPlayerInput(1, new Set(), queues, null);
    assert.equal(typeof kb.punchPressed, 'boolean');
  });

  it('resolves non-standard Bluetooth DualSense/Xbox controllers (mapping="") via compatible fallback', () => {
    const router = new CombatInputRouter({ mode: 'arcade' });
    const sid = 'sess-bt-nonstd';
    const btSnap = makeSnapshot({
      sessionId: sid,
      mapping: '',
      buttons: Array.from({ length: 15 }, () => ({})),
      axes: [0, 0, -1, 0, 0, -1],
    });
    const rec = {
      ...sessionRecord(sid, btSnap),
      browserId: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)',
    };
    const reg = registryView([rec]);
    const pub = router.getPublicView(reg);
    assert.equal(pub.availableSessions.length, 1);
    assert.equal(pub.availableSessions[0].profileAccepted, true);
    assert.equal(pub.availableSessions[0].recommendedModern, false);
    assert.match(pub.availableSessions[0].label, /PS5 DualSense/);
    assert.equal(router.queueGamepadAssignment(1, sid, reg), true);
    assert.equal(router.confirmPendingAssignment(reg), true);
    assert.equal(router.usesGamepad(1), true);
  });

  it('rejects insufficient unknown controllers consistently in getPublicView and queueGamepadAssignment', () => {
    const router = new CombatInputRouter({ mode: 'arcade' });
    const sid = 'sess-unk-small';
    const unkSnap = makeSnapshot({
      sessionId: sid,
      mapping: 'unknown',
      buttons: Array.from({ length: 2 }, () => ({})),
      axes: [],
    });
    const reg = registryView([sessionRecord(sid, unkSnap)]);
    const pub = router.getPublicView(reg);
    assert.equal(pub.availableSessions[0].profileAccepted, false);
    assert.equal(router.queueGamepadAssignment(1, sid, reg), false);
  });
});