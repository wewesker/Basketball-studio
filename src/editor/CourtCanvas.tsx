import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apply, applyInv, courtWorldBounds, viewBounds, viewMatrix } from '../court/geometry';
import type { Vec } from '../model/types';
import { SvgPrims } from '../render/SvgScene';
import { PLAYER_RADIUS, ballDisplayPos, buildScene } from '../scene/build';
import { useEditor } from '../store/editor';
import { clamp } from '../utils/geom';
import { ghostPositions, useCourtGestures } from './useCourtGestures';

export { useStarts } from './useCourtGestures';

export default function CourtCanvas() {
  const play = useEditor((s) => s.play)!;
  const stepIndex = useEditor((s) => s.stepIndex);
  const selection = useEditor((s) => s.selection);
  const tool = useEditor((s) => s.tool);
  const camera = useEditor((s) => s.camera);

  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 500 });
  const pinch = useRef<{ d0: number; mx: number; my: number; zoom0: number; cx0: number; cy0: number; ppu0: number } | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const matrix = viewMatrix(play.court);
  const base = fitToContainer(viewBounds(play.court), size.w / Math.max(size.h, 1), play.court.type === 'full' ? { x: 0, y: 0 } : apply(matrix, { x: play.court.type === 'back' ? -1 : 1, y: 0 }));
  const baseW = base.x1 - base.x0;
  const baseH = base.y1 - base.y0;
  const vbW = baseW / camera.zoom;
  const vbH = baseH / camera.zoom;
  const cx = (base.x0 + base.x1) / 2 + camera.x;
  const cy = (base.y0 + base.y1) / 2 + camera.y;
  const ppu = Math.min(size.w / vbW, size.h / vbH) || 1;

  const toWorld = useCallback(
    (clientX: number, clientY: number): Vec => {
      const svg = svgRef.current!;
      const ctm = svg.getScreenCTM();
      if (!ctm) return { x: 0, y: 0 };
      const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
      return applyInv(matrix, { x: pt.x, y: pt.y });
    },
    [matrix],
  );

  const sceneRef = useRef<ReturnType<typeof buildScene> | null>(null);
  const { onPointerDown, onPointerMove, onPointerUp, preview, handles, starts, located } = useCourtGestures({
    toWorld,
    ppu: () => ppu,
    captureEl: () => svgRef.current,
    ballPos: () => (sceneRef.current ? ballDisplayPos(play, sceneRef.current.frame, matrix) : null),
    panOnEmpty: () => useEditor.getState().camera.zoom > 1.01,
    onPan: (dx, dy) => {
      const s = useEditor.getState();
      s.setCamera({ x: s.camera.x - dx / ppu, y: s.camera.y - dy / ppu });
    },
    onPinchStart: ([a, b]) => {
      const cam = useEditor.getState().camera;
      pinch.current = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, zoom0: cam.zoom, cx0: cam.x, cy0: cam.y, ppu0: ppu };
    },
    onPinchMove: ([a, b]) => {
      const pc = pinch.current;
      if (!pc) return;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const zoom = clamp(pc.zoom0 * (d / pc.d0), 0.6, 6);
      const rect = svgRef.current!.getBoundingClientRect();
      const ccx = rect.left + rect.width / 2;
      const ccy = rect.top + rect.height / 2;
      const ppu1 = pc.ppu0 * (zoom / pc.zoom0);
      const baseCx = (base.x0 + base.x1) / 2;
      const baseCy = (base.y0 + base.y1) / 2;
      const qx = baseCx + pc.cx0 + (pc.mx - ccx) / pc.ppu0;
      const qy = baseCy + pc.cy0 + (pc.my - ccy) / pc.ppu0;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      useEditor.getState().setCamera({ zoom, x: qx - (mx - ccx) / ppu1 - baseCx, y: qy - (my - ccy) / ppu1 - baseCy });
    },
  });

  // Scene: static step view when editing, animated frame while previewing.
  const sceneStep = located ? located.step : stepIndex;
  const scene = useMemo(
    () =>
      buildScene(play, {
        stepIndex: sceneStep,
        starts,
        t: located ? located.t : null,
        showPaths: play.playback.showPaths,
        selectedId: located ? null : selection?.type === 'ball' ? 'ball' : selection && 'id' in selection ? selection.id : null,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [play, sceneStep, starts, located?.t, selection],
  );
  sceneRef.current = scene;

  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const s = useEditor.getState();
    const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
    const zoom = clamp(s.camera.zoom * factor, 0.6, 6);
    const rect = svgRef.current!.getBoundingClientRect();
    const ccx = rect.left + rect.width / 2;
    const ccy = rect.top + rect.height / 2;
    const baseCx = (base.x0 + base.x1) / 2;
    const baseCy = (base.y0 + base.y1) / 2;
    const qx = baseCx + s.camera.x + (e.clientX - ccx) / ppu;
    const qy = baseCy + s.camera.y + (e.clientY - ccy) / ppu;
    const ppu1 = ppu * (zoom / s.camera.zoom);
    s.setCamera({ zoom, x: qx - (e.clientX - ccx) / ppu1 - baseCx, y: qy - (e.clientY - ccy) / ppu1 - baseCy });
  };


  // Cursor reflects the tool
  const cursor =
    tool === 'pan' ? 'grab' : tool === 'select' ? 'default' : tool === 'move' ? 'move' : tool === 'eraser' ? 'cell' : tool === 'text' ? 'text' : 'crosshair';

  const mStr = `matrix(${matrix.a},${matrix.b},${matrix.c},${matrix.d},0,0)`;
  const hr = 9 / ppu;

  const ghosts = useMemo(() => (located || !play.layers.players.visible ? [] : ghostPositions(play, stepIndex, starts)), [play, stepIndex, starts, located]);

  return (
    <div ref={wrapRef} className="absolute inset-0 overflow-hidden" style={{ background: '#1C1611' }}>
      <svg
        ref={svgRef}
        data-testid="court"
        className="h-full w-full select-none"
        style={{ touchAction: 'none', cursor }}
        viewBox={`${cx - vbW / 2} ${cy - vbH / 2} ${vbW} ${vbH}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        onContextMenu={(e) => e.preventDefault()}
      >
        <rect x={cx - vbW} y={cy - vbH} width={vbW * 2} height={vbH * 2} fill="#221911" />
        <SvgPrims prims={scene.prims} m={matrix} />
        {play.court.type !== 'full' && (
          // Dim the part of the floor outside the chosen court view.
          <path
            transform={mStr}
            d={outsideMask(courtWorldBounds(play.court.type, play.court.standard, 0.45))}
            fill="rgba(16,17,19,0.62)"
            fillRule="evenodd"
            pointerEvents="none"
          />
        )}
        {ghosts.map((g, i) => (
          <circle key={i} transform={mStr} cx={g.p.x} cy={g.p.y} r={PLAYER_RADIUS} fill="none" stroke={g.color} strokeWidth={0.05} strokeDasharray="0.12 0.1" opacity={0.7} pointerEvents="none" />
        ))}
        {preview && (
          <path
            transform={mStr}
            d={preview.d}
            fill="none"
            stroke={preview.color}
            strokeWidth={0.08}
            strokeDasharray={preview.dashed ? '0.25 0.18' : undefined}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.85}
            pointerEvents="none"
          />
        )}
        {handles.map((h, i) => {
          const q = apply(matrix, h.p);
          return <circle key={i} cx={q.x} cy={q.y} r={hr} fill={h.role === 'bend' ? '#141518' : '#FF7A1A'} stroke="#F4F2EC" strokeWidth={hr * 0.3} pointerEvents="none" data-testid="handle" />;
        })}
      </svg>
    </div>
  );
}



/**
 * Grow the court's view box to the container's aspect ratio so it fills the
 * screen exactly. Extra room goes away from the basket being attacked, so a
 * half court on a tall phone sits at the top with the back court below it.
 */
function fitToContainer(r: { x0: number; y0: number; x1: number; y1: number }, aspect: number, toward: Vec) {
  const w = r.x1 - r.x0;
  const h = r.y1 - r.y0;
  if (!isFinite(aspect) || aspect <= 0) return r;
  if (w / h < aspect) {
    const extra = h * aspect - w;
    const k = toward.x > 0.5 ? 1 : toward.x < -0.5 ? 0 : 0.5; // share of extra added on the left
    return { x0: r.x0 - extra * k, x1: r.x1 + extra * (1 - k), y0: r.y0, y1: r.y1 };
  }
  const extra = w / aspect - h;
  const k = toward.y > 0.5 ? 1 : toward.y < -0.5 ? 0 : 0.5; // share added on top
  return { x0: r.x0, x1: r.x1, y0: r.y0 - extra * k, y1: r.y1 + extra * (1 - k) };
}

function outsideMask(r: { x0: number; y0: number; x1: number; y1: number }) {
  const B = 80;
  return `M${-B} ${-B}H${B}V${B}H${-B}Z M${r.x0} ${r.y0}V${r.y1}H${r.x1}V${r.y0}Z`;
}
