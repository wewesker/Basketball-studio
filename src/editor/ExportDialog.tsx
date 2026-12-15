import { Download, FileJson, FileText, Film, Image as ImageIcon, Share2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Modal, Segmented, Toggle, cx } from '../components/ui';
import {
  ExportCancelled,
  type Aspect,
  type ExportResult,
  type Quality,
  type VideoFormat,
  canShareFile,
  downloadBlob,
  exportPdf,
  exportPng,
  exportVideo,
  safeFilename,
  shareFile,
  videoDuration,
} from '../services/ExportService';
import { useEditor } from '../store/editor';
import { useView } from '../store/view';
import type { CameraPreset } from '../three/Scene3D';

type Kind = 'video' | 'image' | 'pdf' | 'json';

export default function ExportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const play = useEditor((s) => s.play)!;
  const stepIndex = useEditor((s) => s.stepIndex);
  const [kind, setKind] = useState<Kind>('video');
  const [format, setFormat] = useState<VideoFormat>('mp4');
  const [quality, setQuality] = useState<Quality>('hd');
  const [fps, setFps] = useState(30);
  const [speed, setSpeed] = useState(1);
  const [titles, setTitles] = useState(true);
  const viewPrefs = useView();
  const [view, setView] = useState<'2d' | '3d'>(viewPrefs.mode);
  const [aspect, setAspect] = useState<Aspect>('16:9');
  const [camera, setCamera] = useState<CameraPreset>(viewPrefs.preset === 'free' ? 'tactical' : viewPrefs.preset);
  const [follow, setFollow] = useState(viewPrefs.follow);
  useEffect(() => {
    if (open) {
      setView(useView.getState().mode);
      const p = useView.getState().preset;
      setCamera(p === 'free' ? 'tactical' : p);
    }
  }, [open]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ f: number; label: string }>({ f: 0, label: '' });
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!result) return setUrl(null);
    const u = URL.createObjectURL(result.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [result]);

  useEffect(() => {
    if (!open) {
      abort.current?.abort();
      setResult(null);
      setError(null);
      setBusy(false);
    }
  }, [open]);

  const duration = videoDuration(play, { speed, holdStart: 0.6, holdEnd: 1.2 });

  const run = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    setProgress({ f: 0, label: 'Подготовка' });
    const ctrl = new AbortController();
    abort.current = ctrl;
    const onProgress = (f: number, label: string) => setProgress({ f, label });
    try {
      let r: ExportResult;
      if (kind === 'video') r = await exportVideo(play, { format, quality, fps, speed, holdStart: 0.6, holdEnd: 1.2, showTitles: titles, view, aspect, camera, followBall: follow, signal: ctrl.signal, onProgress });
      else if (kind === 'image') r = await exportPng(play, stepIndex, view === '3d' ? { camera } : undefined);
      else if (kind === 'pdf') r = await exportPdf(play, onProgress, ctrl.signal);
      else {
        const blob = new Blob([JSON.stringify(play, null, 2)], { type: 'application/json' });
        r = { blob, filename: `${safeFilename(play.name)}.json`, mime: 'application/json' };
      }
      setResult(r);
      if (kind !== 'video') await downloadBlob(r.blob, r.filename);
    } catch (e) {
      if (!(e instanceof ExportCancelled)) {
        console.error(e);
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      setBusy(false);
      abort.current = null;
    }
  };

  const kinds: { id: Kind; label: string; icon: React.ReactNode; hint: string }[] = [
    { id: 'video', label: 'Видео', icon: <Film size={18} />, hint: 'MP4, WebM или GIF всей комбинации' },
    { id: 'image', label: 'Картинка', icon: <ImageIcon size={18} />, hint: `PNG этапа ${stepIndex + 1}` },
    { id: 'pdf', label: 'PDF', icon: <FileText size={18} />, hint: 'Все этапы с описаниями и заметками' },
    { id: 'json', label: 'Файл комбинации', icon: <FileJson size={18} />, hint: 'JSON для резервной копии или другому тренеру' },
  ];

  return (
    <Modal open={open} onClose={onClose} title="Экспорт" wide>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {kinds.map((k) => (
          <button
            key={k.id}
            onClick={() => {
              setKind(k.id);
              setResult(null);
              setError(null);
            }}
            disabled={busy}
            className={cx('rounded-xl p-3 text-left ring-1 transition-colors', kind === k.id ? 'bg-hoop-soft ring-hoop' : 'ring-edge hover:bg-raised')}
          >
            <div className={cx('mb-1.5', kind === k.id ? 'text-hoop' : 'text-mute')}>{k.icon}</div>
            <div className="text-sm font-semibold">{k.label}</div>
            <div className="mt-0.5 text-xs leading-snug text-mute">{k.hint}</div>
          </button>
        ))}
      </div>

      {(kind === 'video' || kind === 'image') && (
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <span className="label">Вид</span>
            <Segmented value={view} onChange={setView} options={[{ value: '2d', label: '2D-доска' }, { value: '3d', label: '3D-арена' }]} />
          </div>
          {view === '3d' && (
            <div>
              <span className="label">Камера</span>
              <Segmented
                value={camera}
                onChange={setCamera}
                options={[
                  { value: 'top', label: 'Сверху' },
                  { value: 'tactical', label: 'Тактика' },
                  { value: 'broadcast', label: 'Трансляция' },
                ]}
              />
            </div>
          )}
          {view === '3d' && kind === 'video' && (
            <>
              <div>
                <span className="label">Формат кадра</span>
                <Segmented
                  value={aspect}
                  onChange={setAspect}
                  options={[
                    { value: '16:9', label: '16:9' },
                    { value: '9:16', label: '9:16 Reels' },
                    { value: '1:1', label: '1:1' },
                  ]}
                />
              </div>
              <div className="self-end">
                <Toggle label="Камера следит за мячом" checked={follow} onChange={setFollow} />
              </div>
            </>
          )}
        </div>
      )}

      {kind === 'video' && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <span className="label">Формат</span>
            <Segmented value={format} onChange={setFormat} options={[{ value: 'mp4', label: 'MP4' }, { value: 'webm', label: 'WebM' }, { value: 'gif', label: 'GIF' }]} />
          </div>
          <div>
            <span className="label">Качество</span>
            <Segmented value={quality} onChange={setQuality} options={[{ value: 'sd', label: '480p' }, { value: 'hd', label: '720p' }, { value: 'fhd', label: '1080p' }]} />
          </div>
          <div>
            <span className="label">Кадров в секунду</span>
            <Segmented value={fps} onChange={setFps} options={[{ value: 24, label: '24' }, { value: 30, label: '30' }, { value: 60, label: '60' }]} />
          </div>
          <div>
            <span className="label">Скорость видео — длительность {duration.toFixed(1)} с</span>
            <Segmented value={speed} onChange={setSpeed} options={[{ value: 0.5, label: '0.5×' }, { value: 0.75, label: '0.75×' }, { value: 1, label: '1×' }, { value: 1.5, label: '1.5×' }]} />
          </div>
          <div className="sm:col-span-2">
            <Toggle label="Показывать номер и название этапа в углу" checked={titles} onChange={setTitles} />
          </div>
        </div>
      )}

      {busy && (
        <div className="mt-5" aria-live="polite">
          <div className="mb-1.5 flex justify-between text-xs text-mute">
            <span>{progress.label}</span>
            <span className="font-cond text-sm font-semibold tabular-nums text-chalk">{Math.round(progress.f * 100)}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-edge">
            <div className="h-full rounded-full bg-hoop transition-[width] duration-150" style={{ width: `${progress.f * 100}%` }} data-testid="export-progress" />
          </div>
        </div>
      )}

      {error && <p className="mt-4 rounded-lg bg-danger/15 p-3 text-sm text-[#ff9b9e]">Не удалось экспортировать: {error}</p>}

      {result && url && kind === 'video' && (
        <div className="mt-5 space-y-3" data-testid="export-result">
          {result.mime.startsWith('video') ? (
            <video src={url} controls playsInline className="max-h-[40dvh] w-full rounded-xl bg-black" />
          ) : (
            <img src={url} alt="Экспортированная анимация" className="max-h-[40dvh] w-full rounded-xl object-contain" />
          )}
          {result.warning && <p className="rounded-lg bg-[#F5C542]/12 p-3 text-xs leading-relaxed text-[#F5D27A]">{result.warning}</p>}
          <p className="text-xs text-mute">
            {result.filename} · {(result.blob.size / 1024 / 1024).toFixed(2)} МБ
          </p>
        </div>
      )}
      {result && kind !== 'video' && <p className="mt-4 text-sm text-ok">Файл {result.filename} сохранён.</p>}

      <div className="mt-5 flex flex-wrap justify-end gap-2">
        {busy ? (
          <Button variant="danger" onClick={() => abort.current?.abort()} data-testid="export-cancel">
            Отменить экспорт
          </Button>
        ) : result && kind === 'video' ? (
          <>
            <Button onClick={() => setResult(null)}>Экспортировать ещё раз</Button>
            {canShareFile(result.blob, result.filename) && (
              <Button onClick={() => shareFile(result.blob, result.filename, play.name).catch(() => undefined)}>
                <Share2 size={16} /> Поделиться
              </Button>
            )}
            <Button variant="primary" onClick={() => downloadBlob(result.blob, result.filename).catch((e) => setError(e instanceof Error ? e.message : String(e)))} data-testid="export-download">
              <Download size={16} /> Скачать
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={run} data-testid="export-start">
            <Download size={16} /> {kind === 'video' ? `Экспорт ${format.toUpperCase()}` : kind === 'image' ? 'Экспорт PNG' : kind === 'pdf' ? 'Экспорт PDF' : 'Скачать файл комбинации'}
          </Button>
        )}
      </div>
    </Modal>
  );
}
