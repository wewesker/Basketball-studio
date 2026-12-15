import { produce, type Draft } from 'immer';
import { create } from 'zustand';
import type { ArrowHead, LineStyle, Play, ScreenType, Selection, TeamId } from '../model/types';

export type Tool =
  | 'select'
  | 'move'
  | 'free'
  | 'movement'
  | 'pass'
  | 'shot'
  | 'dribble'
  | 'screen'
  | 'arrow'
  | 'curve'
  | 'dashed'
  | 'line'
  | 'circle'
  | 'rect'
  | 'text'
  | 'eraser'
  | 'pan';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface DrawStyle {
  color: string;
  width: number;
  style: LineStyle;
  head: ArrowHead;
  headSize: number;
  fill: boolean;
  textSize: number;
}

export interface Camera {
  zoom: number;
  /** Pan offset in view units. */
  x: number;
  y: number;
}

const HISTORY_LIMIT = 150;

interface EditorState {
  play: Play | null;
  past: Play[];
  future: Play[];
  lastCoalesce: { key: string; at: number } | null;

  tool: Tool;
  selection: Selection | null;
  stepIndex: number;
  /** Global playback time in seconds, or null when showing the static editing view. */
  playhead: number | null;
  playing: boolean;
  camera: Camera;
  saveStatus: SaveStatus;
  saveError: string | null;
  addTeam: TeamId;
  screenType: ScreenType;
  draw: DrawStyle;
  /** Restrict selection to one layer ("select objects in a specific layer"). */
  layerFilter: import('../model/types').LayerId | null;
  toast: { id: number; text: string; tone: 'info' | 'warn' | 'error' } | null;

  load: (play: Play) => void;
  close: () => void;
  /** Apply a change. history:false is used while dragging (a snapshot was pushed at gesture start). */
  update: (recipe: (draft: Draft<Play>) => void, opts?: { history?: boolean; coalesce?: string }) => void;
  checkpoint: () => void;
  undo: () => void;
  redo: () => void;
  setTool: (t: Tool) => void;
  select: (s: Selection | null) => void;
  setStep: (i: number) => void;
  setPlayhead: (t: number | null) => void;
  setPlaying: (p: boolean) => void;
  setCamera: (c: Partial<Camera>) => void;
  setSaveStatus: (s: SaveStatus, err?: string | null) => void;
  setAddTeam: (t: TeamId) => void;
  setScreenType: (t: ScreenType) => void;
  setDraw: (d: Partial<DrawStyle>) => void;
  setLayerFilter: (l: EditorState['layerFilter']) => void;
  notify: (text: string, tone?: 'info' | 'warn' | 'error') => void;
}

let toastId = 0;

export const useEditor = create<EditorState>((set, get) => ({
  play: null,
  past: [],
  future: [],
  lastCoalesce: null,
  tool: 'select',
  selection: null,
  stepIndex: 0,
  playhead: null,
  playing: false,
  camera: { zoom: 1, x: 0, y: 0 },
  saveStatus: 'idle',
  saveError: null,
  addTeam: 'A',
  screenType: 'on-ball',
  draw: { color: '#F4F2EC', width: 0.08, style: 'solid', head: 'end', headSize: 0.32, fill: false, textSize: 0.6 },
  layerFilter: null,
  toast: null,

  load: (play) =>
    set({
      play,
      past: [],
      future: [],
      selection: null,
      stepIndex: 0,
      playhead: null,
      playing: false,
      camera: { zoom: 1, x: 0, y: 0 },
      saveStatus: 'saved',
      saveError: null,
      lastCoalesce: null,
    }),
  close: () => set({ play: null, past: [], future: [], selection: null, playing: false, playhead: null }),

  update: (recipe, opts = {}) => {
    const { play, past, lastCoalesce } = get();
    if (!play) return;
    const next = produce(play, (d) => {
      recipe(d);
      d.updatedAt = Date.now();
    });
    if (next === play) return;
    const useHistory = opts.history !== false;
    const now = Date.now();
    const coalesced = opts.coalesce && lastCoalesce && lastCoalesce.key === opts.coalesce && now - lastCoalesce.at < 1200;
    if (useHistory && !coalesced) {
      set({ play: next, past: [...past, play].slice(-HISTORY_LIMIT), future: [], lastCoalesce: opts.coalesce ? { key: opts.coalesce, at: now } : null });
    } else {
      set({ play: next, lastCoalesce: coalesced ? { key: opts.coalesce!, at: now } : lastCoalesce });
    }
  },
  checkpoint: () => {
    const { play, past } = get();
    if (play) set({ past: [...past, play].slice(-HISTORY_LIMIT), future: [], lastCoalesce: null });
  },
  undo: () => {
    const { play, past, future } = get();
    if (!play || !past.length) return;
    const prev = past[past.length - 1];
    set({ play: { ...prev, updatedAt: Date.now() }, past: past.slice(0, -1), future: [play, ...future], lastCoalesce: null });
    sanitizeAfterHistory();
  },
  redo: () => {
    const { play, past, future } = get();
    if (!play || !future.length) return;
    const next = future[0];
    set({ play: { ...next, updatedAt: Date.now() }, past: [...past, play], future: future.slice(1), lastCoalesce: null });
    sanitizeAfterHistory();
  },
  setTool: (tool) => set({ tool, playing: false, playhead: null }),
  select: (selection) => set({ selection }),
  setStep: (i) => {
    const play = get().play;
    if (!play) return;
    set({ stepIndex: Math.max(0, Math.min(play.steps.length - 1, i)), selection: null, playhead: null, playing: false });
  },
  setPlayhead: (playhead) => set({ playhead }),
  setPlaying: (playing) => set({ playing }),
  setCamera: (c) => set({ camera: { ...get().camera, ...c } }),
  setSaveStatus: (saveStatus, err = null) => set({ saveStatus, saveError: err }),
  setAddTeam: (addTeam) => set({ addTeam }),
  setScreenType: (screenType) => set({ screenType }),
  setDraw: (d) => set({ draw: { ...get().draw, ...d } }),
  setLayerFilter: (layerFilter) => set({ layerFilter }),
  notify: (text, tone = 'info') => set({ toast: { id: ++toastId, text, tone } }),
}));

/** After undo/redo the selection or step index may point at something that no longer exists. */
function sanitizeAfterHistory() {
  const s = useEditor.getState();
  const play = s.play;
  if (!play) return;
  const stepIndex = Math.min(s.stepIndex, play.steps.length - 1);
  let selection = s.selection;
  if (selection) {
    const step = play.steps[stepIndex];
    const exists =
      selection.type === 'ball'
        ? !!play.ball
        : selection.type === 'player'
          ? play.players.some((p) => p.id === (selection as { id: string }).id)
          : selection.type === 'action'
            ? step.actions.some((a) => a.id === (selection as { id: string }).id)
            : step.drawings.some((d) => d.id === (selection as { id: string }).id);
    if (!exists) selection = null;
  }
  useEditor.setState({ stepIndex, selection, playhead: null, playing: false });
}

export const currentStep = (s: Pick<EditorState, 'play' | 'stepIndex'>) => s.play?.steps[Math.min(s.stepIndex, (s.play?.steps.length ?? 1) - 1)];
