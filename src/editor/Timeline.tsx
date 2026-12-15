import { ChevronLeft, ChevronRight, Copy, Pause, Play as PlayIcon, Plus, Repeat, RotateCcw, Route, Square, Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { IconButton, cx } from '../components/ui';
import { locateTime, timelineInfo } from '../scene/engine';
import { useEditor } from '../store/editor';
import { duplicateStep, insertStep, moveStep, removeStep } from './ops';
import { plural } from '../utils/plural';

export const SPEEDS = [0.25, 0.5, 1, 1.5, 2];

/** Drives playback with requestAnimationFrame. Mount once in the editor. */
export function usePlaybackLoop() {
  const playing = useEditor((s) => s.playing);
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const s = useEditor.getState();
      const play = s.play;
      if (!play || !s.playing) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const total = timelineInfo(play).total;
      let t = (s.playhead ?? 0) + dt * play.playback.speed;
      if (t >= total) {
        if (play.playback.loop) t = 0;
        else {
          useEditor.setState({ playhead: total, playing: false, stepIndex: play.steps.length - 1 });
          return;
        }
      }
      useEditor.setState({ playhead: t, stepIndex: locateTime(play, t).step });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
}

export const transport = {
  toggle() {
    const s = useEditor.getState();
    if (!s.play) return;
    if (s.playing) return s.setPlaying(false);
    const info = timelineInfo(s.play);
    let t = s.playhead;
    if (t === null) t = info.stepStartTimes[s.stepIndex] ?? 0;
    if (t >= info.total - 1e-3) t = 0;
    useEditor.setState({ playhead: t, playing: true, selection: null });
  },
  stop() {
    const s = useEditor.getState();
    useEditor.setState({ playing: false, playhead: null, stepIndex: s.stepIndex });
  },
  restart() {
    useEditor.setState({ playhead: 0, playing: true, stepIndex: 0, selection: null });
  },
  seek(t: number) {
    const s = useEditor.getState();
    if (!s.play) return;
    useEditor.setState({ playhead: t, stepIndex: locateTime(s.play, t).step, selection: null });
  },
};

function fmt(t: number) {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

export function Scrubber({ compact }: { compact?: boolean }) {
  const play = useEditor((s) => s.play)!;
  const playhead = useEditor((s) => s.playhead);
  const stepIndex = useEditor((s) => s.stepIndex);
  const info = timelineInfo(play);
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const pos = playhead ?? info.stepStartTimes[stepIndex] ?? 0;

  const seekFrom = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    transport.seek(f * info.total);
  };

  return (
    <div
      ref={ref}
      className={cx('relative w-full cursor-pointer touch-none select-none', compact ? 'h-7' : 'h-9')}
      onPointerDown={(e) => {
        dragging.current = true;
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        useEditor.setState({ playing: false });
        seekFrom(e.clientX);
      }}
      onPointerMove={(e) => dragging.current && seekFrom(e.clientX)}
      onPointerUp={() => (dragging.current = false)}
      role="slider"
      aria-label="Временная шкала"
      aria-valuemin={0}
      aria-valuemax={info.total}
      aria-valuenow={pos}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') transport.seek(Math.min(info.total, pos + 0.1));
        if (e.key === 'ArrowLeft') transport.seek(Math.max(0, pos - 0.1));
      }}
      data-testid="scrubber"
    >
      <div className="absolute inset-x-0 top-1/2 flex h-full -translate-y-1/2 items-stretch gap-[3px]">
        {play.steps.map((s, i) => {
          const w = (s.duration / info.total) * 100;
          const active = i === (playhead !== null ? locateTime(play, playhead).step : stepIndex);
          return (
            <div key={s.id} className={cx('relative overflow-hidden rounded-md', active ? 'bg-edge2' : 'bg-raised')} style={{ width: `${w}%` }}>
              {!compact && <span className="absolute left-1.5 top-1/2 -translate-y-1/2 truncate font-cond text-xs font-semibold text-chalk/70">{i + 1}</span>}
            </div>
          );
        })}
      </div>
      <div className="pointer-events-none absolute inset-y-0 w-0.5 rounded-full bg-hoop" style={{ left: `${(pos / Math.max(info.total, 1e-6)) * 100}%` }}>
        <div className="absolute -left-[5px] -top-1 h-3 w-3 rounded-full bg-hoop" />
      </div>
    </div>
  );
}

export function TransportButtons({ big }: { big?: boolean }) {
  const playing = useEditor((s) => s.playing);
  const size = big ? 20 : 18;
  return (
    <div className="flex items-center gap-1">
      <IconButton label="С начала" onClick={transport.restart}>
        <RotateCcw size={size - 2} />
      </IconButton>
      <button
        onClick={transport.toggle}
        aria-label={playing ? 'Пауза' : 'Воспроизвести'}
        title={playing ? 'Пауза (пробел)' : 'Воспроизвести (пробел)'}
        className="flex h-10 w-10 items-center justify-center rounded-full bg-hoop text-ink transition-transform active:scale-95"
        data-testid="play"
      >
        {playing ? <Pause size={size} fill="currentColor" /> : <PlayIcon size={size} fill="currentColor" className="ml-0.5" />}
      </button>
      <IconButton label="Стоп" onClick={transport.stop} data-testid="stop">
        <Square size={size - 3} />
      </IconButton>
    </div>
  );
}

