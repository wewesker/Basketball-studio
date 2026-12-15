import { create } from 'zustand';
import { newPlay } from '../model/factory';
import { DEFAULT_CATEGORIES, type Folder, type Play } from '../model/types';
import { StorageService } from '../services/StorageService';
import { buildTemplate } from '../templates';
import { uid } from '../utils/id';

interface LibraryState {
  plays: Play[];
  folders: Folder[];
  customCategories: string[];
  loaded: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  create: (opts?: { templateId?: string; folderId?: string | null; category?: string }) => Promise<Play>;
  patch: (id: string, patch: Partial<Pick<Play, 'name' | 'description' | 'category' | 'folderId' | 'favorite'>>) => Promise<void>;
  duplicate: (id: string) => Promise<Play | null>;
  remove: (id: string) => Promise<void>;
  createFolder: (name: string) => Promise<Folder>;
  renameFolder: (id: string, name: string) => Promise<void>;
  removeFolder: (id: string) => Promise<void>;
  addCategory: (name: string) => Promise<void>;
  removeCategory: (name: string) => Promise<void>;
  /** Keep the list in sync with the editor without re-reading the DB. */
  upsertLocal: (play: Play) => void;
}

export const useLibrary = create<LibraryState>((set, get) => ({
  plays: [],
  folders: [],
  customCategories: [],
  loaded: false,
  error: null,

  refresh: async () => {
    try {
      const [plays, folders, cats] = await Promise.all([
        StorageService.listPlays(),
        StorageService.listFolders(),
        StorageService.getMeta<string[]>('customCategories'),
      ]);
      set({ plays, folders, customCategories: cats ?? [], loaded: true, error: null });
    } catch (e) {
      set({ loaded: true, error: e instanceof Error ? e.message : String(e) });
    }
  },

  create: async (opts = {}) => {
    const base = opts.templateId ? buildTemplate(opts.templateId) : null;
    const play = base ?? newPlay();
    if (opts.folderId !== undefined) play.folderId = opts.folderId;
    if (opts.category && !base) play.category = opts.category;
    play.createdAt = play.updatedAt = Date.now();
    await StorageService.savePlay(play);
    set({ plays: [...get().plays, play] });
    return play;
  },

  patch: async (id, patch) => {
    const cur = get().plays.find((p) => p.id === id) ?? (await StorageService.getPlay(id));
    if (!cur) return;
    const next = { ...cur, ...patch, updatedAt: Date.now() };
    await StorageService.savePlay(next);
    set({ plays: get().plays.map((p) => (p.id === id ? next : p)) });
  },

  duplicate: async (id) => {
    const src = (await StorageService.getPlay(id)) ?? get().plays.find((p) => p.id === id);
    if (!src) return null;
    const now = Date.now();
    const copy: Play = { ...structuredClone(src), id: uid('p_'), name: `${src.name} (копия)`, createdAt: now, updatedAt: now, favorite: false };
    await StorageService.savePlay(copy);
    set({ plays: [...get().plays, copy] });
    return copy;
  },

  remove: async (id) => {
    await StorageService.deletePlay(id);
    set({ plays: get().plays.filter((p) => p.id !== id) });
  },

  createFolder: async (name) => {
    const f: Folder = { id: uid('f_'), name: name.trim() || 'Новая папка', createdAt: Date.now() };
    await StorageService.saveFolder(f);
    set({ folders: [...get().folders, f] });
    return f;
  },
  renameFolder: async (id, name) => {
    const f = get().folders.find((x) => x.id === id);
    if (!f) return;
    const next = { ...f, name: name.trim() || f.name };
    await StorageService.saveFolder(next);
    set({ folders: get().folders.map((x) => (x.id === id ? next : x)) });
  },
  removeFolder: async (id) => {
    await StorageService.deleteFolder(id);
    set({ folders: get().folders.filter((f) => f.id !== id), plays: get().plays.map((p) => (p.folderId === id ? { ...p, folderId: null } : p)) });
  },

  addCategory: async (name) => {
    const n = name.trim();
    if (!n || DEFAULT_CATEGORIES.includes(n) || get().customCategories.includes(n)) return;
    const next = [...get().customCategories, n];
    await StorageService.setMeta('customCategories', next);
    set({ customCategories: next });
  },
  removeCategory: async (name) => {
    const next = get().customCategories.filter((c) => c !== name);
    await StorageService.setMeta('customCategories', next);
    set({ customCategories: next });
  },

  upsertLocal: (play) => {
    const plays = get().plays;
    set({ plays: plays.some((p) => p.id === play.id) ? plays.map((p) => (p.id === play.id ? play : p)) : [...plays, play] });
  },
}));

export const allCategories = (custom: string[]) => [...DEFAULT_CATEGORIES, ...custom];
