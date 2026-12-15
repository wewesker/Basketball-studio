/**
 * Scene builder: Play + frame → flat list of drawing primitives in world space.
 * The SVG editor view and the Canvas exporter both render these primitives,
 * so the exported video matches the editor pixel for pixel in layout.
 */
import { DIMS, applyInv, courtMarkings, courtPlayingArea, rimPos, type Mat, type Rect, viewMatrix } from '../court/geometry';
import {
  type Action,
  type Drawing,
  type LayerId,
  type LineStyle,
  type Play,
  type ScreenType,
  type Step,
  type Vec,
  layerOfAction,
  layerOfDrawing,
} from '../model/types';
import { Polyline, add, catmullRom, mul, norm, pathToD, perp, quadThrough, sub } from '../utils/geom';
import { type FrameState, type StepStart, actionStartPoints, bendPoint, endDirection, evaluateStep, isPathAction, playerPosAt, resolvedPath } from './engine';

export type Prim =
  | {
      t: 'path';
      d: string;
      stroke?: string;
      fill?: string;
      w?: number;
      dash?: number[];
      opacity?: number;
      cap?: 'round' | 'butt' | 'square';
      join?: 'round' | 'miter';
      id?: string;
    }
  | { t: 'circle'; c: Vec; r: number; fill?: string; stroke?: string; w?: number; opacity?: number; id?: string }
  | {
      t: 'text';
      p: Vec;
      text: string;
      size: number;
      color: string;
      weight: number;
      font: 'cond' | 'ui';
      anchor: 'middle' | 'start';
      opacity?: number;
      halo?: string;
      id?: string;
    }
  | { t: 'floor'; rect: Rect; standard: Play['court']['standard'] };

export const COLORS = {
  chalk: '#F4F2EC',
  line: 'rgba(244,242,236,0.92)',
  floor: '#3A2A1E',
  floorPlank: 'rgba(0,0,0,0.13)',
  floorShine: 'rgba(255,214,170,0.05)',
  paint: 'rgba(255,122,26,0.10)',
  apron: '#2B2018',
  orange: '#FF7A1A',
  pass: '#FFB273',
  select: '#FF7A1A',
};

export const SCREEN_STYLE: Record<ScreenType, { color: string; short: string }> = {
  'on-ball': { color: '#FF7A1A', short: 'ПИК' },
  'off-ball': { color: '#F4F2EC', short: 'БЕЗ' },
  down: { color: '#7FD1FF', short: 'ВНИЗ' },
  back: { color: '#C59BFF', short: 'ОБР' },
  flare: { color: '#5FE3A1', short: 'ФЛЭР' },
  'pin-down': { color: '#FFD166', short: 'ПИН' },
  double: { color: '#FF8FA3', short: 'ДВОЙ' },
};

export const PLAYER_RADIUS = 0.46;
export const BALL_RADIUS = 0.2;

export function dashFor(style: LineStyle, w: number): number[] | undefined {
  if (style === 'dashed') return [w * 4, w * 2.6];
  if (style === 'dotted') return [0.001, w * 2.4];
  return undefined;
}

export function arrowHead(tip: Vec, dir: Vec, size: number): string {
  const back = sub(tip, mul(dir, size));
  const side = mul(perp(dir), size * 0.55);
  return pathToD([tip, add(back, side), add(back, mul(dir, size * 0.25)), sub(back, side)], true);
}

/** Zig-zag polyline that follows a path (classic dribble notation). */
export function zigzag(poly: Polyline, amplitude = 0.16, wavelength = 0.55, tailLen = 0.6): Vec[] {
  const out: Vec[] = [];
  const L = poly.length;
  if (L < 0.05) return poly.pts.slice();
  const usable = Math.max(L - tailLen, 0);
  const steps = Math.max(2, Math.round((usable / wavelength) * 8));
  for (let i = 0; i <= steps; i++) {
    const s = (i / steps) * usable;
    const f = s / L;
    const p = poly.at(f);
    const n = perp(poly.tangentAt(f));
    const off = Math.sin((s / wavelength) * Math.PI * 2) * amplitude;
    out.push(add(p, mul(n, off)));
  }
  out.push(poly.at(1));
  return out;
}

