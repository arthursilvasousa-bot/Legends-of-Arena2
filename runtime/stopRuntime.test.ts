import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyGameProcess } from './stopRuntime';

test('verifyGameProcess rejects unrelated pid', () => {
  assert.equal(verifyGameProcess(process.pid, '/opt/legends-of-the-arena'), false);
});