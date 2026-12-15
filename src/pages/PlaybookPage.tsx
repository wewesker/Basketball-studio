import {
  ArrowDownWideNarrow,
  Copy,
  Download,
  Folder as FolderIcon,
  FolderInput,
  FolderPlus,
  LayoutTemplate,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { memo, useMemo, useRef, useState } from 'react';
import { Button, IconButton, Modal, cx, useIsMobile } from '../components/ui';
import { viewBounds } from '../court/geometry';
import { navigate } from '../lib/router';
import type { Play } from '../model/types';
import { SvgPrims } from '../render/SvgScene';
import { buildScene } from '../scene/build';
import { computeStepStarts } from '../scene/engine';
import { StorageService } from '../services/StorageService';
import { downloadBlob } from '../services/ExportService';
import { allCategories, useLibrary } from '../store/library';
import { TEMPLATES } from '../templates';
import { plural } from '../utils/plural';
import { InstallButton, OfflineBadge } from '../components/pwa';

type Filter = { kind: 'all' } | { kind: 'favorites' } | { kind: 'folder'; id: string } | { kind: 'category'; name: string };
type Sort = 'updated' | 'created' | 'name';

export const PlayThumb = memo(function PlayThumb({ play }: { play: Play }) {
  const { prims, matrix, vb } = useMemo(() => {
    const starts = computeStepStarts(play);
    const s = buildScene(play, { stepIndex: 0, starts, t: null, showPaths: true });
    return { prims: s.prims, matrix: s.matrix, vb: viewBounds(play.court) };
  }, [play]);
  return (
    <svg viewBox={`${vb.x0} ${vb.y0} ${vb.x1 - vb.x0} ${vb.y1 - vb.y0}`} className="h-full w-full" preserveAspectRatio="xMidYMid meet" aria-hidden>
      <rect x={vb.x0} y={vb.y0} width={vb.x1 - vb.x0} height={vb.y1 - vb.y0} fill="#221911" />
      <SvgPrims prims={prims} m={matrix} />
    </svg>
  );
});

export default function PlaybookPage() {
  const lib = useLibrary();
  const mobile = useIsMobile(820);
  const [filter, setFilter] = useState<Filter>({ kind: 'all' });
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('updated');
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [editing, setEditing] = useState<Play | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Play | null>(null);
  const [folderDialog, setFolderDialog] = useState<{ id?: string; name: string } | null>(null);
  const [categoryDialog, setCategoryDialog] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const categories = allCategories(lib.customCategories);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = lib.plays.filter((p) => {
      if (filter.kind === 'favorites' && !p.favorite) return false;
      if (filter.kind === 'folder' && p.folderId !== filter.id) return false;
      if (filter.kind === 'category' && p.category !== filter.name) return false;
      if (!q) return true;
      return [p.name, p.description, p.category, ...p.steps.map((s) => s.title), ...p.notes.map((n) => n.text)].some((t) => t.toLowerCase().includes(q));
    });
    list = [...list].sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'created' ? b.createdAt - a.createdAt : b.updatedAt - a.updatedAt));
    return list;
  }, [lib.plays, filter, query, sort]);

  const createPlay = async (templateId?: string) => {
    try {
      const play = await lib.create({
        templateId,
        folderId: filter.kind === 'folder' ? filter.id : null,
        category: filter.kind === 'category' ? filter.name : undefined,
      });
      navigate({ name: 'editor', id: play.id });
    } catch (e) {
      setNotice({ text: `Не удалось создать комбинацию: ${e instanceof Error ? e.message : e}`, tone: 'error' });
    }
  };

  const exportBackup = async () => {
    try {
      const data = await StorageService.exportBackup();
      const date = new Date().toISOString().slice(0, 10);
      await downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `playbook-backup-${date}.json`);
      setNotice({ text: `Резервная копия сохранена: ${data.plays.length} ${plural(data.plays.length, ['комбинация', 'комбинации', 'комбинаций'])}.`, tone: 'ok' });
    } catch (e) {
      setNotice({ text: `Не удалось создать копию: ${e instanceof Error ? e.message : e}`, tone: 'error' });
    }
  };

  const importBackup = async (file: File) => {
    try {
      const json = JSON.parse(await file.text());
      const r = await StorageService.importBackup(json);
      await lib.refresh();
      setNotice({ text: `Импортировано: ${r.imported} ${plural(r.imported, ['комбинация', 'комбинации', 'комбинаций'])}${r.skipped ? `, пропущено ${r.skipped} (уже актуальны)` : ''}.`, tone: 'ok' });
    } catch (e) {
      setNotice({ text: `Не удалось импортировать: ${e instanceof Error ? e.message : 'файл не является корректным JSON'}`, tone: 'error' });
    }
  };

  const filterTitle =
    filter.kind === 'all' ? 'Все комбинации' : filter.kind === 'favorites' ? 'Избранное' : filter.kind === 'folder' ? lib.folders.find((f) => f.id === filter.id)?.name ?? 'Папка' : filter.name;

  const nav = (
    <nav className={cx(mobile ? 'no-scrollbar flex gap-1.5 overflow-x-auto px-4 pb-3' : 'space-y-5 p-4')} aria-label="Фильтры плейбука">
      <div className={cx(mobile ? 'flex gap-1.5' : 'space-y-0.5')}>
        <NavItem active={filter.kind === 'all'} onClick={() => setFilter({ kind: 'all' })} count={lib.plays.length} mobile={mobile}>
          Все комбинации
        </NavItem>
        <NavItem active={filter.kind === 'favorites'} onClick={() => setFilter({ kind: 'favorites' })} count={lib.plays.filter((p) => p.favorite).length} mobile={mobile} icon={<Star size={14} />}>
          Избранное
        </NavItem>
      </div>
      <div className={cx(mobile ? 'flex gap-1.5' : 'space-y-0.5')}>
        {!mobile && (
          <div className="mb-1 flex items-center justify-between px-2">
            <h3 className="text-xs font-semibold text-mute">Папки</h3>
            <IconButton label="Новая папка" className="h-7 w-7" onClick={() => setFolderDialog({ name: '' })} data-testid="new-folder">
              <FolderPlus size={15} />
            </IconButton>
          </div>
        )}
        {lib.folders.map((f) => (
          <NavItem
            key={f.id}
            active={filter.kind === 'folder' && filter.id === f.id}
            onClick={() => setFilter({ kind: 'folder', id: f.id })}
            count={lib.plays.filter((p) => p.folderId === f.id).length}
            mobile={mobile}
            icon={<FolderIcon size={14} />}
            onEdit={() => setFolderDialog({ id: f.id, name: f.name })}
          >
            {f.name}
          </NavItem>
        ))}
        {mobile && (
          <button onClick={() => setFolderDialog({ name: '' })} className="flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-sm font-semibold text-mute ring-1 ring-edge">
            <FolderPlus size={14} /> Папка
          </button>
        )}
      </div>
      <div className={cx(mobile ? 'flex gap-1.5' : 'space-y-0.5')}>
        {!mobile && (
          <div className="mb-1 flex items-center justify-between px-2">
            <h3 className="text-xs font-semibold text-mute">Категории</h3>
            <IconButton label="Управление категориями" className="h-7 w-7" onClick={() => setCategoryDialog(true)}>
              <Tag size={14} />
            </IconButton>
          </div>
        )}
        {categories.map((c) => {
          const n = lib.plays.filter((p) => p.category === c).length;
          if (mobile && n === 0) return null;
          return (
            <NavItem key={c} active={filter.kind === 'category' && filter.name === c} onClick={() => setFilter({ kind: 'category', name: c })} count={n} mobile={mobile} dim={n === 0}>
              {c}
            </NavItem>
          );
        })}
      </div>
    </nav>
  );

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-edge px-4 sm:px-6">
        <Logo />
        <h1 className="font-cond text-2xl font-bold">Мой плейбук</h1>
        <div className="ml-auto flex items-center gap-1">
          <OfflineBadge />
          <InstallButton />
          <IconButton label="Сохранить резервную копию (JSON)" onClick={exportBackup} data-testid="backup-export">
            <Download size={18} />
          </IconButton>
          <IconButton label="Импорт копии или файла комбинации" onClick={() => fileRef.current?.click()}>
            <Upload size={18} />
          </IconButton>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importBackup(f);
              e.target.value = '';
            }}
          />
        </div>
      </header>
      {lib.error && (
        <div className="border-b border-danger/40 bg-danger/10 px-6 py-2.5 text-sm text-[#ff9b9e]" role="alert">
          Хранилище недоступно: {lib.error} Сейчас комбинации нельзя сохранить на этом устройстве.
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        {!mobile && <aside className="w-60 shrink-0 overflow-y-auto border-r border-edge scroll-thin">{nav}</aside>}
        <main className="min-w-0 flex-1 overflow-y-auto scroll-thin">
          <div className="space-y-4 px-4 py-4 sm:px-6 sm:py-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="mr-auto font-cond text-xl font-bold">{filterTitle}</h2>
              <Button onClick={() => setTemplatesOpen(true)} data-testid="templates">
                <LayoutTemplate size={16} /> Шаблоны
              </Button>
              <Button variant="primary" onClick={() => createPlay()} data-testid="new-play">
                <Plus size={16} /> Новая комбинация
              </Button>
            </div>
            <div className="flex gap-2">
              <label className="relative flex-1">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
                <input className="field pl-9" placeholder="Поиск по комбинациям, этапам и заметкам" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Поиск" data-testid="search" />
              </label>
              <label className="relative">
                <ArrowDownWideNarrow size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-mute" />
                <select className="field h-full appearance-none pl-8 pr-3" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Сортировка">
                  <option value="updated">По изменению</option>
                  <option value="created">По дате создания</option>
                  <option value="name">По названию</option>
                </select>
              </label>
            </div>
          </div>
          {mobile && nav}
          {notice && (
            <div className={cx('mx-4 mb-3 flex items-start justify-between gap-3 rounded-lg px-3 py-2 text-sm sm:mx-6', notice.tone === 'ok' ? 'bg-ok/12 text-[#7fe0ac]' : 'bg-danger/12 text-[#ff9b9e]')} role="status">
              {notice.text}
              <button onClick={() => setNotice(null)} aria-label="Скрыть">
                <X size={15} />
              </button>
            </div>
          )}
          {!lib.loaded ? null : visible.length === 0 ? (
            <EmptyState hasPlays={lib.plays.length > 0} onNew={() => createPlay()} onTemplates={() => setTemplatesOpen(true)} />
          ) : (
            <ul className="grid grid-cols-1 gap-4 px-4 pb-10 sm:grid-cols-2 sm:px-6 xl:grid-cols-3 2xl:grid-cols-4" data-testid="play-list">
              {visible.map((p) => (
                <PlayCard key={p.id} play={p} onEdit={() => setEditing(p)} onDelete={() => setConfirmDelete(p)} />
              ))}
            </ul>
          )}
        </main>
      </div>

      <Modal open={templatesOpen} onClose={() => setTemplatesOpen(false)} title="Начать с шаблона" wide>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {TEMPLATES.map((t) => (
            <TemplateCard key={t.id} id={t.id} name={t.name} summary={t.summary} category={t.category} onPick={() => createPlay(t.id)} />
          ))}
        </ul>
      </Modal>

      <PlayDetailsDialog play={editing} onClose={() => setEditing(null)} />

      <Modal open={!!confirmDelete} onClose={() => setConfirmDelete(null)} title="Удалить комбинацию?">
        <p className="text-sm text-chalk/80">«{confirmDelete?.name}» и все её этапы будут удалены с этого устройства. Если она может понадобиться, сначала сохраните резервную копию.</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button onClick={() => setConfirmDelete(null)}>Оставить</Button>
          <Button
            variant="danger"
            data-testid="confirm-delete"
            onClick={async () => {
              if (confirmDelete) await lib.remove(confirmDelete.id);
              setConfirmDelete(null);
            }}
          >
            <Trash2 size={15} /> Удалить
          </Button>
        </div>
      </Modal>

      <Modal open={!!folderDialog} onClose={() => setFolderDialog(null)} title={folderDialog?.id ? 'Папка' : 'Новая папка'}>
        {folderDialog && (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (folderDialog.id) await lib.renameFolder(folderDialog.id, folderDialog.name);
              else {
                const f = await lib.createFolder(folderDialog.name);
                setFilter({ kind: 'folder', id: f.id });
              }
              setFolderDialog(null);
            }}
          >
            <input autoFocus className="field" placeholder="например, U18 нападение" value={folderDialog.name} onChange={(e) => setFolderDialog({ ...folderDialog, name: e.target.value })} data-testid="folder-name" />
            <div className="flex justify-between gap-2">
              {folderDialog.id ? (
                <Button
                  type="button"
                  variant="danger"
                  onClick={async () => {
                    await lib.removeFolder(folderDialog.id!);
                    setFilter({ kind: 'all' });
                    setFolderDialog(null);
                  }}
                >
                  <Trash2 size={15} /> Удалить папку
                </Button>
              ) : (
                <span />
              )}
              <Button type="submit" variant="primary">
                {folderDialog.id ? 'Сохранить' : 'Создать папку'}
              </Button>
            </div>
            {folderDialog.id && <p className="text-xs text-mute">При удалении папки комбинации не удаляются — они вернутся во «Все комбинации».</p>}
          </form>
        )}
      </Modal>

      <CategoryDialog open={categoryDialog} onClose={() => setCategoryDialog(false)} />
    </div>
  );
}

