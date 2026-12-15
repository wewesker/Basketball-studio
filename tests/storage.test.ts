import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { newPlay } from '../src/model/factory';
import { migratePlay } from '../src/model/migrations';
import { SCHEMA_VERSION } from '../src/model/types';
import { StorageService } from '../src/services/StorageService';
import { buildTemplate } from '../src/templates';

describe('migrations', () => {
  it('upgrades a v1 document', () => {
    const v1 = {
      schemaVersion: 1,
      id: 'p_old',
      name: 'Old play',
      players: [{ id: 'a', team: 'A', number: 3 }],
      initial: { a: { x: 1, y: 2 } },
      notes: ['Point guard starts the play'],
      steps: [{ id: 's', title: 'One', durationMs: 3000, actions: [], drawings: [], notes: ['Roll to the basket'] }],
    };
    const p = migratePlay(v1);
    expect(p.schemaVersion).toBe(SCHEMA_VERSION);
    expect(p.steps[0].duration).toBe(3);
    expect(p.notes[0].text).toBe('Point guard starts the play');
    expect(p.steps[0].notes[0].text).toBe('Roll to the basket');
    expect(p.layers.screens.visible).toBe(true);
    expect(p.players[0].number).toBe('3');
  });
  it('renames English defaults to Russian in v2 documents and keeps custom text', () => {
    const v2 = {
      schemaVersion: 2,
      id: 'p_v2',
      name: 'Untitled play',
      category: 'Pick and Roll',
      teams: { A: { name: 'Offense', color: '#FF7A1A', textColor: '#141518' }, B: { name: 'Lakers', color: '#4F8CFF', textColor: '#fff' } },
      players: [],
      initial: {},
      notes: [],
      steps: [
        { id: 's1', title: 'Step 1', duration: 2, actions: [], drawings: [], notes: [] },
        { id: 's2', title: 'Step 2 — screen', duration: 2, actions: [], drawings: [], notes: [] },
      ],
    };
    const p = migratePlay(v2);
    expect(p.name).toBe('Новая комбинация');
    expect(p.category).toBe('Пик-н-ролл');
    expect(p.teams.A.name).toBe('Нападение');
    expect(p.teams.B.name).toBe('Lakers');
    expect(p.steps[0].title).toBe('Этап 1');
    expect(p.steps[1].title).toBe('Step 2 — screen');
  });
  it('rejects documents from the future', () => {
    expect(() => migratePlay({ schemaVersion: 999 })).toThrow();
  });
});

describe('StorageService (IndexedDB)', () => {
  it('saves and reloads a full play identically', async () => {
    const play = buildTemplate('pick-and-roll')!;
    play.layers.drawings.locked = true;
    play.steps[0].drawings.push({ id: 'd1', kind: 'text', pos: { x: 1, y: 1 }, text: 'Заслон', size: 0.6, bold: true, color: '#fff', width: 0.05 });
    await StorageService.savePlay(play);
    const back = await StorageService.getPlay(play.id);
    expect(back).toEqual(play);
  });
  it('lists, deletes and backs up', async () => {
    const a = newPlay({ name: 'A' });
    await StorageService.savePlay(a);
    const list = await StorageService.listPlays();
    expect(list.some((p) => p.id === a.id)).toBe(true);
    const backup = await StorageService.exportBackup();
    await StorageService.deletePlay(a.id);
    expect(await StorageService.getPlay(a.id)).toBeNull();
    const r = await StorageService.importBackup(JSON.parse(JSON.stringify(backup)));
    expect(r.imported).toBeGreaterThan(0);
    expect((await StorageService.getPlay(a.id))?.name).toBe('A');
  });
  it('folder deletion keeps plays', async () => {
    await StorageService.saveFolder({ id: 'f1', name: 'U18', createdAt: 1 });
    const p = newPlay({ folderId: 'f1' });
    await StorageService.savePlay(p);
    await StorageService.deleteFolder('f1');
    expect((await StorageService.getPlay(p.id))?.folderId).toBeNull();
  });
});
