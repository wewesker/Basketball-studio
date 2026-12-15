import { Circle, Eraser, Hand, MousePointer2, Move, Pencil, Slash, Square, Type } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx } from '../components/ui';
import { type Tool, useEditor } from '../store/editor';

const S = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

export const ToolIcons = {
  movement: (
    <svg {...S}>
      <path d="M4 19 C8 17 9 8 17 7" />
      <path d="M13.5 4.5 18 7l-3 4" />
    </svg>
  ),
  pass: (
    <svg {...S}>
      <path d="M4 18 L15 8" strokeDasharray="3 2.6" />
      <path d="M12 6.5h5.5V12" />
    </svg>
  ),
  dribble: (
    <svg {...S}>
      <path d="M3 17l2.5-3 2.5 2.5 2.5-3 2.5 2.5 2.5-3" />
      <path d="M14.5 9.5H19V14" />
    </svg>
  ),
  shot: (
    <svg {...S}>
      <path d="M4 20 13 11M6.5 21.5 15 13" />
      <circle cx="18" cy="7" r="3.2" />
    </svg>
  ),
  screen: (
    <svg {...S}>
      <path d="M5 20 13 9" />
      <path d="M9.5 6.5 16.5 11.5" strokeWidth={3} />
    </svg>
  ),
  arrow: (
    <svg {...S}>
      <path d="M5 19 19 5M10 5h9v9" />
    </svg>
  ),
  curve: (
    <svg {...S}>
      <path d="M4 19c1-8 6-12 14-12" />
      <path d="M14 3.5 18 7l-3.5 4" />
    </svg>
  ),
  dashed: (
    <svg {...S}>
      <path d="M5 19 17 7" strokeDasharray="3 3" />
      <path d="M10 5h9v9" />
    </svg>
  ),
};

export interface ToolDef {
  id: Tool;
  label: string;
  key?: string;
  icon: ReactNode;
  group: 'nav' | 'play' | 'draw';
}

export const TOOLS: ToolDef[] = [
  { id: 'select', label: 'Выбор', key: 'V', icon: <MousePointer2 size={19} />, group: 'nav' },
  { id: 'move', label: 'Перемещение', key: 'M', icon: <Move size={19} />, group: 'nav' },
  { id: 'pan', label: 'Сдвиг площадки', key: 'H', icon: <Hand size={19} />, group: 'nav' },
  { id: 'movement', label: 'Движение игрока', key: 'R', icon: ToolIcons.movement, group: 'play' },
  { id: 'dribble', label: 'Ведение', key: 'D', icon: ToolIcons.dribble, group: 'play' },
  { id: 'pass', label: 'Передача', key: 'P', icon: ToolIcons.pass, group: 'play' },
  { id: 'shot', label: 'Бросок', key: 'S', icon: ToolIcons.shot, group: 'play' },
  { id: 'screen', label: 'Заслон', key: 'K', icon: ToolIcons.screen, group: 'play' },
  { id: 'free', label: 'Свободное рисование', key: 'F', icon: <Pencil size={18} />, group: 'draw' },
  { id: 'arrow', label: 'Прямая стрелка', key: 'A', icon: ToolIcons.arrow, group: 'draw' },
  { id: 'curve', label: 'Изогнутая стрелка', key: 'C', icon: ToolIcons.curve, group: 'draw' },
  { id: 'dashed', label: 'Пунктирная стрелка', icon: ToolIcons.dashed, group: 'draw' },
  { id: 'line', label: 'Линия', key: 'L', icon: <Slash size={18} />, group: 'draw' },
  { id: 'circle', label: 'Окружность', key: 'O', icon: <Circle size={18} />, group: 'draw' },
  { id: 'rect', label: 'Прямоугольник', key: 'B', icon: <Square size={18} />, group: 'draw' },
  { id: 'text', label: 'Текст', key: 'T', icon: <Type size={18} />, group: 'draw' },
  { id: 'eraser', label: 'Ластик', key: 'E', icon: <Eraser size={18} />, group: 'draw' },
];

export const TOOL_HINTS: Partial<Record<Tool, string>> = {
  select: 'Нажмите, чтобы выбрать. Игроков и мяч можно перетаскивать.',
  move: 'Перетаскивайте что угодно, включая рисунки и траектории. Пустая площадка сдвигается.',
  pan: 'Тяните, чтобы сдвинуть площадку. Масштаб — щипком или колесом.',
  movement: 'Ведите от игрока по маршруту',
  dribble: 'Ведите от игрока с мячом по маршруту',
  pass: 'Ведите от пасующего к принимающему',
  shot: 'Нажмите на бросающего',
  screen: 'Ведите от ставящего заслон к точке заслона',
  free: 'Рисуйте свободно',
  text: 'Нажмите, чтобы добавить подпись',
  eraser: 'Нажмите или проведите по траекториям и рисункам, чтобы стереть',
};

export function ToolButton({ def, vertical }: { def: ToolDef; vertical?: boolean }) {
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);
  const active = tool === def.id;
  return (
    <button
      onClick={() => setTool(def.id)}
      aria-label={def.label}
      aria-pressed={active}
      title={def.key ? `${def.label} (${def.key})` : def.label}
      data-tool={def.id}
      className={cx(
        'relative flex shrink-0 items-center justify-center rounded-lg transition-colors',
        vertical ? 'h-10 w-10' : 'h-11 w-11',
        active ? 'bg-hoop text-ink' : 'text-chalk/80 hover:bg-raised hover:text-chalk',
      )}
    >
      {def.icon}
    </button>
  );
}

export function Toolbar({ vertical }: { vertical?: boolean }) {
  const groups: ToolDef['group'][] = ['nav', 'play', 'draw'];
  return (
    <div className={cx('flex', vertical ? 'flex-col items-center gap-1 py-2' : 'items-center gap-1 px-2')}>
      {groups.map((g, i) => (
        <div key={g} className={cx('flex', vertical ? 'flex-col gap-1' : 'gap-1', i > 0 && (vertical ? 'mt-1 border-t border-edge pt-2' : 'ml-1 border-l border-edge pl-2'))}>
          {TOOLS.filter((t) => t.group === g).map((t) => (
            <ToolButton key={t.id} def={t} vertical={vertical} />
          ))}
        </div>
      ))}
    </div>
  );
}