function Logo() {
  return (
    <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden>
      <circle cx="16" cy="16" r="14" fill="#FF7A1A" />
      <path d="M2 16h28M16 2v28M6 6c6 5 6 15 0 20M26 6c-6 5-6 15 0 20" stroke="#141518" strokeWidth="2" fill="none" />
    </svg>
  );
}

function NavItem({
  active,
  onClick,
  children,
  count,
  mobile,
  icon,
  dim,
  onEdit,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  count: number;
  mobile: boolean;
  icon?: React.ReactNode;
  dim?: boolean;
  onEdit?: () => void;
}) {
  if (mobile)
    return (
      <button onClick={onClick} onDoubleClick={onEdit} className={cx('flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-semibold ring-1', active ? 'bg-hoop text-ink ring-hoop' : 'ring-edge text-chalk/85')}>
        {icon}
        {children}
      </button>
    );
  return (
    <div className="group relative">
      <button onClick={onClick} className={cx('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm', active ? 'bg-raised font-semibold text-chalk' : dim ? 'text-dim hover:bg-raised/60' : 'text-chalk/85 hover:bg-raised/60')}>
        {icon && <span className={active ? 'text-hoop' : 'text-mute'}>{icon}</span>}
        <span className="flex-1 truncate">{children}</span>
        <span className="font-cond text-sm tabular-nums text-mute">{count}</span>
      </button>
      {onEdit && (
        <button onClick={onEdit} aria-label="Изменить папку" className="absolute right-8 top-1/2 hidden -translate-y-1/2 rounded p-1 text-mute hover:text-chalk group-hover:block">
          <Pencil size={13} />
        </button>
      )}
    </div>
  );
}