export function SpeedPicker() {
  const speed = useEditor((s) => s.play!.playback.speed);
  const update = useEditor((s) => s.update);
  return (
    <select
      className="h-8 rounded-lg bg-raised px-2 font-cond text-sm font-semibold outline-none ring-1 ring-edge"
      value={speed}
      onChange={(e) => update((d) => void (d.playback.speed = Number(e.target.value)), { history: false })}
      aria-label="Скорость воспроизведения"
    >
      {SPEEDS.map((s) => (
        <option key={s} value={s}>
          {s}×
        </option>
      ))}
    </select>
  );
}

export function PlaybackToggles() {
  const pb = useEditor((s) => s.play!.playback);
  const update = useEditor((s) => s.update);
  return (
    <>
      <IconButton label={pb.loop ? 'Повтор включён' : 'Повтор выключен'} active={pb.loop} onClick={() => update((d) => void (d.playback.loop = !d.playback.loop), { history: false })}>
        <Repeat size={16} />
      </IconButton>
      <IconButton label={pb.showPaths ? 'Скрывать траектории при воспроизведении' : 'Показывать траектории при воспроизведении'} active={pb.showPaths} onClick={() => update((d) => void (d.playback.showPaths = !d.playback.showPaths), { history: false })}>
        <Route size={16} />
      </IconButton>
    </>
  );
}

export const stepOps = {
  add() {
    const s = useEditor.getState();
    let idx = 0;
    s.update((d) => void (idx = insertStep(d, s.stepIndex)));
    s.setStep(idx);
  },
  duplicate() {
    const s = useEditor.getState();
    let idx = 0;
    s.update((d) => void (idx = duplicateStep(d, s.stepIndex)));
    s.setStep(idx);
  },
  remove() {
    const s = useEditor.getState();
    let idx = 0;
    s.update((d) => void (idx = removeStep(d, s.stepIndex)));
    s.setStep(idx);
  },
  move(dir: -1 | 1) {
    const s = useEditor.getState();
    let idx = 0;
    s.update((d) => void (idx = moveStep(d, s.stepIndex, s.stepIndex + dir)));
    s.setStep(idx);
  },
};

export function StepStrip() {
  const play = useEditor((s) => s.play)!;
  const stepIndex = useEditor((s) => s.stepIndex);
  const setStep = useEditor((s) => s.setStep);
  const activeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [stepIndex]);
  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className="no-scrollbar flex min-w-0 flex-1 gap-1.5 overflow-x-auto py-0.5">
        {play.steps.map((s, i) => (
          <button
            key={s.id}
            ref={i === stepIndex ? activeRef : undefined}
            onClick={() => setStep(i)}
            data-testid={`step-${i}`}
            className={cx(
              'flex min-w-[112px] max-w-[180px] shrink-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-left ring-1 transition-colors',
              i === stepIndex ? 'bg-hoop-soft ring-hoop' : 'bg-raised ring-transparent hover:ring-edge2',
            )}
          >
            <span className={cx('font-cond text-xl font-bold leading-none', i === stepIndex ? 'text-hoop' : 'text-mute')}>{i + 1}</span>
            <span className="min-w-0">
              <span className="block truncate text-xs font-semibold">{s.title || `Этап ${i + 1}`}</span>
              <span className="block font-cond text-xs text-mute">
                {s.duration.toFixed(1)} с · {s.actions.length} {plural(s.actions.length, ['действие', 'действия', 'действий'])}
              </span>
            </span>
          </button>
        ))}
      </div>
      <div className="flex shrink-0 items-center gap-0.5 border-l border-edge pl-2">
        <IconButton label="Сдвинуть этап раньше" onClick={() => stepOps.move(-1)} disabled={stepIndex === 0}>
          <ChevronLeft size={17} />
        </IconButton>
        <IconButton label="Сдвинуть этап позже" onClick={() => stepOps.move(1)} disabled={stepIndex === play.steps.length - 1}>
          <ChevronRight size={17} />
        </IconButton>
        <IconButton label="Дублировать этап" onClick={stepOps.duplicate}>
          <Copy size={16} />
        </IconButton>
        <IconButton label="Удалить этап" onClick={stepOps.remove} disabled={play.steps.length === 1 && play.steps[0].actions.length === 0}>
          <Trash2 size={16} />
        </IconButton>
        <button onClick={stepOps.add} className="ml-1 flex h-9 items-center gap-1.5 rounded-lg bg-raised px-3 text-sm font-semibold hover:bg-edge" data-testid="add-step">
          <Plus size={16} /> Этап
        </button>
      </div>
    </div>
  );
}

export function TimeReadout() {
  const play = useEditor((s) => s.play)!;
  const playhead = useEditor((s) => s.playhead);
  const stepIndex = useEditor((s) => s.stepIndex);
  const info = timelineInfo(play);
  const pos = playhead ?? info.stepStartTimes[stepIndex] ?? 0;
  return (
    <span className="w-[86px] shrink-0 text-center font-cond text-sm font-semibold tabular-nums text-chalk/80">
      {fmt(pos)} <span className="text-dim">/ {fmt(info.total)}</span>
    </span>
  );
}

export default function Timeline() {
  return (
    <div className="space-y-2 border-t border-edge bg-panel px-3 py-2">
      <div className="flex items-center gap-3">
        <TransportButtons />
        <TimeReadout />
        <div className="min-w-0 flex-1">
          <Scrubber />
        </div>
        <SpeedPicker />
        <PlaybackToggles />
      </div>
      <StepStrip />
    </div>
  );
}
