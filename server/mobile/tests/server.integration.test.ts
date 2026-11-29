import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { MobileHostServer } from '../server';
import { resolveConfigFromEnv } from '../configuration';
import { assignAndRearm, NEUTRAL_EDGES, NEUTRAL_HELD, sendEnvelope, waitMessage, waitOpen } from './helpers';

describe('MobileHostServer integration', () => {
  let server: MobileHostServer;
  let port = 0;
  let cred = 'test-credential-fixed-value-32bytes!!';

  beforeEach(async () => {
    let now = 1_000_000;
    const clock = () => {
      now += 50;
      return now;
    };
    server = new MobileHostServer(
      resolveConfigFromEnv({
        enabled: true,
        port: 0,
        bindAddress: '127.0.0.1',
        hostCredential: cred,
        clock,
        inputTimeoutMs: 500,
        connectionTimeoutMs: 10_000,
        pairCodeTtlMs: 120_000,
      })
    );
    const started = await server.start();
    port = started.port;
  });

  afterEach(async () => {
    await server.stop();
  });

  const wsUrl = () => `ws://127.0.0.1:${port}/ws`;

  async function connectHost() {
    const ws = new WebSocket(wsUrl());
    await waitOpen(ws);
    sendEnvelope(ws, 'host.register', { hostInstanceId: 'host-1', credential: cred });
    const ack = await waitMessage(ws);
    assert.equal(ack.type, 'host.ack');
    return ws;
  }

  async function pairController(host: WebSocket) {
    sendEnvelope(host, 'host.pair.code.issue', {});
    const issued = await waitMessage(host);
    const code = issued.payload.pairCode as string;
    const ctrl = new WebSocket(wsUrl());
    await waitOpen(ctrl);
    sendEnvelope(ctrl, 'pair.request', { pairCode: code, deviceLabel: 'test-phone' });
    await waitMessage(ctrl);
    const pendingOnHost = await waitMessage(host);
    assert.equal(pendingOnHost.type, 'pair.pending');
    sendEnvelope(host, 'host.pair.resolve', {
      pendingId: pendingOnHost.payload.pendingId,
      accept: true,
    });
    const acceptedCtrl = await waitMessage(ctrl);
    assert.equal(acceptedCtrl.type, 'pair.accepted');
    await waitMessage(host);
    const remoteSessionId = acceptedCtrl.payload.remoteSessionId as string;
    return { ctrl, remoteSessionId };
  }

  it('health endpoint', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean };
    assert.equal(body.ok, true);
  });

  it('host authorized with credential', async () => {
    await connectHost();
  });

  it('host rejected without credential', async () => {
    const ws = new WebSocket(wsUrl());
    await waitOpen(ws);
    sendEnvelope(ws, 'host.register', { hostInstanceId: 'x', credential: 'wrong' });
    const err = await waitMessage(ws);
    assert.equal(err.type, 'error');
    assert.equal(err.payload.code, 'UNAUTHORIZED');
  });

  it('second host rejected', async () => {
    await connectHost();
    const ws = new WebSocket(wsUrl());
    await waitOpen(ws);
    sendEnvelope(ws, 'host.register', { hostInstanceId: 'host-2', credential: cred });
    const err = await waitMessage(ws);
    assert.equal(err.payload.code, 'FORBIDDEN');
  });

  it('controller cannot become host', async () => {
    const ctrl = new WebSocket(wsUrl());
    await waitOpen(ctrl);
    sendEnvelope(ctrl, 'host.register', { hostInstanceId: 'evil', credential: 'not-the-host-secret' });
    const err = await waitMessage(ctrl);
    assert.equal(err.payload.code, 'UNAUTHORIZED');
  });

  it('pairing approve and assign P1 P2', async () => {
    const host = await connectHost();
    const c1 = await pairController(host);
    const c2 = await pairController(host);
    const gen1 = await assignAndRearm(host, c1.ctrl, c1.remoteSessionId, 1);
    await assignAndRearm(host, c2.ctrl, c2.remoteSessionId, 2);
    sendEnvelope(c1.ctrl, 'input.frame', {
      seq: 1,
      assignmentGeneration: gen1,
      held: { left: false, right: true, up: false, down: false, block: false, special3Held: false },
      edges: { punchPressed: true, kickPressed: false, grabPressed: false, special1Pressed: false, special2Pressed: false, special3Pressed: false, special4Pressed: false, pausePressed: false },
    });
    const relay = await waitMessage(host);
    assert.equal(relay.type, 'input.relay');
    assert.equal(relay.payload.slot, 1);
    assert.equal((relay.payload.held as { right: boolean }).right, true);
  });

  it('rejects input before assign', async () => {
    const host = await connectHost();
    const { ctrl, remoteSessionId } = await pairController(host);
    void remoteSessionId;
    sendEnvelope(ctrl, 'input.frame', {
      seq: 1,
      assignmentGeneration: 1,
      held: NEUTRAL_HELD,
      edges: NEUTRAL_EDGES,
    });
    const err = await waitMessage(ctrl);
    assert.equal(err.payload.code, 'NOT_ASSIGNED');
  });

  it('rejects duplicate seq', async () => {
    const host = await connectHost();
    const { ctrl, remoteSessionId } = await pairController(host);
    const gen = await assignAndRearm(host, ctrl, remoteSessionId, 1);
    const frame = {
      seq: 5,
      assignmentGeneration: gen,
      held: { left: false, right: false, up: false, down: false, block: false, special3Held: false },
      edges: { punchPressed: true, kickPressed: false, grabPressed: false, special1Pressed: false, special2Pressed: false, special3Pressed: false, special4Pressed: false, pausePressed: false },
    };
    sendEnvelope(ctrl, 'input.frame', frame);
    await waitMessage(host);
    sendEnvelope(ctrl, 'input.frame', frame);
    const err = await waitMessage(ctrl);
    assert.equal(err.payload.code, 'SEQ_DUPLICATE');
  });

  it('assign conflict on same slot', async () => {
    const host = await connectHost();
    const c1 = await pairController(host);
    const c2 = await pairController(host);
    await assignAndRearm(host, c1.ctrl, c1.remoteSessionId, 1);
    const seen: import('../protocol').WireEnvelope[] = [];
    host.on('message', (data) => seen.push(JSON.parse(String(data)) as import('../protocol').WireEnvelope));
    sendEnvelope(host, 'assign.slot', { remoteSessionId: c2.remoteSessionId, slot: 1 });
    await new Promise((r) => setTimeout(r, 100));
    const err = seen.find((m) => m.type === 'error' && m.payload.code === 'ASSIGN_CONFLICT');
    assert.ok(err, `expected ASSIGN_CONFLICT, saw: ${seen.map((m) => m.type).join(',')}`);
  });

  it('revoke neutralizes', async () => {
    const host = await connectHost();
    const { ctrl, remoteSessionId } = await pairController(host);
    await assignAndRearm(host, ctrl, remoteSessionId, 2);
    sendEnvelope(host, 'assign.revoke', { remoteSessionId });
    await waitMessage(host);
    const revoked = await waitMessage(ctrl);
    assert.equal(revoked.type, 'assign.revoked');
  });

  it('graceful stop', async () => {
    await server.stop();
    await server.start();
  });
});