function EmptyState({ hasPlays, onNew, onTemplates }: { hasPlays: boolean; onNew: () => void; onTemplates: () => void }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-6 py-16 text-center">
      <svg width="120" height="80" viewBox="0 0 120 80" aria-hidden className="mb-5 opacity-80">
        <rect x="1" y="1" width="118" height="78" rx="4" fill="#2a1f17" stroke="#3d424a" />
        <path d="M60 1v78M1 26h22v28H1M119 26H97v28h22" stroke="#f4f2ec" strokeOpacity=".5" fill="none" />
        <circle cx="60" cy="40" r="9" stroke="#f4f2ec" strokeOpacity=".5" fill="none" />
        <circle cx="38" cy="40" r="5" fill="#FF7A1A" />
        <path d="M44 40c10-10 22-10 34-2" stroke="#f4f2ec" strokeWidth="1.6" fill="none" strokeDasharray="3 2.4" />
        <path d="m75 34 4 4-5 2" stroke="#f4f2ec" strokeWidth="1.6" fill="none" />
      </svg>
      <h3 className="font-cond text-2xl font-bold">{hasPlays ? 'Ничего не найдено' : 'Нарисуйте первую комбинацию'}</h3>
      <p className="mt-2 text-sm text-mute">{hasPlays ? 'Попробуйте другой запрос или фильтр.' : 'Начните с пустой площадки или откройте шаблон, например «Хорнс» или «Пик-н-ролл», и измените его под себя.'}</p>
      {!hasPlays && (
        <div className="mt-6 flex gap-2">
          <Button onClick={onTemplates}>
            <LayoutTemplate size={16} /> Шаблоны
          </Button>
          <Button variant="primary" onClick={onNew}>
            <Plus size={16} /> Новая комбинация
          </Button>
        </div>
      )}
    </div>
  );
}

