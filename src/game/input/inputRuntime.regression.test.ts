import test from 'node:test';
import assert from 'node:assert/strict';
import { InputRuntime, IDLE_POLL_INTERVAL_MS, type InputRuntimeWindowHooks } from './runtime';
import { createMockGamepadSource, normalizeRawGamepad, type RawGamepadData } from './gamepadSource';
import { MockScheduler } from './scheduling';

let sessionSeq = 0;

function pad(index: number, id = 'pad'): RawGamepadData {
  return normalizeRawGamepad({
    id,
    index,
    mapping: 'standard',
    connected: true,
    buttons: [{ pressed: false, value: 0 }],
    axes: [0, 0],
  });
}

function createMockHooks(): {
  hooks: InputRuntimeWindowHooks;
  emit: (type: string, ev?: Event) => void;
  removed: string[];
} {
  const listeners = new Map<string, Set<EventListener>>();
  const removed: string[] = [];
  const add =
    (storage: Map<string, Set<EventListener>>) =>
    (type: string, listener: EventListener) => {
      if (!storage.has(type)) storage.set(type, new Set());
      storage.get(type)!.add(listener);
    };
  const remove =
    (storage: Map<string, Set<EventListener>>) =>
    (type: string, listener: EventListener) => {
      storage.get(type)?.delete(listener);
      removed.push(type);
    };
  const docListeners = new Map<string, Set<EventListener>>();
  const hooks: InputRuntimeWindowHooks = {
    addEventListener: add(listeners),
    removeEventListener: remove(listeners),
    document: {
      addEventListener: add(docListeners),
      removeEventListener: remove(docListeners),
    },
  };
  return {
    hooks,
    removed,
    emit(type, ev) {
      const bag = type === 'visibilitychange' ? docListeners : listeners;
      for (const fn of bag.get(type) ?? []) {
        fn(ev ?? ({} as Event));
      }
    },
  };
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

test('BUG-INPUT-005: stop encerra sessões e invalida snapshots', () => {
  sessionSeq = 0;
  const { runtime } = createRuntime(() => [pad(0)]);
  runtime.start();
  assert.equal(runtime.getView().registry.connectedCount, 1);
  const epoch = runtime.getView().snapshotEpoch;
  runtime.stop();
  assert.equal(runtime.getView().registry.connectedCount, 0);
  assert.equal(runtime.getView().registry.sessions.length, 0);
  assert.ok(runtime.getView().snapshotEpoch >= epoch);
  assert.equal(runtime.isRunning(), false);
});

test('runtime event: gamepadconnected descobre sem pollImmediate manual', () => {
  sessionSeq = 0;
  let connected = false;
  const { runtime, mock } = createRuntime(() => (connected ? [pad(0, 'late')] : []));
  const { hooks, emit } = createMockHooks();
  runtime.start(hooks);
  assert.equal(runtime.getView().registry.connectedCount, 0);
  connected = true;
  emit('gamepadconnected');
  assert.equal(runtime.getView().registry.connectedCount, 1);
  assert.equal(runtime.getView().registry.sessions[0].browserId, 'late');
  mock.setProvider(() => (connected ? [pad(0, 'late')] : []));
  runtime.stop();
});

test('runtime event: gamepaddisconnected', () => {
  sessionSeq = 0;
  let hasPad = true;
  const { runtime } = createRuntime(() => (hasPad ? [pad(0)] : []));
  const { hooks, emit } = createMockHooks();
  runtime.start(hooks);
  assert.equal(runtime.getView().registry.connectedCount, 1);
  hasPad = false;
  emit('gamepaddisconnected', { gamepad: { index: 0 } } as unknown as Event);
  assert.equal(runtime.getView().registry.connectedCount, 0);
  runtime.stop();
});

test('runtime event: focus reconcilia', () => {
  sessionSeq = 0;
  let queries = 0;
  const { runtime } = createRuntime(() => {
    queries++;
    return [pad(0)];
  });
  const { hooks, emit } = createMockHooks();
  runtime.start(hooks);
  const before = queries;
  emit('focus');
  assert.ok(queries > before);
  runtime.stop();
});

test('runtime event: visibilitychange visível', () => {
  sessionSeq = 0;
  const original = globalThis.document;
  (globalThis as { document?: { visibilityState: string } }).document = { visibilityState: 'visible' };
  let queries = 0;
  const { runtime } = createRuntime(() => {
    queries++;
    return [];
  });
  const { hooks, emit } = createMockHooks();
  runtime.start(hooks);
  const before = queries;
  emit('visibilitychange');
  assert.ok(queries > before);
  runtime.stop();
  (globalThis as { document?: unknown }).document = original;
});

test('runtime: único agendamento ativo idle', () => {
  sessionSeq = 0;
  const { runtime, scheduler } = createRuntime(() => []);
  runtime.start();
  assert.equal(scheduler.pendingScheduleCount(), 1);
  runtime.stop();
  assert.equal(scheduler.pendingScheduleCount(), 0);
});

test('runtime: transição idle → RAF → idle', () => {
  sessionSeq = 0;
  let hasPad = false;
  const { runtime, scheduler } = createRuntime(() => (hasPad ? [pad(0)] : []));
  runtime.start();
  assert.equal(runtime.getView().pollingMode, 'idle');
  hasPad = true;
  runtime.pollImmediate();
  assert.equal(runtime.getView().pollingMode, 'active');
  scheduler.runFrame();
  assert.equal(scheduler.pendingScheduleCount(), 1);
  hasPad = false;
  runtime.pollImmediate();
  assert.equal(runtime.getView().pollingMode, 'idle');
  assert.equal(scheduler.pendingScheduleCount(), 1);
  runtime.stop();
});

test('runtime: descoberta posterior à inicialização sem evento', () => {
  sessionSeq = 0;
  let hasPad = false;
  const { runtime, scheduler } = createRuntime(() => (hasPad ? [pad(0)] : []));
  runtime.start();
  assert.equal(runtime.getView().registry.connectedCount, 0);
  hasPad = true;
  scheduler.tick(IDLE_POLL_INTERVAL_MS);
  assert.equal(runtime.getView().registry.connectedCount, 1);
  runtime.stop();
});

test('runtime: stop remove todos os listeners registrados', () => {
  sessionSeq = 0;
  const { runtime } = createRuntime(() => []);
  const { hooks, removed } = createMockHooks();
  runtime.start(hooks);
  runtime.stop();
  assert.ok(removed.includes('gamepadconnected'));
  assert.ok(removed.includes('gamepaddisconnected'));
  assert.ok(removed.includes('focus'));
});

test('runtime: montagem desmontagem remontagem StrictMode-like', () => {
  sessionSeq = 0;
  const first = createRuntime(() => []);
  const hooks = createMockHooks();
  first.runtime.start(hooks.hooks);
  first.runtime.stop();
  const second = createRuntime(() => [pad(0)]);
  second.runtime.start();
  assert.equal(second.runtime.getView().registry.connectedCount, 1);
  second.runtime.stop();
});

test('BUG-INPUT-003: apiPresent acompanha mock', () => {
  const mock = createMockGamepadSource(() => []);
  assert.equal(mock.apiPresent, true);
  mock.setApiPresent(false);
  assert.equal(mock.apiPresent, false);
  const q = mock.query();
  assert.equal(q.ok, false);
  if (!q.ok) assert.equal(q.reason, 'unavailable');
});

test('runtime event: gamepadconnected usa event.gamepad quando getGamepads ainda retorna vazio', () => {
  sessionSeq = 0;
  const { runtime } = createRuntime(() => []);
  const { hooks, emit } = createMockHooks();
  runtime.start(hooks);
  assert.equal(runtime.getView().registry.connectedCount, 0);
  emit('gamepadconnected', {
    gamepad: {
      id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)',
      index: 0,
      mapping: 'standard',
      connected: true,
      buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0, touched: false })),
      axes: [0, 0, 0, 0],
    },
  } as unknown as Event);
  assert.equal(runtime.getView().registry.connectedCount, 1);
  assert.match(runtime.getView().registry.sessions[0].browserId, /Xbox Wireless Controller/);
  runtime.stop();
});