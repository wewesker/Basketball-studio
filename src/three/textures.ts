import * as THREE from 'three';
import { DIMS, courtMarkings, type Rect } from '../court/geometry';
import type { CourtStandard } from '../model/types';
import { FONT_COND, FONT_UI } from '../render/fonts';

export const ARENA = {
  floor: '#2A231F',
  plank: 'rgba(0,0,0,0.22)',
  plankLight: 'rgba(255,220,190,0.035)',
  paint: '#A63C17',
  apronBand: '#8C2F10',
  outside: '#161311',
  line: '#F4F2EC',
};

/** Floor area covered by the floor texture (court + apron), in court metres. */
export function floorRect(standard: CourtStandard, margin = 3.2): Rect {
  const d = DIMS[standard];
  return { x0: -d.length / 2 - margin, y0: -d.width / 2 - margin, x1: d.length / 2 + margin, y1: d.width / 2 + margin };
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, ctx: c.getContext('2d')! };
}

/** Hardwood floor with court markings, painted keys and a coloured apron band. */
export function makeFloorTexture(standard: CourtStandard, pxWidth: number): { texture: THREE.CanvasTexture; rect: Rect } {
  const rect = floorRect(standard);
  const W = rect.x1 - rect.x0;
  const H = rect.y1 - rect.y0;
  const k = pxWidth / W;
  const { c, ctx } = canvas(Math.round(W * k), Math.round(H * k));
  const d = DIMS[standard];
  const L = d.length / 2;
  const Wd = d.width / 2;
  ctx.setTransform(k, 0, 0, k, -rect.x0 * k, -rect.y0 * k);

  ctx.fillStyle = ARENA.outside;
  ctx.fillRect(rect.x0, rect.y0, W, H);
  // Apron band just outside the lines, like a broadcast arena
  ctx.fillStyle = ARENA.apronBand;
  ctx.fillRect(-L - 1.6, -Wd - 1.6, 2 * L + 3.2, 2 * Wd + 3.2);
  ctx.fillStyle = ARENA.floor;
  ctx.fillRect(-L, -Wd, 2 * L, 2 * Wd);

  // Planks along the length of the court
  const spacing = 0.18;
  let row = 0;
  for (let y = -Wd; y < Wd; y += spacing, row++) {
    ctx.fillStyle = row % 3 === 0 ? ARENA.plankLight : 'rgba(0,0,0,0.04)';
    ctx.fillRect(-L, y, 2 * L, spacing * 0.5);
    ctx.fillStyle = ARENA.plank;
    ctx.fillRect(-L, y, 2 * L, 0.012);
    const len = 3.2 + ((row * 37) % 7) * 0.4;
    for (let x = -L + ((row * 7919) % 23) / 23 * len; x < L; x += len) ctx.fillRect(x, y, 0.012, spacing);
  }

  const marks = courtMarkings(standard);
  // Painted keys
  ctx.fillStyle = ARENA.paint;
  for (const m of marks) if (m.kind === 'paint') ctx.fill(new Path2D(m.d));
  // Centre circle tint
  ctx.beginPath();
  ctx.arc(0, 0, d.centerCircleRadius, 0, Math.PI * 2);
  ctx.fill();
  // Lines
  ctx.strokeStyle = ARENA.line;
  ctx.lineCap = 'butt';
  for (const m of marks) {
    if (m.kind === 'board' || m.kind === 'rim') continue;
    ctx.lineWidth = m.kind === 'boundary' ? 0.07 : d.line;
    ctx.stroke(new Path2D(m.d));
  }

  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { texture, rect };
}

/** Jersey: wraps around the torso cylinder with the number on the front and the back. */
export function makeJerseyTexture(color: string, textColor: string, number: string): THREE.CanvasTexture {
  const { c, ctx } = canvas(512, 256);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 512, 256);
  // Side panels
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(0, 0, 40, 256);
  ctx.fillRect(216, 0, 80, 256);
  ctx.fillRect(472, 0, 40, 256);
  ctx.fillStyle = textColor;
  ctx.font = `700 ${number.length > 1 ? 120 : 150}px ${FONT_COND}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const x of [128, 384]) ctx.fillText(number, x, 140);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const spriteCache = new Map<string, { texture: THREE.CanvasTexture; aspect: number }>();

/** Rounded label used for player numbers, player tags and floor text. */
export function labelTexture(text: string, opts: { bg?: string; fg: string; bold?: boolean; cond?: boolean; border?: string }): { texture: THREE.CanvasTexture; aspect: number } {
  const key = JSON.stringify([text, opts]);
  const hit = spriteCache.get(key);
  if (hit) return hit;
  const px = 96;
  const font = `${opts.bold === false ? 500 : 700} ${px}px ${opts.cond ? FONT_COND : FONT_UI}`;
  const probe = canvas(8, 8).ctx;
  probe.font = font;
  const tw = Math.ceil(probe.measureText(text).width);
  const padX = opts.bg ? px * 0.42 : px * 0.18;
  const w = Math.max(tw + padX * 2, opts.bg ? px * 1.3 : 8);
  const h = px * 1.45;
  const { c, ctx } = canvas(Math.ceil(w), Math.ceil(h));
  if (opts.bg) {
    ctx.fillStyle = opts.bg;
    const r = h * 0.22;
    ctx.beginPath();
    ctx.roundRect(4, 4, w - 8, h - 8, r);
    ctx.fill();
    if (opts.border) {
      ctx.strokeStyle = opts.border;
      ctx.lineWidth = 6;
      ctx.stroke();
    }
  }
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (!opts.bg) {
    ctx.strokeStyle = 'rgba(20,21,24,0.85)';
    ctx.lineWidth = px * 0.18;
    ctx.lineJoin = 'round';
    ctx.strokeText(text, w / 2, h / 2 + px * 0.04);
  }
  ctx.fillStyle = opts.fg;
  ctx.fillText(text, w / 2, h / 2 + px * 0.04);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  const out = { texture, aspect: w / h };
  spriteCache.set(key, out);
  return out;
}

export function makeBallTexture(): THREE.CanvasTexture {
  const { c, ctx } = canvas(512, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#E8732A');
  g.addColorStop(1, '#D35F1A');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);
  // Pebble grain
  for (let i = 0; i < 2500; i++) {
    ctx.fillStyle = i % 2 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)';
    ctx.fillRect((i * 97) % 512, (i * 61) % 256, 2, 2);
  }
  ctx.strokeStyle = '#1E120A';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(0, 128);
  ctx.lineTo(512, 128);
  for (const x of [128, 384]) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
  }
  ctx.stroke();
  ctx.beginPath();
  for (const x of [0, 256, 512]) {
    ctx.moveTo(x - 60, 0);
    ctx.bezierCurveTo(x + 40, 70, x + 40, 186, x - 60, 256);
  }
  ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Seats texture for the stands: rows of dark seats with a few lighter ones. */
export function makeSeatTexture(): THREE.CanvasTexture {
  const { c, ctx } = canvas(256, 64);
  ctx.fillStyle = '#17130F';
  ctx.fillRect(0, 0, 256, 64);
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 5 === 2 ? '#4A1A0E' : '#2B211C';
    ctx.fillRect(i * 32 + 3, 8, 26, 40);
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fillRect(i * 32 + 3, 8, 26, 6);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

export { FONT_UI };
