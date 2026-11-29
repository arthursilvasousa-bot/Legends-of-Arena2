import test from 'node:test';
import assert from 'node:assert/strict';
import { InputRuntime, IDLE_POLL_INTERVAL_MS } from './runtime';
import { createMockGamepadSource, normalizeRawGamepad, type RawGamepadData } from './gamepadSource';
import { MockScheduler } from './scheduling';

let sessionSeq = 0;

function pad(index: number, id = 'pad'): RawGamepadData {
  return normalizeRawGamepad({
    id,
    index,
    mapping: 'standard',
    connected: true,
    buttons: [{ pressed: true, value: 1 }],
    axes: [0, 0],
  });
}

function createRuntime(provider: () => readonly (RawGamepadData | null)[]) {
  const scheduler = new MockScheduler();
  const mock = createMockGamepadSource(provider);
  const runtime = new InputRuntime({
    gamepadSource: mock,
    scheduler,
    clock: () => scheduler.getNow(),
    sessionIdFactory: () => `s-${++sessionSeq}`,
  });
  return { runtime, scheduler, mock };
}

test('runtime: consulta inicial imediata', () => {
  sessionSeq = 0;
  let queried = 0;
  const { runtime, mock } = createRuntime(() => {
    queried++;
    return [];
  });
  runtime.start();
  assert.ok(queried >= 1);
  assert.equal(runtime.getView().registry.connectedCount, 0);
  runtime.stop();
});

test('runtime: sem dispositivos respeita 250ms', () => {
  sessionSeq = 0;
  let queries = 0;
  const { runtime, scheduler } = createRuntime(() => {
    queries++;
    return [];
  });
  runtime.start();
  const afterStart = queries;
  scheduler.tick(IDLE_POLL_INTERVAL_MS - 1);
  assert.equal(queries, afterStart);
  scheduler.tick(1);
  assert.ok(queries > afterStart);
  runtime.stop();
});

test('runtime: descoberta continua com connectedCount zero', () => {
  sessionSeq = 0;
  let queries = 0;
  const { runtime, scheduler } = createRuntime(() => {
    queries++;
    return [];
  });
  runtime.start();
  scheduler.tick(IDLE_POLL_INTERVAL_MS);
  scheduler.tick(IDLE_POLL_INTERVAL_MS);
  assert.ok(queries >= 3);
  runtime.stop();
});

test('runtime: com dispositivo captura por frame ativo', () => {
  sessionSeq = 0;
  let queries = 0;
  const { runtime, scheduler } = createRuntime(() => {
    queries++;
    return [pad(0)];
  });
  runtime.start();
  const base = queries;
  scheduler.runFrame();
  scheduler.runFrame();
  assert.ok(queries >= base + 2);
  assert.equal(runtime.getView().pollingMode, 'active');
  runtime.stop();
});

test('runtime: retorna idle após desconexão', () => {
  sessionSeq = 0;
  let connected = true;
  const { runtime, scheduler } = createRuntime(() => (connected ? [pad(0)] : []));
  runtime.start();
  assert.equal(runtime.getView().pollingMode, 'active');
  connected = false;
  runtime.pollImmediate();
  assert.equal(runtime.getView().pollingMode, 'idle');
  scheduler.tick(IDLE_POLL_INTERVAL_MS);
  runtime.stop();
});

test('runtime: evento de conexão via pollImmediate', () => {
  sessionSeq = 0;
  const { runtime } = createRuntime(() => [pad(0)]);
  runtime.start();
  runtime.pollImmediate();
  assert.equal(runtime.getView().registry.connectedCount, 1);
  runtime.stop();
});

test('runtime: foco simulado via pollImmediate', () => {
  sessionSeq = 0;
  const { runtime } = createRuntime(() => [pad(0, 'focus')]);
  runtime.start();
  runtime.pollImmediate();
  assert.equal(runtime.getView().registry.sessions[0].browserId, 'focus');
  runtime.stop();
});

test('runtime: não duplica listeners ao start duplo', () => {
  sessionSeq = 0;
  const { runtime } = createRuntime(() => []);
  const hooks = {
    added: 0,
    addEventListener() {
      this.added++;
    },
    removeEventListener() {},
    document: {
      addEventListener() {},
      removeEventListener() {},
    },
  };
  runtime.start(hooks);
  runtime.start(hooks);
  assert.equal(hooks.added, 3);
  runtime.stop();
});

test('runtime: stop remove listeners e cancela agendamentos', () => {
  sessionSeq = 0;
  const { runtime, scheduler } = createRuntime(() => [pad(0)]);
  const removed: string[] = [];
  const hooks = {
    addEventListener() {},
    removeEventListener(type: string) {
      removed.push(type);
    },
    document: { addEventListener() {}, removeEventListener() {} },
  };
  runtime.start(hooks);
  scheduler.runFrame();
  runtime.stop();
  assert.ok(removed.includes('gamepadconnected'));
  assert.equal(runtime.isRunning(), false);
});

test('runtime: callback obsoleto após stop não altera estado', () => {
  sessionSeq = 0;
  const { runtime, scheduler } = createRuntime(() => [pad(0)]);
  runtime.start();
  runtime.stop();
  const epochAfterStop = runtime.getView().snapshotEpoch;
  scheduler.runFrame();
  runtime.pollImmediate();
  assert.equal(runtime.getView().snapshotEpoch, epochAfterStop);
  assert.equal(runtime.getView().registry.connectedCount, 0);
});

test('runtime: start/stop/start com nova instância', () => {
  sessionSeq = 0;
  const a = createRuntime(() => []).runtime;
  a.start();
  a.stop();
  const b = createRuntime(() => [pad(0)]).runtime;
  b.start();
  assert.equal(b.getView().registry.connectedCount, 1);
  b.stop();
});

test('runtime: getGamepads com exceção mantém execução', () => {
  sessionSeq = 0;
  const mock = createMockGamepadSource(() => {
    throw new Error('nope');
  });
  const runtime = new InputRuntime({ gamepadSource: mock, clock: () => 1 });
  runtime.start();
  assert.equal(runtime.getView().registry.apiStatus, 'error');
  runtime.stop();
});

test('runtime: descoberta sem evento de conexão', () => {
  sessionSeq = 0;
  const { runtime } = createRuntime(() => [pad(0, 'silent')]);
  runtime.start();
  assert.equal(runtime.getView().registry.connectedCount, 1);
  runtime.stop();
});

test('runtime: um único loop — idle não agenda RAF', () => {
  sessionSeq = 0;
  const { runtime, scheduler } = createRuntime(() => []);
  runtime.start();
  assert.equal(runtime.getView().pollingMode, 'idle');
  const rafBefore = scheduler['rafQueue'].length;
  scheduler.tick(IDLE_POLL_INTERVAL_MS);
  assert.equal(rafBefore, 0);
  runtime.stop();
});

test('runtime: botões e eixos no snapshot', () => {
  sessionSeq = 0;
  const { runtime } = createRuntime(() => [pad(0)]);
  runtime.start();
  const snap = runtime.getView().registry.sessions[0].latestSnapshot;
  assert.ok(snap);
  assert.equal(snap.buttons[0].pressed, true);
  assert.equal(snap.axes.length, 2);
  runtime.stop();
});