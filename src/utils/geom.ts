import type { Vec } from '../model/types';

export const v = (x: number, y: number): Vec => ({ x, y });
export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: Vec, k: number): Vec => ({ x: a.x * k, y: a.y * k });
export const len = (a: Vec): number => Math.hypot(a.x, a.y);
export const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const lerpV = (a: Vec, b: Vec, t: number): Vec => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });
export const norm = (a: Vec): Vec => {
  const l = len(a) || 1;
  return { x: a.x / l, y: a.y / l };
};
export const perp = (a: Vec): Vec => ({ x: -a.y, y: a.x });
export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
export const round = (x: number, d = 3): number => Math.round(x * 10 ** d) / 10 ** d;
export const roundV = (p: Vec): Vec => ({ x: round(p.x), y: round(p.y) });

/** Smooth ease-in-out used for every animated motion. */
export const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
/** Softer ease for running players: accelerate, cruise, decelerate. */
export const easeRun = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** Distance from point p to segment ab. */
export function distToSegment(p: Vec, a: Vec, b: Vec): number {
  const ab = sub(b, a);
  const l2 = ab.x * ab.x + ab.y * ab.y;
  if (l2 === 0) return dist(p, a);
  const t = clamp(((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / l2, 0, 1);
  return dist(p, { x: a.x + ab.x * t, y: a.y + ab.y * t });
}

export function distToPolyline(p: Vec, pts: Vec[]): number {
  if (pts.length === 1) return dist(p, pts[0]);
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) best = Math.min(best, distToSegment(p, pts[i - 1], pts[i]));
  return best;
}

/** Ramer–Douglas–Peucker simplification for hand-drawn paths. */
export function simplify(points: Vec[], tolerance: number): Vec[] {
  if (points.length <= 2) return points.slice();
  let maxD = 0;
  let idx = 0;
  const a = points[0];
  const b = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d = distToSegment(points[i], a, b);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD > tolerance) {
    const left = simplify(points.slice(0, idx + 1), tolerance);
    const right = simplify(points.slice(idx), tolerance);
    return left.slice(0, -1).concat(right);
  }
  return [a, b];
}

/** Catmull-Rom spline through all points, sampled into a dense polyline. */
export function catmullRom(points: Vec[], samplesPerSegment = 16): Vec[] {
  if (points.length < 3) return points.slice();
  const out: Vec[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    for (let s = 0; s < samplesPerSegment; s++) {
      const t = s / samplesPerSegment;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/** Quadratic bezier through a control handle that lies ON the curve at t=0.5. */
export function quadThrough(a: Vec, mid: Vec, b: Vec, samples = 32): Vec[] {
  const c = { x: 2 * mid.x - (a.x + b.x) / 2, y: 2 * mid.y - (a.y + b.y) / 2 };
  const out: Vec[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const u = 1 - t;
    out.push({ x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y });
  }
  return out;
}

/** Arc-length parameterised polyline. */
export class Polyline {
  readonly pts: Vec[];
  readonly cum: number[];
  readonly length: number;
  constructor(pts: Vec[]) {
    this.pts = pts.length ? pts : [{ x: 0, y: 0 }];
    this.cum = [0];
    for (let i = 1; i < this.pts.length; i++) this.cum.push(this.cum[i - 1] + dist(this.pts[i - 1], this.pts[i]));
    this.length = this.cum[this.cum.length - 1];
  }
  at(f: number): Vec {
    if (this.pts.length === 1 || this.length === 0) return this.pts[this.pts.length - 1];
    const target = clamp(f, 0, 1) * this.length;
    let lo = 0;
    let hi = this.cum.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] < target) lo = mid;
      else hi = mid;
    }
    const seg = this.cum[hi] - this.cum[lo] || 1;
    return lerpV(this.pts[lo], this.pts[hi], (target - this.cum[lo]) / seg);
  }
  tangentAt(f: number): Vec {
    const e = 0.5 / Math.max(this.length, 0.01);
    const a = this.at(Math.max(0, f - e));
    const b = this.at(Math.min(1, f + e));
    return norm(sub(b, a));
  }
  /** Sub-polyline between two arc-length fractions. */
  slice(f0: number, f1: number): Vec[] {
    const a = clamp(f0, 0, 1) * this.length;
    const b = clamp(f1, 0, 1) * this.length;
    const out: Vec[] = [this.at(f0)];
    for (let i = 1; i < this.pts.length - 1; i++) if (this.cum[i] > a && this.cum[i] < b) out.push(this.pts[i]);
    out.push(this.at(f1));
    return out;
  }
}

export function pathToD(pts: Vec[], closed = false): string {
  if (!pts.length) return '';
  let d = `M${r2(pts[0].x)} ${r2(pts[0].y)}`;
  for (let i = 1; i < pts.length; i++) d += `L${r2(pts[i].x)} ${r2(pts[i].y)}`;
  return closed ? d + 'Z' : d;
}

const r2 = (x: number) => Math.round(x * 1000) / 1000;
