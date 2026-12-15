import { rimPos } from '../court/geometry';
import { type LayerId, type Play, type Selection, type Vec, layerOfAction, layerOfDrawing } from '../model/types';
import { type StepStart, actionStartPoints, bendPoint, isPathAction, playerPosAt, resolvedPath } from '../scene/engine';
import { BALL_RADIUS, PLAYER_RADIUS, screenBarGeometry } from '../scene/build';
import { catmullRom, dist, distToPolyline, quadThrough } from '../utils/geom';

export interface HitOptions {
  tol: number;
  layerFilter: LayerId | null;
  /** Include locked layers (never for editing; used for nothing currently). */
  includeLocked?: boolean;
  kinds?: Array<Selection['type']>;
}

function allowed(play: Play, layer: LayerId, opt: HitOptions) {
  const l = play.layers[layer];
  if (!l.visible) return false;
  if (l.locked && !opt.includeLocked) return false;
  if (opt.layerFilter && opt.layerFilter !== layer) return false;
  return true;
}

export function playerAt(play: Play, positions: Record<string, Vec>, p: Vec, extra = 0.25, exclude?: string): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const pl of play.players) {
    if (pl.id === exclude) continue;
    const pos = positions[pl.id];
    if (!pos) continue;
    const d = dist(pos, p);
    if (d < PLAYER_RADIUS * pl.size + extra && d < bestD) {
      best = pl.id;
      bestD = d;
    }
  }
  return best;
}

/** Top-most object under a world point, honouring layer visibility, locks and the layer filter. */
export function hitTest(play: Play, stepIndex: number, start: StepStart, p: Vec, ballPos: Vec | null, opt: HitOptions): Selection | null {
  const step = play.steps[stepIndex];
  const want = (k: Selection['type']) => !opt.kinds || opt.kinds.includes(k);

  const ballHit = want('ball') && ballPos && allowed(play, 'ball', opt) && dist(ballPos, p) < BALL_RADIUS + opt.tol * 0.7;
  const pid = want('player') && allowed(play, 'players', opt) ? playerAt(play, start.positions, p, opt.tol * 0.6) : null;
  // The ball sits on the holder's marker: pick whichever centre is closer to the finger.
  if (ballHit && (!pid || dist(ballPos!, p) < dist(start.positions[pid], p))) return { type: 'ball' };
  if (pid) return { type: 'player', id: pid };

  if (want('drawing')) {
    for (let i = step.drawings.length - 1; i >= 0; i--) {
      const d = step.drawings[i];
      if (d.kind !== 'text' || !allowed(play, 'text', opt)) continue;
      const w = Math.max(1, d.text.length * d.size * 0.28);
      if (Math.abs(p.x - d.pos.x) < w + opt.tol && Math.abs(p.y - d.pos.y) < d.size + opt.tol) return { type: 'drawing', id: d.id };
      if (dist(p, d.pos) < Math.max(w, d.size) + opt.tol) return { type: 'drawing', id: d.id };
    }
  }

  if (want('action')) {
    const startPts = actionStartPoints(step, start);
    const sp = (pid: string) => start.positions[pid] ?? play.initial[pid] ?? { x: 0, y: 0 };
    for (let i = step.actions.length - 1; i >= 0; i--) {
      const a = step.actions[i];
      if (!allowed(play, layerOfAction(a), opt)) continue;
      let poly: Vec[] = [];
      if (isPathAction(a)) {
        poly = resolvedPath(a, startPts[a.id] ?? sp(a.kind === 'screen' ? a.screener : a.player));
        if (a.kind === 'screen') {
          const { spot, dir } = screenBarGeometry(play, step, start, a, poly[0]);
          const c = { x: spot.x + dir.x * (PLAYER_RADIUS + 0.14), y: spot.y + dir.y * (PLAYER_RADIUS + 0.14) };
          if (dist(c, p) < 0.6 + opt.tol) return { type: 'action', id: a.id };
        }
      } else if (a.kind === 'pass') {
        const p0 = playerPosAt(step, a.from, sp(a.from), a.start);
        const p1 = playerPosAt(step, a.to, sp(a.to), a.end);
        poly = a.bend ? quadThrough(p0, bendPoint(p0, p1, a.bend), p1) : [p0, p1];
      } else if (a.kind === 'shot') {
        const p0 = playerPosAt(step, a.player, sp(a.player), a.start);
        poly = [p0, rimPos(play.court.standard, p0.x >= 0 ? 1 : -1)];
      }
      // Ignore the bit hidden under the player marker so taps on players still select players.
      if (poly.length >= 2 && distToPolyline(p, poly) < opt.tol + 0.06 && dist(p, poly[0]) > PLAYER_RADIUS * 0.8) return { type: 'action', id: a.id };
    }
  }

  if (want('drawing')) {
    for (let i = step.drawings.length - 1; i >= 0; i--) {
      const d = step.drawings[i];
      if (d.kind === 'text' || !allowed(play, layerOfDrawing(d), opt)) continue;
      const t = opt.tol + d.width / 2;
      switch (d.kind) {
        case 'free':
          if (distToPolyline(p, d.points.length > 2 ? catmullRom(d.points, 4) : d.points) < t) return { type: 'drawing', id: d.id };
          break;
        case 'line':
          if (distToPolyline(p, d.points) < t) return { type: 'drawing', id: d.id };
          break;
        case 'arrow': {
          const pts = d.curved && d.points.length === 3 ? quadThrough(d.points[0], d.points[1], d.points[2]) : d.points;
          if (distToPolyline(p, pts) < t) return { type: 'drawing', id: d.id };
          break;
        }
        case 'circle': {
          const r = dist(p, d.center);
          if (Math.abs(r - d.radius) < t || (d.fill && r < d.radius)) return { type: 'drawing', id: d.id };
          break;
        }
        case 'rect': {
          const x0 = Math.min(d.a.x, d.b.x);
          const x1 = Math.max(d.a.x, d.b.x);
          const y0 = Math.min(d.a.y, d.b.y);
          const y1 = Math.max(d.a.y, d.b.y);
          const inside = p.x > x0 - t && p.x < x1 + t && p.y > y0 - t && p.y < y1 + t;
          const nearEdge = inside && (p.x < x0 + t || p.x > x1 - t || p.y < y0 + t || p.y > y1 - t);
          if (nearEdge || (d.fill && inside)) return { type: 'drawing', id: d.id };
          break;
        }
      }
    }
  }
  return null;
}
