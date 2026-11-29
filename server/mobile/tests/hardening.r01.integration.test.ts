import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { MobileHostServer } from '../server';
import { resolveConfigFromEnv } from '../configuration';
import { assignAndRearm, NEUTRAL_EDGES, sendEnvelope, waitMessage, waitOpen } from './helpers';

describe('R01 hardening', () => {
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
        anonymousConnectionTimeoutMs: 500,
        connectionTimeoutMs: 10_000,
      })
    );
    port = (await server.start()).port;
  });

  afterEach(async () => {
    await server.stop();
  });

  const wsUrl = () => `ws://127.0.0.1:${port}/ws`;

  it('rejects pair.request when no host is registered', async () => {
    const ctrl = new WebSocket(wsUrl());
    await waitOpen(ctrl);
    sendEnvelope(ctrl, 'pair.request', { pairCode: 'ABCD1234', deviceLabel: 'x' });
    const err = await waitMessage(ctrl);
    assert.equal(err.payload.code, 'HOST_UNAVAILABLE');
  });

  it('invalidates authorization after host disconnect', async () => {
    const host = new WebSocket(wsUrl());
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'h', credential: cred });
    await waitMessage(host);
    sendEnvelope(host, 'host.pair.code.issue', {});
    const code = (await waitMessage(host)).payload.pairCode as string;
    const ctrl = new WebSocket(wsUrl());
    await waitOpen(ctrl);
    sendEnvelope(ctrl, 'pair.request', { pairCode: code, deviceLabel: 'c' });
    await waitMessage(ctrl);
    const pending = await waitMessage(host);
    sendEnvelope(host, 'host.pair.resolve', { pendingId: pending.payload.pendingId, accept: true });
    const accepted = await waitMessage(ctrl);
    await waitMessage(host);
    const sid = accepted.payload.remoteSessionId as string;
    const gen = await assignAndRearm(host, ctrl, sid, 1);
    host.close();
    await waitMessage(ctrl);
    sendEnvelope(ctrl, 'input.frame', {
      seq: 1,
      assignmentGeneration: gen,
      held: { left: false, right: true, up: false, down: false, block: false, special3Held: false },
      edges: NEUTRAL_EDGES,
    });
    const err = await waitMessage(ctrl);
    assert.equal(err.payload.code, 'UNAUTHORIZED');
  });

  it('clears pairing state when host disconnects', async () => {
    const host = new WebSocket(wsUrl());
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'h', credential: cred });
    await waitMessage(host);
    sendEnvelope(host, 'host.pair.code.issue', {});
    const code = (await waitMessage(host)).payload.pairCode as string;
    host.close();
    await new Promise((r) => setTimeout(r, 50));
    const host2 = new WebSocket(wsUrl());
    await waitOpen(host2);
    sendEnvelope(host2, 'host.register', { hostInstanceId: 'h2', credential: cred });
    await waitMessage(host2);
    const ctrl = new WebSocket(wsUrl());
    await waitOpen(ctrl);
    sendEnvelope(ctrl, 'pair.request', { pairCode: code, deviceLabel: 'x' });
    const rejected = await waitMessage(ctrl);
    assert.equal(rejected.type, 'pair.rejected');
  });

  it('closes idle unauthenticated connections', async () => {
    const ws = new WebSocket(wsUrl());
    await waitOpen(ws);
    now += 600;
    server.runMaintenanceTick();
    await new Promise<void>((resolve) => {
      ws.on('close', () => resolve());
    });
    assert.equal(ws.readyState, WebSocket.CLOSED);
  });

  it('rejects upgrade paths other than /ws', async () => {
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws-evil`);
      ws.on('open', () => reject(new Error('should not open')));
      ws.on('error', () => resolve());
    });
  });
});