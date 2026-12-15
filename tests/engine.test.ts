import { describe, expect, it } from 'vitest';
import { newPlay } from '../src/model/factory';
import { computeStepStarts, evaluateStep, frameAtTime, locateTime, timelineInfo } from '../src/scene/engine';
import { buildScene } from '../src/scene/build';
import { TEMPLATES } from '../src/templates';
import { PlayBuilder } from '../src/templates/builder';

const simple = () =>
  new PlayBuilder('t', 'Offense', '')
    .o(1, 5, 0).o(2, 7, -5)
    .ball(1)
    .step('s1', 2)
    .move(2, [[9, -5]], { start: 0, end: 1 })
    .pass(1, 2, { start: 0.5, end: 1 })
    .step('s2', 2)
    .move(1, [[10, 0]], { start: 0, end: 1 })
    .shot(2, { start: 0.2, end: 0.8 })
    .build('test');

describe('animation engine', () => {
  it('chains steps: step 2 starts where step 1 ended (no teleport)', () => {
    const play = simple();
    const starts = computeStepStarts(play);
    const end1 = evaluateStep(play, play.steps[0], starts[0], 1);
    const p2 = play.players[1].id;
    expect(end1.positions[p2]).toEqual({ x: 9, y: -5 });
    expect(starts[1].positions[p2]).toEqual({ x: 9, y: -5 });
    expect(starts[1].ball?.holder).toBe(p2);
  });

  it('interpolates smoothly with no jumps across the whole timeline', () => {
    for (const t of TEMPLATES) {
      const play = t.build();
      const starts = computeStepStarts(play);
      const total = timelineInfo(play).total;
      let prev = frameAtTime(play, starts, 0).frame;
      const dt = 1 / 60;
      for (let time = dt; time <= total; time += dt) {
        const f = frameAtTime(play, starts, time).frame;
        for (const id of Object.keys(f.positions)) {
          const a = prev.positions[id];
          const b = f.positions[id];
          // A sprinting player covers < 0.3 m per 1/60 s in any template.
          expect(Math.hypot(a.x - b.x, a.y - b.y), `${t.id} player jump at ${time.toFixed(2)}`).toBeLessThan(0.3);
        }
        if (prev.ball && f.ball) {
          const jump = Math.hypot(prev.ball.pos.x - f.ball.pos.x, prev.ball.pos.y - f.ball.pos.y);
          expect(jump, `${t.id} ball jump at ${time.toFixed(2)}`).toBeLessThan(0.75);
        }
        prev = f;
      }
    }
  });

  it('ball flies during a pass and is caught by the receiver', () => {
    const play = simple();
    const starts = computeStepStarts(play);
    const mid = evaluateStep(play, play.steps[0], starts[0], 0.75);
    expect(mid.ball?.flight).not.toBeNull();
    const end = evaluateStep(play, play.steps[0], starts[0], 1);
    expect(end.ball?.holder).toBe(play.players[1].id);
  });

  it('shot ends at the rim with no holder', () => {
    const play = simple();
    const starts = computeStepStarts(play);
    const end = evaluateStep(play, play.steps[1], starts[1], 1);
    expect(end.ball?.holder).toBeNull();
    expect(end.ball?.pos.x).toBeCloseTo(12.425, 2);
  });

  it('maps global time to steps including the gap', () => {
    const play = simple();
    play.playback.stepGap = 0.5;
    expect(timelineInfo(play).total).toBeCloseTo(4.5);
    expect(locateTime(play, 1).step).toBe(0);
    expect(locateTime(play, 2.2)).toEqual({ step: 0, t: 1 });
    expect(locateTime(play, 2.5).step).toBe(1);
  });

  it('builds a scene with every template without throwing', () => {
    for (const t of TEMPLATES) {
      const play = t.build();
      const starts = computeStepStarts(play);
      for (let i = 0; i < play.steps.length; i++) {
        expect(buildScene(play, { stepIndex: i, starts, t: null, showPaths: true }).prims.length).toBeGreaterThan(10);
        expect(buildScene(play, { stepIndex: i, starts, t: 0.5, showPaths: true }).prims.length).toBeGreaterThan(10);
      }
    }
    expect(TEMPLATES.length).toBe(14);
  });

  it('handles many objects quickly', () => {
    const play = newPlay();
    const b = new PlayBuilder('big', 'Offense', '');
    for (let i = 0; i < 10; i++) b.o(i, i, 0);
    b.ball(0);
    for (let s = 0; s < 20; s++) {
      b.step(`s${s}`, 2);
      for (let i = 0; i < 10; i++) b.move(i, [[i + Math.sin(s), Math.cos(s) * 4], [i, Math.sin(s) * 5]], { start: 0, end: 1 });
    }
    const big = b.build('big');
    void play;
    const t0 = performance.now();
    const starts = computeStepStarts(big);
    for (let k = 0; k < 120; k++) buildScene(big, { stepIndex: k % 20, starts, t: (k % 30) / 30, showPaths: true });
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});
