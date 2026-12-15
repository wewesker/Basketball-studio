import { useMemo, useRef, useState } from 'react';
import { LAYER_LABELS, type Action, type Drawing, type Play, type Selection, type Vec } from '../model/types';
import { COLORS } from '../scene/build';
import { actionPlayer, actionStartPoints, computeStepStarts, defaultTiming, holderAt, isPathAction, locateTime, playerPosAt, resolvedPath } from '../scene/engine';
import { useEditor } from '../store/editor';
import { dist, pathToD, quadThrough, roundV, simplify } from '../utils/geom';
import { uid } from '../utils/id';
import { playerAt, hitTest } from './hit';
import { findAction, findDrawing, translateObject } from './ops';

/**
 * All editing gestures (tools, dragging, handles, erasing) in court
 * coordinates. The 2D SVG view and the 3D view both feed pointer events in
 * and only differ in how a screen point maps onto the court floor.
 */
type Gesture =
  | { kind: 'none' }
  | { kind: 'player'; id: string; offset: Vec; moved: boolean; laterStep: boolean; current: Vec }
  | { kind: 'ball'; moved: boolean; current: Vec }
  | { kind: 'object'; sel: Selection; last: Vec; moved: boolean }
  | { kind: 'handle'; sel: Selection; index: number; moved: boolean }
  | { kind: 'draw'; tool: string; points: Vec[]; player?: string }
  | { kind: 'pan'; lastX: number; lastY: number }
  | { kind: 'erase'; touched: boolean }
  | { kind: 'pinch' };

export interface Handle {
  p: Vec;
  index: number;
  role: 'point' | 'bend' | 'radius';
}

export interface Preview {
  d: string;
  color: string;
  dashed?: boolean;
}

export interface GestureOptions {
  /** Screen point → court point (metres), or null when the pointer is off the floor. */
  toWorld: (clientX: number, clientY: number) => Vec | null;
  /** Screen pixels per court metre around the pointer (sets hit tolerances). */
  ppu: () => number;
  captureEl: () => Element | null;
  /** Where the ball is drawn right now, for hit-testing it. */
  ballPos: () => Vec | null;
  onPan?: (dxPx: number, dyPx: number) => void;
  onPinchStart?: (pts: { x: number; y: number }[]) => void;
  onPinchMove?: (pts: { x: number; y: number }[]) => void;
  /** Should dragging empty court pan the view (e.g. when zoomed in)? */
  panOnEmpty?: () => boolean;
}

export function useStarts(play: Play | null) {
  return useMemo(() => (play ? computeStepStarts(play) : []), [play]);
}

