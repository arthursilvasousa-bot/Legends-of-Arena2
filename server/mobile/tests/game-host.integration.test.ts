import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { MobileHostServer } from '../server';
import { resolveConfigFromEnv } from '../configuration';
import { autoPair, NEUTRAL_EDGES, NEUTRAL_HELD, sendEnvelope, waitMessage, waitOpen } from './helpers';

describe('game host two mobiles', () => {
  let server: MobileHostServer;
  let port = 0;
  let now = 1_000_000;
  const cred = 'test-credential-fixed-value-32bytes!!';

  beforeEach(async () => {
    now = 1_000_000;
    server = new MobileHostServer(
      resolveConfigFromEnv({
        enabled: true,
        port: 0,
        bindAddress: '127.0.0.1',
        hostCredential: cred,
        clock: () => now,
        staticRoot: join(dirname(fileURLToPath(import.meta.url)), '..', 'static'),
      })
    );
    port = (await server.start()).port;
  });

  afterEach(async () => {
    await server.stop();
  });

  const wsUrl = () => `ws://127.0.0.1:${port}/ws`;

  async function pairOne(host: WebSocket, slot: 1 | 2 = 1) {
    const { ctrl, remoteSessionId } = await autoPair(host, wsUrl(), slot, 'phone');
    return { ctrl, sid: remoteSessionId };
  }

  async function assignRearm(host: WebSocket, ctrl: WebSocket, sid: string, slot: 1 | 2): Promise<number> {
    sendEnvelope(host, 'assign.slot', { remoteSessionId: sid, slot });
    const onCtrl = await waitMessage(ctrl);
    await waitMessage(host);
    const gen = onCtrl.payload.assignmentGeneration as number;
    sendEnvelope(ctrl, 'input.frame', {
      seq: 0,
      assignmentGeneration: gen,
      held: NEUTRAL_HELD,
      edges: NEUTRAL_EDGES,
    });
    await waitMessage(host);
    return gen;
  }

  it('relays independent P1 and P2', async () => {
    const host = new WebSocket(wsUrl());
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'h', credential: cred });
    await waitMessage(host);
    const c1 = await pairOne(host, 1);
    const c2 = await pairOne(host, 2);
    const g1 = await assignRearm(host, c1.ctrl, c1.sid, 1);
    const g2 = await assignRearm(host, c2.ctrl, c2.sid, 2);
    const slots: number[] = [];
    host.on('message', (data) => {
      const msg = JSON.parse(String(data)) as { type: string; payload: { slot?: number } };
      if (msg.type === 'input.relay' && typeof msg.payload.slot === 'number') {
        slots.push(msg.payload.slot);
      }
    });
    now += 10;
    sendEnvelope(c1.ctrl, 'input.frame', {
      seq: 1,
      assignmentGeneration: g1,
      held: { ...NEUTRAL_HELD, left: true },
      edges: NEUTRAL_EDGES,
    });
    sendEnvelope(c2.ctrl, 'input.frame', {
      seq: 1,
      assignmentGeneration: g2,
      held: { ...NEUTRAL_HELD, right: true },
      edges: NEUTRAL_EDGES,
    });
    await new Promise((r) => setTimeout(r, 150));
    assert.ok(slots.includes(1));
    assert.ok(slots.includes(2));
  });
});