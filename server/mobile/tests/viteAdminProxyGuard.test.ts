import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { allowViteMobileAdminProxy } from '../viteAdminProxyGuard';

describe('vite admin proxy guard', () => {
  it('allows loopback clients only', () => {
    assert.equal(allowViteMobileAdminProxy('127.0.0.1'), true);
    assert.equal(allowViteMobileAdminProxy('::1'), true);
    assert.equal(allowViteMobileAdminProxy('::ffff:127.0.0.1'), true);
    assert.equal(allowViteMobileAdminProxy('192.168.101.15'), false);
    assert.equal(allowViteMobileAdminProxy('::ffff:192.168.1.10'), false);
  });
});