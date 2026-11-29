import test from 'node:test';
import assert from 'node:assert/strict';
import { InputRuntime } from './runtime';
import { createMockGamepadSource, normalizeRawGamepad } from './gamepadSource';
import { MockScheduler } from './scheduling';

function standardPad(button2Pressed: boolean): ReturnType<typeof normalizeRawGamepad> {
  const buttons = Array.from({ length: 16 }, (_, i) => ({
    pressed: i === 2 && button2Pressed,
    value: i === 2 && button2Pressed ? 1 : 0,
    touched: false,
  }));
  return normalizeRawGamepad({
    id: 'pad-a',
    index: 0,
    mapping: 'standard',
    connected: true,
    buttons,
    axes: [0, 0],
  });
}

test('FIX-01: runtime publica pressionamento e soltura entre polls', () => {
  let phase = 0;
  const mock = createMockGamepadSource(() => {
    if (phase === 0) return [standardPad(false)];
    if (phase === 1) return [standardPad(true)];
    return [standardPad(false)];
  });
  const scheduler = new MockScheduler();
  const runtime = new InputRuntime({
    gamepadSource: mock,
    scheduler,
    clock: () => scheduler.getNow(),
    sessionIdFactory: () => 'sess-pub',
  });
  const pubs: string[] = [];
  const unsub = runtime.subscribe((p) => {
    if (p.kind === 'snapshot') {
      const b2 = p.snapshot.buttons[2]?.pressed;
      pubs.push(`g${p.snapshot.snapshotGeneration}:${b2}`);
    }
  });
  runtime.start();
  phase = 0;
  runtime.pollImmediate();
  phase = 1;
  runtime.pollImmediate();
  phase = 2;
  runtime.pollImmediate();
  unsub();
  runtime.stop();
  assert.ok(pubs.length >= 2);
  assert.ok(pubs.some((x) => x.endsWith(':true')));
  assert.ok(pubs.some((x) => x.endsWith(':false')));
});

test('FIX-01: cancelar inscrição impede novas publicações', () => {
  const mock = createMockGamepadSource(() => [standardPad(false)]);
  const scheduler = new MockScheduler();
  const runtime = new InputRuntime({
    gamepadSource: mock,
    scheduler,
    clock: () => 1,
    sessionIdFactory: () => 's1',
  });
  let count = 0;
  const unsub = runtime.subscribe(() => {
    count += 1;
  });
  runtime.start();
  unsub();
  runtime.pollImmediate();
  runtime.stop();
  assert.equal(count, 1);
});