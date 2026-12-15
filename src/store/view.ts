import { create } from 'zustand';
import type { CameraPreset } from '../three/Scene3D';

export interface ViewPrefs {
  mode: '2d' | '3d';
  preset: CameraPreset;
  follow: boolean;
  badges: boolean;
}

const KEY = 'bts-view';

function load(): ViewPrefs {
  const d: ViewPrefs = { mode: '2d', preset: 'tactical', follow: false, badges: true };
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...d, ...JSON.parse(raw) } : d;
  } catch {
    return d;
  }
}

/** 2D/3D choice and 3D camera settings, remembered on this device. */
export const useView = create<ViewPrefs & { set: (p: Partial<ViewPrefs>) => void }>((set, get) => ({
  ...load(),
  set: (p) => {
    set(p);
    const { mode, preset, follow, badges } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ mode, preset, follow, badges }));
    } catch {
      /* storage unavailable: keep in memory */
    }
  },
}));
