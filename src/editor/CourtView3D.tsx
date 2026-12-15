import { AnimatePresence, motion } from 'framer-motion';
import { Crosshair, Hash } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cx } from '../components/ui';
import type { Vec } from '../model/types';
import { COLORS, type Prim } from '../scene/build';
import { locateTime } from '../scene/engine';
import { useEditor } from '../store/editor';
import { useView } from '../store/view';
import { CAMERA_PRESETS, Scene3D } from '../three/Scene3D';
import { pathToD } from '../utils/geom';
import { ghostPositions, useCourtGestures, type Handle, type Preview } from './useCourtGestures';

function ringD(c: Vec, r: number) {
  const pts: Vec[] = [];
  for (let i = 0; i < 48; i++) pts.push({ x: c.x + r * Math.cos((i / 48) * Math.PI * 2), y: c.y + r * Math.sin((i / 48) * Math.PI * 2) });
  return pathToD(pts, true);
}

function extraPrims(preview: Preview | null, handles: Handle[], ghosts: { p: Vec; color: string }[]): Prim[] {
  const out: Prim[] = [];
  for (const g of ghosts) out.push({ t: 'path', d: ringD(g.p, 0.47), stroke: g.color, w: 0.05, dash: [0.14, 0.11], opacity: 0.75, cap: 'butt' });
  if (preview) out.push({ t: 'path', d: preview.d, stroke: preview.color, w: 0.09, dash: preview.dashed ? [0.28, 0.2] : undefined, opacity: 0.9 });
  for (const h of handles) {
    out.push({ t: 'circle', c: h.p, r: 0.2, fill: h.role === 'bend' ? '#141518' : COLORS.select, stroke: '#F4F2EC', w: 0.05 });
  }
  return out;
}