export interface BuildOptions {
  stepIndex: number;
  starts: StepStart[];
  /** Local time 0..1 in the step; null = static edit view (step start + all paths). */
  t: number | null;
  showPaths: boolean;
  selectedId?: string | null;
  /** Hide layers marked invisible. Exports always respect visibility too. */
  respectLayers?: boolean;
  hideHiddenOnly?: boolean;
  /** 3D view: the arena draws the court, players and ball itself. */
  skipCourt?: boolean;
  skipBodies?: boolean;
}

export interface BuiltScene {
  prims: Prim[];
  frame: FrameState;
  matrix: Mat;
}

export function buildScene(play: Play, opt: BuildOptions): BuiltScene {
  const step = play.steps[opt.stepIndex];
  const start = opt.starts[opt.stepIndex];
  const matrix = viewMatrix(play.court);
  const playing = opt.t !== null;
  const frame = evaluateStep(play, step, start, opt.t ?? 0);
  const vis = (l: LayerId) => opt.respectLayers === false || play.layers[l].visible;
  const prims: Prim[] = [];

  // Court
  if (!opt.skipCourt) prims.push({ t: 'floor', rect: courtPlayingArea(play.court.standard), standard: play.court.standard });
  for (const m of opt.skipCourt ? [] : courtMarkings(play.court.standard)) {
    if (m.kind === 'paint') prims.push({ t: 'path', d: m.d, fill: COLORS.paint, stroke: COLORS.line, w: DIMS[play.court.standard].line });
    else if (m.kind === 'board') prims.push({ t: 'path', d: m.d, stroke: COLORS.chalk, w: 0.09, cap: 'butt' });
    else if (m.kind === 'rim') prims.push({ t: 'path', d: m.d, stroke: COLORS.orange, w: 0.06 });
    else prims.push({ t: 'path', d: m.d, stroke: COLORS.line, w: m.kind === 'boundary' ? 0.07 : DIMS[play.court.standard].line, fill: 'none' });
  }

  // Drawings (below players)
  for (const d of step.drawings) {
    if (!vis(layerOfDrawing(d))) continue;
    drawDrawing(prims, d, matrix, opt.selectedId === d.id);
  }

  // Action paths
  if (opt.showPaths || !playing) {
    const startPts = actionStartPoints(step, start);
    for (const a of step.actions) {
      if (!vis(layerOfAction(a))) continue;
      drawAction(prims, play, step, start, a, startPts[a.id], frame, playing, opt.selectedId === a.id, matrix);
    }
  } else {
    // Even with paths hidden, screen bars stay visible while they are set.
    for (const a of step.actions) {
      if (a.kind !== 'screen' || !vis('screens')) continue;
      const startPts = actionStartPoints(step, start);
      drawScreenBar(prims, play, step, start, a, startPts[a.id], frame.screens[a.id] ?? 0, false, matrix);
    }
  }

  // Players
  if (vis('players') && !opt.skipBodies) {
    const order = [...play.players].sort((a, b) => (a.team === b.team ? 0 : a.team === 'B' ? -1 : 1));
    for (const p of order) {
      const pos = frame.positions[p.id];
      if (!pos) continue;
      const team = play.teams[p.team];
      const r = PLAYER_RADIUS * p.size;
      if (opt.selectedId === p.id) prims.push({ t: 'circle', c: pos, r: r + 0.17, fill: 'none', stroke: COLORS.select, w: 0.1 });
      prims.push({ t: 'circle', c: add(pos, applyInv(matrix, { x: 0.04, y: 0.07 })), r, fill: 'rgba(0,0,0,0.35)' });
      prims.push({ t: 'circle', c: pos, r, fill: team.color, stroke: 'rgba(255,255,255,0.85)', w: 0.06, id: p.id });
      prims.push({ t: 'text', p: pos, text: p.number, size: r * (p.number.length > 1 ? 1.05 : 1.25), color: team.textColor, weight: 700, font: 'cond', anchor: 'middle' });
      if (p.label && vis('text')) {
        const below = add(pos, applyInv(matrix, { x: 0, y: r + 0.38 }));
        prims.push({ t: 'text', p: below, text: p.label, size: 0.42, color: COLORS.chalk, weight: 600, font: 'ui', anchor: 'middle', halo: 'rgba(20,21,24,0.85)' });
      }
    }
  }

  // Ball
  if (frame.ball && vis('ball') && !opt.skipBodies) {
    const b = frame.ball;
    let pos = b.pos;
    if (b.holder && b.flight === null) {
      const holder = play.players.find((p) => p.id === b.holder);
      const r = PLAYER_RADIUS * (holder?.size ?? 1);
      pos = add(b.pos, applyInv(matrix, { x: r * 0.78, y: -r * 0.78 }));
    }
    const r = BALL_RADIUS * (1 + b.lift * 0.6);
    if (opt.selectedId === 'ball') prims.push({ t: 'circle', c: pos, r: r + 0.13, fill: 'none', stroke: COLORS.select, w: 0.08 });
    prims.push(...ballPrims(pos, r, matrix));
  }

  return { prims, frame, matrix };
}