function PlayCard({ play, onEdit, onDelete }: { play: Play; onEdit: () => void; onDelete: () => void }) {
  const lib = useLibrary();
  const [menu, setMenu] = useState(false);
  const updated = new Date(play.updatedAt);
  const open = () => navigate({ name: 'editor', id: play.id });
  const folder = lib.folders.find((f) => f.id === play.folderId);
  return (
    <li className="group relative overflow-hidden rounded-xl bg-panel ring-1 ring-edge transition-shadow hover:ring-edge2" data-testid="play-card">
      <button onClick={open} className="block aspect-[16/9] w-full overflow-hidden bg-[#221911]" aria-label={`Открыть ${play.name}`}>
        <PlayThumb play={play} />
      </button>
      <div className="flex items-start gap-2 p-3">
        <button onClick={open} className="min-w-0 flex-1 text-left">
          <h3 className="truncate font-cond text-lg font-bold leading-tight">{play.name || 'Без названия'}</h3>
          <p className="mt-0.5 truncate text-xs text-mute">
            {play.category} · {play.steps.length} {plural(play.steps.length, ['этап', 'этапа', 'этапов'])}
            {folder ? ` · ${folder.name}` : ''}
          </p>
          <p className="mt-0.5 text-xs text-dim">Изменено {updated.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}, {updated.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</p>
        </button>
        <IconButton label={play.favorite ? 'Убрать из избранного' : 'В избранное'} onClick={() => lib.patch(play.id, { favorite: !play.favorite })} className="h-8 w-8">
          <Star size={16} className={play.favorite ? 'fill-hoop text-hoop' : 'text-mute'} />
        </IconButton>
        <div className="relative">
          <IconButton label="Ещё" onClick={() => setMenu(!menu)} className="h-8 w-8" data-testid="card-menu">
            <MoreHorizontal size={17} />
          </IconButton>
          {menu && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
              <div className="absolute bottom-9 right-0 z-20 w-52 overflow-hidden rounded-xl bg-raised py-1 shadow-2xl ring-1 ring-edge2" role="menu">
                <MenuItem icon={<Pencil size={15} />} onClick={() => (setMenu(false), onEdit())}>
                  Название и описание
                </MenuItem>
                <MenuItem
                  icon={<Copy size={15} />}
                  testid="duplicate"
                  onClick={async () => {
                    setMenu(false);
                    await lib.duplicate(play.id);
                  }}
                >
                  Дублировать
                </MenuItem>
                <MenuItem icon={<FolderInput size={15} />} onClick={() => (setMenu(false), onEdit())}>
                  Переместить в папку
                </MenuItem>
                <div className="my-1 border-t border-edge" />
                <MenuItem icon={<Trash2 size={15} />} danger onClick={() => (setMenu(false), onDelete())} testid="delete">
                  Удалить
                </MenuItem>
              </div>
            </>
          )}
        </div>
      </div>
    </li>
  );
}

