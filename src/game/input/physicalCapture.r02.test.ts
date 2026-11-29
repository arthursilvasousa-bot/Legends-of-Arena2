import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PhysicalInputCapture } from './physicalCapture';
import { applyDirectionCapture } from './directionCaptureApply';
import { DEFAULT_AXIS_DIRECTION_BINDINGS, makeSnapshot } from './testFixtures';
import type { DirectionCaptureField } from './directionCaptureApply';

function captureAndApply(
  field: DirectionCaptureField,
  axes: number[],
  generation = 2
) {
  const cap = new PhysicalInputCapture(0.2);
  const idle = makeSnapshot({ sessionId: 'inv', axes: [0, 0] });
  cap.start('inv', idle, { kind: 'axis_direction', field });
  cap.forceListen();
  const snap = makeSnapshot({ sessionId: 'inv', axes, generation });
  const result = cap.onSnapshot(snap);
  assert.ok(result && result !== 'disconnected' && result.kind === 'axis');
  return applyDirectionCapture({ ...DEFAULT_AXIS_DIRECTION_BINDINGS }, field, result);
}

describe('physicalCapture R02 inverted axis polarity', () => {
  it('right with negative physical axis sets invertHorizontal', () => {
    const b = captureAndApply('right', [-0.9, 0]);
    assert.equal(b.axisHorizontal, 0);
    assert.equal(b.invertHorizontal, true);
  });

  it('left with positive physical axis sets invertHorizontal', () => {
    const b = captureAndApply('left', [0.85, 0]);
    assert.equal(b.axisHorizontal, 0);
    assert.equal(b.invertHorizontal, true);
  });

  it('up with positive physical axis sets invertVertical', () => {
    const b = captureAndApply('up', [0, 0.88]);
    assert.equal(b.axisVertical, 1);
    assert.equal(b.invertVertical, true);
  });

  it('down with negative physical axis sets invertVertical', () => {
    const b = captureAndApply('down', [0, -0.88]);
    assert.equal(b.axisVertical, 1);
    assert.equal(b.invertVertical, true);
  });
});