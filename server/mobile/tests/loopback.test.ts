import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isLoopbackHttpHost, isLoopbackRemoteAddress } from '../loopback';

describe('loopback guards', () => {
  it('accepts localhost Host and loopback remote', () => {
    assert.equal(isLoopbackHttpHost('127.0.0.1:3001'), true);
    assert.equal(isLoopbackHttpHost('localhost:3001'), true);
    assert.equal(isLoopbackHttpHost('192.168.1.1:3001'), false);
    assert.equal(isLoopbackRemoteAddress('127.0.0.1'), true);
    assert.equal(isLoopbackRemoteAddress('::ffff:127.0.0.1'), true);
    assert.equal(isLoopbackRemoteAddress('192.168.1.1'), false);
  });
});