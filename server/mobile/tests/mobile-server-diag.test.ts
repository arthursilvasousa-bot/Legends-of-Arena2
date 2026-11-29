import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { MobileHostServer } from '../server';
import { resolveConfigFromEnv } from '../configuration';
import { mobileServerDiagnostics } from '../mobileServerDiagnostics';
import { autoPair, NEUTRAL_EDGES, NEUTRAL_HELD, neutralRearm, sendEnvelope, waitMessage, waitOpen } from './helpers';

describe('mobile server diagnostics', () => {
  const prev = process.env.MOBILE_HOST_DIAG;
  let server: MobileHostServer;
  let port = 0;
  const cred = 'diag-server-credential-fixed!!!!';

  beforeEach(async () => {
    process.env.MOBILE_HOST_DIAG = '1';
    mobileServerDiagnostics.resetForTests();
    mobileServerDiagnostics.setEnabled(true);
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
    if (prev === undefined) delete process.env.MOBILE_HOST_DIAG;
    else process.env.MOBILE_HOST_DIAG = prev;
    mobileServerDiagnostics.setEnabled(false);
  });

  it('exposes /mobile/diag.json when enabled', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/mobile/diag.json`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { inputFrames: { received: number } };
    assert.ok(body.inputFrames);
  });

  it('counts input.frame accept and relay after auto pair', async () => {
    const host = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'h', credential: cred });
    await waitMessage(host);
    const { ctrl, assignmentGeneration } = await autoPair(host, `ws://127.0.0.1:${port}/ws`, 1, 'd');
    await neutralRearm(host, ctrl, assignmentGeneration);
    sendEnvelope(ctrl, 'input.frame', {
      seq: 1,
      assignmentGeneration,
      held: { ...NEUTRAL_HELD, right: true },
      edges: NEUTRAL_EDGES,
    });
    await waitMessage(host);
    const snap = server.getServerDiagnosticsSnapshot();
    assert.ok(snap.inputFrames.received >= 1);
    assert.ok(snap.inputFrames.accepted >= 1);
    assert.ok(snap.inputFrames.relaysToHost >= 1);
    host.close();
    ctrl.close();
  });
});