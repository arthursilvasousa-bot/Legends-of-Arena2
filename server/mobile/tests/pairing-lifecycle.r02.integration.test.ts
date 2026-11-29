import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { MobileHostServer } from '../server';
import { resolveConfigFromEnv } from '../configuration';
import { autoPair, sendEnvelope, waitMessage, waitOpen } from './helpers';

describe('pairing lifecycle R02', () => {
  let server: MobileHostServer;
  let port = 0;
  const cred = 'test-credential-fixed-value-32bytes!!';
  const lan = '192.168.101.15';

  beforeEach(async () => {
    server = new MobileHostServer(
      resolveConfigFromEnv({
        enabled: true,
        port: 0,
        bindAddress: '0.0.0.0',
        hostCredential: cred,
        playLanIPv4: lan,
        gameDevPort: 3000,
        allowedOrigins: [],
        pairCodeTtlMs: 120_000,
      })
    );
    port = (await server.start()).port;
  });

  afterEach(async () => {
    await server.stop();
  });

  it('auto pair remains valid after 2.5s', async () => {
    const host = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'host-r02', credential: cred });
    assert.equal((await waitMessage(host)).type, 'host.ack');
    await new Promise((r) => setTimeout(r, 2_500));
    const { ctrl } = await autoPair(host, `ws://127.0.0.1:${port}/ws`, 1, 'phone-r02');
    assert.equal(ctrl.readyState, WebSocket.OPEN);
    host.close();
    ctrl.close();
  });

  it('returns pair.rejected when host is not registered', async () => {
    const ctrl = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await waitOpen(ctrl);
    sendEnvelope(ctrl, 'pair.request', { pairCode: 'ABCD1234', deviceLabel: 'x' });
    const msg = await waitMessage(ctrl);
    assert.equal(msg.type, 'pair.rejected');
    assert.equal(msg.payload.errorCode, 'HOST_UNAVAILABLE');
    ctrl.close();
  });

  it('rejects expired pair code', async () => {
    let now = 1_000_000;
    await server.stop();
    server = new MobileHostServer(
      resolveConfigFromEnv({
        enabled: true,
        port: 0,
        bindAddress: '127.0.0.1',
        hostCredential: cred,
        clock: () => now,
        pairCodeTtlMs: 1_000,
      })
    );
    port = (await server.start()).port;

    const host = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'h', credential: cred });
    await waitMessage(host);
    sendEnvelope(host, 'host.pair.code.issue', { authorizedSlot: 1 });
    const code = String((await waitMessage(host)).payload.pairCode);

    now += 2_500;

    const ctrl = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await waitOpen(ctrl);
    sendEnvelope(ctrl, 'pair.request', { pairCode: code, deviceLabel: 'x' });
    const msg = await waitMessage(ctrl);
    assert.equal(msg.type, 'pair.rejected');
    assert.equal(msg.payload.reason, 'EXPIRED');
    host.close();
    ctrl.close();
  });
});