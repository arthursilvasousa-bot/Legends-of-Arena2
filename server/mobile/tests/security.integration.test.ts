import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { MobileHostServer } from '../server';
import { resolveConfigFromEnv } from '../configuration';
import { sendEnvelope, waitMessage, waitOpen } from './helpers';

describe('security and limits', () => {
  let server: MobileHostServer;
  let port = 0;
  let now = 0;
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
        maxPayloadBytes: 4096,
        connectionTimeoutMs: 10_000,
      })
    );
    port = (await server.start()).port;
  });

  afterEach(async () => {
    await server.stop();
  });

  const wsUrl = () => `ws://127.0.0.1:${port}/ws`;

  it('rejects oversized payload', async () => {
    const ws = new WebSocket(wsUrl());
    await waitOpen(ws);
    const pad = 'x'.repeat(5000);
    const closed = new Promise<void>((resolve) => ws.once('close', () => resolve()));
    ws.send(JSON.stringify({ v: 1, type: 'pair.request', id: '1', payload: { pairCode: pad, deviceLabel: 'x' } }));
    const outcome = await Promise.race([
      waitMessage(ws).then((err) => ({ kind: 'error' as const, err })),
      closed.then(() => ({ kind: 'close' as const })),
    ]);
    if (outcome.kind === 'error') {
      assert.equal(outcome.err.payload.code, 'MESSAGE_TOO_LARGE');
    } else {
      assert.equal(ws.readyState, WebSocket.CLOSED);
    }
  });

  it('rate limits message burst', async () => {
    await server.stop();
    server = new MobileHostServer(
      resolveConfigFromEnv({
        enabled: true,
        port: 0,
        bindAddress: '127.0.0.1',
        hostCredential: cred,
        clock: () => now,
        msgBurst: 3,
      })
    );
    port = (await server.start()).port;
    const ws = new WebSocket(wsUrl());
    await waitOpen(ws);
    for (let i = 0; i < 3; i++) {
      ws.send('not-json');
      const err = await waitMessage(ws);
      assert.equal(err.type, 'error');
      assert.equal(err.payload.code, 'INVALID_JSON');
    }
    ws.send('not-json');
    const limited = await waitMessage(ws);
    assert.equal(limited.payload.code, 'RATE_LIMIT');
  });

  it('rejects invalid pair code', async () => {
    const host = new WebSocket(wsUrl());
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'h', credential: cred });
    await waitMessage(host);
    sendEnvelope(host, 'host.pair.code.issue', {});
    const issued = await waitMessage(host);
    const ctrl = new WebSocket(wsUrl());
    await waitOpen(ctrl);
    sendEnvelope(ctrl, 'pair.request', { pairCode: 'ZZZZZZ', deviceLabel: 'x' });
    const rejected = await waitMessage(ctrl);
    assert.equal(rejected.type, 'pair.rejected');
    assert.equal(rejected.payload.reason, 'INVALID');
    void issued;
  });

  it('connection timeout closes inactive socket', async () => {
    await server.stop();
    server = new MobileHostServer(
      resolveConfigFromEnv({
        enabled: true,
        port: 0,
        bindAddress: '127.0.0.1',
        hostCredential: cred,
        clock: () => now,
        connectionTimeoutMs: 1000,
      })
    );
    port = (await server.start()).port;
    const host = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'h', credential: cred });
    await waitMessage(host);
    sendEnvelope(host, 'host.pair.code.issue', {});
    const code = (await waitMessage(host)).payload.pairCode as string;
    const ctrl = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await waitOpen(ctrl);
    sendEnvelope(ctrl, 'pair.request', { pairCode: code, deviceLabel: 'x' });
    await waitMessage(ctrl);
    const pending = await waitMessage(host);
    sendEnvelope(host, 'host.pair.resolve', { pendingId: pending.payload.pendingId, accept: true });
    await waitMessage(ctrl);
    await waitMessage(host);
    sendEnvelope(ctrl, 'heartbeat.ping', {});
    await waitMessage(ctrl);
    now += 2000;
    server.runMaintenanceTick();
    await new Promise<void>((resolve) => {
      ctrl.on('close', () => resolve());
    });
    assert.equal(ctrl.readyState, WebSocket.CLOSED);
  });

  it('host disconnect notifies session close', async () => {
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
    sendEnvelope(host, 'assign.slot', { remoteSessionId: sid, slot: 1 });
    await waitMessage(ctrl);
    await waitMessage(host);
    const closedP = waitMessage(ctrl);
    host.close();
    const closed = await closedP;
    assert.equal(closed.type, 'session.close');
    assert.equal(closed.payload.remoteSessionId, sid);
  });

  it('reconnection does not inherit prior authorization', async () => {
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
    sendEnvelope(host, 'assign.slot', { remoteSessionId: sid, slot: 1 });
    await waitMessage(ctrl);
    ctrl.close();
    await new Promise((r) => setTimeout(r, 50));
    const ctrl2 = new WebSocket(wsUrl());
    await waitOpen(ctrl2);
    sendEnvelope(ctrl2, 'input.frame', {
      seq: 1,
      held: { left: false, right: false, up: false, down: false, block: false, special3Held: false },
      edges: { punchPressed: true, kickPressed: false, grabPressed: false, special1Pressed: false, special2Pressed: false, special3Pressed: false, special4Pressed: false, pausePressed: false },
    });
    const err = await waitMessage(ctrl2);
    assert.equal(err.payload.code, 'UNAUTHORIZED');
  });
});