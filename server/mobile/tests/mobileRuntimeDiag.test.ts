import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const staticDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../static');

describe('mobileRuntimeDiag.js', () => {
  it('loads and snapshots without randomUUID', () => {
    const sandbox: Record<string, unknown> = {
      localStorage: { getItem: () => '1' },
      location: { search: '', hash: '', protocol: 'http:', host: '192.168.1.1:3001' },
      console: { info: () => {} },
      setInterval: () => 1,
      clearInterval: () => {},
      document: { createElement: () => ({ classList: { remove: () => {} } }) },
      globalThis: null as unknown,
      window: null as unknown,
    };
    sandbox.globalThis = sandbox;
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(readFileSync(path.join(staticDir, 'mobileRuntimeDiag.js'), 'utf8'), sandbox);
    const api = sandbox.MobileRuntimeDiag as {
      init: (el: unknown) => boolean;
      snapshot: () => { enabled: boolean; boundButtons: number };
      noteFrameSent: (seq: number, q: number) => void;
    };
    assert.equal(api.init({ classList: { remove: () => {} } }), true);
    api.noteFrameSent(1, 0);
    const snap = api.snapshot();
    assert.equal(snap.enabled, true);
    assert.equal(snap.boundButtons, 0);
  });
});