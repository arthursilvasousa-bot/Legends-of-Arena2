import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { MobileHostServer } from '../server';
import { resolveConfigFromEnv } from '../configuration';
import { randomUUID } from 'node:crypto';
import type { WireEnvelope } from '../protocol';
import {
  NEUTRAL_EDGES,
  NEUTRAL_HELD,
  autoPair,
  sendEnvelope,
  waitMessage,
  waitOpen,
} from './helpers';

async function waitForType(ws: WebSocket, type: string, attempts = 24): Promise<WireEnvelope> {
  for (let i = 0; i < attempts; i += 1) {
    const msg = await waitMessage(ws, 500);
    if (msg.type === type) return msg;
  }
  throw new Error(`timeout waiting for ${type}`);
}

describe('R06C session recovery', () => {
  let server: MobileHostServer;
  let port = 0;
  const cred = 'r06c-recovery-credential-abcdef12!!';

  beforeEach(async () => {
    server = new MobileHostServer(
      resolveConfigFromEnv({
        enabled: true,
        port: 0,
        bindAddress: '127.0.0.1',
        hostCredential: cred,
        sessionRecoveryReserveMs: 5_000,
        clock: () => Date.now(),
      })
    );
    const started = await server.start();
    port = started.port;
  });

  afterEach(async () => {
    await server.stop();
  });

  it('preserves slot across controller disconnect and recovers with credential', async () => {
    const { host, ctrl, remoteSessionId, recoveryCredential, generation } = await pairWithRecovery(
      port,
      cred
    );
    const hostMsgs: unknown[] = [];
    host.on('message', (d) => hostMsgs.push(JSON.parse(String(d))));

    ctrl.close();
    await waitForType(host, 'session.recovery.pending');
    assert.equal(server.getSlotHolder(1), remoteSessionId);

    const ctrl2 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await waitOpen(ctrl2);
    sendEnvelope(ctrl2, 'session.recover.request', {
      remoteSessionId,
      recoveryCredential,
    });
    const accepted = await waitForType(ctrl2, 'session.recover.accepted');
    const assign = await waitForType(ctrl2, 'assign.confirmed');
    const resumed = await waitForType(host, 'session.recovery.resumed');

    assert.equal(Number(accepted.payload.assignmentGeneration), generation + 1);
    assert.equal(Number(assign.payload.assignmentGeneration), generation + 1);
    assert.equal(Number(resumed.payload.slot), 1);
    assert.ok(typeof assign.payload.recoveryCredential === 'string');
    assert.notEqual(assign.payload.recoveryCredential, recoveryCredential);

    sendEnvelope(ctrl2, 'input.frame', {
      assignmentGeneration: generation + 1,
      seq: 0,
      held: NEUTRAL_HELD,
      edges: NEUTRAL_EDGES,
    });
    const relay = await waitForType(host, 'input.relay');
    assert.equal(Number(relay.payload.assignmentGeneration), generation + 1);

    host.close();
    ctrl2.close();
  });

  it('rejects stale recovery credential after rotation', async () => {
    const { host, ctrl, remoteSessionId, recoveryCredential, generation } = await pairWithRecovery(
      port,
      cred
    );
    ctrl.close();
    await waitForType(host, 'session.recovery.pending');

    const ctrl2 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await waitOpen(ctrl2);
    sendEnvelope(ctrl2, 'session.recover.request', { remoteSessionId, recoveryCredential });
    await waitForType(ctrl2, 'assign.confirmed');

    const ctrl3 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await waitOpen(ctrl3);
    sendEnvelope(ctrl3, 'session.recover.request', { remoteSessionId, recoveryCredential });
    const rejected = await waitForType(ctrl3, 'session.recover.rejected');
    assert.equal(String(rejected.payload.errorCode), 'RECOVERY_INVALID');
    void generation;

    host.close();
    ctrl2.close();
    ctrl3.close();
  });

  it('recovers while stale controller socket still registered (screen lock)', async () => {
    const { host, ctrl, remoteSessionId, recoveryCredential, generation } = await pairWithRecovery(
      port,
      cred
    );
    sendEnvelope(ctrl, 'session.recover.request', { remoteSessionId, recoveryCredential });
    const accepted = await waitForType(ctrl, 'session.recover.accepted');
    assert.equal(Number(accepted.payload.assignmentGeneration), generation + 1);
    const assign = await waitForType(ctrl, 'assign.confirmed');
    assert.ok(typeof assign.payload.recoveryCredential === 'string');
    host.close();
    ctrl.close();
  });

  it('expires reserved session after deadline', async () => {
    let now = 10_000;
    const timed = new MobileHostServer(
      resolveConfigFromEnv({
        enabled: true,
        port: 0,
        bindAddress: '127.0.0.1',
        hostCredential: cred + '-exp',
        sessionRecoveryReserveMs: 2_000,
        clock: () => now,
      })
    );
    const started = await timed.start();
    const p = started.port;
    const { host, ctrl, remoteSessionId } = await pairWithRecovery(p, cred + '-exp');
    ctrl.close();
    await waitForType(host, 'session.recovery.pending');
    assert.equal(timed.getSlotHolder(1), remoteSessionId);
    now += 3_000;
    timed.runMaintenanceTick();
    assert.equal(timed.getSlotHolder(1), null);
    host.close();
    await timed.stop();
  });
});

async function pairWithRecovery(port: number, cred: string) {
  const host = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await waitOpen(host);
  sendEnvelope(host, 'host.register', { hostInstanceId: randomUUID(), credential: cred });
  await waitForType(host, 'host.ack');

  const pair = await autoPair(host, `ws://127.0.0.1:${port}/ws`, 1);
  assert.ok(pair.recoveryCredential, 'expected recoveryCredential on assign.confirmed');
  return {
    host,
    ctrl: pair.ctrl,
    remoteSessionId: pair.remoteSessionId,
    recoveryCredential: pair.recoveryCredential,
    generation: pair.assignmentGeneration,
  };
}