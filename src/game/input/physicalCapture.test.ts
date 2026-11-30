import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PhysicalInputCapture } from './physicalCapture';
import { makeSnapshot, padButtons } from './testFixtures';

describe('PhysicalInputCapture', () => {
  it('ignores button held before capture until release', () => {
    const cap = new PhysicalInputCapture(0.2);
    const held = padButtons(8, [2], undefined, 'sess-a');
    cap.start('sess-a', held, { kind: 'button', field: 'a' });
    assert.equal(cap.getState(), 'wait_release');
    const stillHeld = padButtons(8, [2], undefined, 'sess-a', 2);
    assert.equal(cap.onSnapshot(stillHeld), null);
    const released = padButtons(8, [], undefined, 'sess-a', 3);
    cap.onSnapshot(released);
    assert.equal(cap.getState(), 'listen');
    const press = padButtons(8, [5], undefined, 'sess-a', 4);
    const result = cap.onSnapshot(press);
    assert.deepEqual(result, { kind: 'button', index: 5 });
  });

  it('captures rising button after listen', () => {
    const cap = new PhysicalInputCapture();
    const idle = padButtons(6, [], undefined, 'sess-b');
    cap.start('sess-b', idle, { kind: 'button', field: 'b' });
    cap.forceListen();
    assert.equal(cap.onSnapshot(idle), null);
    const press = padButtons(6, [1], undefined, 'sess-b', 2);
    assert.deepEqual(cap.onSnapshot(press), { kind: 'button', index: 1 });
  });

  it('captures axis when exceeding deadzone', () => {
    const cap = new PhysicalInputCapture(0.2);
    const idle = makeSnapshot({ sessionId: 'sess-c', axes: [0, 0] });
    cap.start('sess-c', idle, { kind: 'axis', field: 'axisHorizontal', direction: 'positive' });
    cap.forceListen();
    const snap = makeSnapshot({ sessionId: 'sess-c', axes: [0.85, 0], generation: 2 });
    assert.deepEqual(cap.onSnapshot(snap), {
      kind: 'axis',
      axis: 0,
      direction: 'positive',
      invert: false,
    });
  });

  it('ignores analog noise below deadzone', () => {
    const cap = new PhysicalInputCapture(0.2);
    const snap = makeSnapshot({ sessionId: 'sess-d', axes: [0.05, 0] });
    cap.start('sess-d', snap, { kind: 'axis', field: 'axisHorizontal', direction: 'positive' });
    cap.forceListen();
    assert.equal(cap.onSnapshot(snap), null);
  });

  it('ignores snapshots from other devices', () => {
    const cap = new PhysicalInputCapture();
    const snap = padButtons(4, [0], undefined, 'other');
    cap.start('sess-e', padButtons(4, [], undefined, 'sess-e'), { kind: 'button', field: 'a' });
    cap.forceListen();
    assert.equal(cap.onSnapshot(snap), null);
  });

  it('cancel leaves idle state', () => {
    const cap = new PhysicalInputCapture();
    cap.start('sess-f', padButtons(4), { kind: 'button', field: 'a' });
    cap.cancel();
    assert.equal(cap.getState(), 'idle');
    assert.equal(cap.onSnapshot(padButtons(4, [0])), null);
  });

  it('waits for axis neutral before listen', () => {
    const cap = new PhysicalInputCapture(0.2);
    const held = makeSnapshot({ sessionId: 'sess-h', axes: [0.9, 0] });
    cap.start('sess-h', held, { kind: 'axis_direction', field: 'right' });
    assert.equal(cap.getState(), 'wait_release');
    const still = makeSnapshot({ sessionId: 'sess-h', axes: [0.9, 0], generation: 2 });
    assert.equal(cap.onSnapshot(still), null);
    const neutral = makeSnapshot({ sessionId: 'sess-h', axes: [0, 0], generation: 3 });
    cap.onSnapshot(neutral);
    assert.equal(cap.getState(), 'listen');
  });

  it('captures dpad button binding', () => {
    const cap = new PhysicalInputCapture();
    const idle = padButtons(16, [], undefined, 'sess-g');
    cap.start('sess-g', idle, { kind: 'dpad', field: 'dpadUp' });
    cap.forceListen();
    const press = padButtons(16, [12], undefined, 'sess-g', 2);
    assert.deepEqual(cap.onSnapshot(press), { kind: 'dpad', index: 12 });
  });

  it('captures button without deadlocking when Bluetooth analog triggers rest at -1', () => {
    const cap = new PhysicalInputCapture(0.2);
    const btResting = makeSnapshot({
      sessionId: 'sess-bt',
      axes: [0, 0, -1, 0, 0, -1],
      buttons: Array.from({ length: 14 }, () => ({})),
    });
    cap.start('sess-bt', btResting, { kind: 'button', field: 'punch' });
    cap.onSnapshot({ ...btResting, snapshotGeneration: 2 });
    assert.equal(cap.getState(), 'listen');
    const press = makeSnapshot({
      sessionId: 'sess-bt',
      axes: [0, 0, -1, 0, 0, -1],
      buttons: Array.from({ length: 14 }, (_, i) => (i === 0 ? { pressed: true, value: 1 } : {})),
      generation: 3,
    });
    assert.deepEqual(cap.onSnapshot(press), { kind: 'button', index: 0 });
  });

  it('promotes steady -1 trigger rest axis baseline during axis capture instead of deadlocking', () => {
    const cap = new PhysicalInputCapture(0.2);
    const btResting = makeSnapshot({
      sessionId: 'sess-bt-ax',
      axes: [0, 0, -1, -1],
      buttons: Array.from({ length: 14 }, () => ({})),
    });
    cap.start('sess-bt-ax', btResting, { kind: 'axis_direction', field: 'right' });
    assert.equal(cap.getState(), 'wait_release');
    for (let g = 2; g <= 12; g++) {
      cap.onSnapshot(
        makeSnapshot({
          sessionId: 'sess-bt-ax',
          axes: [0, 0, -1, -1],
          buttons: Array.from({ length: 14 }, () => ({})),
          generation: g,
        })
      );
    }
    assert.equal(cap.getState(), 'listen');
    const moveRight = makeSnapshot({
      sessionId: 'sess-bt-ax',
      axes: [0.9, 0, -1, -1],
      buttons: Array.from({ length: 14 }, () => ({})),
      generation: 13,
    });
    assert.deepEqual(cap.onSnapshot(moveRight), {
      kind: 'axis',
      axis: 0,
      direction: 'positive',
      invert: false,
    });
  });
});