export function useCourtGestures(opts: GestureOptions) {
  const play = useEditor((s) => s.play)!;
  const stepIndex = useEditor((s) => s.stepIndex);
  const playhead = useEditor((s) => s.playhead);
  const selection = useEditor((s) => s.selection);
  const starts = useStarts(play);
  const located = playhead !== null ? locateTime(play, playhead) : null;
  const gesture = useRef<Gesture>({ kind: 'none' });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const lastHandleTap = useRef<{ index: number; at: number } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);

  const store = useEditor.getState;

  /* ------------------------------------------------------------ handles */
  const handles: Handle[] = useMemo(() => {
    if (located || !selection) return [];
    const step = play.steps[stepIndex];
    if (selection.type === 'action') {
      const a = step.actions.find((x) => x.id === selection.id);
      if (!a || play.layers[layerOf(a)].locked) return [];
      if (isPathAction(a)) return a.path.slice(1).map((p, i) => ({ p, index: i + 1, role: 'point' as const }));
      if (a.kind === 'pass') {
        const s = starts[stepIndex];
        const p0 = playerPosAt(step, a.from, s.positions[a.from] ?? play.initial[a.from], a.start);
        const p1 = playerPosAt(step, a.to, s.positions[a.to] ?? play.initial[a.to], a.end);
        const mid = { x: (p0.x + p1.x) / 2 + (a.bend?.x ?? 0), y: (p0.y + p1.y) / 2 + (a.bend?.y ?? 0) };
        return [{ p: mid, index: 0, role: 'bend' as const }];
      }
      return [];
    }
    if (selection.type === 'drawing') {
      const d = step.drawings.find((x) => x.id === selection.id);
      if (!d) return [];
      if (play.layers[d.kind === 'text' ? 'text' : 'drawings'].locked) return [];
      switch (d.kind) {
        case 'arrow':
        case 'line':
          return d.points.map((p, i) => ({ p, index: i, role: 'point' as const }));
        case 'circle':
          return [
            { p: d.center, index: 0, role: 'point' as const },
            { p: { x: d.center.x + d.radius, y: d.center.y }, index: 1, role: 'radius' as const },
          ];
        case 'rect':
          return [
            { p: d.a, index: 0, role: 'point' as const },
            { p: d.b, index: 1, role: 'point' as const },
          ];
        case 'text':
          return [];
        case 'free':
          return [];
      }
    }
    return [];
  }, [selection, play, stepIndex, located, starts]);

  /* ------------------------------------------------------------ helpers */
  const stopPreviewPlayback = () => {
    const s = store();
    if (s.playhead !== null || s.playing) useEditor.setState({ playhead: null, playing: false });
  };

  const touchRef = useRef(false);
  const hitOpts = () => ({ tol: (touchRef.current ? 18 : 12) / opts.ppu(), layerFilter: store().layerFilter });

  const startPan = (e: React.PointerEvent) => {
    gesture.current = { kind: 'pan', lastX: e.clientX, lastY: e.clientY };
  };

  /* ------------------------------------------------------------ pointer down */
  const onPointerDown = (e: React.PointerEvent<Element>) => {
    if (e.button === 2) return;
    touchRef.current = e.pointerType === 'touch' || e.pointerType === 'pen';
    try {
      opts.captureEl()?.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic or already-released pointer */
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.current.size === 2) {
      // Two fingers always zoom/pan; abandon whatever the first finger started.
      if (gesture.current.kind === 'draw' || gesture.current.kind === 'player' || gesture.current.kind === 'ball') setPreview(null);
      gesture.current = { kind: 'pinch' };
      opts.onPinchStart?.([...pointers.current.values()]);
      return;
    }
    if (pointers.current.size > 2) return;

    const w = opts.toWorld(e.clientX, e.clientY);
    if (!w) return;
    const s = store();
    const activeTool = e.button === 1 || (e.pointerType === 'mouse' && e.altKey) ? 'pan' : s.tool;
    if (activeTool === 'pan') return startPan(e);

    stopPreviewPlayback();
    const step = play.steps[stepIndex];
    const start = starts[stepIndex];
    const opt = hitOpts();

    // Path handles of the selected object sit on top of everything else.
    const sel = s.selection;
    if (sel && handles.length) {
      const htol = (touchRef.current ? 22 : 13) / opts.ppu();
      const h = handles.find((x) => dist(x.p, w) < htol);
      if (h) {
        const now = performance.now();
        const last = lastHandleTap.current;
        lastHandleTap.current = { index: h.index, at: now };
        if (last && last.index === h.index && now - last.at < 380) {
          removeHandlePoint(sel, h);
          lastHandleTap.current = null;
          return;
        }
        gesture.current = { kind: 'handle', sel, index: h.index, moved: false };
        return;
      }
    }

    if (activeTool === 'select' || activeTool === 'move') {
      const hit = hitTest(play, stepIndex, start, w, opts.ballPos(), opt);
      s.select(hit);
      if (!hit) {
        if (activeTool === 'move' || opts.panOnEmpty?.()) startPan(e);
        return;
      }
      if (hit.type === 'player') {
        const pos = start.positions[hit.id];
        gesture.current = { kind: 'player', id: hit.id, offset: { x: w.x - pos.x, y: w.y - pos.y }, moved: false, laterStep: stepIndex > 0, current: pos };
      } else if (hit.type === 'ball') {
        if (stepIndex > 0) {
          s.notify('На следующих этапах мяч перемещается передачами. Нарисуйте передачу или измените мяч на 1-м этапе.', 'info');
          return;
        }
        gesture.current = { kind: 'ball', moved: false, current: w };
      } else if (activeTool === 'move' || hit.type === 'drawing') {
        gesture.current = { kind: 'object', sel: hit, last: w, moved: false };
      }
      return;
    }

    if (activeTool === 'eraser') {
      gesture.current = { kind: 'erase', touched: false };
      eraseAt(w);
      return;
    }

    if (activeTool === 'text') {
      if (play.layers.text.locked) return s.notify('Слой «Текст и подписи» заблокирован.', 'warn');
      const id = uid('d_');
      const d: Drawing = { id, kind: 'text', pos: roundV(w), text: 'Текст', size: s.draw.textSize, bold: true, color: s.draw.color, width: 0.05 };
      s.update((p) => {
        p.steps[stepIndex].drawings.push(d);
      });
      s.select({ type: 'drawing', id });
      window.dispatchEvent(new CustomEvent('bts:edit-text', { detail: id }));
      return;
    }

    if (activeTool === 'shot') {
      const pid = playerAt(play, start.positions, w, 0.35);
      if (!pid) return s.notify('Нажмите на бросающего, чтобы добавить бросок.', 'info');
      if (play.layers.passes.locked) return s.notify('Слой «Передачи и броски» заблокирован.', 'warn');
      const tm = defaultTiming(step, 'shot', pid);
      const a: Action = { id: uid('a_'), kind: 'shot', player: pid, ...tm };
      s.update((p) => {
        p.steps[stepIndex].actions.push(a);
      });
      s.select({ type: 'action', id: a.id });
      warnIfNoBall(pid, tm.start);
      return;
    }

    if (['movement', 'dribble', 'pass', 'screen'].includes(activeTool)) {
      const pid = playerAt(play, start.positions, w, 0.35);
      if (!pid) return s.notify(activeTool === 'screen' ? 'Начните заслон с игрока, который его ставит.' : 'Начните с игрока.', 'info');
      const layer = (activeTool === 'pass' ? 'passes' : activeTool === 'screen' ? 'screens' : 'movement') as 'passes' | 'screens' | 'movement';
      if (play.layers[layer].locked) return s.notify(`Слой «${LAYER_LABELS[layer]}» заблокирован.`, 'warn');
      // Path starts where the player is when this action begins (after earlier moves in this step).
      const tm = defaultTiming(step, activeTool === 'movement' ? 'move' : (activeTool as Action['kind']), pid);
      const from = activeTool === 'pass' ? start.positions[pid] : playerPosAt(step, pid, start.positions[pid], tm.start);
      gesture.current = { kind: 'draw', tool: activeTool, points: [from, w], player: pid };
      updatePreview();
      return;
    }

    if (['free', 'arrow', 'curve', 'dashed', 'line', 'circle', 'rect'].includes(activeTool)) {
      if (play.layers.drawings.locked) return s.notify('Слой «Рисунки» заблокирован.', 'warn');
      gesture.current = { kind: 'draw', tool: activeTool, points: [w, w] };
      updatePreview();
    }
  };

  /* ------------------------------------------------------------ pointer move */
  const onPointerMove = (e: React.PointerEvent<Element>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    const s = store();

    if (g.kind === 'pinch') {
      if (pointers.current.size >= 2) opts.onPinchMove?.([...pointers.current.values()]);
      return;
    }
    if (g.kind === 'pan') {
      opts.onPan?.(e.clientX - g.lastX, e.clientY - g.lastY);
      g.lastX = e.clientX;
      g.lastY = e.clientY;
      return;
    }

    const w = opts.toWorld(e.clientX, e.clientY);
    if (!w) return;

    if (g.kind === 'player') {
      const target = { x: w.x - g.offset.x, y: w.y - g.offset.y };
      if (!g.moved && dist(target, g.current) < 3 / opts.ppu()) return;
      if (play.layers.players.locked) return;
      if (!g.laterStep) {
        if (!g.moved) s.checkpoint();
        g.moved = true;
        s.update((p) => {
          p.initial[g.id] = roundV(target);
        }, { history: false });
      } else {
        g.moved = true;
        g.current = target;
        const from = starts[stepIndex].positions[g.id];
        setPreview({ d: pathToD([from, target]), color: COLORS.chalk });
      }
      return;
    }
    if (g.kind === 'ball') {
      if (play.layers.ball.locked) return;
      if (!g.moved) s.checkpoint();
      g.moved = true;
      g.current = w;
      const pid = playerAt(play, starts[0].positions, w, 0.45);
      s.update((p) => {
        p.ball = pid ? { holder: pid, pos: roundV(p.initial[pid]) } : { holder: null, pos: roundV(w) };
      }, { history: false });
      return;
    }
    if (g.kind === 'object') {
      const delta = { x: w.x - g.last.x, y: w.y - g.last.y };
      if (!g.moved && Math.hypot(delta.x, delta.y) < 3 / opts.ppu()) return;
      const layerLocked = g.sel.type === 'action' ? play.layers[layerOf(findAction(play, stepIndex, g.sel.id)!)].locked : g.sel.type === 'drawing' ? play.layers[drawingLayer(findDrawing(play, stepIndex, g.sel.id)!)].locked : false;
      if (layerLocked) return;
      if (!g.moved) s.checkpoint();
      g.moved = true;
      g.last = w;
      s.update((p) => translateObject(p, stepIndex, g.sel, delta), { history: false });
      return;
    }
    if (g.kind === 'handle') {
      if (!g.moved) s.checkpoint();
      g.moved = true;
      moveHandle(g.sel, g.index, w);
      return;
    }
    if (g.kind === 'erase') {
      eraseAt(w);
      return;
    }
    if (g.kind === 'draw') {
      if (g.tool === 'free' || g.tool === 'movement' || g.tool === 'dribble' || (g.tool === 'screen' && g.points.length > 1)) {
        const last = g.points[g.points.length - 1];
        if (g.points.length === 2 && dist(g.points[0], g.points[1]) < 0.01) g.points[1] = w;
        else if (dist(last, w) > 3 / opts.ppu()) g.points.push(w);
      } else {
        g.points[1] = w;
      }
      updatePreview();
    }
  };

  /* ------------------------------------------------------------ pointer up */
  const onPointerUp = (e: React.PointerEvent<Element>) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    const s = store();
    if (g.kind === 'pinch') {
      if (pointers.current.size === 0) {
        gesture.current = { kind: 'none' };
      }
      return;
    }
    gesture.current = { kind: 'none' };
    setPreview(null);
    if (pointers.current.size > 0) return;

    if (g.kind === 'player' && g.laterStep && g.moved) commitLaterStepMove(g.id, g.current);
    if (g.kind === 'draw') commitDraw(g);
    void s;
  };

  /* ------------------------------------------------------------ actions */
  function warnIfNoBall(pid: string, t: number) {
    const play2 = store().play!;
    const st = computeStepStarts(play2);
    if (!play2.ball) return store().notify('Сначала добавьте мяч, чтобы передачи и броски анимировались.', 'warn');
    const h = holderAt(play2, stepIndex, st, Math.max(0, t - 0.001));
    if (h && h !== pid) {
      const p = play2.players.find((x) => x.id === h);
      store().notify(`Внимание: в этот момент мяч у №${p?.number ?? '?'}.`, 'warn');
    }
  }

  function commitLaterStepMove(pid: string, target: Vec) {
    const s = store();
    if (play.layers.movement.locked) return s.notify('Слой «Перемещения» заблокирован.', 'warn');
    const step = play.steps[stepIndex];
    const existing = [...step.actions].reverse().find((a) => a.kind === 'move' && a.player === pid) as Extract<Action, { kind: 'move' }> | undefined;
    if (existing) {
      s.update((p) => {
        const a = findAction(p, stepIndex, existing.id);
        if (a && a.kind === 'move') a.path[a.path.length - 1] = roundV(target);
      });
      s.select({ type: 'action', id: existing.id });
    } else {
      const tm = defaultTiming(step, 'move', pid);
      const from = playerPosAt(step, pid, starts[stepIndex].positions[pid], tm.start);
      const a: Action = { id: uid('a_'), kind: 'move', player: pid, path: [roundV(from), roundV(target)], curved: false, ...tm };
      s.update((p) => {
        p.steps[stepIndex].actions.push(a);
      });
      s.select({ type: 'action', id: a.id });
    }
  }

  function commitDraw(g: Extract<Gesture, { kind: 'draw' }>) {
    const s = store();
    const step = play.steps[stepIndex];
    const start = starts[stepIndex];
    const pts = g.points;
    const span = dist(pts[0], pts[pts.length - 1]);
    const style = s.draw;
    const push = (fn: (p: Play) => void, sel: Selection) => {
      s.update((p) => fn(p as Play));
      s.select(sel);
    };

    if (g.tool === 'pass') {
      const to = playerAt(play, start.positions, pts[1], 0.6, g.player);
      if (!to) return s.notify('Отпустите передачу на принимающем игроке.', 'info');
      const tm = defaultTiming(step, 'pass', g.player!, to);
      const a: Action = { id: uid('a_'), kind: 'pass', from: g.player!, to, bend: null, ...tm };
      push((p) => p.steps[stepIndex].actions.push(a), { type: 'action', id: a.id });
      warnIfNoBall(g.player!, tm.start);
      return;
    }
    if (g.tool === 'movement' || g.tool === 'dribble' || g.tool === 'screen') {
      const pid = g.player!;
      let path = simplify(pts, 0.22).map(roundV);
      const isTap = span < 0.35 && pts.length < 4;
      if (g.tool !== 'screen' && isTap) return s.notify('Ведите от игрока, чтобы нарисовать траекторию.', 'info');
      if (isTap) path = [path[0]];
      const curved = path.length > 2;
      const kind = g.tool === 'movement' ? 'move' : g.tool;
      const tm = defaultTiming(step, kind as Action['kind'], pid);
      let a: Action;
      if (kind === 'screen') {
        const st = s.screenType;
        const screenSpot = path[path.length - 1];
        const user = guessScreenUser(pid, screenSpot, st, tm.start);
        a = { id: uid('a_'), kind: 'screen', screenType: st, screener: pid, screener2: null, user, path, curved, angle: null, ...tm };
      } else if (kind === 'dribble') {
        a = { id: uid('a_'), kind: 'dribble', player: pid, path, curved, ...tm };
      } else {
        a = { id: uid('a_'), kind: 'move', player: pid, path, curved, ...tm };
      }
      push((p) => p.steps[stepIndex].actions.push(a), { type: 'action', id: a.id });
      if (kind === 'dribble') warnIfNoBall(pid, tm.start);
      return;
    }

    if (span < 0.2 && g.tool !== 'free') return;
    const id = uid('d_');
    let d: Drawing | null = null;
    switch (g.tool) {
      case 'free':
        if (pts.length < 2) return;
        d = { id, kind: 'free', points: simplify(pts, 0.04).map(roundV), color: style.color, width: style.width };
        break;
      case 'arrow':
      case 'dashed':
        d = { id, kind: 'arrow', points: [roundV(pts[0]), roundV(pts[1])], curved: false, style: g.tool === 'dashed' ? 'dashed' : style.style, head: style.head === 'none' ? 'end' : style.head, headSize: style.headSize, color: style.color, width: style.width };
        break;
      case 'curve': {
        const mid = curveMid(pts[0], pts[1]);
        d = { id, kind: 'arrow', points: [roundV(pts[0]), roundV(mid), roundV(pts[1])], curved: true, style: style.style, head: style.head === 'none' ? 'end' : style.head, headSize: style.headSize, color: style.color, width: style.width };
        break;
      }
      case 'line':
        d = { id, kind: 'line', points: [roundV(pts[0]), roundV(pts[1])], style: style.style, color: style.color, width: style.width };
        break;
      case 'circle':
        d = { id, kind: 'circle', center: roundV(pts[0]), radius: Math.max(0.2, span), fill: style.fill, style: style.style, color: style.color, width: style.width };
        break;
      case 'rect':
        d = { id, kind: 'rect', a: roundV(pts[0]), b: roundV(pts[1]), fill: style.fill, style: style.style, color: style.color, width: style.width };
        break;
    }
    if (d) push((p) => p.steps[stepIndex].drawings.push(d!), { type: 'drawing', id });
  }

  function guessScreenUser(screener: string, spot: Vec, type: string, t: number): string | null {
    const team = play.players.find((p) => p.id === screener)?.team;
    const step = play.steps[stepIndex];
    const st = starts[stepIndex];
    if (type === 'on-ball') {
      const h = holderAt(play, stepIndex, starts, t);
      if (h && h !== screener) return h;
    }
    let best: string | null = null;
    let bd = Infinity;
    for (const p of play.players) {
      if (p.id === screener || p.team !== team) continue;
      const pos = playerPosAt(step, p.id, st.positions[p.id], t);
      const d = dist(pos, spot);
      if (d < bd && d < 5) {
        bd = d;
        best = p.id;
      }
    }
    return best;
  }

  function eraseAt(w: Vec) {
    const s = store();
    const hit = hitTest(play, stepIndex, starts[stepIndex], w, null, { tol: 16 / opts.ppu(), layerFilter: s.layerFilter, kinds: ['action', 'drawing'] });
    if (!hit || !('id' in hit)) return;
    const g = gesture.current;
    const first = g.kind === 'erase' && !g.touched;
    if (g.kind === 'erase') g.touched = true;
    s.update((p) => {
      const st = p.steps[stepIndex];
      if (hit.type === 'action') st.actions = st.actions.filter((a) => a.id !== hit.id);
      else st.drawings = st.drawings.filter((d) => d.id !== hit.id);
    }, { history: first });
    if (s.selection && 'id' in s.selection && s.selection.id === hit.id) s.select(null);
  }

  function moveHandle(sel: Selection, index: number, w: Vec) {
    const s = store();
    const p = roundV(w);
    s.update((d) => {
      if (sel.type === 'action') {
        const a = findAction(d, stepIndex, sel.id);
        if (!a) return;
        if ('path' in a) a.path[index] = p;
        else if (a.kind === 'pass') {
          const st = starts[stepIndex];
          const step = play.steps[stepIndex];
          const p0 = playerPosAt(step, a.from, st.positions[a.from], a.start);
          const p1 = playerPosAt(step, a.to, st.positions[a.to], a.end);
          const b = { x: p.x - (p0.x + p1.x) / 2, y: p.y - (p0.y + p1.y) / 2 };
          a.bend = Math.hypot(b.x, b.y) < 0.25 ? null : roundV(b);
        }
      } else if (sel.type === 'drawing') {
        const x = findDrawing(d, stepIndex, sel.id);
        if (!x) return;
        if (x.kind === 'arrow' || x.kind === 'line') x.points[index] = p;
        else if (x.kind === 'circle') {
          if (index === 0) x.center = p;
          else x.radius = Math.max(0.15, dist(x.center, p));
        } else if (x.kind === 'rect') {
          if (index === 0) x.a = p;
          else x.b = p;
        }
      }
    }, { history: false });
  }

  function updatePreview() {
    const g = gesture.current;
    if (g.kind !== 'draw') return;
    const s = store();
    const pts = g.points;
    let d = '';
    let color = s.draw.color;
    let dashed = false;
    switch (g.tool) {
      case 'circle': {
        const r = Math.max(0.05, dist(pts[0], pts[1]));
        const ring: Vec[] = [];
        for (let i = 0; i < 64; i++) ring.push({ x: pts[0].x + r * Math.cos((i / 64) * Math.PI * 2), y: pts[0].y + r * Math.sin((i / 64) * Math.PI * 2) });
        d = pathToD(ring, true);
        break;
      }
      case 'rect':
        d = `M${pts[0].x} ${pts[0].y}H${pts[1].x}V${pts[1].y}H${pts[0].x}Z`;
        break;
      case 'curve':
        d = pathToD(quadThrough(pts[0], curveMid(pts[0], pts[1]), pts[1]));
        break;
      case 'pass':
        color = COLORS.pass;
        dashed = true;
        d = pathToD(pts);
        break;
      case 'movement':
      case 'dribble':
      case 'screen':
        color = COLORS.chalk;
        d = pathToD(pts);
        break;
      default:
        dashed = g.tool === 'dashed';
        d = pathToD(pts);
    }
    setPreview({ d, color, dashed });
  }


  function removeHandlePoint(sel: Selection, h: Handle) {
    if (sel.type !== 'action') return;
    store().update((d) => {
      const a = findAction(d, stepIndex, sel.id);
      if (!a) return;
      if ('path' in a && a.path.length > 2) a.path.splice(h.index, 1);
      else if (a.kind === 'pass') a.bend = null;
    });
  }

  return { onPointerDown, onPointerMove, onPointerUp, preview, handles, starts, located };
}

