/**
 * Turns the 2D scene primitives (paths, arrowheads, screen bars, drawings)
 * into flat meshes lying on the 3D floor, so both views share one notation.
 */
import * as THREE from 'three';
import type { Prim } from '../scene/build';
import type { Vec } from '../model/types';

type Batch = { color: THREE.Color; opacity: number; pos: number[]; order: number };

export interface FloorText {
  p: Vec;
  text: string;
  size: number;
  color: string;
  opacity: number;
}

function parseColor(c: string): { color: THREE.Color; alpha: number } {
  const m = /^rgba?\(([^)]+)\)$/i.exec(c.trim());
  if (m) {
    const [r, g, b, a] = m[1].split(',').map((x) => parseFloat(x));
    return { color: new THREE.Color(r / 255, g / 255, b / 255), alpha: Number.isFinite(a) ? a : 1 };
  }
  return { color: new THREE.Color(c), alpha: 1 };
}

/** Parse the M/L/H/V/Z subset of SVG path data produced by the scene builder. */
export function parsePath(d: string): { pts: Vec[]; closed: boolean }[] {
  const out: { pts: Vec[]; closed: boolean }[] = [];
  const re = /([MLHVZ])([^MLHVZ]*)/gi;
  let cur: { pts: Vec[]; closed: boolean } | null = null;
  let last: Vec = { x: 0, y: 0 };
  let m: RegExpExecArray | null;
  while ((m = re.exec(d))) {
    const cmd = m[1].toUpperCase();
    const nums = m[2].trim() ? m[2].trim().split(/[\s,]+/).map(Number) : [];
    if (cmd === 'M') {
      cur = { pts: [{ x: nums[0], y: nums[1] }], closed: false };
      out.push(cur);
      last = cur.pts[0];
      for (let i = 2; i + 1 < nums.length; i += 2) cur.pts.push((last = { x: nums[i], y: nums[i + 1] }));
    } else if (cmd === 'L' && cur) {
      for (let i = 0; i + 1 < nums.length; i += 2) cur.pts.push((last = { x: nums[i], y: nums[i + 1] }));
    } else if (cmd === 'H' && cur) {
      cur.pts.push((last = { x: nums[0], y: last.y }));
    } else if (cmd === 'V' && cur) {
      cur.pts.push((last = { x: last.x, y: nums[0] }));
    } else if (cmd === 'Z' && cur) {
      cur.closed = true;
    }
  }
  return out;
}

function dashSplit(pts: Vec[], dash: number[]): Vec[][] {
  const on = Math.max(dash[0], 0);
  const off = Math.max(dash[1] ?? dash[0], 0.01);
  const segs: Vec[][] = [];
  let drawing = true;
  let left = on;
  let cur: Vec[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    let a = pts[i - 1];
    const b = pts[i];
    let segLen = Math.hypot(b.x - a.x, b.y - a.y);
    while (segLen > 1e-6) {
      const step = Math.min(left, segLen);
      const t = step / segLen;
      const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      if (drawing) cur.push(p);
      left -= step;
      segLen -= step;
      a = p;
      if (left <= 1e-6) {
        if (drawing) segs.push(cur);
        drawing = !drawing;
        left = drawing ? Math.max(on, 1e-3) : off;
        cur = [p];
      }
    }
  }
  if (drawing && cur.length > 1) segs.push(cur);
  return segs;
}

function pushTri(arr: number[], a: Vec, b: Vec, c: Vec) {
  arr.push(a.x, 0, a.y, b.x, 0, b.y, c.x, 0, c.y);
}

function disc(arr: number[], c: Vec, r: number, n = 10) {
  for (let i = 0; i < n; i++) {
    const t0 = (i / n) * Math.PI * 2;
    const t1 = ((i + 1) / n) * Math.PI * 2;
    pushTri(arr, c, { x: c.x + r * Math.cos(t0), y: c.y + r * Math.sin(t0) }, { x: c.x + r * Math.cos(t1), y: c.y + r * Math.sin(t1) });
  }
}

