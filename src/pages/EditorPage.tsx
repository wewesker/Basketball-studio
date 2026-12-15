import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  Download,
  Hand,
  Layers,
  Loader2,
  Maximize2,
  NotebookPen,
  PenTool,
  Redo2,
  Settings2,
  SlidersHorizontal,
  Undo2,
  UserPlus,
  ListOrdered,
} from 'lucide-react';
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Button, IconButton, Modal, Segmented, Sheet, cx, useIsMobile } from '../components/ui';
import CourtCanvas from '../editor/CourtCanvas';
import ExportDialog from '../editor/ExportDialog';
import LayersPanel from '../editor/LayersPanel';
import NotesPanel from '../editor/NotesPanel';
import PropertiesPanel from '../editor/PropertiesPanel';
import Timeline, { PlaybackToggles, Scrubber, SpeedPicker, StepStrip, TimeReadout, TransportButtons, usePlaybackLoop } from '../editor/Timeline';
import { TOOL_HINTS, Toolbar } from '../editor/Toolbar';
import { useAutosave, useShortcuts } from '../editor/hooks';
import { findDrawing } from '../editor/ops';
import { navigate } from '../lib/router';
import { StorageService } from '../services/StorageService';
import { useEditor, type Tool } from '../store/editor';
import { useView } from '../store/view';

const CourtView3D = lazy(() => import('../editor/CourtView3D'));

/** 2D board or 3D arena, both editing the same play. */
function CourtArea() {
  const mode = useView((s) => s.mode);
  if (mode === '2d') return <CourtCanvas />;
  return (
    <Suspense fallback={<div className="absolute inset-0 flex items-center justify-center text-mute"><Loader2 className="animate-spin" /></div>}>
      <CourtView3D />
    </Suspense>
  );
}

