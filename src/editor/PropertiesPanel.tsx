import { Copy, Plus, Trash2, UserPlus } from 'lucide-react';
import { TEAM_COLORS } from '../model/factory';
import { SCREEN_TYPES, type Action, type Player, type ArrowHead, type Drawing, type LineStyle, type Play, type ScreenType, type TeamId, type Vec } from '../model/types';
import { Button, Section, Segmented, Slider, Swatches, Toggle } from '../components/ui';
import { rimPos } from '../court/geometry';
import { SCREEN_STYLE } from '../scene/build';
import { actionStartPoints, computeStepStarts, playerPosAt, resolvedPath } from '../scene/engine';
import { currentStep, useEditor } from '../store/editor';
import { roundV } from '../utils/geom';
import { uid } from '../utils/id';
import { addPlayer, deleteSelection, findAction, findDrawing } from './ops';

const DRAW_TOOLS = ['free', 'arrow', 'curve', 'dashed', 'line', 'circle', 'rect', 'text'];

export default function PropertiesPanel({ mode = 'all' }: { mode?: 'all' | 'add' | 'edit' }) {
  const play = useEditor((s) => s.play)!;
  const selection = useEditor((s) => s.selection);
  const stepIndex = useEditor((s) => s.stepIndex);
  const tool = useEditor((s) => s.tool);
  const step = currentStep({ play, stepIndex })!;

  if (mode === 'add') return <div className="text-sm"><AddSection play={play} bare /></div>;
  return (
    <div className="text-sm">
      {mode === 'all' && <AddSection play={play} />}
      {tool === 'screen' && !selection && <ScreenToolOptions />}
      {DRAW_TOOLS.includes(tool) && !selection && <DrawDefaults />}
      {selection?.type === 'player' && <PlayerProps id={selection.id} />}
      {selection?.type === 'ball' && <BallProps />}
      {selection?.type === 'action' && step.actions.find((a) => a.id === selection.id) && <ActionProps action={step.actions.find((a) => a.id === selection.id)!} />}
      {selection?.type === 'drawing' && step.drawings.find((d) => d.id === selection.id) && <DrawingProps drawing={step.drawings.find((d) => d.id === selection.id)!} />}
      {!selection && <StepProps />}
      {!selection && <TeamsProps />}
    </div>
  );
}

function AddSection({ play, bare }: { play: Play; bare?: boolean }) {
  const update = useEditor((s) => s.update);
  const select = useEditor((s) => s.select);
  const stepIndex = useEditor((s) => s.stepIndex);
  const add = (team: TeamId) => {
    let id = '';
    update((d) => {
      id = addPlayer(d, team);
    });
    select({ type: 'player', id });
  };
  const addFive = (team: TeamId) => {
    update((d) => {
      for (let i = 0; i < 5; i++) addPlayer(d, team);
    });
  };
  const count = (t: TeamId) => play.players.filter((p) => p.team === t).length;
  const addBall = () => {
    const offense = play.players.find((p) => p.team === 'A');
    update((d) => {
      d.ball = offense ? { holder: offense.id, pos: { ...d.initial[offense.id] } } : { holder: null, pos: { x: 5, y: 0 } };
    });
    select({ type: 'ball' });
  };
  return (
    <Section title={bare ? '' : 'Добавить на площадку'}>
      <div className="grid grid-cols-2 gap-2">
        {(['A', 'B'] as TeamId[]).map((t) => (
          <div key={t} className="flex overflow-hidden rounded-lg ring-1 ring-edge">
            <button onClick={() => add(t)} className="flex flex-1 items-center gap-2 bg-raised px-2.5 py-2 text-left text-[13px] font-semibold hover:bg-edge" data-testid={`add-player-${t}`}>
              <span className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-white/40" style={{ background: play.teams[t].color }} />
              <span className="truncate">{play.teams[t].name}</span>
              <UserPlus size={14} className="ml-auto shrink-0 text-mute" />
            </button>
            {count(t) === 0 && (
              <button onClick={() => addFive(t)} title="Добавить пятерых" className="border-l border-edge bg-raised px-2 font-cond text-sm font-bold text-mute hover:bg-edge hover:text-chalk" data-testid={`add-five-${t}`}>
                ×5
              </button>
            )}
          </div>
        ))}
      </div>
      {!play.ball ? (
        <Button className="w-full" onClick={addBall} data-testid="add-ball" disabled={stepIndex > 0} title={stepIndex > 0 ? 'Мяч добавляется на 1-м этапе' : undefined}>
          <span className="h-3.5 w-3.5 rounded-full bg-hoop" /> Добавить мяч
        </Button>
      ) : null}
    </Section>
  );
}

