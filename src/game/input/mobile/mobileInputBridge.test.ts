import test from 'node:test';
import assert from 'node:assert/strict';
import { MobileInputBridge } from './mobileInputBridge';
import { EMPTY_MOBILE_EDGES, EMPTY_MOBILE_HELD } from './types';

test('rejects stale generation and consumes edges once', () => {
  let t = 1000;
  const bridge = new MobileInputBridge({ clock: () => t });
  bridge.registerAssignment(1, 'sess-a', 2);
  assert.ok(
    bridge.ingestRelay({
      remoteSessionId: 'sess-a',
      slot: 1,
      assignmentGeneration: 2,
      seq: 0,
      held: EMPTY_MOBILE_HELD,
      edges: EMPTY_MOBILE_EDGES,
    })
  );
  assert.ok(
    bridge.ingestRelay({
      remoteSessionId: 'sess-a',
      slot: 1,
      assignmentGeneration: 2,
      seq: 1,
      held: { ...EMPTY_MOBILE_HELD, right: true },
      edges: { ...EMPTY_MOBILE_EDGES, punchPressed: true },
    })
  );
  const a = bridge.consumePlayerInput(1);
  assert.equal(a.right, true);
  assert.equal(a.punchPressed, true);
  const b = bridge.consumePlayerInput(1);
  assert.equal(b.punchPressed, false);
  assert.equal(
    bridge.ingestRelay({
      remoteSessionId: 'sess-a',
      slot: 1,
      assignmentGeneration: 1,
      seq: 2,
      held: EMPTY_MOBILE_HELD,
      edges: EMPTY_MOBILE_EDGES,
    }),
    false
  );
});

test('transport liveness extends watchdog while ingest blocked', () => {
  let t = 0;
  const bridge = new MobileInputBridge({ clock: () => t });
  const events: string[] = [];
  bridge.subscribe((e) => events.push(e.reason));
  bridge.registerAssignment(1, 's1', 1);
  bridge.ingestRelay({
    remoteSessionId: 's1',
    slot: 1,
    assignmentGeneration: 1,
    seq: 0,
    held: EMPTY_MOBILE_HELD,
    edges: EMPTY_MOBILE_EDGES,
  });
  t = 400;
  bridge.touchTransportLiveness(1);
  t = 600;
  bridge.runWatchdog(t);
  assert.equal(events.includes('watchdog'), false);
  t = 950;
  bridge.runWatchdog(t);
  assert.ok(events.includes('watchdog'));
});

test('watchdog fires after 500ms without valid frames', () => {
  let t = 0;
  const bridge = new MobileInputBridge({ clock: () => t });
  const events: string[] = [];
  bridge.subscribe((e) => events.push(e.reason));
  bridge.registerAssignment(1, 's1', 1);
  bridge.ingestRelay({
    remoteSessionId: 's1',
    slot: 1,
    assignmentGeneration: 1,
    seq: 0,
    held: EMPTY_MOBILE_HELD,
    edges: EMPTY_MOBILE_EDGES,
  });
  bridge.ingestRelay({
    remoteSessionId: 's1',
    slot: 1,
    assignmentGeneration: 1,
    seq: 1,
    held: { ...EMPTY_MOBILE_HELD, left: true },
    edges: EMPTY_MOBILE_EDGES,
  });
  t = 600;
  bridge.runWatchdog(t);
  assert.ok(events.includes('watchdog'));
  assert.equal(bridge.consumePlayerInput(1).left, false);
});

test('navigation drain maps punch to confirm in menu mode', () => {
  const bridge = new MobileInputBridge({ clock: () => 1000 });
  bridge.registerAssignment(1, 'remote-a', 1);
  bridge.ingestRelay({
    remoteSessionId: 'remote-a',
    slot: 1,
    assignmentGeneration: 1,
    seq: 0,
    held: EMPTY_MOBILE_HELD,
    edges: EMPTY_MOBILE_EDGES,
  });
  bridge.ingestRelay({
    remoteSessionId: 'remote-a',
    slot: 1,
    assignmentGeneration: 1,
    seq: 1,
    held: EMPTY_MOBILE_HELD,
    edges: { ...EMPTY_MOBILE_EDGES, punchPressed: true },
  });
  const drained = bridge.drainNavigationInput(1, { menuMode: true, allowDirectionNav: true });
  assert.equal(drained?.confirm, true);
  const combat = bridge.consumePlayerInput(1);
  assert.equal(combat.punchPressed, false);
});

test('navigation drain routes start to pause in combat mode', () => {
  const bridge = new MobileInputBridge({ clock: () => 1000 });
  bridge.registerAssignment(1, 'remote-b', 1);
  bridge.ingestRelay({
    remoteSessionId: 'remote-b',
    slot: 1,
    assignmentGeneration: 1,
    seq: 0,
    held: EMPTY_MOBILE_HELD,
    edges: EMPTY_MOBILE_EDGES,
  });
  bridge.ingestRelay({
    remoteSessionId: 'remote-b',
    slot: 1,
    assignmentGeneration: 1,
    seq: 1,
    held: EMPTY_MOBILE_HELD,
    edges: { ...EMPTY_MOBILE_EDGES, startPressed: true },
  });
  const drained = bridge.drainNavigationInput(1, { menuMode: false, allowDirectionNav: false });
  assert.equal(drained?.pauseRequest, true);
  assert.equal(drained?.confirm, false);
  assert.equal(bridge.consumePauseRequest(), true);
});

test('S3 edge sets held until release frame', () => {
  const bridge = new MobileInputBridge();
  bridge.registerAssignment(2, 's2', 1);
  bridge.ingestRelay({
    remoteSessionId: 's2',
    slot: 2,
    assignmentGeneration: 1,
    seq: 0,
    held: EMPTY_MOBILE_HELD,
    edges: EMPTY_MOBILE_EDGES,
  });
  bridge.ingestRelay({
    remoteSessionId: 's2',
    slot: 2,
    assignmentGeneration: 1,
    seq: 1,
    held: { ...EMPTY_MOBILE_HELD, special3Held: true },
    edges: { ...EMPTY_MOBILE_EDGES, special3Pressed: true },
  });
  const input = bridge.consumePlayerInput(2);
  assert.equal(input.special3Pressed, true);
  assert.equal(input.special3Held, true);
});