function layerOf(a: Action) {
  return a.kind === 'move' || a.kind === 'dribble' ? 'movement' : a.kind === 'screen' ? 'screens' : 'passes';
}
function drawingLayer(d: Drawing) {
  return d.kind === 'text' ? 'text' : 'drawings';
}

export function curveMid(a: Vec, b: Vec): Vec {
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return { x: m.x - dy * 0.22, y: m.y + dx * 0.22 };
}

/** End points of each player's last path in a step: drawn as "ghost" markers. */
export function ghostPositions(play: Play, stepIndex: number, starts: ReturnType<typeof computeStepStarts>) {
  const step = play.steps[stepIndex];
  const s0 = starts[stepIndex];
  const pts = actionStartPoints(step, s0);
  const out: { p: Vec; color: string; id: string }[] = [];
  const lastByPlayer = new Map<string, Action>();
  for (const a of [...step.actions].sort((x, y) => x.start - y.start)) if (isPathAction(a)) lastByPlayer.set(actionPlayer(a)!, a);
  for (const [pid, a] of lastByPlayer) {
    if (!isPathAction(a) || a.path.length < 2) continue;
    const path = resolvedPath(a, pts[a.id] ?? s0.positions[pid]);
    const end = path[path.length - 1];
    if (dist(end, s0.positions[pid]) < 0.5) continue;
    const pl = play.players.find((x) => x.id === pid);
    if (pl) out.push({ p: end, color: play.teams[pl.team].color, id: pid });
  }
  return out;
}
