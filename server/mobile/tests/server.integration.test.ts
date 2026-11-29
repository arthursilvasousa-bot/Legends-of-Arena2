import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { MobileHostServer } from '../server';
import { resolveConfigFromEnv } from '../configuration';
import {
  autoPair,
  NEUTRAL_EDGES,
  NEUTRAL_HELD,
  neutralRearm,
  sendEnvelope,
  waitMessage,
  waitOpen,
} from './helpers';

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

  async function pairController(host: WebSocket, slot: 1 | 2 = 1) {
    const { ctrl, remoteSessionId, assignmentGeneration } = await autoPair(host, wsUrl(), slot, 'test-phone');
    await neutralRearm(host, ctrl, assignmentGeneration);
    return { ctrl, remoteSessionId, assignmentGeneration };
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
    const c1 = await pairController(host, 1);
    const c2 = await pairController(host, 2);
    const gen1 = c1.assignmentGeneration;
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

  it('rejects movement before neutral rearm after auto pair', async () => {
    const host = await connectHost();
    const { ctrl, assignmentGeneration } = await autoPair(host, wsUrl(), 1, 'test-phone');
    void host;
    sendEnvelope(ctrl, 'input.frame', {
      seq: 1,
      assignmentGeneration,
      held: { left: false, right: true, up: false, down: false, block: false, special3Held: false },
      edges: NEUTRAL_EDGES,
    });
    const err = await waitMessage(ctrl);
    assert.equal(err.payload.code, 'REARM_REQUIRED');
  });

  it('rejects duplicate seq', async () => {
    const host = await connectHost();
    const { ctrl, assignmentGeneration: gen } = await pairController(host, 1);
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
    const c1 = await pairController(host, 1);
    const c2 = await pairController(host, 2);
    const seen: import('../protocol').WireEnvelope[] = [];
    host.on('message', (data) => seen.push(JSON.parse(String(data)) as import('../protocol').WireEnvelope));
    sendEnvelope(host, 'assign.slot', { remoteSessionId: c2.remoteSessionId, slot: 1 });
    await new Promise((r) => setTimeout(r, 100));
    const err = seen.find((m) => m.type === 'error' && m.payload.code === 'ASSIGN_CONFLICT');
    assert.ok(err, `expected ASSIGN_CONFLICT, saw: ${seen.map((m) => m.type).join(',')}`);
  });

  it('revoke neutralizes', async () => {
    const host = await connectHost();
    const { ctrl, remoteSessionId } = await pairController(host, 1);
    sendEnvelope(host, 'assign.revoke', { remoteSessionId });
    await waitMessage(host);
    let revoked = await waitMessage(ctrl);
    for (let i = 0; i < 8 && revoked.type !== 'assign.revoked'; i += 1) {
      revoked = await waitMessage(ctrl);
    }
    assert.equal(revoked.type, 'assign.revoked');
  });

  it('graceful stop', async () => {
    await server.stop();
    await server.start();
  });
});