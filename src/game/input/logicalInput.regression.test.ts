import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '../../..');

test('E03: ausência de polling adicional no runtime', () => {
  const src = readFileSync(join(ROOT, 'src/game/input/runtime.ts'), 'utf8');
  assert.ok(!src.includes('LogicalInput'));
  assert.ok(!src.includes('normalizePhysicalFrame'));
});
