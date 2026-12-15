import { defaultLayers, newPlay, newStep } from './factory';
import { LAYER_IDS, LEGACY_CATEGORY_NAMES, SCHEMA_VERSION, type Play } from './types';

/**
 * Schema migrations. Each entry upgrades a raw document from version N to N+1.
 * Never edit an existing migration — append a new one and bump SCHEMA_VERSION.
 *
 * v1 (early format): notes were plain strings, there were no layers and no
 * playback settings, and step duration was stored in milliseconds as `durationMs`.
 */
type Raw = Record<string, any>;

const migrations: Record<number, (doc: Raw) => Raw> = {
  1: (doc) => {
    const toNote = (n: unknown) =>
      typeof n === 'string' ? { id: 'n_' + Math.random().toString(36).slice(2, 10), text: n, createdAt: Date.now() } : n;
    return {
      ...doc,
      schemaVersion: 2,
      notes: Array.isArray(doc.notes) ? doc.notes.map(toNote) : [],
      layers: doc.layers ?? defaultLayers(),
      playback: doc.playback ?? { speed: 1, loop: false, stepGap: 0.35, showPaths: true },
      steps: Array.isArray(doc.steps)
        ? doc.steps.map((s: Raw) => ({
            ...s,
            duration: typeof s.duration === 'number' ? s.duration : typeof s.durationMs === 'number' ? s.durationMs / 1000 : 2.5,
            notes: Array.isArray(s.notes) ? s.notes.map(toNote) : [],
          }))
        : [],
    };
  },
  /**
   * v2 → v3: the interface became Russian. Built-in names that were still at
   * their English defaults are renamed; anything the coach typed stays as is.
   */
  2: (doc) => {
    const teamRename: Record<string, string> = { Offense: 'Нападение', Defense: 'Защита', Zone: 'Зона' };
    const teams = doc.teams ? { ...doc.teams } : undefined;
    if (teams) for (const k of ['A', 'B']) if (teams[k] && teamRename[teams[k].name]) teams[k] = { ...teams[k], name: teamRename[teams[k].name] };
    return {
      ...doc,
      schemaVersion: 3,
      name: doc.name === 'Untitled play' ? 'Новая комбинация' : doc.name,
      category: LEGACY_CATEGORY_NAMES[doc.category] ?? doc.category,
      teams,
      steps: Array.isArray(doc.steps)
        ? doc.steps.map((s: Raw) => ({ ...s, title: typeof s.title === 'string' ? s.title.replace(/^Step (\d+)$/, 'Этап $1') : s.title }))
        : doc.steps,
    };
  },
};

export class MigrationError extends Error {}

export function migratePlay(raw: unknown): Play {
  if (!raw || typeof raw !== 'object') throw new MigrationError('Данные комбинации повреждены');
  let doc: Raw = { ...(raw as Raw) };
  let version = typeof doc.schemaVersion === 'number' ? doc.schemaVersion : 1;
  if (version > SCHEMA_VERSION) throw new MigrationError(`Комбинация сохранена более новой версией приложения (схема ${version}).`);
  while (version < SCHEMA_VERSION) {
    const m = migrations[version];
    if (!m) throw new MigrationError(`Нет миграции со схемы ${version}`);
    doc = m(doc);
    version = doc.schemaVersion;
  }
  return normalizePlay(doc);
}

/** Fill any missing fields with defaults so older/partial docs never crash the editor. */
export function normalizePlay(doc: Raw): Play {
  const base = newPlay();
  const play: Play = {
    ...base,
    ...doc,
    court: { ...base.court, ...(doc.court ?? {}) },
    teams: { A: { ...base.teams.A, ...(doc.teams?.A ?? {}) }, B: { ...base.teams.B, ...(doc.teams?.B ?? {}) } },
    playback: { ...base.playback, ...(doc.playback ?? {}) },
    layers: { ...defaultLayers(), ...(doc.layers ?? {}) },
    players: Array.isArray(doc.players) ? (doc.players.map((p: Raw) => ({ label: '', size: 1, ...p, number: String(p.number ?? '') })) as Play['players']) : [],
    initial: doc.initial && typeof doc.initial === 'object' ? doc.initial : {},
    notes: Array.isArray(doc.notes) ? doc.notes : [],
    steps:
      Array.isArray(doc.steps) && doc.steps.length
        ? doc.steps.map((s: Raw, i: number) => ({ ...newStep(`Этап ${i + 1}`), ...s, actions: s.actions ?? [], drawings: s.drawings ?? [], notes: s.notes ?? [] }))
        : [newStep()],
    schemaVersion: SCHEMA_VERSION,
  };
  for (const l of LAYER_IDS) play.layers[l] = { ...{ visible: true, locked: false }, ...play.layers[l] };
  // Every player needs an initial position.
  for (const p of play.players) if (!play.initial[p.id]) play.initial[p.id] = { x: 7, y: 0 };
  if (play.ball && play.ball.holder && !play.players.some((p) => p.id === play.ball!.holder)) play.ball = { ...play.ball, holder: null };
  return play;
}
