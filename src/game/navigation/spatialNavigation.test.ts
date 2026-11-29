import test from 'node:test';
import assert from 'node:assert/strict';
import { gridExitFocus, layoutGridIndex } from './spatialNavigation';

test('gridExitFocus returns back on left edge', () => {
  const layout = layoutGridIndex(0, 6, 12);
  assert.equal(gridExitFocus(layout, 'left', { left: 'back' }), 'back');
});

test('gridExitFocus returns continue on bottom row', () => {
  const layout = layoutGridIndex(11, 6, 12);
  assert.equal(gridExitFocus(layout, 'down', { down: 'continue' }), 'continue');
});