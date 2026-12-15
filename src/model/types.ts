/**
 * Tactic data model.
 *
 * Coordinates are in metres in "world space": the origin is the centre of a
 * full court, +x points to the basket the offence attacks, +y points to the
 * bottom sideline. Every court variant (full / half / front / back) and every
 * orientation is just a different camera on the same world, so a play keeps
 * its geometry when the user switches view.
 */

export const SCHEMA_VERSION = 3;

export interface Vec {
  x: number;
  y: number;
}

export type TeamId = 'A' | 'B';
export type CourtType = 'full' | 'half' | 'front' | 'back';
export type Orientation = 'horizontal' | 'vertical';
export type CourtStandard = 'fiba' | 'nba';

export type LayerId = 'players' | 'ball' | 'movement' | 'passes' | 'screens' | 'drawings' | 'text';

export const LAYER_IDS: LayerId[] = ['players', 'ball', 'movement', 'passes', 'screens', 'drawings', 'text'];

export const LAYER_LABELS: Record<LayerId, string> = {
  players: 'Игроки',
  ball: 'Мяч',
  movement: 'Перемещения',
  passes: 'Передачи и броски',
  screens: 'Заслоны',
  drawings: 'Рисунки',
  text: 'Текст и подписи',
};

export interface LayerState {
  visible: boolean;
  locked: boolean;
}

export interface CourtSettings {
  type: CourtType;
  orientation: Orientation;
  /** 1 = offence attacks right (or up when vertical), -1 = attacks left/down. */
  attack: 1 | -1;
  standard: CourtStandard;
}

export interface TeamSettings {
  name: string;
  color: string;
  textColor: string;
}

export interface Player {
  id: string;
  team: TeamId;
  number: string;
  label: string;
  /** Marker radius multiplier, 0.7 – 1.6. */
  size: number;
}

export interface BallState {
  /** Player holding the ball, or null when it lies free at `pos`. */
  holder: string | null;
  pos: Vec;
}

export type ScreenType = 'on-ball' | 'off-ball' | 'down' | 'back' | 'flare' | 'pin-down' | 'double';

export const SCREEN_TYPES: { id: ScreenType; label: string; short: string }[] = [
  { id: 'on-ball', label: 'С мячом', short: 'ПИК' },
  { id: 'off-ball', label: 'Без мяча', short: 'БЕЗ' },
  { id: 'down', label: 'Вниз', short: 'ВНИЗ' },
  { id: 'back', label: 'Обратный', short: 'ОБР' },
  { id: 'flare', label: 'Флэр', short: 'ФЛЭР' },
  { id: 'pin-down', label: 'Пин-даун', short: 'ПИН' },
  { id: 'double', label: 'Двойной', short: 'ДВОЙ' },
];

/** Timing inside a step, as fractions of the step duration (0..1). */
export interface Timing {
  start: number;
  end: number;
}

interface ActionBase extends Timing {
  id: string;
  color?: string;
  width?: number;
}

/** A player runs along a path. path[0] is always synced to the player's start position. */
export interface MoveAction extends ActionBase {
  kind: 'move';
  player: string;
  path: Vec[];
  curved: boolean;
}

/** A player dribbles along a path; the ball travels with them. */
export interface DribbleAction extends ActionBase {
  kind: 'dribble';
  player: string;
  path: Vec[];
  curved: boolean;
}

/** The ball travels from one player to another. Positions are resolved at play time. */
export interface PassAction extends ActionBase {
  kind: 'pass';
  from: string;
  to: string;
  /** Optional bend point for a lob / bounce pass curve, relative offset from the midpoint. */
  bend: Vec | null;
}

export interface ShotAction extends ActionBase {
  kind: 'shot';
  player: string;
}

export interface ScreenAction extends ActionBase {
  kind: 'screen';
  screenType: ScreenType;
  screener: string;
  /** Second screener for double screens. */
  screener2: string | null;
  /** The player who uses the screen. */
  user: string | null;
  /** Path the screener takes to the screen spot (path[0] = screener start). */
  path: Vec[];
  curved: boolean;
  /** Bar angle override in radians (world space); null = automatic. */
  angle: number | null;
}

