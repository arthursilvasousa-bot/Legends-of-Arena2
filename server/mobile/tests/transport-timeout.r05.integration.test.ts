import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { MobileHostServer } from '../server';
import { resolveConfigFromEnv } from '../configuration';
import { autoPair, neutralRearm, sendEnvelope, waitMessage, waitOpen } from './helpers';

describe('transport timeout R05', () => {
  let server: MobileHostServer;
  let port = 0;
  let now = 0;
  const cred = 'r05-timeout-credential-fixed!!!!!';

  beforeEach(async () => {
    now = 1_000_000;
    server = new MobileHostServer(
      resolveConfigFromEnv({
        enabled: true,
        port: 0,
        bindAddress: '127.0.0.1',
        hostCredential: cred,
        clock: () => now,
        connectionTimeoutMs: 10_000,
        anonymousConnectionTimeoutMs: 10_000,
        inputTimeoutMs: 500,
      })
    );
    port = (await server.start()).port;
  });

  afterEach(async () => {
    await server.stop();
  });

  const wsUrl = () => `ws://127.0.0.1:${port}/ws`;

  it('authenticated host survives past connectionTimeoutMs from connectedAt when active', async () => {
    const host = new WebSocket(wsUrl());
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'h', credential: cred });
    await waitMessage(host);
    now += 15_000;
    server.runMaintenanceTick();
    assert.equal(host.readyState, WebSocket.OPEN);
    host.close();
  });

  it('paired controller survives past connectionTimeoutMs from connectedAt with transport activity', async () => {
    const host = new WebSocket(wsUrl());
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'h', credential: cred });
    await waitMessage(host);
    const { ctrl, assignmentGeneration } = await autoPair(host, wsUrl(), 1, 'phone');
    await neutralRearm(host, ctrl, assignmentGeneration);
    now += 15_000;
    sendEnvelope(ctrl, 'heartbeat.ping', {});
    await waitMessage(ctrl);
    server.runMaintenanceTick();
    assert.equal(ctrl.readyState, WebSocket.OPEN);
    host.close();
    ctrl.close();
  });

  it('anonymous connection still expires on idle absolute window', async () => {
    const anon = new WebSocket(wsUrl());
    await waitOpen(anon);
    const closed = new Promise<number>((resolve) => anon.once('close', (code) => resolve(code)));
    now += 11_000;
    server.runMaintenanceTick();
    const code = await closed;
    assert.equal(code, 4000);
  });

  it('authenticated but idle controller is closed after inactivity', async () => {
    const host = new WebSocket(wsUrl());
    await waitOpen(host);
    sendEnvelope(host, 'host.register', { hostInstanceId: 'h', credential: cred });
    await waitMessage(host);
    const { ctrl } = await autoPair(host, wsUrl(), 1, 'phone');
    const closed = new Promise<void>((resolve) => ctrl.once('close', () => resolve()));
    now += 11_000;
    server.runMaintenanceTick();
    await closed;
    host.close();
  });
});