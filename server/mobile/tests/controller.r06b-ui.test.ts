import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const staticDir = path.join(import.meta.dirname, '..', 'static');

describe('mobile controller R06B layout', () => {
  it('index.html exposes landscape gamepad zones and hides pair form when active', () => {
    const html = readFileSync(path.join(staticDir, 'index.html'), 'utf8');
    assert.match(html, /id="controls"[^>]*class="[^"]*gamepad/);
    assert.match(html, /class="diamond"/);
    assert.match(html, /data-held="block"/);
    assert.match(html, /data-edge="special1Pressed"/);
    assert.match(html, /id="btn-fullscreen"/);
    assert.match(html, /id="lost-panel"/);
    assert.match(html, /data-ui=/);
  });

  it('controller.js drives ui phases and keeps pointer bindings on #controls', () => {
    const js = readFileSync(path.join(staticDir, 'controller.js'), 'utf8');
    assert.match(js, /function setUiPhase/);
    assert.match(js, /dataset\.ui/);
    assert.match(js, /setUiPhase\('active'\)/);
    assert.match(js, /querySelectorAll\('#controls button'\)/);
    assert.match(js, /hadCombatControl/);
    assert.doesNotMatch(js, /querySelectorAll\('\.touch-surface button'\)/);
  });
});