import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseEdges } from '../validation';

describe('parseEdges navigation extension', () => {
  it('accepts legacy frames without nav keys', () => {
    const legacy = {
      edges: {
        punchPressed: false,
        kickPressed: false,
        grabPressed: false,
        special1Pressed: false,
        special2Pressed: false,
        special3Pressed: false,
        special4Pressed: false,
        pausePressed: false,
      },
    };
    const parsed = parseEdges(legacy);
    assert.ok(parsed);
    assert.equal(parsed!.startPressed, false);
    assert.equal(parsed!.openMenuPressed, false);
  });

  it('parses nav edge burst', () => {
    const parsed = parseEdges({
      edges: {
        punchPressed: false,
        kickPressed: false,
        grabPressed: false,
        special1Pressed: false,
        special2Pressed: false,
        special3Pressed: false,
        special4Pressed: false,
        pausePressed: false,
        selectPressed: true,
        startPressed: true,
      },
    });
    assert.ok(parsed);
    assert.equal(parsed!.selectPressed, true);
    assert.equal(parsed!.startPressed, true);
  });
});