export type Action = MoveAction | DribbleAction | PassAction | ShotAction | ScreenAction;
export type ActionKind = Action['kind'];

export type ArrowHead = 'none' | 'end' | 'both';
export type LineStyle = 'solid' | 'dashed' | 'dotted';

interface DrawingBase {
  id: string;
  color: string;
  width: number;
}

export interface FreeDrawing extends DrawingBase {
  kind: 'free';
  points: Vec[];
}

export interface ArrowDrawing extends DrawingBase {
  kind: 'arrow';
  points: Vec[]; // 2 points (straight) or 3 (curved: middle is the control handle)
  curved: boolean;
  style: LineStyle;
  head: ArrowHead;
  headSize: number;
}

export interface LineDrawing extends DrawingBase {
  kind: 'line';
  points: Vec[];
  style: LineStyle;
}

export interface CircleDrawing extends DrawingBase {
  kind: 'circle';
  center: Vec;
  radius: number;
  fill: boolean;
  style: LineStyle;
}

export interface RectDrawing extends DrawingBase {
  kind: 'rect';
  a: Vec;
  b: Vec;
  fill: boolean;
  style: LineStyle;
}

export interface TextDrawing extends DrawingBase {
  kind: 'text';
  pos: Vec;
  text: string;
  size: number;
  bold: boolean;
}

export type Drawing = FreeDrawing | ArrowDrawing | LineDrawing | CircleDrawing | RectDrawing | TextDrawing;

export interface Note {
  id: string;
  text: string;
  createdAt: number;
}

export interface Step {
  id: string;
  title: string;
  description: string;
  /** Seconds. */
  duration: number;
  actions: Action[];
  drawings: Drawing[];
  notes: Note[];
}

export interface PlaybackSettings {
  speed: number;
  loop: boolean;
  /** Pause between steps during playback / export, seconds. */
  stepGap: number;
  showPaths: boolean;
}

export interface Play {
  schemaVersion: number;
  id: string;
  name: string;
  description: string;
  category: string;
  folderId: string | null;
  favorite: boolean;
  createdAt: number;
  updatedAt: number;
  court: CourtSettings;
  teams: Record<TeamId, TeamSettings>;
  players: Player[];
  /** Initial positions (start of step 1). Later steps derive positions from earlier actions. */
  initial: Record<string, Vec>;
  ball: BallState | null;
  steps: Step[];
  /** Notes for the whole play. */
  notes: Note[];
  layers: Record<LayerId, LayerState>;
  playback: PlaybackSettings;
  templateId?: string;
}

export interface Folder {
  id: string;
  name: string;
  createdAt: number;
}

export const DEFAULT_CATEGORIES = [
  'Нападение',
  'Защита',
  'Переходная игра',
  'Пик-н-ролл',
  'Вбрасывания',
  'Вбрасывание из-за лицевой',
  'Вбрасывание из-за боковой',
  'После тайм-аута',
  'Выход из прессинга',
  'Спецкомбинации',
];

/** Category names used before the interface became Russian (schema v2) → current names. */
export const LEGACY_CATEGORY_NAMES: Record<string, string> = {
  Offense: 'Нападение',
  Defense: 'Защита',
  Transition: 'Переходная игра',
  'Pick and Roll': 'Пик-н-ролл',
  'Out of Bounds': 'Вбрасывания',
  'Baseline Out of Bounds': 'Вбрасывание из-за лицевой',
  'Sideline Out of Bounds': 'Вбрасывание из-за боковой',
  'After Time Out': 'После тайм-аута',
  'Press Break': 'Выход из прессинга',
  'Special Plays': 'Спецкомбинации',
};

export type Selection =
  | { type: 'player'; id: string }
  | { type: 'ball' }
  | { type: 'action'; id: string }
  | { type: 'drawing'; id: string };

export function layerOfAction(a: Action): LayerId {
  switch (a.kind) {
    case 'move':
    case 'dribble':
      return 'movement';
    case 'pass':
    case 'shot':
      return 'passes';
    case 'screen':
      return 'screens';
  }
}

export function layerOfDrawing(d: Drawing): LayerId {
  return d.kind === 'text' ? 'text' : 'drawings';
}
