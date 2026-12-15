import { apply, type Mat, type Rect } from '../court/geometry';
import type { Prim } from '../scene/build';
import { FLOOR, plankLines } from './floor';
import { FONT_COND, FONT_UI } from './fonts';

/**
 * Canvas renderer for the same primitives the SVG editor draws.
 * `view` is the visible rectangle in view space; the canvas is filled edge to edge.
 */
export function drawPrims(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, prims: Prim[], m: Mat, view: Rect, width: number, height: number) {
  const k = Math.min(width / (view.x1 - view.x0), height / (view.y1 - view.y0));
  const ox = (width - (view.x1 - view.x0) * k) / 2 - view.x0 * k;
  const oy = (height - (view.y1 - view.y0) * k) / 2 - view.y0 * k;
  const world = () => ctx.setTransform(k * m.a, k * m.b, k * m.c, k * m.d, ox, oy);
  const screen = () => ctx.setTransform(1, 0, 0, 1, 0, 0);

  screen();
  ctx.fillStyle = FLOOR.apron;
  ctx.fillRect(0, 0, width, height);

  for (const p of prims) {
    ctx.globalAlpha = p.t !== 'floor' && p.opacity !== undefined ? p.opacity : 1;
    switch (p.t) {
      case 'floor': {
        world();
        const r = p.rect;
        ctx.fillStyle = FLOOR.base;
        ctx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
        ctx.strokeStyle = FLOOR.plank;
        ctx.lineWidth = 0.025;
        ctx.setLineDash([]);
        ctx.beginPath();
        for (const row of plankLines(r)) {
          ctx.moveTo(r.x0, row.y);
          ctx.lineTo(r.x1, row.y);
          for (const j of row.joints) {
            ctx.moveTo(j, row.y);
            ctx.lineTo(j, row.y - 0.3);
          }
        }
        ctx.stroke();
        // Soft centre sheen, same as the editor's radial gradient
        screen();
        const c = apply(m, { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 });
        const cx = c.x * k + ox;
        const cy = c.y * k + oy;
        const rad = Math.max(width, height) * 0.65;
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        g.addColorStop(0, 'rgba(255,200,150,0.10)');
        g.addColorStop(1, 'rgba(0,0,0,0.18)');
        world();
        ctx.save();
        ctx.beginPath();
        ctx.rect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
        ctx.clip();
        screen();
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
        break;
      }
      case 'path': {
        world();
        const path = new Path2D(p.d);
        if (p.fill && p.fill !== 'none') {
          ctx.fillStyle = p.fill;
          ctx.fill(path);
        }
        if (p.stroke && p.stroke !== 'none' && p.w) {
          ctx.strokeStyle = p.stroke;
          ctx.lineWidth = p.w;
          ctx.lineCap = p.cap ?? 'round';
          ctx.lineJoin = p.join ?? 'round';
          ctx.setLineDash(p.dash ?? []);
          ctx.stroke(path);
          ctx.setLineDash([]);
        }
        break;
      }
      case 'circle': {
        world();
        ctx.beginPath();
        ctx.arc(p.c.x, p.c.y, p.r, 0, Math.PI * 2);
        if (p.fill && p.fill !== 'none') {
          ctx.fillStyle = p.fill;
          ctx.fill();
        }
        if (p.stroke && p.stroke !== 'none' && p.w) {
          ctx.strokeStyle = p.stroke;
          ctx.lineWidth = p.w;
          ctx.setLineDash([]);
          ctx.stroke();
        }
        break;
      }
      case 'text': {
        screen();
        const q = apply(m, p.p);
        const x = q.x * k + ox;
        const y = q.y * k + oy;
        ctx.font = `${p.weight} ${p.size * k}px ${p.font === 'cond' ? FONT_COND : FONT_UI}`;
        ctx.textAlign = p.anchor === 'middle' ? 'center' : 'left';
        ctx.textBaseline = 'middle';
        if (p.halo) {
          ctx.strokeStyle = p.halo;
          ctx.lineWidth = p.size * k * 0.22;
          ctx.lineJoin = 'round';
          ctx.strokeText(p.text, x, y);
        }
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, x, y + p.size * k * 0.04);
        break;
      }
    }
  }
  ctx.globalAlpha = 1;
  screen();
}