function ribbon(arr: number[], pts: Vec[], w: number, round: boolean) {
  const h = w / 2;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy);
    if (l < 1e-6) continue;
    const nx = (-dy / l) * h;
    const ny = (dx / l) * h;
    const a1 = { x: a.x + nx, y: a.y + ny };
    const a2 = { x: a.x - nx, y: a.y - ny };
    const b1 = { x: b.x + nx, y: b.y + ny };
    const b2 = { x: b.x - nx, y: b.y - ny };
    pushTri(arr, a1, b1, b2);
    pushTri(arr, a1, b2, a2);
    if (round || i < pts.length - 1) disc(arr, b, h, 8);
  }
  if (round && pts.length) disc(arr, pts[0], h, 8);
}

function fillPolygon(arr: number[], pts: Vec[]) {
  if (pts.length < 3) return;
  const contour = pts.map((p) => new THREE.Vector2(p.x, p.y));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  for (const [i, j, k] of tris) pushTri(arr, pts[i], pts[j], pts[k]);
}

/** Build one mesh per colour/opacity for all floor primitives; texts are returned for sprites. */
export function buildOverlay(prims: Prim[], y = 0.02): { group: THREE.Group; texts: FloorText[]; dispose: () => void } {
  const batches = new Map<string, Batch>();
  const texts: FloorText[] = [];
  let order = 0;
  const batch = (colorStr: string, opacity: number) => {
    const { color, alpha } = parseColor(colorStr);
    const op = Math.max(0, Math.min(1, opacity * alpha));
    const key = `${color.getHexString()}|${op.toFixed(3)}`;
    let b = batches.get(key);
    if (!b) {
      b = { color, opacity: op, pos: [], order: order++ };
      batches.set(key, b);
    }
    return b.pos;
  };

  for (const p of prims) {
    const opacity = p.t !== 'floor' && p.opacity !== undefined ? p.opacity : 1;
    if (opacity <= 0.001) continue;
    if (p.t === 'text') {
      texts.push({ p: p.p, text: p.text, size: p.size, color: p.color, opacity });
      continue;
    }
    if (p.t === 'circle') {
      if (p.fill && p.fill !== 'none') disc(batch(p.fill, opacity), p.c, p.r, 24);
      if (p.stroke && p.stroke !== 'none' && p.w) {
        const arr = batch(p.stroke, opacity);
        const n = 40;
        const ring: Vec[] = [];
        for (let i = 0; i <= n; i++) ring.push({ x: p.c.x + p.r * Math.cos((i / n) * Math.PI * 2), y: p.c.y + p.r * Math.sin((i / n) * Math.PI * 2) });
        ribbon(arr, ring, p.w, false);
      }
      continue;
    }
    if (p.t !== 'path') continue;
    for (const sub of parsePath(p.d)) {
      if (p.fill && p.fill !== 'none') fillPolygon(batch(p.fill, opacity), sub.pts);
      if (p.stroke && p.stroke !== 'none' && p.w) {
        const pts = sub.closed ? [...sub.pts, sub.pts[0]] : sub.pts;
        const arr = batch(p.stroke, opacity);
        if (p.dash && p.dash.length) {
          const dotted = p.dash[0] < 0.01;
          if (dotted) {
            // Dotted line: discs along the path
            for (const seg of dashSplit(pts, [0.001, p.dash[1]])) disc(arr, seg[0], p.w / 2, 8);
          } else for (const seg of dashSplit(pts, p.dash)) ribbon(arr, seg, p.w, false);
        } else ribbon(arr, pts, p.w, p.cap !== 'butt');
      }
    }
  }

  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  for (const b of [...batches.values()].sort((a, c) => a.order - c.order)) {
    if (!b.pos.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    const mat = new THREE.MeshBasicMaterial({ color: b.color, transparent: true, opacity: b.opacity, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = y + b.order * 0.0006;
    mesh.renderOrder = 3 + b.order;
    group.add(mesh);
    disposables.push(geo, mat);
  }
  return { group, texts, dispose: () => disposables.forEach((d) => d.dispose()) };
}
