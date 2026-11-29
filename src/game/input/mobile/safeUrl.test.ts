import test from 'node:test';
import assert from 'node:assert/strict';
import { isForbiddenNavigationScheme, parseHttpUrl, parseWebSocketUrl } from './safeUrl';

test('rejects file scheme', () => {
  assert.equal(isForbiddenNavigationScheme('file:///etc/passwd'), true);
  assert.equal(parseHttpUrl('file:///tmp'), null);
  assert.equal(parseWebSocketUrl('file:///ws'), null);
});

test('accepts http and ws', () => {
  assert.ok(parseHttpUrl('http://192.168.1.1:3001/mobile/'));
  assert.ok(parseWebSocketUrl('ws://127.0.0.1:3001/ws'));
});