export function ballPrims(pos: Vec, r: number, m: Mat): Prim[] {
  const h = applyInv(m, { x: 1, y: 0 });
  const vv = applyInv(m, { x: 0, y: 1 });
  const p = (dx: number, dy: number) => add(pos, add(mul(h, dx * r), mul(vv, dy * r)));
  const seam = 'rgba(30,18,10,0.9)';
  return [
    { t: 'circle', c: pos, r, fill: COLORS.orange, stroke: '#1E120A', w: r * 0.14, id: 'ball' },
    { t: 'path', d: pathToD([p(-1, 0), p(1, 0)]), stroke: seam, w: r * 0.11 },
    { t: 'path', d: pathToD([p(0, -1), p(0, 1)]), stroke: seam, w: r * 0.11 },
    { t: 'path', d: pathToD(quadThrough(p(-0.7, -0.7), p(-0.38, 0), p(-0.7, 0.7), 10)), stroke: seam, w: r * 0.1 },
    { t: 'path', d: pathToD(quadThrough(p(0.7, -0.7), p(0.38, 0), p(0.7, 0.7), 10)), stroke: seam, w: r * 0.1 },
  ];
}

function selectionGlow(prims: Prim[], d: string, w: number) {
  prims.push({ t: 'path', d, stroke: COLORS.select, w: w + 0.2, opacity: 0.35, cap: 'round', join: 'round', fill: 'none' });
}

