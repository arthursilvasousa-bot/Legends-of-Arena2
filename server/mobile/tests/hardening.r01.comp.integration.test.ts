import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { MobileHostServer } from '../server';
import { resolveConfigFromEnv } from '../configuration';
import { assignAndRearm, NEUTRAL_EDGES, NEUTRAL_HELD, sendEnvelope, waitMessage, waitOpen } from './helpers';

describe('R01-COMP hardening', () => {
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
        pairMaxAttempts: 2,
        pairAttemptWindowMs: 60_000,
      })
    );
    port = (await server.start()).port;
  });

  afterEach(async () => {
    await server.stop();
  });

  const wsUrl = () => `ws://127.0.0.1:${port}/ws`;

  async function hostAndPairTwo() {
    const host = new WebSocket(wsUrl());
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'h', credential: cred });
    await waitMessage(host);
    sendEnvelope(host, 'host.pair.code.issue', {});
    const code = (await waitMessage(host)).payload.pairCode as string;
    const ctrl1 = new WebSocket(wsUrl());
    await waitOpen(ctrl1);
    sendEnvelope(ctrl1, 'pair.request', { pairCode: code, deviceLabel: 'c1' });
    await waitMessage(ctrl1);
    const pending1 = await waitMessage(host);
    sendEnvelope(host, 'host.pair.resolve', { pendingId: pending1.payload.pendingId, accept: true });
    const accepted1 = await waitMessage(ctrl1);
    await waitMessage(host);
    const ctrl2 = new WebSocket(wsUrl());
    await waitOpen(ctrl2);
    sendEnvelope(ctrl2, 'pair.request', { pairCode: code, deviceLabel: 'c2' });
    const rejected = await waitMessage(ctrl2);
    assert.equal(rejected.type, 'pair.rejected');
    return { host, ctrl1, sid1: accepted1.payload.remoteSessionId as string, code };
  }

  it('host disconnect frees slots and blocks relay (FIX-07)', async () => {
    const { host, ctrl1, sid1 } = await hostAndPairTwo();
    const gen = await assignAndRearm(host, ctrl1, sid1, 1);
    assert.equal(server.getSlotHolder(1), sid1);
    host.close();
    await waitMessage(ctrl1);
    assert.equal(server.getSlotHolder(1), null);
    sendEnvelope(ctrl1, 'input.frame', {
      seq: 2,
      assignmentGeneration: gen,
      held: NEUTRAL_HELD,
      edges: NEUTRAL_EDGES,
    });
    const err = await waitMessage(ctrl1);
    assert.equal(err.payload.code, 'UNAUTHORIZED');
  });

  it('rejects stale assignmentGeneration on input.frame (FIX-06)', async () => {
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
    sendEnvelope(ctrl, 'input.frame', {
      seq: 1,
      assignmentGeneration: gen + 99,
      held: NEUTRAL_HELD,
      edges: NEUTRAL_EDGES,
    });
    const err = await waitMessage(ctrl);
    assert.equal(err.payload.code, 'GEN_MISMATCH');
  });

  it('rejects duplicate pair resolve (FIX-02)', async () => {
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
    await waitMessage(ctrl);
    await waitMessage(host);
    sendEnvelope(host, 'host.pair.resolve', { pendingId: pending.payload.pendingId, accept: true });
    const err = await waitMessage(host);
    assert.equal(err.payload.code, 'PAIR_INVALID');
  });

  it('serves static files with correct MIME and blocks traversal (FIX-09)', async () => {
    await server.stop();
    const root = mkdtempSync(join(tmpdir(), 'loa-static-'));
    const rootReal = realpathSync(root);
    writeFileSync(join(rootReal, 'ok.js'), 'console.log(1)');
    const outside = mkdtempSync(join(tmpdir(), 'loa-out-'));
    writeFileSync(join(outside, 'secret.js'), 'leak');
    try {
      symlinkSync(join(outside, 'secret.js'), join(rootReal, 'link.js'));
    } catch {
      // Symlink tests are best-effort on platforms without permission.
    }
    server = new MobileHostServer(
      resolveConfigFromEnv({
        enabled: true,
        port: 0,
        bindAddress: '127.0.0.1',
        hostCredential: cred,
        clock: () => now,
        staticRoot: rootReal,
      })
    );
    port = (await server.start()).port;
    const ok = await fetch(`http://127.0.0.1:${port}/mobile/ok.js`);
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get('content-type') ?? '', /javascript/);
    const blocked = await fetch(`http://127.0.0.1:${port}/mobile/sub/../../ok.js`);
    assert.ok(blocked.status === 403 || blocked.status === 404);
    const link = await fetch(`http://127.0.0.1:${port}/mobile/link.js`);
    assert.ok(link.status === 403 || link.status === 404);
  });

  it('input timeout at assign without movement (FIX-01)', async () => {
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
    now += 600;
    server.runMaintenanceTick();
    const suspended = await waitMessage(host);
    assert.equal(suspended.type, 'input.suspended');
  });
});