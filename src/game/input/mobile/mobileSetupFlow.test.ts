import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { MobileSetupFlow } from './mobileSetupFlow';

describe('mobileSetupFlow', () => {
  let flow: MobileSetupFlow;

  beforeEach(() => {
    flow = new MobileSetupFlow();
    flow.resetForTests();
  });

  it('advances to second phone after P1 connected in two-phone mode', () => {
    flow.setPhoneCount(2, false);
    flow.startStep(1);
    assert.equal(flow.getSnapshot().targetSlot, 1);
    flow.onAssigned(1, 'remote-a');
    assert.equal(flow.shouldAdvanceToSecondPhone(false), true);
    assert.equal(flow.nextPhoneStep(), 2);
  });

  it('rejects reusing the same remote for another slot', () => {
    flow.setPhoneCount(2, false);
    flow.onAssigned(1, 'remote-a');
    const ok = flow.onAssigned(2, 'remote-a');
    assert.equal(ok, false);
  });
});