function drawAction(
  prims: Prim[],
  play: Play,
  step: Step,
  start: StepStart,
  a: Action,
  pathStart: Vec | undefined,
  frame: FrameState,
  playing: boolean,
  selected: boolean,
  matrix: Mat,
) {
  const prog = frame.progress[a.id] ?? 0;
  // During playback: upcoming paths are dimmed, the consumed part disappears, finished paths vanish.
  const opacity = !playing ? 1 : prog >= 1 ? 0 : prog > 0 ? 0.9 : 0.45;
  const from = playing ? prog : 0;

  if (isPathAction(a)) {
    const s = pathStart ?? start.positions[a.kind === 'screen' ? a.screener : a.player] ?? { x: 0, y: 0 };
    const pts = resolvedPath(a, s);
    const poly = new Polyline(pts);
    const color = a.color ?? (a.kind === 'screen' ? SCREEN_STYLE[a.screenType].color : COLORS.chalk);
    const w = a.width ?? 0.085;
    if (a.kind === 'screen') {
      if (opacity > 0 && poly.length > 0.15) {
        const visible = poly.slice(from, 1);
        const d = pathToD(visible);
        if (selected) selectionGlow(prims, d, w);
        prims.push({ t: 'path', d, stroke: color, w, opacity: opacity * 0.85, cap: 'round', join: 'round', fill: 'none', id: a.id });
      }
      drawScreenBar(prims, play, step, start, a, s, playing ? frame.screens[a.id] ?? 0 : 1, selected, matrix);
      return;
    }
    if (opacity <= 0) return;
    const visible = new Polyline(poly.slice(from, 1));
    const headSize = w * 3.4;
    if (visible.length < 0.05) return;
    const trimmed = new Polyline(visible.slice(0, Math.max(0, 1 - (headSize * 0.7) / visible.length)));
    const linePts = a.kind === 'dribble' ? zigzag(trimmed, 0.15, 0.5, 0.25) : trimmed.pts;
    const d = pathToD(linePts);
    if (selected) selectionGlow(prims, pathToD(visible.pts), w);
    prims.push({ t: 'path', d, stroke: color, w, opacity, cap: 'round', join: 'round', fill: 'none', id: a.id });
    prims.push({ t: 'path', d: arrowHead(poly.at(1), endDirection(visible.pts), headSize), fill: color, opacity, id: a.id });
    return;
  }

  const startPos = (pid: string) => start.positions[pid] ?? play.initial[pid] ?? { x: 0, y: 0 };
  if (a.kind === 'pass') {
    if (opacity <= 0) return;
    const p0 = playerPosAt(step, a.from, startPos(a.from), a.start);
    const p1 = playerPosAt(step, a.to, startPos(a.to), a.end);
    const raw = a.bend ? quadThrough(p0, bendPoint(p0, p1, a.bend), p1) : [p0, p1];
    const poly = new Polyline(raw);
    if (poly.length < 0.3) return;
    const pad = PLAYER_RADIUS + 0.12;
    const f0 = Math.min(0.45, pad / poly.length);
    const f1 = 1 - Math.min(0.45, (pad + 0.05) / poly.length);
    const color = a.color ?? COLORS.pass;
    const w = a.width ?? 0.08;
    const head = w * 3.6;
    const line = poly.slice(Math.max(f0, playing ? Math.min(prog, f1) : f0), f1 - (head * 0.6) / poly.length);
    const d = pathToD(line);
    if (selected) selectionGlow(prims, pathToD(poly.slice(f0, f1)), w);
    prims.push({ t: 'path', d, stroke: color, w, dash: [w * 3.2, w * 2.4], opacity, cap: 'butt', fill: 'none', id: a.id });
    prims.push({ t: 'path', d: arrowHead(poly.at(f1), poly.tangentAt(f1), head), fill: color, opacity, id: a.id });
    return;
  }

  if (a.kind === 'shot') {
    if (opacity <= 0) return;
    const p0 = playerPosAt(step, a.player, startPos(a.player), a.start);
    const rim = rimPos(play.court.standard, p0.x >= 0 ? 1 : -1);
    const dir = norm(sub(rim, p0));
    const a0 = add(p0, mul(dir, PLAYER_RADIUS + 0.12));
    const a1 = sub(rim, mul(dir, 0.35));
    if (Math.hypot(a1.x - a0.x, a1.y - a0.y) < 0.3) return;
    const color = a.color ?? COLORS.orange;
    const w = a.width ?? 0.06;
    const n = mul(perp(dir), 0.09);
    const end = sub(a1, mul(dir, w * 3));
    const d = pathToD([add(a0, n), add(end, n)]) + pathToD([sub(a0, n), sub(end, n)]);
    if (selected) selectionGlow(prims, pathToD([a0, a1]), 0.2);
    prims.push({ t: 'path', d, stroke: color, w, opacity, cap: 'butt', fill: 'none', id: a.id });
    prims.push({ t: 'path', d: arrowHead(a1, dir, 0.34), fill: color, opacity, id: a.id });
    // "Shot" mark: small burst at the shooter's feet
    prims.push({ t: 'circle', c: a0, r: 0.1, fill: color, opacity, id: a.id });
  }
}