function ScreenToolOptions() {
  const screenType = useEditor((s) => s.screenType);
  const setScreenType = useEditor((s) => s.setScreenType);
  return (
    <Section title="Тип заслона">
      <ScreenTypePicker value={screenType} onChange={setScreenType} />
      <p className="text-xs text-mute">Ведите от ставящего заслон к точке. Игрок, который им пользуется, выбирается автоматически — его можно изменить.</p>
    </Section>
  );
}

function ScreenTypePicker({ value, onChange }: { value: ScreenType; onChange: (t: ScreenType) => void }) {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {SCREEN_TYPES.map((t) => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          aria-pressed={value === t.id}
          className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] font-medium ring-1 transition-colors ${value === t.id ? 'bg-hoop-soft ring-hoop' : 'ring-edge hover:bg-raised'}`}
        >
          <span className="w-8 shrink-0 rounded font-cond text-xs font-bold" style={{ color: SCREEN_STYLE[t.id].color }}>
            {t.short}
          </span>
          {t.label}
        </button>
      ))}
    </div>
  );
}

function StyleControls({
  color,
  width,
  style,
  onChange,
  showStyle = true,
}: {
  color: string;
  width: number;
  style?: LineStyle;
  onChange: (p: { color?: string; width?: number; style?: LineStyle }) => void;
  showStyle?: boolean;
}) {
  return (
    <>
      <div>
        <span className="label">Цвет</span>
        <Swatches value={color} onChange={(c) => onChange({ color: c })} />
      </div>
      <Slider label="Толщина линии" value={width} min={0.03} max={0.25} step={0.01} onChange={(w) => onChange({ width: w })} format={(v) => `${Math.round(v * 100)}`} />
      {showStyle && style && (
        <div>
          <span className="label">Тип линии</span>
          <Segmented
            size="sm"
            value={style}
            onChange={(s) => onChange({ style: s })}
            options={[
              { value: 'solid', label: 'Сплошная' },
              { value: 'dashed', label: 'Пунктир' },
              { value: 'dotted', label: 'Точки' },
            ]}
          />
        </div>
      )}
    </>
  );
}

function DrawDefaults() {
  const draw = useEditor((s) => s.draw);
  const setDraw = useEditor((s) => s.setDraw);
  const tool = useEditor((s) => s.tool);
  return (
    <Section title="Стиль рисования">
      <StyleControls color={draw.color} width={draw.width} style={draw.style} showStyle={tool !== 'free' && tool !== 'text'} onChange={(p) => setDraw(p)} />
      {(tool === 'arrow' || tool === 'curve' || tool === 'dashed') && (
        <>
          <HeadPicker value={draw.head} onChange={(head) => setDraw({ head })} />
          <Slider label="Размер наконечника" value={draw.headSize} min={0.15} max={0.8} step={0.01} onChange={(headSize) => setDraw({ headSize })} format={(v) => `${Math.round(v * 100)}`} />
        </>
      )}
      {(tool === 'circle' || tool === 'rect') && <Toggle label="Заливка" checked={draw.fill} onChange={(fill) => setDraw({ fill })} />}
      {tool === 'text' && <Slider label="Размер текста" value={draw.textSize} min={0.3} max={1.6} step={0.05} onChange={(textSize) => setDraw({ textSize })} />}
    </Section>
  );
}

function HeadPicker({ value, onChange }: { value: ArrowHead; onChange: (h: ArrowHead) => void }) {
  return (
    <div>
      <span className="label">Наконечники</span>
      <Segmented
        size="sm"
        value={value}
        onChange={onChange}
        options={[
          { value: 'none', label: 'Нет' },
          { value: 'end', label: 'В конце' },
          { value: 'both', label: 'С двух сторон' },
        ]}
      />
    </div>
  );
}

function DeleteButton() {
  const del = () => {
    const s = useEditor.getState();
    if (!s.selection) return;
    s.update((d) => {
      deleteSelection(d, s.selection!, s.stepIndex);
    });
    s.select(null);
  };
  return (
    <Button variant="danger" className="w-full" onClick={del} data-testid="delete-selection">
      <Trash2 size={15} /> Удалить
    </Button>
  );
}

function PlayerProps({ id }: { id: string }) {
  const play = useEditor((s) => s.play)!;
  const update = useEditor((s) => s.update);
  const stepIndex = useEditor((s) => s.stepIndex);
  const p = play.players.find((x) => x.id === id);
  if (!p) return null;
  const team = play.teams[p.team];
  const set = (fn: (pl: Player) => void, coalesce?: string) =>
    update((d) => {
      const pl = d.players.find((x) => x.id === id);
      if (pl) fn(pl);
    }, { coalesce });
  return (
    <Section title={`Игрок №${p.number}`} right={<span className="font-cond text-xs font-semibold text-mute">{team.name}</span>}>
      <div className="grid grid-cols-[80px_1fr] gap-2">
        <div>
          <label className="label" htmlFor="pl-num">Номер</label>
          <input id="pl-num" className="field text-center font-cond text-base font-bold" maxLength={3} value={p.number} onChange={(e) => set((pl) => void (pl.number = e.target.value), `num-${id}`)} />
        </div>
        <div>
          <label className="label" htmlFor="pl-label">Подпись</label>
          <input id="pl-label" className="field" placeholder="например, РЗ, снайпер" maxLength={24} value={p.label} onChange={(e) => set((pl) => void (pl.label = e.target.value), `label-${id}`)} />
        </div>
      </div>
      <Slider label="Размер маркера" value={p.size} min={0.7} max={1.6} step={0.05} onChange={(v) => set((pl) => void (pl.size = v), `size-${id}`)} format={(v) => `${Math.round(v * 100)}%`} />
      <div>
        <span className="label">Команда</span>
        <Segmented
          size="sm"
          value={p.team}
          onChange={(t) => set((pl) => void (pl.team = t))}
          options={[
            { value: 'A', label: play.teams.A.name },
            { value: 'B', label: play.teams.B.name },
          ]}
        />
      </div>
      <div>
        <span className="label">Цвет команды</span>
        <Swatches
          value={team.color}
          colors={TEAM_COLORS.map((c) => c.color)}
          onChange={(c) =>
            update((d) => {
              d.teams[p.team].color = c;
              d.teams[p.team].textColor = TEAM_COLORS.find((x) => x.color === c)?.text ?? readableText(c);
            })
          }
        />
      </div>
      {play.ball && stepIndex === 0 && play.ball.holder !== id && (
        <Button className="w-full" onClick={() => update((d) => void (d.ball = { holder: id, pos: { ...d.initial[id] } }))}>
          <span className="h-3 w-3 rounded-full bg-hoop" /> Отдать мяч №{p.number}
        </Button>
      )}
      <DeleteButton />
    </Section>
  );
}

export function readableText(hex: string): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#141518' : '#FFFFFF';
}

function BallProps() {
  const play = useEditor((s) => s.play)!;
  const update = useEditor((s) => s.update);
  const stepIndex = useEditor((s) => s.stepIndex);
  if (!play.ball) return null;
  return (
    <Section title="Мяч">
      {stepIndex === 0 ? (
        <div>
          <label className="label" htmlFor="ball-holder">Мяч в начале у</label>
          <select
            id="ball-holder"
            className="field"
            value={play.ball.holder ?? ''}
            onChange={(e) =>
              update((d) => {
                const h = e.target.value || null;
                d.ball = { holder: h, pos: h ? { ...d.initial[h] } : d.ball!.pos };
              })
            }
          >
            <option value="">Ни у кого (свободный мяч)</option>
            {play.players.map((p) => (
              <option key={p.id} value={p.id}>
                {play.teams[p.team].name} №{p.number}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <p className="text-xs text-mute">На следующих этапах мяч движется за передачами, ведением и бросками. Кто начинает с мячом — меняется на 1-м этапе.</p>
      )}
      <DeleteButton />
    </Section>
  );
}

function playerName(play: Play, id: string | null) {
  const p = play.players.find((x) => x.id === id);
  return p ? `${play.teams[p.team].name} №${p.number}` : '—';
}

function PlayerSelect({ label, value, onChange, allowNone, exclude }: { label: string; value: string | null; onChange: (v: string | null) => void; allowNone?: boolean; exclude?: string }) {
  const play = useEditor((s) => s.play)!;
  return (
    <div>
      <label className="label">{label}</label>
      <select className="field" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} aria-label={label}>
        {allowNone && <option value="">Нет</option>}
        {play.players
          .filter((p) => p.id !== exclude)
          .map((p) => (
            <option key={p.id} value={p.id}>
              {playerName(play, p.id)}
            </option>
          ))}
      </select>
    </div>
  );
}

const KIND_LABEL: Record<Action['kind'], string> = { move: 'Движение игрока', dribble: 'Ведение', pass: 'Передача', shot: 'Бросок', screen: 'Заслон' };

function ActionProps({ action: a }: { action: Action }) {
  const play = useEditor((s) => s.play)!;
  const update = useEditor((s) => s.update);
  const stepIndex = useEditor((s) => s.stepIndex);
  const select = useEditor((s) => s.select);
  const step = play.steps[stepIndex];
  const set = (fn: (x: Action) => void, coalesce?: string) =>
    update((d) => {
      const x = findAction(d, stepIndex, a.id);
      if (x) fn(x as Action);
    }, { coalesce });

  const addFollowUp = (who: string, kind: 'cut' | 'roll') => {
    if (a.kind !== 'screen') return;
    const starts = computeStepStarts(play);
    const s0 = starts[stepIndex];
    const t0 = Math.min(0.95, a.end - 0.05);
    const from = playerPosAt(step, who, s0.positions[who], t0);
    const spot = resolvedPath(a, actionStartPoints(step, s0)[a.id] ?? s0.positions[a.screener]).slice(-1)[0];
    const rim = rimPos(play.court.standard, 1);
    let pts: Vec[];
    if (kind === 'roll') pts = [from, { x: (from.x + rim.x) / 2 + 0.3, y: from.y * 0.5 }, { x: rim.x - 1.2, y: rim.y + Math.sign(from.y || 1) * 0.4 }];
    else {
      // The cutter runs shoulder to shoulder past the screen and keeps going.
      const dx = spot.x - from.x;
      const dy = spot.y - from.y;
      const l = Math.hypot(dx, dy) || 1;
      const ux = dx / l;
      const uy = dy / l;
      pts = [from, { x: spot.x - uy * 0.75, y: spot.y + ux * 0.75 }, { x: spot.x + ux * 2.4 - uy * 0.9, y: spot.y + uy * 2.4 + ux * 0.9 }];
    }
    const id = uid('a_');
    update((d) => {
      d.steps[stepIndex].actions.push({ id, kind: 'move', player: who, path: pts.map(roundV), curved: true, start: Math.min(0.9, a.end - 0.05), end: 1 });
    });
    select({ type: 'action', id });
  };

  return (
    <Section title={KIND_LABEL[a.kind]}>
      {a.kind === 'screen' && (
        <>
          <ScreenTypePicker value={a.screenType} onChange={(t) => set((x) => void ((x as typeof a).screenType = t))} />
          <PlayerSelect label="Ставит заслон" value={a.screener} onChange={(v) => v && set((x) => void ((x as typeof a).screener = v))} />
          {a.screenType === 'double' && <PlayerSelect label="Второй заслоняющий" value={a.screener2} allowNone exclude={a.screener} onChange={(v) => set((x) => void ((x as typeof a).screener2 = v))} />}
          <PlayerSelect label="Пользуется заслоном" value={a.user} allowNone exclude={a.screener} onChange={(v) => set((x) => void ((x as typeof a).user = v))} />
          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="label mb-0">Угол заслона</span>
              <button className="text-xs font-semibold text-hoop" onClick={() => set((x) => void ((x as typeof a).angle = null))}>
                {a.angle === null ? 'Авто' : 'Сбросить на авто'}
              </button>
            </div>
            <input
              type="range"
              className="w-full"
              min={-180}
              max={180}
              step={5}
              aria-label="Угол заслона"
              value={a.angle === null ? 0 : Math.round((a.angle * 180) / Math.PI)}
              onChange={(e) => set((x) => void ((x as typeof a).angle = (Number(e.target.value) * Math.PI) / 180), `angle-${a.id}`)}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            {a.user && (
              <Button onClick={() => addFollowUp(a.user!, 'cut')}>
                <Plus size={14} /> Выход
              </Button>
            )}
            <Button onClick={() => addFollowUp(a.screener, 'roll')}>
              <Plus size={14} /> Ролл / поп
            </Button>
          </div>
        </>
      )}
      {a.kind === 'pass' && (
        <>
          <PlayerSelect label="Пасует" value={a.from} onChange={(v) => v && set((x) => void ((x as typeof a).from = v))} />
          <PlayerSelect label="Принимает" value={a.to} exclude={a.from} onChange={(v) => v && set((x) => void ((x as typeof a).to = v))} />
          <Toggle label="Навесом / с отскоком" checked={!!a.bend} onChange={(on) => set((x) => void ((x as typeof a).bend = on ? { x: 0.6, y: -0.9 } : null))} />
        </>
      )}
      {(a.kind === 'move' || a.kind === 'dribble' || a.kind === 'shot') && <PlayerSelect label="Игрок" value={a.player} onChange={(v) => v && set((x) => void ((x as typeof a).player = v))} />}
      {'path' in a && (
        <>
          <Toggle label="Плавная кривая" checked={a.curved} onChange={(c) => set((x) => void ((x as typeof a).curved = c))} />
          <div className="grid grid-cols-2 gap-2">
            <Button
              onClick={() =>
                set((x) => {
                  const p = (x as typeof a).path;
                  if (p.length < 2) {
                    p.push({ x: p[0].x + 1.5, y: p[0].y });
                    return;
                  }
                  let bi = 1;
                  let bl = 0;
                  for (let i = 1; i < p.length; i++) {
                    const l = Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y);
                    if (l > bl) {
                      bl = l;
                      bi = i;
                    }
                  }
                  p.splice(bi, 0, roundV({ x: (p[bi].x + p[bi - 1].x) / 2, y: (p[bi].y + p[bi - 1].y) / 2 }));
                })
              }
            >
              <Plus size={14} /> Точка
            </Button>
            <Button onClick={() => set((x) => void ((x as typeof a).path = [(x as typeof a).path[0], (x as typeof a).path[(x as typeof a).path.length - 1]]))}>Выпрямить</Button>
          </div>
          <p className="text-xs text-mute">Тяните оранжевые маркеры, чтобы изменить форму. Двойной клик по маркеру удаляет точку.</p>
        </>
      )}
      <TimingControls a={a} duration={step.duration} onChange={(start, end) => set((x) => ((x.start = start), (x.end = end)), `timing-${a.id}`)} />
      {a.kind !== 'screen' && (
        <StyleControls
          color={a.color ?? (a.kind === 'pass' ? '#FFB273' : a.kind === 'shot' ? '#FF7A1A' : '#F4F2EC')}
          width={a.width ?? 0.085}
          showStyle={false}
          onChange={(p) => set((x) => {
            if (p.color) x.color = p.color;
            if (p.width) x.width = p.width;
          }, `style-${a.id}`)}
        />
      )}
      <DeleteButton />
    </Section>
  );
}

function TimingControls({ a, duration, onChange }: { a: Action; duration: number; onChange: (s: number, e: number) => void }) {
  const f = (v: number) => `${(v * duration).toFixed(1)} с`;
  return (
    <div className="rounded-lg bg-ink p-3 ring-1 ring-edge">
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="font-semibold">Время внутри этапа</span>
        <span className="text-mute">из {duration.toFixed(1)} с</span>
      </div>
      <div className="relative mb-3 h-2 rounded-full bg-edge">
        <div className="absolute h-2 rounded-full bg-hoop" style={{ left: `${a.start * 100}%`, width: `${Math.max(1, (a.end - a.start) * 100)}%` }} />
      </div>
      <div className="space-y-2">
        <Slider label="Начало" value={a.start} min={0} max={0.95} step={0.01} format={f} onChange={(v) => onChange(v, Math.max(v + 0.05, a.end))} />
        <Slider label="Конец" value={a.end} min={0.05} max={1} step={0.01} format={f} onChange={(v) => onChange(Math.min(a.start, v - 0.05), v)} />
      </div>
    </div>
  );
}

function DrawingProps({ drawing: d }: { drawing: Drawing }) {
  const update = useEditor((s) => s.update);
  const stepIndex = useEditor((s) => s.stepIndex);
  const set = (fn: (x: Drawing) => void, coalesce?: string) =>
    update((p) => {
      const x = findDrawing(p, stepIndex, d.id);
      if (x) fn(x as Drawing);
    }, { coalesce });
  const titles: Record<Drawing['kind'], string> = { free: 'Рисунок', arrow: 'Стрелка', line: 'Линия', circle: 'Окружность', rect: 'Прямоугольник', text: 'Текст' };
  return (
    <Section title={titles[d.kind]}>
      {d.kind === 'text' && (
        <>
          <div>
            <label className="label" htmlFor="txt">Текст</label>
            <textarea id="txt" className="field min-h-20" value={d.text} onChange={(e) => set((x) => void ((x as typeof d).text = e.target.value), `text-${d.id}`)} data-testid="text-input" />
          </div>
          <Slider label="Размер" value={d.size} min={0.3} max={1.6} step={0.05} onChange={(v) => set((x) => void ((x as typeof d).size = v), `tsize-${d.id}`)} />
          <Toggle label="Жирный" checked={d.bold} onChange={(b) => set((x) => void ((x as typeof d).bold = b))} />
          <div>
            <span className="label">Цвет</span>
            <Swatches value={d.color} onChange={(c) => set((x) => void (x.color = c))} />
          </div>
        </>
      )}
      {d.kind !== 'text' && (
        <StyleControls
          color={d.color}
          width={d.width}
          style={'style' in d ? d.style : undefined}
          showStyle={'style' in d}
          onChange={(p) =>
            set((x) => {
              if (p.color) x.color = p.color;
              if (p.width) x.width = p.width;
              if (p.style && 'style' in x) x.style = p.style;
            }, `dstyle-${d.id}`)
          }
        />
      )}
      {d.kind === 'arrow' && (
        <>
          <HeadPicker value={d.head} onChange={(h) => set((x) => void ((x as typeof d).head = h))} />
          <Slider label="Размер наконечника" value={d.headSize} min={0.15} max={0.8} step={0.01} onChange={(v) => set((x) => void ((x as typeof d).headSize = v), `hs-${d.id}`)} format={(v) => `${Math.round(v * 100)}`} />
          <Toggle
            label="Изогнутая"
            checked={d.curved}
            onChange={(c) =>
              set((x) => {
                const ar = x as typeof d;
                const a = ar.points[0];
                const b = ar.points[ar.points.length - 1];
                ar.curved = c;
                ar.points = c ? [a, roundV({ x: (a.x + b.x) / 2 - (b.y - a.y) * 0.22, y: (a.y + b.y) / 2 + (b.x - a.x) * 0.22 }), b] : [a, b];
              })
            }
          />
        </>
      )}
      {(d.kind === 'circle' || d.kind === 'rect') && <Toggle label="Заливка" checked={d.fill} onChange={(f) => set((x) => void ((x as typeof d).fill = f))} />}
      <DuplicateDrawing d={d} />
      <DeleteButton />
    </Section>
  );
}

function DuplicateDrawing({ d }: { d: Drawing }) {
  const update = useEditor((s) => s.update);
  const select = useEditor((s) => s.select);
  const stepIndex = useEditor((s) => s.stepIndex);
  return (
    <Button
      className="w-full"
      onClick={() => {
        const id = uid('d_');
        const c = JSON.parse(JSON.stringify(d)) as Drawing;
        c.id = id;
        const off = (p: Vec) => ({ x: p.x + 0.6, y: p.y + 0.6 });
        if ('points' in c) c.points = c.points.map(off);
        if (c.kind === 'circle') c.center = off(c.center);
        if (c.kind === 'rect') {
          c.a = off(c.a);
          c.b = off(c.b);
        }
        if (c.kind === 'text') c.pos = off(c.pos);
        update((p) => void p.steps[stepIndex].drawings.push(c));
        select({ type: 'drawing', id });
      }}
    >
      <Copy size={14} /> Дублировать
    </Button>
  );
}

function StepProps() {
  const play = useEditor((s) => s.play)!;
  const stepIndex = useEditor((s) => s.stepIndex);
  const update = useEditor((s) => s.update);
  const step = play.steps[stepIndex];
  return (
    <Section title={`Этап ${stepIndex + 1} из ${play.steps.length}`}>
      <div>
        <label className="label" htmlFor="st-title">Название</label>
        <input id="st-title" className="field" value={step.title} onChange={(e) => update((d) => void (d.steps[stepIndex].title = e.target.value), { coalesce: `st-title-${step.id}` })} />
      </div>
      <div>
        <label className="label" htmlFor="st-desc">Описание</label>
        <textarea id="st-desc" className="field min-h-16" placeholder="Что происходит на этом этапе" value={step.description} onChange={(e) => update((d) => void (d.steps[stepIndex].description = e.target.value), { coalesce: `st-desc-${step.id}` })} />
      </div>
      <Slider label="Длительность" value={step.duration} min={0.5} max={10} step={0.1} format={(v) => `${v.toFixed(1)} с`} onChange={(v) => update((d) => void (d.steps[stepIndex].duration = v), { coalesce: `st-dur-${step.id}` })} />
      <p className="text-xs text-mute">Выберите траекторию, чтобы точно задать её начало и конец внутри этапа.</p>
    </Section>
  );
}

function TeamsProps() {
  const play = useEditor((s) => s.play)!;
  const update = useEditor((s) => s.update);
  return (
    <Section title="Команды">
      {(['A', 'B'] as TeamId[]).map((t) => (
        <div key={t} className="space-y-2">
          <input
            className="field"
            aria-label={`Название команды ${t}`}
            value={play.teams[t].name}
            maxLength={20}
            onChange={(e) => update((d) => void (d.teams[t].name = e.target.value), { coalesce: `team-${t}` })}
          />
          <Swatches
            value={play.teams[t].color}
            colors={TEAM_COLORS.map((c) => c.color)}
            onChange={(c) =>
              update((d) => {
                d.teams[t].color = c;
                d.teams[t].textColor = TEAM_COLORS.find((x) => x.color === c)?.text ?? readableText(c);
              })
            }
          />
        </div>
      ))}
    </Section>
  );
}
