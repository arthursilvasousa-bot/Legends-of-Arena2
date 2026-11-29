import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, URLSearchParams } from 'node:url';
import WebSocket from 'ws';
import { MobileHostServer } from '../server';
import { resolveConfigFromEnv } from '../configuration';
import { NEUTRAL_EDGES, NEUTRAL_HELD, sendEnvelope, waitMessage, waitOpen } from './helpers';

const staticDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../static');
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('controller.js insecure HTTP LAN', () => {
  it('served controller.js does not call crypto.randomUUID directly', () => {
    const src = readFileSync(path.join(staticDir, 'controller.js'), 'utf8');
    assert.equal(src.includes('crypto.randomUUID'), false);
  });

  it('sends pair.request when randomUUID is unavailable (VM harness)', async () => {
    const sent: string[] = [];
    let pairClick: (() => void) | undefined;
    const els = new Map<string, Record<string, unknown>>();
    const mk = (id: string) => {
      const el: Record<string, unknown> = {
        id,
        className: '',
        textContent: '',
        value: id === 'pair-code' ? 'ABCD1234' : id === 'device-label' ? 'Celular' : '',
        dataset: {},
        classList: { add() {}, remove() {}, toggle() {} },
        addEventListener(type: string, fn: () => void) {
          if (id === 'btn-pair' && type === 'click') pairClick = fn;
        },
        setPointerCapture() {},
        querySelectorAll: () => [],
      };
      els.set(id, el);
      return el;
    };
    [
      'app',
      'status-text',
      'conn-indicator',
      'slot-badge',
      'pair-panel',
      'wait-panel',
      'assign-panel',
      'lost-panel',
      'portrait-hint',
      'controls',
      'banner',
      'pair-msg',
      'pair-code',
      'device-label',
      'btn-pair',
      'btn-fullscreen',
      'btn-reconnect',
      'lost-text',
      'recovery-panel',
      'recovery-title',
      'recovery-detail',
      'recovery-countdown',
      'btn-recover-now',
      'btn-recover-cancel',
    ].forEach(mk);

    class MockWS {
      static OPEN = 1;
      readyState = 0;
      private handlers = new Map<string, Array<(ev?: unknown) => void>>();
      constructor(_url: string) {
        queueMicrotask(() => {
          this.readyState = 1;
          for (const fn of this.handlers.get('open') ?? []) fn({});
        });
      }
      addEventListener(type: string, fn: (ev?: unknown) => void) {
        const list = this.handlers.get(type) ?? [];
        list.push(fn);
        this.handlers.set(type, list);
      }
      send(data: string) {
        sent.push(data);
      }
      close() {}
    }

    const sandbox: Record<string, unknown> = {
      crypto: {
        getRandomValues: (a: Uint8Array) => {
          for (let i = 0; i < a.length; i += 1) a[i] = (i * 31 + 7) & 0xff;
          return a;
        },
      },
      document: {
        getElementById: (id: string) => els.get(id),
        querySelectorAll: () => [],
        addEventListener: () => {},
      },
      location: {
        protocol: 'http:',
        host: '192.168.101.15:3001',
        hash: '',
        search: '',
        origin: 'http://192.168.101.15:3001',
      },
      WebSocket: MockWS,
      URLSearchParams,
      console: { info() {} },
      setInterval: () => 0,
      clearInterval: () => {},
      addEventListener: () => {},
      matchMedia: () => ({ matches: false, addEventListener: () => {} }),
      window: null as unknown,
      globalThis: null as unknown,
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;

    vm.createContext(sandbox);
    vm.runInContext(readFileSync(path.join(staticDir, 'messageId.js'), 'utf8'), sandbox);
    vm.runInContext(readFileSync(path.join(staticDir, 'controller.js'), 'utf8'), sandbox);
    assert.equal(typeof pairClick, 'function');
    pairClick!();
    await new Promise<void>((resolve) => queueMicrotask(() => resolve()));
    assert.equal(sent.length, 1);
    const env = JSON.parse(sent[0]) as { type: string; id: string; payload: { pairCode: string } };
    assert.equal(env.type, 'pair.request');
    assert.match(env.id, UUID_V4);
    assert.equal(env.payload.pairCode, 'ABCD1234');
  });
});

describe('controller-style wire client E2E without randomUUID', () => {
  let server: MobileHostServer;
  let port = 0;
  const cred = 'r05-insecure-context-credential!!';

  beforeEach(async () => {
    server = new MobileHostServer(
      resolveConfigFromEnv({
        enabled: true,
        port: 0,
        bindAddress: '127.0.0.1',
        hostCredential: cred,
      })
    );
    port = (await server.start()).port;
  });

  afterEach(async () => {
    await server.stop();
  });

  function lanEnvelopeId(): string {
    const sandbox: Record<string, unknown> = {
      crypto: {
        getRandomValues: (a: Uint8Array) => {
          for (let i = 0; i < a.length; i += 1) a[i] = (i * 13 + 2) & 0xff;
          return a;
        },
      },
      globalThis: null as unknown,
      window: null as unknown,
      module: { exports: {} },
    };
    sandbox.globalThis = sandbox;
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(readFileSync(path.join(staticDir, 'messageId.js'), 'utf8'), sandbox);
    const api = sandbox.MobileMessageId as { createMessageId: () => string };
    return api.createMessageId();
  }

  it('processes pair.accepted and assign.confirmed and accepts neutral frame', async () => {
    const host = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'h', credential: cred });
    await waitMessage(host);
    sendEnvelope(host, 'host.pair.code.issue', { authorizedSlot: 1 });
    const issued = await waitMessage(host);
    const code = String(issued.payload.pairCode);

    const ctrl = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await waitOpen(ctrl);
    ctrl.send(
      JSON.stringify({
        v: 1,
        type: 'pair.request',
        id: lanEnvelopeId(),
        payload: { pairCode: code, deviceLabel: 'lan-http' },
      })
    );
    const accepted = await waitMessage(ctrl);
    const assigned = await waitMessage(ctrl);
    assert.equal(accepted.type, 'pair.accepted');
    assert.equal(assigned.type, 'assign.confirmed');
    const onHost = await waitMessage(host);
    assert.equal(onHost.type, 'pair.auto_assigned');
    const gen = Number(assigned.payload.assignmentGeneration);
    ctrl.send(
      JSON.stringify({
        v: 1,
        type: 'input.frame',
        id: lanEnvelopeId(),
        payload: { seq: 0, assignmentGeneration: gen, held: NEUTRAL_HELD, edges: NEUTRAL_EDGES },
      })
    );
    const relay = await waitMessage(host);
    assert.equal(relay.type, 'input.relay');
    host.close();
    ctrl.close();
  });
});