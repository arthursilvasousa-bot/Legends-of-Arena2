import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  releaseAutoConnectLease,
  resetAutoConnectGuardForTests,
  tryAcquireAutoConnect,
} from './autoConnectGuard';

describe('autoConnectGuard', () => {
  beforeEach(() => {
    resetAutoConnectGuardForTests();
  });

  it('allows only one lease until release', () => {
    assert.equal(tryAcquireAutoConnect(), true);
    assert.equal(tryAcquireAutoConnect(), false);
    releaseAutoConnectLease();
    assert.equal(tryAcquireAutoConnect(), true);
  });
});