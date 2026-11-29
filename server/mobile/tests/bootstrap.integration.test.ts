import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { MobileHostServer } from '../server';
import { resolveConfigFromEnv } from '../configuration';
import { sendEnvelope, waitMessage, waitOpen } from './helpers';

describe('host bootstrap (loopback)', () => {
  let server: MobileHostServer;
  let port = 0;
  const cred = 'test-credential-fixed-value-32bytes!!';

  beforeEach(async () => {
    server = new MobileHostServer(
      resolveConfigFromEnv({
        enabled: true,
        port: 0,
        bindAddress: '0.0.0.0',
        hostCredential: cred,
        playLanIPv4: '192.168.1.50',
        gameDevPort: 3000,
        allowedOrigins: ['http://localhost:3000'],
      })
    );
    port = (await server.start()).port;
  });

  afterEach(async () => {
    await server.stop();
  });

  it('issues bootstrap only on loopback with localhost Host', async () => {
    const ok = await fetch(`http://127.0.0.1:${port}/__admin/bootstrap`, {
      headers: { Host: `127.0.0.1:${port}` },
    });
    assert.equal(ok.status, 200);
    const body = (await ok.json()) as { bootstrapToken: string; hostInstanceId: string; wsLoopbackUrl: string };
    assert.ok(body.bootstrapToken.length > 20);
    assert.match(body.wsLoopbackUrl, /ws:\/\/127\.0\.0\.1/);
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await waitOpen(ws);
    sendEnvelope(ws, 'host.register', {
      hostInstanceId: body.hostInstanceId,
      bootstrapToken: body.bootstrapToken,
    });
    const ack = await waitMessage(ws);
    assert.equal(ack.type, 'host.ack');
    ws.close();
    await new Promise((r) => setTimeout(r, 80));
    const ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await waitOpen(ws2);
    sendEnvelope(ws2, 'host.register', { hostInstanceId: body.hostInstanceId, bootstrapToken: body.bootstrapToken });
    const err = await waitMessage(ws2);
    assert.equal(err.payload.code, 'UNAUTHORIZED');
  });
});