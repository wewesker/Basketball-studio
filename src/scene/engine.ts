/**
 * AnimationEngine — pure functions that turn a Play + time into a frame state.
 *
 * Step N starts exactly where step N-1 ended, so playback never teleports.
 * The editor, the live player and every exporter call the same functions,
 * which keeps what the coach sees and what lands in the video identical.
 */
import { rimPos } from '../court/geometry';
import type { Action, DribbleAction, MoveAction, Play, ScreenAction, Step, Vec } from '../model/types';
import { Polyline, catmullRom, dist, ease, easeRun, lerp, lerpV, quadThrough, sub } from '../utils/geom';

export interface BallFrame {
  holder: string | null;
  pos: Vec;
  /** 0..1 while travelling (pass/shot), null when held or resting. */
  flight: number | null;
  /** Visual lift for shots (0..1). */
  lift: number;
}

export interface FrameState {
  positions: Record<string, Vec>;
  ball: BallFrame | null;
  /** Screen action id → visibility 0..1 of the screen bar. */
  screens: Record<string, number>;
  /** Action id → progress 0..1 (for drawing the consumed part of paths). */
  progress: Record<string, number>;
}

export interface StepStart {
  positions: Record<string, Vec>;
  ball: { holder: string | null; pos: Vec } | null;
}

type PathAction = MoveAction | DribbleAction | ScreenAction;

export const isPathAction = (a: Action): a is PathAction => a.kind === 'move' || a.kind === 'dribble' || a.kind === 'screen';

export function actionPlayer(a: Action): string | null {
  switch (a.kind) {
    case 'move':
    case 'dribble':
    case 'shot':
      return a.player;
    case 'screen':
      return a.screener;
    case 'pass':
      return a.from;
  }
}

/** The geometric path an action draws, with its first point pinned to where the player actually is. */
export function resolvedPath(a: PathAction, startPos: Vec): Vec[] {
  const pts = [startPos, ...a.path.slice(1)];
  if (pts.length === 1) pts.push(startPos);
  return a.curved && pts.length > 2 ? catmullRom(pts) : pts;
}

const polyCache = new WeakMap<object, { key: string; poly: Polyline }>();
function polyFor(a: PathAction, start: Vec): Polyline {
  const key = `${start.x},${start.y}`;
  const hit = polyCache.get(a);
  if (hit && hit.key === key) return hit.poly;
  const poly = new Polyline(resolvedPath(a, start));
  polyCache.set(a, { key, poly });
  return poly;
}

function sortedPathActions(step: Step, playerId: string): PathAction[] {
  return step.actions
    .filter((a): a is PathAction => isPathAction(a) && actionPlayer(a) === playerId)
    .sort((x, y) => x.start - y.start);
}

/** Position of one player at local time t (0..1) inside a step. Also reports the start point of each of their actions. */
export function playerPosAt(step: Step, playerId: string, start: Vec, t: number): Vec {
  let pos = start;
  for (const a of sortedPathActions(step, playerId)) {
    if (t <= a.start) break;
    const poly = polyFor(a, pos);
    const span = Math.max(a.end - a.start, 1e-6);
    const local = Math.min(1, (t - a.start) / span);
    pos = poly.at(a.kind === 'dribble' ? local : easeRun(local));
    if (local < 1) break;
  }
  return pos;
}

/** Where each path action begins (the player's position at action.start). */
export function actionStartPoints(step: Step, start: StepStart): Record<string, Vec> {
  const out: Record<string, Vec> = {};
  const byPlayer = new Map<string, PathAction[]>();
  for (const a of step.actions) {
    if (!isPathAction(a)) continue;
    const p = actionPlayer(a)!;
    if (!byPlayer.has(p)) byPlayer.set(p, []);
    byPlayer.get(p)!.push(a);
  }
  for (const [pid, list] of byPlayer) {
    list.sort((x, y) => x.start - y.start);
    let pos = start.positions[pid] ?? { x: 0, y: 0 };
    for (const a of list) {
      out[a.id] = pos;
      pos = polyFor(a, pos).at(1);
    }
  }
  return out;
}

export function evaluateStep(play: Play, step: Step, start: StepStart, t: number): FrameState {
  const positions: Record<string, Vec> = {};
  for (const p of play.players) positions[p.id] = playerPosAt(step, p.id, start.positions[p.id] ?? play.initial[p.id] ?? { x: 0, y: 0 }, t);

  const progress: Record<string, number> = {};
  const screens: Record<string, number> = {};
  for (const a of step.actions) {
    const span = Math.max(a.end - a.start, 1e-6);
    progress[a.id] = Math.min(1, Math.max(0, (t - a.start) / span));
    if (a.kind === 'screen') {
      // Bar fades in over the last 15% of the screener's run and holds until the step ends.
      const appear = lerp(a.start, a.end, 0.85);
      screens[a.id] = t >= a.end ? 1 : t <= appear ? 0 : (t - appear) / Math.max(a.end - appear, 1e-6);
    }
  }

  const ball = start.ball ? evaluateBall(play, step, start, t, positions) : null;
  return { positions, ball, screens, progress };
}

