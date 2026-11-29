import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { MobileHostServer } from '../server';
import { resolveConfigFromEnv } from '../configuration';
import { autoPair, NEUTRAL_EDGES, NEUTRAL_HELD, sendEnvelope, waitMessage, waitOpen } from './helpers';

describe('auto authorized pairing R04', () => {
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
      })
    );
    port = (await server.start()).port;
  });

  afterEach(async () => {
    await server.stop();
  });

  const wsUrl = () => `ws://127.0.0.1:${port}/ws`;

  it('auto assigns P1 with neutral rearm path', async () => {
    const host = new WebSocket(wsUrl());
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'h', credential: cred });
    await waitMessage(host);
    const { ctrl, remoteSessionId, assignmentGeneration } = await autoPair(host, wsUrl(), 1);
    assert.ok(assignmentGeneration > 0);
    sendEnvelope(ctrl, 'input.frame', {
      seq: 0,
      assignmentGeneration,
      held: NEUTRAL_HELD,
      edges: NEUTRAL_EDGES,
    });
    const relay = await waitMessage(host);
    assert.equal(relay.type, 'input.relay');
    assert.equal(relay.payload.remoteSessionId, remoteSessionId);
    host.close();
    ctrl.close();
  });

  it('rejects consumed code', async () => {
    const host = new WebSocket(wsUrl());
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'h', credential: cred });
    await waitMessage(host);
    sendEnvelope(host, 'host.pair.code.issue', { authorizedSlot: 1 });
    const issued = await waitMessage(host);
    const code = String(issued.payload.pairCode);
    const c1 = new WebSocket(wsUrl());
    await waitOpen(c1);
    sendEnvelope(c1, 'pair.request', { pairCode: code, deviceLabel: 'a' });
    await waitMessage(c1);
    await waitMessage(c1);
    await waitMessage(host);
    const c2 = new WebSocket(wsUrl());
    await waitOpen(c2);
    sendEnvelope(c2, 'pair.request', { pairCode: code, deviceLabel: 'b' });
    const rejected = await waitMessage(c2);
    assert.equal(rejected.type, 'pair.rejected');
    host.close();
    c1.close();
    c2.close();
  });
});