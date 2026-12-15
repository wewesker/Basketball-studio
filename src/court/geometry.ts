import type { CourtSettings, CourtStandard, CourtType, Vec } from '../model/types';

/** Official dimensions in metres. */
export interface CourtDims {
  length: number;
  width: number;
  basketFromBaseline: number;
  boardFromBaseline: number;
  boardWidth: number;
  rimRadius: number;
  threeRadius: number;
  threeCornerY: number;
  keyWidth: number;
  ftLineFromBaseline: number;
  ftCircleRadius: number;
  restrictedRadius: number;
  centerCircleRadius: number;
  line: number;
}

export const DIMS: Record<CourtStandard, CourtDims> = {
  fiba: {
    length: 28,
    width: 15,
    basketFromBaseline: 1.575,
    boardFromBaseline: 1.2,
    boardWidth: 1.8,
    rimRadius: 0.225,
    threeRadius: 6.75,
    threeCornerY: 6.6,
    keyWidth: 4.9,
    ftLineFromBaseline: 5.8,
    ftCircleRadius: 1.8,
    restrictedRadius: 1.25,
    centerCircleRadius: 1.8,
    line: 0.05,
  },
  nba: {
    length: 28.65,
    width: 15.24,
    basketFromBaseline: 1.6,
    boardFromBaseline: 1.22,
    boardWidth: 1.83,
    rimRadius: 0.23,
    threeRadius: 7.24,
    threeCornerY: 6.71,
    keyWidth: 4.88,
    ftLineFromBaseline: 5.79,
    ftCircleRadius: 1.83,
    restrictedRadius: 1.22,
    centerCircleRadius: 1.83,
    line: 0.05,
  },
};

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Visible world area for each court variant (before orientation/attack rotation). */
export function courtWorldBounds(type: CourtType, standard: CourtStandard, margin = 1.1): Rect {
  const d = DIMS[standard];
  const L = d.length / 2;
  const W = d.width / 2;
  switch (type) {
    case 'full':
      return { x0: -L - margin, y0: -W - margin, x1: L + margin, y1: W + margin };
    case 'half':
      return { x0: -0.6, y0: -W - margin, x1: L + margin, y1: W + margin };
    case 'front':
      return { x0: -d.centerCircleRadius - margin, y0: -W - margin, x1: L + margin, y1: W + margin };
    case 'back':
      return { x0: -L - margin, y0: -W - margin, x1: d.centerCircleRadius + margin, y1: W + margin };
  }
}

/** Rim centre of the basket on the given side (+1 = attacking basket). */
export function rimPos(standard: CourtStandard, side: 1 | -1 = 1): Vec {
  const d = DIMS[standard];
  return { x: side * (d.length / 2 - d.basketFromBaseline), y: 0 };
}

/**
 * 2x2 rotation that maps world space to view space.
 * attack = -1 rotates the play by 180°; vertical rotates so the offence attacks upward.
 */
export interface Mat {
  a: number;
  b: number;
  c: number;
  d: number;
}

export function viewMatrix(court: CourtSettings): Mat {
  const s = court.attack;
  if (court.orientation === 'vertical') {
    // view.x = s*y, view.y = -s*x  (attack → up)
    return { a: 0, b: -s, c: s, d: 0 };
  }
  return { a: s, b: 0, c: 0, d: s };
}

/** Apply matrix: view = M * world, with M = [[a c],[b d]] (SVG matrix(a,b,c,d,0,0) convention). */
export const apply = (m: Mat, p: Vec): Vec => ({ x: m.a * p.x + m.c * p.y, y: m.b * p.x + m.d * p.y });
/** Rotation matrices are orthonormal, so the inverse is the transpose. */
export const applyInv = (m: Mat, p: Vec): Vec => ({ x: m.a * p.x + m.b * p.y, y: m.c * p.x + m.d * p.y });

export function viewBounds(court: CourtSettings): Rect {
  const w = courtWorldBounds(court.type, court.standard);
  const m = viewMatrix(court);
  const pts = [
    apply(m, { x: w.x0, y: w.y0 }),
    apply(m, { x: w.x1, y: w.y0 }),
    apply(m, { x: w.x0, y: w.y1 }),
    apply(m, { x: w.x1, y: w.y1 }),
  ];
  return {
    x0: Math.min(...pts.map((p) => p.x)),
    y0: Math.min(...pts.map((p) => p.y)),
    x1: Math.max(...pts.map((p) => p.x)),
    y1: Math.max(...pts.map((p) => p.y)),
  };
}

