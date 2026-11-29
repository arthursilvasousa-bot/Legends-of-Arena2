import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { MobileHostServer } from '../server';
import { resolveConfigFromEnv } from '../configuration';
import { autoPair, sendEnvelope, waitMessage, waitOpen } from './helpers';

describe('pairing approval R03 (auto pairing successor)', () => {
  let server: MobileHostServer;
  let port = 0;
  const cred = 'test-credential-fixed-value-32bytes!!';

  beforeEach(async () => {
    server = new MobileHostServer(
      resolveConfigFromEnv({
        enabled: true,
        port: 0,
        bindAddress: '127.0.0.1',
        hostCredential: cred,
        pendingPairConnectionTimeoutMs: 120_000,
      })
    );
    port = (await server.start()).port;
  });

  afterEach(async () => {
    await server.stop();
  });

  const wsUrl = () => `ws://127.0.0.1:${port}/ws`;

  it('pair.auto_assigned replaces manual pair.pending approval contract', async () => {
    const host = new WebSocket(wsUrl());
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'h', credential: cred });
    await waitMessage(host);
    const { ctrl } = await autoPair(host, wsUrl(), 1, 'celular-teste');
    assert.equal(ctrl.readyState, WebSocket.OPEN);
    host.close();
    ctrl.close();
  });

  it('sequential two phones with auto assignment', async () => {
    const host = new WebSocket(wsUrl());
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'h', credential: cred });
    await waitMessage(host);
    const p1 = await autoPair(host, wsUrl(), 1, 'p1-phone');
    const p2 = await autoPair(host, wsUrl(), 2, 'p2-phone');
    assert.equal(p1.ctrl.readyState, WebSocket.OPEN);
    assert.equal(p2.ctrl.readyState, WebSocket.OPEN);
    host.close();
    p1.ctrl.close();
    p2.ctrl.close();
  });
});