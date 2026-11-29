import { describe, it, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { MobileHostServer } from '../server';
import { resolveConfigFromEnv } from '../configuration';
import { autoPair, NEUTRAL_EDGES, NEUTRAL_HELD, neutralRearm, sendEnvelope, waitMessage, waitOpen } from './helpers';

describe('timeouts', () => {
  let server: MobileHostServer;
  let port = 0;
  let now = 0;
  const cred = 'timeout-test-credential-value!';

  beforeEach(async () => {
    now = 1_000_000;
    server = new MobileHostServer(
      resolveConfigFromEnv({
        enabled: true,
        port: 0,
        bindAddress: '127.0.0.1',
        hostCredential: cred,
        clock: () => now,
        inputTimeoutMs: 500,
        connectionTimeoutMs: 10_000,
      })
    );
    port = (await server.start()).port;
  });

  afterEach(async () => {
    await server.stop();
  });

  const wsUrl = () => `ws://127.0.0.1:${port}/ws`;

  it('input timeout neutralizes and notifies host; heartbeat does not renew input timeout', async () => {
    const host = new WebSocket(wsUrl());
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'h', credential: cred });
    await waitMessage(host);
    const { ctrl, assignmentGeneration } = await autoPair(host, wsUrl(), 1, 'c');
    const gen = assignmentGeneration;
    await neutralRearm(host, ctrl, gen);
    now += 10;
    sendEnvelope(ctrl, 'input.frame', {
      seq: 1,
      assignmentGeneration: gen,
      held: { left: false, right: true, up: false, down: false, block: false, special3Held: false },
      edges: NEUTRAL_EDGES,
    });
    await waitMessage(host);
    sendEnvelope(ctrl, 'heartbeat.ping', {});
    await waitMessage(ctrl);
    now += 600;
    server.runMaintenanceTick();
    const suspended = await waitMessage(host);
    assert.equal(suspended.type, 'input.suspended');
    sendEnvelope(ctrl, 'input.frame', {
      seq: 2,
      assignmentGeneration: gen,
      held: { left: false, right: true, up: false, down: false, block: false, special3Held: false },
      edges: NEUTRAL_EDGES,
    });
    const err = await waitMessage(ctrl);
    assert.equal(err.payload.code, 'REARM_REQUIRED');
    sendEnvelope(ctrl, 'input.frame', {
      seq: 3,
      assignmentGeneration: gen,
      held: NEUTRAL_HELD,
      edges: NEUTRAL_EDGES,
    });
    await waitMessage(host);
    sendEnvelope(ctrl, 'input.frame', {
      seq: 4,
      assignmentGeneration: gen,
      held: { left: false, right: true, up: false, down: false, block: false, special3Held: false },
      edges: NEUTRAL_EDGES,
    });
    const relay = await waitMessage(host);
    assert.equal(relay.type, 'input.relay');
  });
});