export interface CourtLine {
  d: string;
  kind: 'line' | 'paint' | 'board' | 'rim' | 'boundary';
}

const f = (x: number) => Math.round(x * 1000) / 1000;

/** All court markings as SVG path data in world coordinates. Shared by the SVG editor and the canvas exporter. */
export function courtMarkings(standard: CourtStandard): CourtLine[] {
  const d = DIMS[standard];
  const L = d.length / 2;
  const W = d.width / 2;
  const out: CourtLine[] = [];
  out.push({ kind: 'boundary', d: `M${-L} ${-W}H${L}V${W}H${-L}Z` });
  out.push({ kind: 'line', d: `M0 ${-W}V${W}` });
  const cr = d.centerCircleRadius;
  out.push({ kind: 'line', d: `M0 ${-cr}A${cr} ${cr} 0 1 1 0 ${cr}A${cr} ${cr} 0 1 1 0 ${-cr}` });

  for (const side of [1, -1] as const) {
    const base = side * L; // baseline x
    const bx = side * (L - d.basketFromBaseline); // basket x
    const kw = d.keyWidth / 2;
    const ftx = side * (L - d.ftLineFromBaseline);
    // Key (painted area)
    out.push({ kind: 'paint', d: `M${base} ${-kw}H${ftx}V${kw}H${base}Z` });
    // Free-throw circle: solid half outside the key, dashed half inside is drawn as solid thin for clarity
    const fr = d.ftCircleRadius;
    out.push({ kind: 'line', d: `M${ftx} ${-fr}A${fr} ${fr} 0 0 ${side === 1 ? 0 : 1} ${ftx} ${fr}` });
    out.push({ kind: 'line', d: dashedArc(ftx, 0, fr, side === 1 ? -Math.PI / 2 : Math.PI / 2, side === 1 ? Math.PI / 2 : (3 * Math.PI) / 2) });
    // Three-point line
    const R = d.threeRadius;
    const cy = d.threeCornerY;
    const dx = Math.sqrt(Math.max(R * R - cy * cy, 0));
    const jx = bx - side * dx; // where the straight corner line meets the arc
    out.push({
      kind: 'line',
      d: `M${base} ${-cy}H${f(jx)}A${R} ${R} 0 0 ${side === 1 ? 0 : 1} ${f(jx)} ${cy}H${base}`,
    });
    // Restricted area (no-charge semicircle)
    const rr = d.restrictedRadius;
    const bbx = side * (L - d.boardFromBaseline);
    out.push({
      kind: 'line',
      d: `M${bbx} ${-rr}H${bx}A${rr} ${rr} 0 0 ${side === 1 ? 0 : 1} ${bx} ${rr}H${bbx}`,
    });
    // Backboard and rim
    const bw = d.boardWidth / 2;
    out.push({ kind: 'board', d: `M${bbx} ${-bw}V${bw}` });
    out.push({ kind: 'board', d: `M${bbx} 0H${f(bx - side * d.rimRadius)}` });
    const r = d.rimRadius;
    out.push({ kind: 'rim', d: `M${f(bx - r)} 0A${r} ${r} 0 1 1 ${f(bx + r)} 0A${r} ${r} 0 1 1 ${f(bx - r)} 0` });
    // Lane-space marks
    for (const m of [1.75, 2.6, 3.45]) {
      const mx = f(side * (L - m));
      out.push({ kind: 'line', d: `M${mx} ${-kw}V${-kw - 0.1}M${mx} ${kw}V${kw + 0.1}` });
    }
    // Throw-in lines on the sideline (FIBA: 8.325 m from the inside edge of the end line)
    const tx = f(side * (L - 8.325));
    out.push({ kind: 'line', d: `M${tx} ${-W}V${-W - 0.15}` });
  }
  return out;
}

function dashedArc(cx: number, cy: number, r: number, a0: number, a1: number, n = 10): string {
  let s = '';
  const span = (a1 - a0) / (n * 2);
  for (let i = 0; i < n * 2; i += 2) {
    const s0 = a0 + i * span;
    const s1 = s0 + span;
    s += `M${f(cx + r * Math.cos(s0))} ${f(cy + r * Math.sin(s0))}A${r} ${r} 0 0 1 ${f(cx + r * Math.cos(s1))} ${f(cy + r * Math.sin(s1))}`;
  }
  return s;
}

export function courtPlayingArea(standard: CourtStandard): Rect {
  const d = DIMS[standard];
  return { x0: -d.length / 2, y0: -d.width / 2, x1: d.length / 2, y1: d.width / 2 };
}
