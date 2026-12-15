/**
 * StorageService — IndexedDB persistence. Every write resolves only after the
 * transaction has committed, so "Saved" in the UI always means the data is on disk.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { MigrationError, migratePlay } from '../model/migrations';
import { SCHEMA_VERSION, type Folder, type Play } from '../model/types';

interface BtsDB extends DBSchema {
  plays: { key: string; value: Play; indexes: { updatedAt: number } };
  folders: { key: string; value: Folder };
  meta: { key: string; value: unknown };
}

export class StorageError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
  }
}

const DB_NAME = 'basketball-tactics-studio';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<BtsDB>> | null = null;

function describe(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name: string }).name);
    if (name === 'QuotaExceededError') return 'Память устройства заполнена. Освободите место или сохраните резервную копию.';
    if (name === 'InvalidStateError' || name === 'SecurityError') return 'Браузер блокирует хранилище (режим инкогнито?). Сохраните резервную копию, чтобы не потерять работу.';
    if (name === 'VersionError') return 'В другой вкладке открыта более новая версия приложения. Перезагрузите страницу.';
  }
  return err instanceof Error ? err.message : 'Неизвестная ошибка хранилища';
}

export function db(): Promise<IDBPDatabase<BtsDB>> {
  if (!dbPromise) {
    if (typeof indexedDB === 'undefined') return Promise.reject(new StorageError('В этом браузере недоступен IndexedDB.'));
    dbPromise = openDB<BtsDB>(DB_NAME, DB_VERSION, {
      upgrade(database) {
        if (!database.objectStoreNames.contains('plays')) {
          const s = database.createObjectStore('plays', { keyPath: 'id' });
          s.createIndex('updatedAt', 'updatedAt');
        }
        if (!database.objectStoreNames.contains('folders')) database.createObjectStore('folders', { keyPath: 'id' });
        if (!database.objectStoreNames.contains('meta')) database.createObjectStore('meta');
      },
      blocked() {
        console.warn('IndexedDB upgrade blocked by another tab');
      },
    }).catch((e) => {
      dbPromise = null;
      throw new StorageError(describe(e), e);
    });
  }
  return dbPromise;
}

async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof StorageError) throw e;
    throw new StorageError(describe(e), e);
  }
}

export const StorageService = {
  async init(): Promise<void> {
    await db();
    // Ask the browser not to evict our data under storage pressure.
    try {
      if (navigator.storage?.persist && !(await navigator.storage.persisted?.())) await navigator.storage.persist();
    } catch {
      /* optional */
    }
  },

  async listPlays(): Promise<Play[]> {
    return guard(async () => {
      const all = await (await db()).getAll('plays');
      const out: Play[] = [];
      for (const raw of all) {
        try {
          out.push(migratePlay(raw));
        } catch (e) {
          console.error('Skipping unreadable play', raw?.id, e);
        }
      }
      return out;
    });
  },

  async getPlay(id: string): Promise<Play | null> {
    return guard(async () => {
      const raw = await (await db()).get('plays', id);
      if (!raw) return null;
      const play = migratePlay(raw);
      if ((raw as Play).schemaVersion !== SCHEMA_VERSION) await StorageService.savePlay(play);
      return play;
    });
  },

  async savePlay(play: Play): Promise<void> {
    return guard(async () => {
      const tx = (await db()).transaction('plays', 'readwrite');
      // structuredClone strips Immer's frozen proxies and guarantees a plain object.
      await tx.store.put(structuredClone(play));
      await tx.done;
    });
  },

  async deletePlay(id: string): Promise<void> {
    return guard(async () => {
      const tx = (await db()).transaction('plays', 'readwrite');
      await tx.store.delete(id);
      await tx.done;
    });
  },

  async listFolders(): Promise<Folder[]> {
    return guard(async () => (await (await db()).getAll('folders')).sort((a, b) => a.createdAt - b.createdAt));
  },

  async saveFolder(folder: Folder): Promise<void> {
    return guard(async () => {
      const tx = (await db()).transaction('folders', 'readwrite');
      await tx.store.put(folder);
      await tx.done;
    });
  },

  async deleteFolder(id: string): Promise<void> {
    return guard(async () => {
      const database = await db();
      const tx = database.transaction(['folders', 'plays'], 'readwrite');
      await tx.objectStore('folders').delete(id);
      // Plays in the folder move back to "All plays" rather than being deleted.
      const plays = tx.objectStore('plays');
      for (const p of await plays.getAll()) if (p.folderId === id) await plays.put({ ...p, folderId: null });
      await tx.done;
    });
  },

  async getMeta<T>(key: string): Promise<T | undefined> {
    return guard(async () => (await (await db()).get('meta', key)) as T | undefined);
  },

  async setMeta(key: string, value: unknown): Promise<void> {
    return guard(async () => {
      const tx = (await db()).transaction('meta', 'readwrite');
      await tx.store.put(value, key);
      await tx.done;
    });
  },

  async exportBackup(): Promise<BackupFile> {
    const [plays, folders, categories] = await Promise.all([
      StorageService.listPlays(),
      StorageService.listFolders(),
      StorageService.getMeta<string[]>('customCategories'),
    ]);
    return { app: 'basketball-tactics-studio', backupVersion: 1, schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(), plays, folders, customCategories: categories ?? [] };
  },

  /** Import a backup. Existing plays with the same id are replaced only if the backup copy is newer. */
  async importBackup(data: unknown): Promise<{ imported: number; skipped: number }> {
    const file = data as Partial<BackupFile>;
    if (!file || file.app !== 'basketball-tactics-studio' || !Array.isArray(file.plays)) {
      // Allow importing a single exported play too.
      if (data && typeof data === 'object' && 'steps' in (data as object) && 'players' in (data as object)) {
        const play = migratePlay(data);
        await StorageService.savePlay(play);
        return { imported: 1, skipped: 0 };
      }
      throw new StorageError('Этот файл не является резервной копией Basketball Tactics Studio.');
    }
    let imported = 0;
    let skipped = 0;
    for (const raw of file.plays) {
      try {
        const play = migratePlay(raw);
        const existing = await (await db()).get('plays', play.id);
        if (existing && existing.updatedAt >= play.updatedAt) {
          skipped++;
          continue;
        }
        await StorageService.savePlay(play);
        imported++;
      } catch (e) {
        if (e instanceof MigrationError) skipped++;
        else throw e;
      }
    }
    for (const f of file.folders ?? []) await StorageService.saveFolder(f);
    if (file.customCategories?.length) {
      const cur = (await StorageService.getMeta<string[]>('customCategories')) ?? [];
      await StorageService.setMeta('customCategories', Array.from(new Set([...cur, ...file.customCategories])));
    }
    return { imported, skipped };
  },
};

export interface BackupFile {
  app: 'basketball-tactics-studio';
  backupVersion: 1;
  schemaVersion: number;
  exportedAt: string;
  plays: Play[];
  folders: Folder[];
  customCategories: string[];
}

/** Last-resort copy if IndexedDB fails mid-session, so a crash doesn't lose the open play. */
export function emergencyBackup(play: Play) {
  try {
    localStorage.setItem('bts-emergency', JSON.stringify(play));
  } catch {
    /* nothing else we can do */
  }
}

export function readEmergencyBackup(): Play | null {
  try {
    const raw = localStorage.getItem('bts-emergency');
    return raw ? migratePlay(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function clearEmergencyBackup() {
  try {
    localStorage.removeItem('bts-emergency');
  } catch {
    /* ignore */
  }
}