function MenuItem({ icon, children, onClick, danger, testid }: { icon: React.ReactNode; children: React.ReactNode; onClick: () => void; danger?: boolean; testid?: string }) {
  return (
    <button role="menuitem" onClick={onClick} data-testid={testid} className={cx('flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-edge', danger ? 'text-[#ff8a8d]' : 'text-chalk')}>
      {icon}
      {children}
    </button>
  );
}

function TemplateCard({ id, name, summary, category, onPick }: { id: string; name: string; summary: string; category: string; onPick: () => void }) {
  const play = useMemo(() => TEMPLATES.find((t) => t.id === id)!.build(), [id]);
  return (
    <li>
      <button onClick={onPick} className="w-full overflow-hidden rounded-xl text-left ring-1 ring-edge transition-colors hover:ring-hoop" data-testid={`template-${id}`}>
        <div className="aspect-[16/9] bg-[#221911]">
          <PlayThumb play={play} />
        </div>
        <div className="p-3">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="font-cond text-lg font-bold">{name}</h3>
            <span className="shrink-0 text-xs text-mute">
              {play.steps.length} {plural(play.steps.length, ['этап', 'этапа', 'этапов'])} · {category}
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-mute">{summary}</p>
        </div>
      </button>
    </li>
  );
}

function PlayDetailsDialog({ play, onClose }: { play: Play | null; onClose: () => void }) {
  const lib = useLibrary();
  const [draft, setDraft] = useState<Pick<Play, 'name' | 'description' | 'category' | 'folderId'> | null>(null);
  const cur = draft ?? (play ? { name: play.name, description: play.description, category: play.category, folderId: play.folderId } : null);
  const close = () => {
    setDraft(null);
    onClose();
  };
  return (
    <Modal open={!!play} onClose={close} title="О комбинации">
      {play && cur && (
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            await lib.patch(play.id, cur);
            close();
          }}
        >
          <div>
            <label className="label" htmlFor="pd-name">Название</label>
            <input id="pd-name" className="field" value={cur.name} onChange={(e) => setDraft({ ...cur, name: e.target.value })} data-testid="details-name" />
          </div>
          <div>
            <label className="label" htmlFor="pd-desc">Описание</label>
            <textarea id="pd-desc" className="field min-h-20" value={cur.description} onChange={(e) => setDraft({ ...cur, description: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="pd-cat">Категория</label>
              <select id="pd-cat" className="field" value={cur.category} onChange={(e) => setDraft({ ...cur, category: e.target.value })}>
                {allCategories(lib.customCategories).map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="pd-folder">Папка</label>
              <select id="pd-folder" className="field" value={cur.folderId ?? ''} onChange={(e) => setDraft({ ...cur, folderId: e.target.value || null })} data-testid="details-folder">
                <option value="">Без папки</option>
                {lib.folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" onClick={close}>
              Отмена
            </Button>
            <Button type="submit" variant="primary" data-testid="details-save">
              Сохранить
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function CategoryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const lib = useLibrary();
  const [name, setName] = useState('');
  return (
    <Modal open={open} onClose={onClose} title="Категории">
      <form
        className="mb-4 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          await lib.addCategory(name);
          setName('');
        }}
      >
        <input className="field" placeholder="Новая категория, например «Против зоны»" value={name} onChange={(e) => setName(e.target.value)} data-testid="category-name" />
        <Button type="submit" variant="primary" disabled={!name.trim()}>
          Добавить
        </Button>
      </form>
      {lib.customCategories.length === 0 ? (
        <p className="text-sm text-mute">Здесь появятся ваши категории — рядом со встроенными.</p>
      ) : (
        <ul className="space-y-1">
          {lib.customCategories.map((c) => (
            <li key={c} className="flex items-center justify-between rounded-lg bg-ink px-3 py-1.5 ring-1 ring-edge">
              <span className="text-sm">{c}</span>
              <IconButton label={`Удалить ${c}`} className="h-7 w-7" onClick={() => lib.removeCategory(c)}>
                <X size={14} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