export default function CourtView3D() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene3D | null>(null);
  const dirty = useRef(true);
  const lastPointer = useRef({ x: 0, y: 0 });
  const [failed, setFailed] = useState<string | null>(null);
  const tool = useEditor((s) => s.tool);
  const view = useView();

  const gestures = useCourtGestures({
    toWorld: (x, y) => sceneRef.current?.pickFloor(x, y) ?? null,
    ppu: () => sceneRef.current?.ppuAt(lastPointer.current.x, lastPointer.current.y) ?? 30,
    captureEl: () => canvasRef.current,
    ballPos: () => sceneRef.current?.ballFloorPos() ?? null,
    panOnEmpty: () => false,
  });
  const live = useRef(gestures);
  live.current = gestures;

  // Create the WebGL scene once
  useEffect(() => {
    const canvas = canvasRef.current!;
    let scene: Scene3D;
    try {
      scene = new Scene3D(canvas, { mobile: window.innerWidth < 900 || /Android|iPhone|iPad/i.test(navigator.userAgent) });
    } catch (e) {
      console.error(e);
      setFailed('Этот браузер или устройство не поддерживает 3D (WebGL). Переключитесь на 2D.');
      return;
    }
    sceneRef.current = scene;
    (window as unknown as { __scene3d?: Scene3D }).__scene3d = scene;
    const controls = scene.enableControls(canvas);
    controls.addEventListener('change', () => (dirty.current = true));
    controls.addEventListener('start', () => {
      if (useEditor.getState().tool === 'pan' && useView.getState().preset !== 'free') useView.getState().set({ preset: 'free' });
    });
    const ro = new ResizeObserver(([e]) => {
      scene.resize(e.contentRect.width, e.contentRect.height);
      dirty.current = true;
    });
    ro.observe(wrapRef.current!);
    const play = useEditor.getState().play!;
    scene.followBall = useView.getState().follow;
    scene.setCameraPreset(useView.getState().preset === 'free' ? 'tactical' : useView.getState().preset, play, true);

    const unsubs = [
      useEditor.subscribe(() => (dirty.current = true)),
      useView.subscribe((v, prev) => {
        dirty.current = true;
        scene.followBall = v.follow;
        if (v.preset !== prev.preset) scene.setCameraPreset(v.preset, useEditor.getState().play!);
      }),
    ];

    let raf = 0;
    let last = performance.now();
    let moving = true;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const s = useEditor.getState();
      if (!s.play) return;
      const playing = s.playing;
      if (dirty.current || playing || moving) {
        dirty.current = false;
        const loc = s.playhead !== null ? locateTime(s.play, s.playhead) : null;
        const g = live.current;
        const stepIndex = loc ? loc.step : s.stepIndex;
        const ghosts = loc || !s.play.layers.players.visible ? [] : ghostPositions(s.play, stepIndex, g.starts);
        scene.setInput(
          {
            play: s.play,
            stepIndex,
            t: loc ? loc.t : null,
            starts: g.starts,
            selectedId: loc ? null : s.selection?.type === 'ball' ? 'ball' : s.selection && 'id' in s.selection ? s.selection.id : null,
            showBadges: useView.getState().badges,
            extra: loc ? [] : extraPrims(g.preview, g.handles, ghosts),
          },
          dt,
        );
        moving = scene.tick(dt);
        scene.render();
      } else {
        moving = scene.tick(dt);
        if (moving) scene.render();
      }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      unsubs.forEach((u) => u());
      ro.disconnect();
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Preview/handles live in React state inside the gesture hook
  useEffect(() => {
    dirty.current = true;
  }, [gestures.preview, gestures.handles]);

  // Court type changes reframe the camera
  const courtKey = useEditor((s) => (s.play ? `${s.play.court.type}|${s.play.court.standard}` : ''));
  useEffect(() => {
    const s = sceneRef.current;
    const play = useEditor.getState().play;
    if (s && play && useView.getState().preset !== 'free') s.setCameraPreset(useView.getState().preset, play);
  }, [courtKey]);

  useEffect(() => {
    sceneRef.current?.setInteractionMode(tool === 'pan');
  }, [tool]);

  if (failed)
    return (
      <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-mute">
        {failed}
      </div>
    );

  const track = (e: React.PointerEvent) => (lastPointer.current = { x: e.clientX, y: e.clientY });
  const cameraMode = tool === 'pan';

  return (
    <div ref={wrapRef} className="absolute inset-0 overflow-hidden bg-[#0d0b0a]">
      <canvas
        ref={canvasRef}
        data-testid="court3d"
        className="block h-full w-full"
        style={{ touchAction: 'none', cursor: cameraMode ? 'grab' : tool === 'select' ? 'default' : 'crosshair' }}
        onPointerDown={(e) => {
          track(e);
          if (cameraMode || e.button === 2) return;
          gestures.onPointerDown(e);
        }}
        onPointerMove={(e) => {
          track(e);
          if (cameraMode) return;
          gestures.onPointerMove(e);
        }}
        onPointerUp={(e) => !cameraMode && gestures.onPointerUp(e)}
        onPointerCancel={(e) => !cameraMode && gestures.onPointerUp(e)}
        onContextMenu={(e) => e.preventDefault()}
      />
      <div className="absolute right-2 top-2 flex flex-col items-end gap-1.5 sm:right-3 sm:top-3 sm:gap-2">
        <div className="flex overflow-hidden rounded-xl bg-panel/90 ring-1 ring-edge backdrop-blur" role="radiogroup" aria-label="Камера">
          {CAMERA_PRESETS.map((p) => (
            <button
              key={p.id}
              role="radio"
              aria-checked={view.preset === p.id}
              onClick={() => {
                view.set({ preset: p.id });
                if (p.id === 'free') useEditor.getState().setTool('pan');
              }}
              className={cx('h-8 px-2 text-[11px] font-semibold transition-colors sm:h-9 sm:px-3 sm:text-xs', view.preset === p.id ? 'bg-hoop text-ink' : 'text-chalk/80 hover:bg-raised')}
              data-testid={`cam-${p.id}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex gap-1.5">
          <button
            onClick={() => view.set({ follow: !view.follow })}
            aria-pressed={view.follow}
            aria-label="Камера следит за мячом"
            title="Камера следит за мячом"
            className={cx('flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold ring-1 backdrop-blur', view.follow ? 'bg-hoop-soft text-chalk ring-hoop' : 'bg-panel/90 text-chalk/75 ring-edge')}
          >
            <Crosshair size={13} /> <span className="hidden sm:inline">За мячом</span>
          </button>
          <button
            onClick={() => view.set({ badges: !view.badges })}
            aria-pressed={view.badges}
            aria-label="Номера над игроками"
            title="Номера над игроками"
            className={cx('flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold ring-1 backdrop-blur', view.badges ? 'bg-hoop-soft text-chalk ring-hoop' : 'bg-panel/90 text-chalk/75 ring-edge')}
          >
            <Hash size={13} /> <span className="hidden sm:inline">Номера</span>
          </button>
        </div>
      </div>
      <StepCaption />
    </div>
  );
}

/** Broadcast-style caption with the step title while the play runs. */
function StepCaption() {
  const play = useEditor((s) => s.play)!;
  const playhead = useEditor((s) => s.playhead);
  const playing = useEditor((s) => s.playing);
  if (playhead === null || !playing) return null;
  const { step } = locateTime(play, playhead);
  const s = play.steps[step];
  return (
    <div className="pointer-events-none absolute left-3 top-24 max-w-[80%] sm:left-6 sm:top-6 sm:max-w-[55%]">
      <AnimatePresence mode="wait">
        <motion.div key={s.id} initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.25 }}>
          <div className="inline-block bg-hoop px-2 py-0.5 font-cond text-lg font-bold leading-tight text-ink sm:text-2xl">{step + 1}</div>
          <div className="mt-1 font-cond text-2xl font-bold uppercase leading-[1.02] text-chalk drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)] sm:text-4xl">{s.title || `Этап ${step + 1}`}</div>
          {s.description && <div className="mt-2 max-w-md bg-ink/75 px-2 py-1 text-sm text-chalk/90">{s.description}</div>}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