function ViewToggle({ compact }: { compact?: boolean }) {
  const mode = useView((s) => s.mode);
  const set = useView((s) => s.set);
  return (
    <div className="flex shrink-0 rounded-lg bg-ink p-0.5 ring-1 ring-edge" role="radiogroup" aria-label="Вид">
      {(['2d', '3d'] as const).map((m) => (
        <button
          key={m}
          role="radio"
          aria-checked={mode === m}
          onClick={() => set({ mode: m })}
          data-testid={`view-${m}`}
          className={cx('rounded-md font-cond font-bold transition-colors', compact ? 'h-8 px-2 text-sm' : 'h-8 px-3 text-[15px]', mode === m ? 'bg-hoop text-ink' : 'text-mute hover:text-chalk')}
        >
          {m.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
import { allCategories, useLibrary } from '../store/library';

export default function EditorPage({ id }: { id: string }) {
  const play = useEditor((s) => s.play);
  const load = useEditor((s) => s.load);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let alive = true;
    if (useEditor.getState().play?.id === id) return;
    StorageService.getPlay(id)
      .then((p) => {
        if (!alive) return;
        if (!p) return setMissing(true);
        load(p);
        void StorageService.setMeta('lastOpen', id).catch(() => undefined);
      })
      .catch((e) => {
        console.error(e);
        if (alive) setMissing(true);
      });
    return () => {
      alive = false;
    };
  }, [id, load]);

  if (missing)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-lg font-semibold">Этой комбинации нет в плейбуке на этом устройстве.</p>
        <Button variant="primary" onClick={() => navigate({ name: 'playbook' })}>
          Открыть плейбук
        </Button>
      </div>
    );
  if (!play || play.id !== id)
    return (
      <div className="flex h-full items-center justify-center text-mute">
        <Loader2 className="animate-spin" />
      </div>
    );
  return <Editor />;
}

function Editor() {
  useAutosave();
  useShortcuts();
  usePlaybackLoop();
  const mobile = useIsMobile();
  const [exportOpen, setExportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [textEdit, setTextEdit] = useState<string | null>(null);

  useEffect(() => {
    const h = (e: Event) => setTextEdit((e as CustomEvent<string>).detail);
    window.addEventListener('bts:edit-text', h);
    return () => window.removeEventListener('bts:edit-text', h);
  }, []);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-ink">
      <TopBar onExport={() => setExportOpen(true)} onSettings={() => setSettingsOpen(true)} mobile={mobile} />
      {mobile ? <MobileBody /> : <DesktopBody />}
      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} />
      <CourtSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <TextEditDialog id={textEdit} onClose={() => setTextEdit(null)} />
    </div>
  );
}

function SaveIndicator({ compact }: { compact?: boolean }) {
  const status = useEditor((s) => s.saveStatus);
  const err = useEditor((s) => s.saveError);
  return (
    <span className={cx('flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold', status === 'error' ? 'text-danger' : 'text-mute')} title={err ?? undefined} data-testid="save-status" aria-live="polite">
      {status === 'saving' && (
        <>
          <Loader2 size={13} className="animate-spin" /> <span className={compact ? 'sr-only' : undefined}>Сохранение...</span>
        </>
      )}
      {(status === 'saved' || status === 'idle') && (
        <>
          <Check size={13} className="text-ok" /> <span className={compact ? 'sr-only' : undefined}>Сохранено</span>
        </>
      )}
      {status === 'error' && (
        <>
          <AlertTriangle size={13} /> <span className={compact ? 'sr-only' : undefined}>Ошибка сохранения</span>
        </>
      )}
    </span>
  );
}

function TopBar({ onExport, onSettings, mobile }: { onExport: () => void; onSettings: () => void; mobile: boolean }) {
  const play = useEditor((s) => s.play)!;
  const update = useEditor((s) => s.update);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const custom = useLibrary((s) => s.customCategories);
  return (
    <header className="flex h-14 shrink-0 items-center gap-1 border-b border-edge bg-panel px-2 sm:gap-2 sm:px-3">
      <IconButton label="Мой плейбук" onClick={() => navigate({ name: 'playbook' })} data-testid="back">
        <ArrowLeft size={19} />
      </IconButton>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <input
          className="min-w-0 max-w-[340px] flex-1 truncate rounded-md bg-transparent px-1.5 py-1 font-cond text-xl font-bold outline-none ring-hoop hover:bg-raised focus:bg-ink focus:ring-1"
          value={play.name}
          aria-label="Название комбинации"
          onChange={(e) => update((d) => void (d.name = e.target.value), { coalesce: 'name' })}
          data-testid="play-name"
        />
        {!mobile && (
          <div className="relative">
            <select
              className="h-8 appearance-none rounded-lg bg-raised pl-2.5 pr-7 text-xs font-semibold text-chalk/80 outline-none ring-1 ring-edge"
              value={play.category}
              onChange={(e) => update((d) => void (d.category = e.target.value))}
              aria-label="Категория"
            >
              {allCategories(custom).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <ChevronDown size={13} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-mute" />
          </div>
        )}
        <SaveIndicator compact={mobile} />
      </div>
      <ViewToggle compact={mobile} />
      <IconButton label="Отменить (Ctrl+Z)" onClick={undo} disabled={!canUndo} data-testid="undo">
        <Undo2 size={18} />
      </IconButton>
      <IconButton label="Повторить (Ctrl+Shift+Z)" onClick={redo} disabled={!canRedo} data-testid="redo">
        <Redo2 size={18} />
      </IconButton>
      <IconButton label="Настройки площадки" onClick={onSettings} data-testid="court-settings">
        <Settings2 size={18} />
      </IconButton>
      {mobile ? (
        <IconButton label="Экспорт" onClick={onExport} className="bg-hoop text-ink hover:bg-hoop" data-testid="export">
          <Download size={18} />
        </IconButton>
      ) : (
        <Button variant="primary" onClick={onExport} data-testid="export">
          <Download size={16} /> Экспорт
        </Button>
      )}
    </header>
  );
}

function CourtFloatingControls() {
  const camera = useEditor((s) => s.camera);
  const setCamera = useEditor((s) => s.setCamera);
  const tool = useEditor((s) => s.tool);
  const mode = useView((s) => s.mode);
  const hint = mode === '3d' ? undefined : TOOL_HINTS[tool];
  return (
    <>
      {mode === '2d' && (camera.zoom !== 1 || camera.x !== 0 || camera.y !== 0) ? (
        <button
          onClick={() => setCamera({ zoom: 1, x: 0, y: 0 })}
          className="absolute right-3 top-3 flex items-center gap-1.5 rounded-lg bg-panel/90 px-2.5 py-1.5 text-xs font-semibold ring-1 ring-edge backdrop-blur"
        >
          <Maximize2 size={13} /> Вся площадка
        </button>
      ) : null}
      {hint && <div className="pointer-events-none absolute left-1/2 top-3 hidden -translate-x-1/2 rounded-full bg-panel/85 px-3 py-1 text-xs text-chalk/75 ring-1 ring-edge backdrop-blur sm:block">{hint}</div>}
      <Toast />
    </>
  );
}

function PreviewBadge() {
  const playhead = useEditor((s) => s.playhead);
  const playing = useEditor((s) => s.playing);
  if (playhead === null || playing) return null;
  return <div className="pointer-events-none absolute left-3 top-3 rounded-md bg-hoop px-2 py-0.5 font-cond text-xs font-bold text-ink">ПРОСМОТР — нажмите на площадку, чтобы редактировать</div>;
}

function DesktopBody() {
  const [tab, setTab] = useState<'props' | 'layers' | 'notes'>('props');
  return (
    <>
      <div className="flex min-h-0 flex-1">
        <aside className="w-[60px] shrink-0 overflow-y-auto border-r border-edge bg-panel scroll-thin" aria-label="Инструменты рисования">
          <Toolbar vertical />
        </aside>
        <main className="relative min-w-0 flex-1">
          <CourtArea />
          <PreviewBadge />
          <CourtFloatingControls />
        </main>
        <aside className="flex w-[300px] shrink-0 flex-col border-l border-edge bg-panel" aria-label="Свойства">
          <div className="p-2">
            <Segmented
              size="sm"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'props', label: 'Свойства' },
                { value: 'layers', label: 'Слои' },
                { value: 'notes', label: 'Заметки' },
              ]}
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto scroll-thin">
            {tab === 'props' && <PropertiesPanel />}
            {tab === 'layers' && <LayersPanel />}
            {tab === 'notes' && <NotesPanel />}
          </div>
        </aside>
      </div>
      <Timeline />
    </>
  );
}