export function screenBarGeometry(play: Play, step: Step, start: StepStart, a: Extract<Action, { kind: 'screen' }>, s: Vec) {
  const pts = resolvedPath(a, s);
  const spot = pts[pts.length - 1];
  let dir: Vec;
  if (a.angle !== null) dir = { x: Math.cos(a.angle), y: Math.sin(a.angle) };
  else if (a.user) {
    const userStart = start.positions[a.user] ?? play.initial[a.user];
    const u = userStart ? playerPosAt(step, a.user, userStart, a.start) : null;
    dir = u && Math.hypot(u.x - spot.x, u.y - spot.y) > 0.2 ? norm(sub(u, spot)) : endDirection(pts);
  } else dir = endDirection(pts);
  return { spot, dir };
}

function drawScreenBar(
  prims: Prim[],
  play: Play,
  step: Step,
  start: StepStart,
  a: Extract<Action, { kind: 'screen' }>,
  s: Vec,
  alpha: number,
  selected: boolean,
  matrix: Mat,
) {
  const { spot, dir } = screenBarGeometry(play, step, start, a, s);
  const style = SCREEN_STYLE[a.screenType];
  const color = a.color ?? style.color;
  // The bar sits between the screener and the defender/user side, perpendicular to that line.
  const n = perp(dir);
  const half = 0.55;
  const c = add(spot, mul(dir, PLAYER_RADIUS + 0.14));
  const bars = a.screenType === 'double' ? [c, add(c, mul(dir, 0.22))] : [c];
  const op = Math.max(alpha, 0.28);
  let d = '';
  for (const b of bars) d += pathToD([add(b, mul(n, half)), sub(b, mul(n, half))]);
  if (selected) selectionGlow(prims, d, 0.16);
  prims.push({ t: 'path', d, stroke: color, w: 0.16, opacity: op, cap: 'round', fill: 'none', id: a.id });
  const label = add(c, applyInv(matrix, { x: 0, y: 0 }));
  const lp = add(label, add(mul(n, half + 0.42), mul(dir, 0.05)));
  prims.push({ t: 'text', p: lp, text: style.short, size: 0.36, color, weight: 700, font: 'cond', anchor: 'middle', opacity: op, halo: 'rgba(20,21,24,0.9)' });
  if (a.user && op > 0.3) {
    const userStart = start.positions[a.user] ?? play.initial[a.user];
    if (userStart) {
      const u = playerPosAt(step, a.user, userStart, a.start);
      const dd = Math.hypot(u.x - c.x, u.y - c.y);
      if (dd > PLAYER_RADIUS * 2) {
        const tip = add(u, mul(norm(sub(c, u)), PLAYER_RADIUS + 0.1));
        prims.push({ t: 'path', d: pathToD([c, tip]), stroke: color, w: 0.035, dash: [0.001, 0.14], cap: 'round', opacity: op * 0.8, fill: 'none' });
      }
    }
  }
}

