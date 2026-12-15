import { uid } from '../utils/id';
import {
  SCHEMA_VERSION,
  type LayerId,
  type LayerState,
  type Play,
  type Player,
  type Step,
  type TeamId,
  type Vec,
  LAYER_IDS,
} from './types';

export const TEAM_COLORS = [
  { color: '#FF7A1A', text: '#141518', name: 'Оранжевый' },
  { color: '#4F8CFF', text: '#FFFFFF', name: 'Синий' },
  { color: '#F4F2EC', text: '#141518', name: 'Белый' },
  { color: '#2E3138', text: '#F4F2EC', name: 'Чёрный' },
  { color: '#E5484D', text: '#FFFFFF', name: 'Красный' },
  { color: '#30A46C', text: '#FFFFFF', name: 'Зелёный' },
  { color: '#F5C542', text: '#141518', name: 'Золотой' },
  { color: '#8E6CEF', text: '#FFFFFF', name: 'Фиолетовый' },
];

export function defaultLayers(): Record<LayerId, LayerState> {
  return Object.fromEntries(LAYER_IDS.map((l) => [l, { visible: true, locked: false }])) as Record<LayerId, LayerState>;
}

export function newStep(title = 'Этап 1', duration = 2.5): Step {
  return { id: uid('s_'), title, description: '', duration, actions: [], drawings: [], notes: [] };
}

export function newPlay(partial: Partial<Play> = {}): Play {
  const now = Date.now();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: uid('p_'),
    name: 'Новая комбинация',
    description: '',
    category: 'Нападение',
    folderId: null,
    favorite: false,
    createdAt: now,
    updatedAt: now,
    court: { type: 'half', orientation: 'vertical', attack: 1, standard: 'fiba' },
    teams: {
      A: { name: 'Нападение', color: TEAM_COLORS[0].color, textColor: TEAM_COLORS[0].text },
      B: { name: 'Защита', color: TEAM_COLORS[1].color, textColor: TEAM_COLORS[1].text },
    },
    players: [],
    initial: {},
    ball: null,
    steps: [newStep()],
    notes: [],
    layers: defaultLayers(),
    playback: { speed: 1, loop: false, stepGap: 0.35, showPaths: true },
    ...partial,
  };
}

export function makePlayer(team: TeamId, number: string, label = ''): Player {
  return { id: uid('pl_'), team, number, label, size: 1 };
}

/** Next free jersey number for a team (1..5 first, then anything). */
export function nextNumber(play: Play, team: TeamId): string {
  const used = new Set(play.players.filter((p) => p.team === team).map((p) => p.number));
  for (let i = 1; i < 100; i++) if (!used.has(String(i))) return String(i);
  return '0';
}

/** Default spot for a new player so markers don't stack on top of each other. */
export function freeSpot(play: Play, team: TeamId): Vec {
  const spots: Vec[] =
    team === 'A'
      ? [ { x: 5, y: 0 }, { x: 7.5, y: -4.8 }, { x: 7.5, y: 4.8 }, { x: 12.2, y: -5.8 }, { x: 12.2, y: 5.8 }, { x: 10.5, y: 0 } ]
      : [ { x: 6.3, y: 0.5 }, { x: 8.6, y: -4.0 }, { x: 8.6, y: 4.0 }, { x: 12.0, y: -4.6 }, { x: 12.0, y: 4.6 }, { x: 11.4, y: 1.0 } ];
  const taken = Object.values(play.initial);
  for (const s of spots) if (!taken.some((t) => Math.hypot(t.x - s.x, t.y - s.y) < 0.8)) return s;
  return { x: 8 + Math.random() * 3, y: (Math.random() - 0.5) * 8 };
}
