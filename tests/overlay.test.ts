import { describe, expect, it } from 'vitest';
import { buildOverlay, parsePath } from '../src/three/overlay';
import { buildScene } from '../src/scene/build';
import { computeStepStarts } from '../src/scene/engine';
import { TEMPLATES } from '../src/templates';

describe('3D floor overlay', () => {
  it('parses the path subset used by the scene builder', () => {
    const subs = parsePath('M0 0L1 0L1 1Z M2 2H3V4');
    expect(subs).toHaveLength(2);
    expect(subs[0].closed).toBe(true);
    expect(subs[1].pts).toEqual([{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 3, y: 4 }]);
  });
  it('turns every template step into floor meshes and labels', () => {
    for (const t of TEMPLATES) {
      const play = t.build();
      const starts = computeStepStarts(play);
      for (let i = 0; i < play.steps.length; i++) {
        const { prims } = buildScene(play, { stepIndex: i, starts, t: null, showPaths: true, skipCourt: true, skipBodies: true });
        // No court or player primitives in the 3D overlay
        expect(prims.some((p) => p.t === 'floor')).toBe(false);
        const o = buildOverlay(prims);
        const verts = o.group.children.reduce((n, m) => n + ((m as unknown as { geometry: { attributes: { position: { count: number } } } }).geometry.attributes.position.count), 0);
        if (play.steps[i].actions.length) expect(verts, `${t.id} step ${i + 1}`).toBeGreaterThan(0);
        o.dispose();
      }
    }
  });
});
