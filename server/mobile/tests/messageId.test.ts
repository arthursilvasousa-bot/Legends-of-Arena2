import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const staticDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../static');

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function loadMessageId(cryptoImpl: Record<string, unknown>): { createMessageId: () => string } {
  const sandbox: Record<string, unknown> = {
    crypto: cryptoImpl,
    globalThis: null as unknown,
    window: null as unknown,
    module: { exports: {} as Record<string, unknown> },
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(path.join(staticDir, 'messageId.js'), 'utf8'), sandbox);
  const mod = sandbox.module as { exports: unknown };
  const api = (sandbox.MobileMessageId ?? mod.exports) as { createMessageId: () => string };
  return api;
}

describe('messageId (served static)', () => {
  it('uses randomUUID when available', () => {
    const api = loadMessageId({
      randomUUID: () => '11111111-1111-4111-8111-111111111111',
    });
    assert.equal(api.createMessageId(), '11111111-1111-4111-8111-111111111111');
  });

  it('falls back to getRandomValues when randomUUID is missing (insecure HTTP LAN)', () => {
    const api = loadMessageId({
      getRandomValues: (a: Uint8Array) => {
        for (let i = 0; i < a.length; i += 1) a[i] = (i * 17 + 3) & 0xff;
        return a;
      },
    });
    const id = api.createMessageId();
    assert.match(id, UUID_V4);
  });

  it('falls back when randomUUID throws (Secure Context unavailable)', () => {
    const api = loadMessageId({
      randomUUID: () => {
        throw new TypeError('randomUUID is not available in insecure contexts');
      },
      getRandomValues: (a: Uint8Array) => {
        a.fill(0xab);
        a[0] = 0x01;
        return a;
      },
    });
    const id = api.createMessageId();
    assert.match(id, UUID_V4);
  });

  it('throws SECURE_RANDOM_UNAVAILABLE when no CSPRNG exists', () => {
    const api = loadMessageId({});
    assert.throws(() => api.createMessageId(), /SECURE_RANDOM_UNAVAILABLE/);
  });
});