type SheetId = 'add' | 'props' | 'steps' | 'layers' | 'notes' | null;

function MobileBody() {
  const [sheet, setSheet] = useState<SheetId>(null);
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);
  const selection = useEditor((s) => s.selection);
  const lastTool = useRef<Tool>('select');
  useEffect(() => {
    if (tool !== 'pan') lastTool.current = tool;
  }, [tool]);
  const panMode = tool === 'pan';

  return (
    <>
      <main className="relative min-h-0 flex-1">
        <CourtArea />
        <PreviewBadge />
        <CourtFloatingControls />
        <div className="absolute bottom-3 left-3 flex overflow-hidden rounded-xl bg-panel/90 ring-1 ring-edge backdrop-blur" role="radiogroup" aria-label="Режим касания">
          <button role="radio" aria-checked={!panMode} onClick={() => setTool(lastTool.current)} className={cx('flex h-10 items-center gap-1.5 px-3 text-xs font-semibold', !panMode ? 'bg-hoop text-ink' : 'text-chalk/80')}>
            <PenTool size={15} /> Рисовать
          </button>
          <button role="radio" aria-checked={panMode} onClick={() => setTool('pan')} className={cx('flex h-10 items-center gap-1.5 px-3 text-xs font-semibold', panMode ? 'bg-hoop text-ink' : 'text-chalk/80')} data-testid="pan-mode">
            <Hand size={15} /> Двигать
          </button>
        </div>
        <AnimatePresence>
          {selection && (
            <motion.button
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              onClick={() => setSheet('props')}
              className="absolute bottom-3 right-3 flex items-center gap-2 rounded-full bg-hoop px-4 py-2.5 text-sm font-bold text-ink shadow-lg"
            >
              <SlidersHorizontal size={16} /> Изменить
            </motion.button>
          )}
        </AnimatePresence>
      </main>
      <div className="shrink-0 border-t border-edge bg-panel pb-[env(safe-area-inset-bottom)]">
        <div className="no-scrollbar overflow-x-auto py-1.5" aria-label="Инструменты рисования">
          <Toolbar />
        </div>
        <div className="flex items-center gap-2 border-t border-edge px-2 py-1.5">
          <TransportButtons />
          <div className="min-w-0 flex-1">
            <Scrubber compact />
          </div>
          <SpeedPicker />
        </div>
        <nav className="grid grid-cols-5 border-t border-edge">
          {(
            [
              ['add', 'Добавить', <UserPlus size={18} key="a" />],
              ['props', 'Свойства', <SlidersHorizontal size={18} key="p" />],
              ['steps', 'Этапы', <ListOrdered size={18} key="s" />],
              ['layers', 'Слои', <Layers size={18} key="l" />],
              ['notes', 'Заметки', <NotebookPen size={18} key="n" />],
            ] as const
          ).map(([id, label, icon]) => (
            <button key={id} onClick={() => setSheet(id)} className="flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold text-chalk/80 active:bg-raised" data-testid={`m-${id}`}>
              {icon}
              {label}
            </button>
          ))}
        </nav>
      </div>
      <Sheet open={sheet === 'add' || sheet === 'props'} onClose={() => setSheet(null)} title={sheet === 'add' ? 'Добавить на площадку' : 'Свойства'}>
        <div className="-mx-4">
          <PropertiesPanel mode={sheet === 'add' ? 'add' : 'edit'} />
        </div>
      </Sheet>
      <Sheet open={sheet === 'steps'} onClose={() => setSheet(null)} title="Этапы">
        <div className="space-y-3 pb-2">
          <StepStrip />
          <div className="flex items-center gap-2">
            <TimeReadout />
            <PlaybackToggles />
          </div>
        </div>
      </Sheet>
      <Sheet open={sheet === 'layers'} onClose={() => setSheet(null)} title="Слои">
        <div className="-mx-3">
          <LayersPanel />
        </div>
      </Sheet>
      <Sheet open={sheet === 'notes'} onClose={() => setSheet(null)} title="Заметки">
        <div className="-mx-3">
          <NotesPanel />
        </div>
      </Sheet>
    </>
  );
}