function drawDrawing(prims: Prim[], d: Drawing, m: Mat, selected: boolean) {
  const dash = 'style' in d ? dashFor(d.style, d.width) : undefined;
  const cap = d.kind === 'line' || d.kind === 'arrow' ? (d.style === 'dotted' ? 'round' : 'round') : 'round';
  switch (d.kind) {
    case 'free': {
      const pd = pathToD(d.points.length > 2 ? catmullRom(d.points, 4) : d.points);
      if (selected) selectionGlow(prims, pd, d.width);
      prims.push({ t: 'path', d: pd, stroke: d.color, w: d.width, cap: 'round', join: 'round', fill: 'none', id: d.id });
      break;
    }
    case 'line': {
      const pd = pathToD(d.points);
      if (selected) selectionGlow(prims, pd, d.width);
      prims.push({ t: 'path', d: pd, stroke: d.color, w: d.width, dash, cap, fill: 'none', id: d.id });
      break;
    }
    case 'arrow': {
      const pts = d.curved && d.points.length === 3 ? quadThrough(d.points[0], d.points[1], d.points[2]) : [d.points[0], d.points[d.points.length - 1]];
      const poly = new Polyline(pts);
      if (poly.length < 0.05) return;
      const hs = d.headSize;
      const f0 = d.head === 'both' ? Math.min(0.4, (hs * 0.7) / poly.length) : 0;
      const f1 = d.head === 'none' ? 1 : 1 - Math.min(0.4, (hs * 0.7) / poly.length);
      const pd = pathToD(poly.slice(f0, f1));
      if (selected) selectionGlow(prims, pathToD(pts), d.width);
      prims.push({ t: 'path', d: pd, stroke: d.color, w: d.width, dash, cap: dash ? 'butt' : 'round', join: 'round', fill: 'none', id: d.id });
      if (d.head !== 'none') prims.push({ t: 'path', d: arrowHead(poly.at(1), poly.tangentAt(1), hs), fill: d.color, id: d.id });
      if (d.head === 'both') prims.push({ t: 'path', d: arrowHead(poly.at(0), mul(poly.tangentAt(0), -1), hs), fill: d.color, id: d.id });
      break;
    }
    case 'circle': {
      if (selected) prims.push({ t: 'circle', c: d.center, r: d.radius, stroke: COLORS.select, w: d.width + 0.2, opacity: 0.35, fill: 'none' });
      // Sampled polygon rather than SVG arcs so the 3D floor overlay can use it too.
      const ring: Vec[] = [];
      for (let i = 0; i < 72; i++) ring.push({ x: d.center.x + d.radius * Math.cos((i / 72) * Math.PI * 2), y: d.center.y + d.radius * Math.sin((i / 72) * Math.PI * 2) });
      const pd = pathToD(ring, true);
      prims.push({ t: 'path', d: pd, stroke: d.color, w: d.width, dash, fill: d.fill ? hexAlpha(d.color, 0.2) : 'none', id: d.id });
      break;
    }
    case 'rect': {
      const pd = `M${d.a.x} ${d.a.y}H${d.b.x}V${d.b.y}H${d.a.x}Z`;
      if (selected) selectionGlow(prims, pd, d.width);
      prims.push({ t: 'path', d: pd, stroke: d.color, w: d.width, dash, join: 'round', fill: d.fill ? hexAlpha(d.color, 0.2) : 'none', id: d.id });
      break;
    }
    case 'text': {
      if (selected) {
        const off = applyInv(m, { x: 0, y: 0 });
        prims.push({ t: 'circle', c: add(d.pos, off), r: 0.12, fill: COLORS.select });
      }
      const lines = d.text.split('\n');
      const lh = d.size * 1.2;
      lines.forEach((line, i) => {
        const p = add(d.pos, applyInv(m, { x: 0, y: (i - (lines.length - 1) / 2) * lh }));
        prims.push({ t: 'text', p, text: line, size: d.size, color: d.color, weight: d.bold ? 700 : 500, font: 'ui', anchor: 'middle', halo: 'rgba(20,21,24,0.75)', id: d.id });
      });
      break;
    }
  }
}

export function hexAlpha(hex: string, a: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** Where the ball is drawn (offset from the holder's marker), in world space. */
export function ballDisplayPos(play: Play, frame: FrameState, m: Mat): Vec | null {
  const b = frame.ball;
  if (!b) return null;
  if (b.holder && b.flight === null) {
    const holder = play.players.find((p) => p.id === b.holder);
    const r = PLAYER_RADIUS * (holder?.size ?? 1);
    return add(b.pos, applyInv(m, { x: r * 0.78, y: -r * 0.78 }));
  }
  return b.pos;
}