function evaluateBall(play: Play, step: Step, start: StepStart, t: number, now: Record<string, Vec>): BallFrame {
  let holder = start.ball!.holder;
  let rest = start.ball!.pos;
  const startPos = (pid: string) => start.positions[pid] ?? play.initial[pid] ?? { x: 0, y: 0 };
  const posAt = (pid: string, time: number) => playerPosAt(step, pid, startPos(pid), time);
  const events = step.actions.filter((a) => a.kind === 'pass' || a.kind === 'shot' || a.kind === 'dribble').sort((x, y) => x.start - y.start);

  for (const e of events) {
    if (t < e.start) break;
    const span = Math.max(e.end - e.start, 1e-6);
    const local = Math.min(1, (t - e.start) / span);
    if (e.kind === 'dribble') {
      holder = e.player;
      continue;
    }
    // Ball origin: wherever the ball is at the start of the throw (normally in the passer's hands).
    const from = holder ? posAt(holder, e.start) : rest;
    if (e.kind === 'pass') {
      const to = posAt(e.to, e.end);
      if (local < 1) {
        const k = ease(local) * 0.25 + local * 0.75; // near-constant speed, soft release
        const pos = e.bend ? new Polyline(quadThrough(from, bendPoint(from, to, e.bend), to)).at(k) : lerpV(from, to, k);
        return { holder: null, pos, flight: local, lift: 0 };
      }
      holder = e.to;
    } else {
      const side: 1 | -1 = from.x >= 0 ? 1 : -1;
      const rim = rimPos(play.court.standard, side);
      if (local < 1) {
        const k = ease(local);
        return { holder: null, pos: lerpV(from, rim, k), flight: local, lift: Math.sin(Math.PI * k) };
      }
      holder = null;
      rest = rim;
    }
  }
  return { holder, pos: holder ? now[holder] ?? rest : rest, flight: null, lift: 0 };
}

export function bendPoint(from: Vec, to: Vec, bend: Vec): Vec {
  return { x: (from.x + to.x) / 2 + bend.x, y: (from.y + to.y) / 2 + bend.y };
}

/** Start state of every step: step i+1 starts from the end state of step i. */
export function computeStepStarts(play: Play): StepStart[] {
  const starts: StepStart[] = [];
  let cur: StepStart = {
    positions: { ...play.initial },
    ball: play.ball ? { holder: play.ball.holder, pos: play.ball.pos } : null,
  };
  for (const step of play.steps) {
    starts.push(cur);
    const end = evaluateStep(play, step, cur, 1);
    cur = { positions: end.positions, ball: end.ball ? { holder: end.ball.holder, pos: end.ball.pos } : null };
  }
  starts.push(cur); // final state (after last step)
  return starts;
}

/** Global timeline: steps laid end to end, with an optional hold between steps. */
export interface TimelineInfo {
  total: number;
  stepStartTimes: number[];
}

export function timelineInfo(play: Play): TimelineInfo {
  const gap = play.playback.stepGap;
  const stepStartTimes: number[] = [];
  let t = 0;
  play.steps.forEach((s, i) => {
    stepStartTimes.push(t);
    t += s.duration + (i < play.steps.length - 1 ? gap : 0);
  });
  return { total: t, stepStartTimes };
}

/** Map global time (seconds) → step index and local 0..1 time. */
export function locateTime(play: Play, time: number): { step: number; t: number } {
  const info = timelineInfo(play);
  const T = Math.min(Math.max(time, 0), info.total);
  for (let i = play.steps.length - 1; i >= 0; i--) {
    if (T >= info.stepStartTimes[i]) {
      const local = (T - info.stepStartTimes[i]) / Math.max(play.steps[i].duration, 1e-6);
      return { step: i, t: Math.min(1, local) };
    }
  }
  return { step: 0, t: 0 };
}

export function frameAtTime(play: Play, starts: StepStart[], time: number): { step: number; t: number; frame: FrameState } {
  const { step, t } = locateTime(play, time);
  return { step, t, frame: evaluateStep(play, play.steps[step], starts[step], t) };
}

/** Default timing for a new action so freshly drawn plays already animate sensibly. */
export function defaultTiming(step: Step, kind: Action['kind'], player: string, receiver?: string): { start: number; end: number } {
  const moves = (pid: string) => step.actions.filter((a) => isPathAction(a) && actionPlayer(a) === pid);
  if (kind === 'pass') {
    const recvMoves = receiver ? moves(receiver) : [];
    const lastEnd = Math.max(0, ...recvMoves.map((a) => a.end));
    const start = recvMoves.length ? Math.min(0.75, Math.max(0, lastEnd - 0.3)) : 0;
    return { start, end: Math.min(1, start + 0.32) };
  }
  if (kind === 'shot') {
    const last = Math.max(0, ...moves(player).map((a) => a.end));
    const ballIn = Math.max(0, ...step.actions.filter((a) => a.kind === 'pass' && a.to === player).map((a) => a.end));
    const start = Math.min(0.6, Math.max(last, ballIn));
    return { start, end: Math.min(1, start + 0.4) };
  }
  // Running actions queue up after the player's existing ones.
  const prev = moves(player);
  if (prev.length) {
    const s = Math.min(0.8, Math.max(...prev.map((a) => a.end)));
    return { start: s, end: 1 };
  }
  if (kind === 'screen') return { start: 0, end: 0.5 };
  return { start: 0, end: 1 };
}

/** Is the player holding the ball at local time t of the given step? */
export function holderAt(play: Play, stepIndex: number, starts: StepStart[], t: number): string | null {
  const f = evaluateStep(play, play.steps[stepIndex], starts[stepIndex], t);
  return f.ball && f.ball.flight === null ? f.ball.holder : null;
}

/** Unit tangent at the end of an action path – used for arrowheads and screen bars. */
export function endDirection(pts: Vec[]): Vec {
  for (let i = pts.length - 2; i >= 0; i--) {
    const d = sub(pts[pts.length - 1], pts[i]);
    if (dist(pts[pts.length - 1], pts[i]) > 1e-3) {
      const l = Math.hypot(d.x, d.y);
      return { x: d.x / l, y: d.y / l };
    }
  }
  return { x: 1, y: 0 };
}
