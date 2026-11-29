import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyInputFrame,
  bumpAssignmentGeneration,
  checkInputTimeout,
  createInputRelayState,
  isNeutralInput,
} from '../inputRelay';
import { NEUTRAL_EDGES, NEUTRAL_HELD } from './helpers';

describe('inputRelay', () => {
  it('rejects stale and duplicate seq within generation', () => {
    const s = createInputRelayState('s1');
    s.assignedSlot = 1;
    s.authorized = true;
    bumpAssignmentGeneration(s, 100);
    s.awaitingRearm = false;
    const held = { ...NEUTRAL_HELD, right: true };
    const edges = { ...NEUTRAL_EDGES, punchPressed: true };
    assert.equal(applyInputFrame(s, 1, 1, held, edges, 100, true).ok, true);
    assert.equal(applyInputFrame(s, 1, 1, held, edges, 101, true).ok, false);
    assert.equal(applyInputFrame(s, 1, 0, held, edges, 102, true).ok, false);
  });

  it('rejects wrong generation and requires neutral rearm', () => {
    const s = createInputRelayState('s1');
    s.assignedSlot = 1;
    s.authorized = true;
    bumpAssignmentGeneration(s, 50);
    const held = { ...NEUTRAL_HELD, right: true };
    const edges = NEUTRAL_EDGES;
    assert.equal(applyInputFrame(s, 1, 0, held, edges, 60, false).ok, false);
    assert.equal(applyInputFrame(s, 1, 0, NEUTRAL_HELD, NEUTRAL_EDGES, 61, false).ok, true);
    assert.equal(applyInputFrame(s, 2, 1, held, edges, 62, false).ok, false);
  });

  it('input timeout starts at assignment without first input', () => {
    const s = createInputRelayState('s2');
    s.assignedSlot = 1;
    s.authorized = true;
    s.transportConnected = true;
    bumpAssignmentGeneration(s, 0);
    s.awaitingRearm = true;
    assert.equal(checkInputTimeout(s, 400, 500), false);
    s.awaitingRearm = false;
    assert.equal(checkInputTimeout(s, 501, 500), true);
    assert.equal(s.inputSuspended, true);
    assert.ok(isNeutralInput({ ...s.held }, { ...s.edges }));
  });
});