import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { MobileHostServer } from '../server';
import { resolveConfigFromEnv } from '../configuration';
import { NEUTRAL_EDGES, NEUTRAL_HELD, sendEnvelope, waitMessage, waitOpen } from './helpers';

const staticDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../static');

describe('mobile combat wire R06A', () => {
  let server: MobileHostServer;
  let port = 0;
  const cred = 'r06a-wire-credential-fixed!!!!!!!!';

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

  const wsUrl = () => `ws://127.0.0.1:${port}/ws`;

  function lanEnvelopeId(): string {
    const sandbox: Record<string, unknown> = {
      crypto: {
        getRandomValues: (a: Uint8Array) => {
          for (let i = 0; i < a.length; i += 1) a[i] = (i * 11 + 5) & 0xff;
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
    return (sandbox.MobileMessageId as { createMessageId: () => string }).createMessageId();
  }

  it('controller-style frames: neutral then right punch reach host input.relay', async () => {
    const host = new WebSocket(wsUrl());
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'h', credential: cred });
    await waitMessage(host);
    sendEnvelope(host, 'host.pair.code.issue', { authorizedSlot: 1 });
    const issued = await waitMessage(host);
    const code = String(issued.payload.pairCode);

    const ctrl = new WebSocket(wsUrl());
    await waitOpen(ctrl);
    ctrl.send(
      JSON.stringify({
        v: 1,
        type: 'pair.request',
        id: lanEnvelopeId(),
        payload: { pairCode: code, deviceLabel: 'combat-phone' },
      })
    );
    const accepted = await waitMessage(ctrl);
    assert.equal(accepted.type, 'pair.accepted');
    const assigned = await waitMessage(ctrl);
    assert.equal(assigned.type, 'assign.confirmed');
    const gen = Number(assigned.payload.assignmentGeneration);
    const auto = await waitMessage(host);
    assert.equal(auto.type, 'pair.auto_assigned');

    ctrl.send(
      JSON.stringify({
        v: 1,
        type: 'input.frame',
        id: lanEnvelopeId(),
        payload: { seq: 0, assignmentGeneration: gen, held: NEUTRAL_HELD, edges: NEUTRAL_EDGES },
      })
    );
    await waitMessage(host);
    ctrl.send(
      JSON.stringify({
        v: 1,
        type: 'input.frame',
        id: lanEnvelopeId(),
        payload: {
          seq: 1,
          assignmentGeneration: gen,
          held: { ...NEUTRAL_HELD, right: true },
          edges: { ...NEUTRAL_EDGES, punchPressed: true },
        },
      })
    );
    const relay = await waitMessage(host);
    assert.equal(relay.type, 'input.relay');
    assert.equal(relay.payload.slot, 1);
    assert.equal((relay.payload.held as { right: boolean }).right, true);
    assert.equal((relay.payload.edges as { punchPressed: boolean }).punchPressed, true);
    host.close();
    ctrl.close();
  });
});