function Toast() {
  const toast = useEditor((s) => s.toast);
  const [visible, setVisible] = useState<typeof toast>(null);
  useEffect(() => {
    if (!toast) return;
    setVisible(toast);
    const t = setTimeout(() => setVisible(null), 2800);
    return () => clearTimeout(t);
  }, [toast]);
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key={visible.id}
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          role="status"
          className={cx(
            'pointer-events-none absolute left-1/2 top-14 z-10 max-w-[90%] -translate-x-1/2 rounded-lg px-3.5 py-2 text-center text-sm font-medium shadow-lg ring-1',
            visible.tone === 'warn' ? 'bg-[#3a2f12] text-[#F5D27A] ring-[#6b5520]' : visible.tone === 'error' ? 'bg-[#3a1416] text-[#ff9b9e] ring-[#6b2529]' : 'bg-panel text-chalk ring-edge',
          )}
        >
          {visible.text}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function CourtSettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const play = useEditor((s) => s.play)!;
  const update = useEditor((s) => s.update);
  const setCamera = useEditor((s) => s.setCamera);
  const c = play.court;
  const set = (fn: (d: typeof c) => void) => {
    update((d) => fn(d.court));
    setCamera({ zoom: 1, x: 0, y: 0 });
  };
  return (
    <Modal open={open} onClose={onClose} title="Площадка">
      <div className="space-y-4">
        <div>
          <span className="label">Вид</span>
          <div className="grid grid-cols-2 gap-2" role="radiogroup">
            {(
              [
                ['full', 'Вся площадка'],
                ['half', 'Половина'],
                ['front', 'Передняя зона'],
                ['back', 'Задняя зона'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} role="radio" aria-checked={c.type === v} onClick={() => set((d) => void (d.type = v))} className={cx('rounded-lg px-3 py-2.5 text-left text-sm font-semibold ring-1', c.type === v ? 'bg-hoop-soft ring-hoop' : 'ring-edge hover:bg-raised')} data-testid={`court-${v}`}>
                {l}
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="label">Ориентация</span>
          <Segmented value={c.orientation} onChange={(v) => set((d) => void (d.orientation = v))} options={[{ value: 'horizontal', label: 'Горизонтально' }, { value: 'vertical', label: 'Вертикально' }]} />
        </div>
        <div>
          <span className="label">Направление атаки</span>
          <Segmented
            value={c.attack}
            onChange={(v) => set((d) => void (d.attack = v))}
            options={
              c.orientation === 'horizontal'
                ? [
                    { value: 1, label: 'Вправо →' },
                    { value: -1, label: '← Влево' },
                  ]
                : [
                    { value: 1, label: 'Вверх ↑' },
                    { value: -1, label: 'Вниз ↓' },
                  ]
            }
          />
        </div>
        <div>
          <span className="label">Разметка</span>
          <Segmented value={c.standard} onChange={(v) => set((d) => void (d.standard = v))} options={[{ value: 'fiba', label: 'FIBA (28 × 15 м)' }, { value: 'nba', label: 'NBA (94 × 50 футов)' }]} />
        </div>
      </div>
    </Modal>
  );
}

function TextEditDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const play = useEditor((s) => s.play)!;
  const stepIndex = useEditor((s) => s.stepIndex);
  const update = useEditor((s) => s.update);
  const d = id ? findDrawing(play, stepIndex, id) : undefined;
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (id) setTimeout(() => ref.current?.select(), 60);
  }, [id]);
  return (
    <Modal open={!!id && d?.kind === 'text'} onClose={onClose} title="Текст">
      {d?.kind === 'text' && (
        <div className="space-y-3">
          <textarea
            ref={ref}
            className="field min-h-24"
            value={d.text}
            onChange={(e) =>
              update((p) => {
                const x = findDrawing(p, stepIndex, d.id);
                if (x && x.kind === 'text') x.text = e.target.value;
              }, { coalesce: `text-${d.id}` })
            }
            data-testid="text-dialog-input"
          />
          <div className="flex justify-end">
            <Button variant="primary" onClick={onClose}>
              Готово
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
