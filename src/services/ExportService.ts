/**
 * ExportService — renders the play off-screen with the same scene builder the
 * editor uses, then encodes it. Video is encoded frame by frame (not screen
 * recording), so the result is smooth even on slow devices.
 *
 *   MP4  (H.264) via WebCodecs + mediabunny muxer      ← primary
 *   WebM (VP9/VP8) via WebCodecs                        ← fallback when H.264 encoding isn't available
 *   WebM/MP4 via MediaRecorder (real-time)              ← last resort for browsers without WebCodecs
 *   GIF via gifenc, PNG via canvas, PDF via jsPDF
 */
import { viewBounds, type Rect } from '../court/geometry';
import type { Play } from '../model/types';
import { drawPrims } from '../render/canvas';
import { FONT_COND, FONT_UI, ensureFonts } from '../render/fonts';
import { buildScene } from '../scene/build';
import { computeStepStarts, locateTime, timelineInfo } from '../scene/engine';
import { hostDownloads } from '../lib/hostDownloads';
import type { CameraPreset } from '../three/Scene3D';

export type VideoFormat = 'mp4' | 'webm' | 'gif';
/** Frame shape for 3D videos: landscape, vertical for Reels/Stories, or square. */
export type Aspect = '16:9' | '9:16' | '1:1';
export type Quality = 'sd' | 'hd' | 'fhd';

export const QUALITY_LONG_SIDE: Record<Quality, number> = { sd: 854, hd: 1280, fhd: 1920 };

export interface VideoExportOptions {
  format: VideoFormat;
  quality: Quality;
  fps: number;
  /** Playback speed multiplier for the video (0.5 = twice as long). */
  speed: number;
  /** Seconds to hold the first and last frame. */
  holdStart: number;
  holdEnd: number;
  showTitles: boolean;
  /** Render the 3D arena instead of the flat board. */
  view?: '2d' | '3d';
  aspect?: Aspect;
  camera?: CameraPreset;
  followBall?: boolean;
  signal?: AbortSignal;
  onProgress?: (fraction: number, label: string) => void;
}

export interface ExportResult {
  blob: Blob;
  filename: string;
  mime: string;
  /** Set when we had to fall back to another container/codec. */
  warning?: string;
}

export class ExportCancelled extends Error {
  constructor() {
    super('Экспорт отменён');
  }
}

export function safeFilename(name: string): string {
  return (name.trim() || 'комбинация').replace(/[^\p{L}\p{N} _.-]+/gu, '').replace(/\s+/g, ' ').slice(0, 60).trim() || 'комбинация';
}

/** Output size for a court view; even numbers because H.264 requires them. */
export function outputSize(play: Play, longSide: number): { width: number; height: number; view: Rect } {
  const v = viewBounds(play.court);
  const w = v.x1 - v.x0;
  const h = v.y1 - v.y0;
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  if (w >= h) return { width: even(longSide), height: even((longSide * h) / w), view: v };
  return { width: even((longSide * w) / h), height: even(longSide), view: v };
}

function frameSize(play: Play, longSide: number, opt: Pick<VideoExportOptions, 'view' | 'aspect'>) {
  if (opt.view !== '3d') return outputSize(play, longSide);
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  const [aw, ah] = (opt.aspect ?? '16:9').split(':').map(Number);
  const view = viewBounds(play.court);
  return aw >= ah ? { width: even(longSide), height: even((longSide * ah) / aw), view } : { width: even((longSide * aw) / ah), height: even(longSide), view };
}

export function videoDuration(play: Play, opt: Pick<VideoExportOptions, 'speed' | 'holdStart' | 'holdEnd'>) {
  return timelineInfo(play).total / opt.speed + opt.holdStart + opt.holdEnd;
}

type FrameFn = (ctx: CanvasRenderingContext2D, vt: number) => void;

/** 2D or 3D frame renderer; `dispose` frees the WebGL context of the 3D one. */
async function makeRenderer(play: Play, width: number, height: number, view: Rect, opt: VideoExportOptions & { fps: number }): Promise<{ render: FrameFn; dispose: () => void }> {
  if (opt.view !== '3d') return { render: makeFrameRenderer(play, width, height, view, opt), dispose: () => undefined };
  const { Scene3D } = await import('../three/Scene3D');
  const gl = document.createElement('canvas');
  gl.width = width;
  gl.height = height;
  const scene = new Scene3D(gl, { preserveDrawingBuffer: true, pixelRatio: 1 });
  scene.resize(width, height);
  scene.followBall = !!opt.followBall;
  scene.setCameraPreset(opt.camera && opt.camera !== 'free' ? opt.camera : 'tactical', play, true);
  const starts = computeStepStarts(play);
  const total = timelineInfo(play).total;
  let lastVt = -1;
  const render: FrameFn = (ctx, vt) => {
    const dt = lastVt < 0 ? 0 : Math.max(0, vt - lastVt) * opt.speed;
    lastVt = vt;
    const pt = Math.min(total, Math.max(0, (vt - opt.holdStart) * opt.speed));
    const { step, t } = locateTime(play, pt);
    scene.setInput({ play, stepIndex: step, t, starts, selectedId: null, showBadges: true }, dt);
    scene.tick(dt || 1 / opt.fps);
    scene.render();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(gl, 0, 0, width, height);
    if (opt.showTitles) drawBroadcastCaption(ctx, play, step, width, height);
  };
  return { render, dispose: () => scene.dispose() };
}

/** Big broadcast-style caption used on 3D videos: step number box and title. */
function drawBroadcastCaption(ctx: CanvasRenderingContext2D, play: Play, stepIndex: number, width: number, height: number) {
  const s = play.steps[stepIndex];
  const u = Math.min(width, height) / 24;
  const x = u * 0.9;
  let y = u * 0.9;
  ctx.save();
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  const num = String(stepIndex + 1);
  ctx.font = `700 ${u * 1.1}px ${FONT_COND}`;
  const nw = ctx.measureText(num).width + u * 0.7;
  ctx.fillStyle = '#FF7A1A';
  ctx.fillRect(x, y, nw, u * 1.35);
  ctx.fillStyle = '#141518';
  ctx.fillText(num, x + u * 0.35, y + u * 0.14);
  y += u * 1.6;
  ctx.font = `700 ${u * 1.7}px ${FONT_COND}`;
  ctx.shadowColor = 'rgba(0,0,0,0.75)';
  ctx.shadowBlur = u * 0.4;
  ctx.fillStyle = '#F4F2EC';
  const title = (s.title || `Этап ${stepIndex + 1}`).toUpperCase();
  const words = title.split(/\s+/);
  let line = '';
  const maxW = width * 0.62;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, y);
      y += u * 1.75;
      line = w;
    } else line = test;
  }
  if (line) ctx.fillText(line, x, y);
  ctx.restore();
}

/** Draws one frame of the play at video time `vt` into ctx. */
export function makeFrameRenderer(play: Play, width: number, height: number, view: Rect, opt: Pick<VideoExportOptions, 'speed' | 'holdStart' | 'showTitles'>) {
  const starts = computeStepStarts(play);
  const total = timelineInfo(play).total;
  return (ctx: CanvasRenderingContext2D, vt: number) => {
    const pt = Math.min(total, Math.max(0, (vt - opt.holdStart) * opt.speed));
    const { step, t } = locateTime(play, pt);
    const scene = buildScene(play, { stepIndex: step, starts, t, showPaths: play.playback.showPaths });
    drawPrims(ctx, scene.prims, scene.matrix, view, width, height);
    if (opt.showTitles) drawCaption(ctx, play, step, width, height);
  };
}

function drawCaption(ctx: CanvasRenderingContext2D, play: Play, stepIndex: number, width: number, height: number) {
  const s = play.steps[stepIndex];
  const u = Math.min(width, height) / 30;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.font = `700 ${u * 1.15}px ${FONT_COND}`;
  const label = `${stepIndex + 1}/${play.steps.length}`;
  const title = s.title || `Этап ${stepIndex + 1}`;
  ctx.font = `600 ${u * 0.95}px ${FONT_UI}`;
  const tw = ctx.measureText(title).width;
  ctx.font = `700 ${u * 1.15}px ${FONT_COND}`;
  const lw = ctx.measureText(label).width;
  const pad = u * 0.55;
  const boxW = lw + tw + pad * 2.9;
  const boxH = u * 1.9;
  const x = u * 0.8;
  const y = u * 0.8;
  ctx.fillStyle = 'rgba(20,21,24,0.78)';
  roundRect(ctx, x, y, boxW, boxH, u * 0.45);
  ctx.fill();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#FF7A1A';
  ctx.fillText(label, x + pad, y + boxH / 2 + u * 0.05);
  ctx.font = `600 ${u * 0.95}px ${FONT_UI}`;
  ctx.fillStyle = '#F4F2EC';
  ctx.fillText(title, x + pad * 1.9 + lw, y + boxH / 2 + u * 0.05);
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function makeCanvas(width: number, height: number) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d', { alpha: false })!;
  return { canvas: c, ctx };
}

const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0));

/* ------------------------------------------------------------------ video */

export async function exportVideo(play: Play, opt: VideoExportOptions): Promise<ExportResult> {
  await ensureFonts();
  if (opt.format === 'gif') return exportGif(play, opt);
  const { width, height, view } = frameSize(play, QUALITY_LONG_SIDE[opt.quality], opt);
  const base = safeFilename(play.name);

  const mb = await import('mediabunny');
  const hasWebCodecs = typeof (globalThis as { VideoEncoder?: unknown }).VideoEncoder !== 'undefined';
  let warning: string | undefined;

  if (hasWebCodecs) {
    const wantMp4 = opt.format === 'mp4';
    const candidates: Array<{ codec: 'avc' | 'vp9' | 'vp8'; container: 'mp4' | 'webm' }> = wantMp4
      ? [
          { codec: 'avc', container: 'mp4' },
          { codec: 'vp9', container: 'webm' },
          { codec: 'vp8', container: 'webm' },
        ]
      : [
          { codec: 'vp9', container: 'webm' },
          { codec: 'vp8', container: 'webm' },
        ];
    for (const c of candidates) {
      let ok = false;
      try {
        ok = await mb.canEncodeVideo(c.codec, { width, height, bitrate: mb.QUALITY_HIGH });
      } catch {
        ok = false;
      }
      if (!ok) continue;
      if (wantMp4 && c.container !== 'mp4') warning = 'Этот браузер не умеет кодировать MP4 (H.264), поэтому видео сохранено в WebM. WhatsApp и Telegram на Android воспроизводят WebM; чтобы получить MP4 для iPhone, экспортируйте из Safari или Chrome на компьютере.';
      return encodeWithWebCodecs(mb, play, opt, width, height, view, c.codec, c.container, base, warning);
    }
  }
  return encodeWithMediaRecorder(play, opt, width, height, view, base);
}

async function encodeWithWebCodecs(
  mb: typeof import('mediabunny'),
  play: Play,
  opt: VideoExportOptions,
  width: number,
  height: number,
  view: Rect,
  codec: 'avc' | 'vp9' | 'vp8',
  container: 'mp4' | 'webm',
  base: string,
  warning?: string,
): Promise<ExportResult> {
  const { canvas, ctx } = makeCanvas(width, height);
  const { render, dispose } = await makeRenderer(play, width, height, view, opt);
  const target = new mb.BufferTarget();
  const format = container === 'mp4' ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat();
  const output = new mb.Output({ format, target });
  const bitrate = opt.quality === 'fhd' ? 8_000_000 : opt.quality === 'hd' ? 4_500_000 : 2_200_000;
  const source = new mb.CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 2 });
  output.addVideoTrack(source, { frameRate: opt.fps });
  await output.start();
  const duration = videoDuration(play, opt);
  const frames = Math.max(1, Math.ceil(duration * opt.fps));
  try {
    for (let i = 0; i < frames; i++) {
      if (opt.signal?.aborted) throw new ExportCancelled();
      render(ctx, i / opt.fps);
      await source.add(i / opt.fps, 1 / opt.fps);
      if (i % 4 === 0) {
        opt.onProgress?.(i / frames, `Кодирование кадра ${i + 1} из ${frames}`);
        await nextFrame();
      }
    }
    opt.onProgress?.(1, 'Сборка файла');
    await output.finalize();
  } catch (e) {
    try {
      await output.cancel();
    } catch {
      /* ignore */
    }
    throw e;
  } finally {
    dispose();
  }
  const mime = container === 'mp4' ? 'video/mp4' : 'video/webm';
  return { blob: new Blob([target.buffer!], { type: mime }), filename: `${base}.${container}`, mime, warning };
}

/** Real-time fallback for browsers without WebCodecs. */
async function encodeWithMediaRecorder(play: Play, opt: VideoExportOptions, width: number, height: number, view: Rect, base: string): Promise<ExportResult> {
  if (typeof MediaRecorder === 'undefined') throw new Error('Этот браузер не умеет записывать видео. Попробуйте Chrome, Edge, Safari или Firefox либо экспортируйте GIF.');
  const { canvas, ctx } = makeCanvas(width, height);
  const { render, dispose } = await makeRenderer(play, width, height, view, opt);
  const types = opt.format === 'mp4' ? ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'] : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const mime = types.find((t) => MediaRecorder.isTypeSupported(t));
  if (!mime) throw new Error('В этом браузере нет поддерживаемого видеоформата. Попробуйте экспортировать GIF.');
  const stream = canvas.captureStream(opt.fps);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: opt.quality === 'fhd' ? 8e6 : 4e6 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise<void>((res) => (rec.onstop = () => res()));
  const duration = videoDuration(play, opt);
  render(ctx, 0);
  rec.start(250);
  const t0 = performance.now();
  await new Promise<void>((resolve, reject) => {
    const tick = () => {
      if (opt.signal?.aborted) {
        rec.stop();
        dispose();
        return reject(new ExportCancelled());
      }
      const vt = (performance.now() - t0) / 1000;
      render(ctx, Math.min(vt, duration));
      opt.onProgress?.(Math.min(1, vt / duration), 'Запись в реальном времени');
      if (vt >= duration) return resolve();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  rec.stop();
  await done;
  dispose();
  const isMp4 = mime.startsWith('video/mp4');
  const type = isMp4 ? 'video/mp4' : 'video/webm';
  return {
    blob: new Blob(chunks, { type }),
    filename: `${base}.${isMp4 ? 'mp4' : 'webm'}`,
    mime: type,
    warning: opt.format === 'mp4' && !isMp4 ? 'Этот браузер не умеет создавать MP4, поэтому видео сохранено в WebM.' : 'Записано в реальном времени — во время экспорта не уходите с этой вкладки.',
  };
}

/* ------------------------------------------------------------------ GIF */

async function exportGif(play: Play, opt: VideoExportOptions): Promise<ExportResult> {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
  const long = Math.min(QUALITY_LONG_SIDE[opt.quality], 800);
  const { width, height, view } = frameSize(play, long, opt);
  const { ctx } = makeCanvas(width, height);
  const fps = Math.min(opt.fps, 15);
  const { render, dispose } = await makeRenderer(play, width, height, view, { ...opt, fps });
  const duration = videoDuration(play, opt);
  const frames = Math.max(1, Math.ceil(duration * fps));
  const gif = GIFEncoder();
  const delay = Math.round(1000 / fps);
  let palette: number[][] | null = null;
  try {
  for (let i = 0; i < frames; i++) {
    if (opt.signal?.aborted) throw new ExportCancelled();
    render(ctx, i / fps);
    const { data } = ctx.getImageData(0, 0, width, height);
    // Re-quantise every few frames: colours barely change, and this keeps it fast.
    if (!palette || i % 10 === 0) palette = quantize(data, 256, { format: 'rgb565' });
    const index = applyPalette(data, palette, 'rgb565');
    gif.writeFrame(index, width, height, { palette, delay, repeat: 0 });
    if (i % 3 === 0) {
      opt.onProgress?.(i / frames, `Кодирование кадра ${i + 1} из ${frames}`);
      await nextFrame();
    }
  }
  } finally {
    dispose();
  }
  gif.finish();
  const bytes = gif.bytes();
  return { blob: new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'image/gif' }), filename: `${safeFilename(play.name)}.gif`, mime: 'image/gif' };
}

/* ------------------------------------------------------------------ PNG */

/** Static diagram of one step: starting positions plus every path drawn in that step. */
export async function renderStepImage(play: Play, stepIndex: number, longSide = 2000): Promise<HTMLCanvasElement> {
  await ensureFonts();
  const { width, height, view } = outputSize(play, longSide);
  const { canvas, ctx } = makeCanvas(width, height);
  const starts = computeStepStarts(play);
  const scene = buildScene(play, { stepIndex, starts, t: null, showPaths: true });
  drawPrims(ctx, scene.prims, scene.matrix, view, width, height);
  return canvas;
}

/** One still 3D frame of a step's starting position, with its paths on the floor. */
export async function renderStep3D(play: Play, stepIndex: number, width: number, height: number, camera: CameraPreset = 'tactical'): Promise<HTMLCanvasElement> {
  await ensureFonts();
  const { Scene3D } = await import('../three/Scene3D');
  const gl = document.createElement('canvas');
  const scene = new Scene3D(gl, { preserveDrawingBuffer: true, pixelRatio: 1 });
  try {
    scene.resize(width, height);
    scene.setCameraPreset(camera === 'free' ? 'tactical' : camera, play, true);
    const starts = computeStepStarts(play);
    scene.setInput({ play, stepIndex, t: null, starts, selectedId: null, showBadges: true }, 0);
    scene.render();
    const { canvas, ctx } = makeCanvas(width, height);
    ctx.drawImage(gl, 0, 0);
    return canvas;
  } finally {
    scene.dispose();
  }
}

export async function exportPng(play: Play, stepIndex: number, view3d?: { camera: CameraPreset }): Promise<ExportResult> {
  const canvas = view3d ? await renderStep3D(play, stepIndex, 2400, 1350, view3d.camera) : await renderStepImage(play, stepIndex, 2400);
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Не удалось создать PNG'))), 'image/png'));
  return { blob, filename: `${safeFilename(play.name)} - этап ${stepIndex + 1}.png`, mime: 'image/png' };
}

/* ------------------------------------------------------------------ PDF */

/**
 * PDF pages are typeset on a canvas and embedded as images. This keeps every
 * alphabet (e.g. Cyrillic notes) rendering correctly without shipping extra PDF fonts.
 */
export async function exportPdf(play: Play, onProgress?: (f: number, label: string) => void, signal?: AbortSignal): Promise<ExportResult> {
  await ensureFonts();
  const { jsPDF } = await import('jspdf');
  const pageW = 297;
  const pageH = 210;
  const dpmm = 7; // ≈178 dpi
  const W = pageW * dpmm;
  const H = pageH * dpmm;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  const steps = play.steps.length;
  const perPage = 2;
  const pages = Math.ceil(steps / perPage);

  for (let pi = 0; pi < pages; pi++) {
    if (signal?.aborted) throw new ExportCancelled();
    onProgress?.(pi / pages, `Страница ${pi + 1} из ${pages}`);
    const { canvas, ctx } = makeCanvas(W, H);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    const m = 12 * dpmm;
    let y = m;
    // Header
    ctx.fillStyle = '#141518';
    ctx.textBaseline = 'top';
    ctx.font = `700 ${9 * dpmm}px ${FONT_COND}`;
    ctx.fillText(play.name, m, y);
    ctx.font = `600 ${3.4 * dpmm}px ${FONT_UI}`;
    ctx.fillStyle = '#FF7A1A';
    ctx.textAlign = 'right';
    ctx.fillText(`${play.category}  ·  ${pi + 1}/${pages}`, W - m, y + 2 * dpmm);
    ctx.textAlign = 'left';
    y += 11 * dpmm;
    if (pi === 0 && (play.description || play.notes.length)) {
      ctx.fillStyle = '#3A3D44';
      ctx.font = `500 ${3.6 * dpmm}px ${FONT_UI}`;
      const lines = [play.description, ...play.notes.map((n) => `• ${n.text}`)].filter(Boolean);
      for (const l of lines) y = wrapText(ctx, l, m, y, W - 2 * m, 4.8 * dpmm, 3);
      y += 2 * dpmm;
    }
    ctx.strokeStyle = '#E4E2DC';
    ctx.lineWidth = 0.4 * dpmm;
    ctx.beginPath();
    ctx.moveTo(m, y);
    ctx.lineTo(W - m, y);
    ctx.stroke();
    y += 5 * dpmm;

    const blockH = (H - y - m) / perPage;
    for (let k = 0; k < perPage; k++) {
      const si = pi * perPage + k;
      if (si >= steps) break;
      const step = play.steps[si];
      const by = y + k * blockH;
      const img = await renderStepImage(play, si, 1400);
      const imgH = blockH - 6 * dpmm;
      const imgW = Math.min((img.width / img.height) * imgH, W * 0.56);
      const ih = (img.height / img.width) * imgW;
      ctx.drawImage(img, m, by, imgW, ih);
      const tx = m + imgW + 8 * dpmm;
      const tw = W - m - tx;
      let ty = by;
      ctx.fillStyle = '#FF7A1A';
      ctx.font = `700 ${7 * dpmm}px ${FONT_COND}`;
      ctx.fillText(String(si + 1), tx, ty);
      ctx.fillStyle = '#141518';
      ctx.font = `700 ${5 * dpmm}px ${FONT_UI}`;
      ty = wrapText(ctx, step.title || `Этап ${si + 1}`, tx + 7 * dpmm, ty + 1.2 * dpmm, tw - 7 * dpmm, 6 * dpmm, 2);
      ctx.fillStyle = '#6B6F78';
      ctx.font = `500 ${3.2 * dpmm}px ${FONT_UI}`;
      ctx.fillText(`${step.duration.toFixed(1)} с`, tx + 7 * dpmm, ty);
      ty += 6 * dpmm;
      ctx.fillStyle = '#26282D';
      ctx.font = `500 ${3.7 * dpmm}px ${FONT_UI}`;
      if (step.description) ty = wrapText(ctx, step.description, tx, ty, tw, 5.2 * dpmm, 6) + 2 * dpmm;
      for (const n of step.notes) ty = wrapText(ctx, `• ${n.text}`, tx, ty, tw, 5.2 * dpmm, 4);
    }
    // Footer
    ctx.fillStyle = '#9A9DA4';
    ctx.font = `500 ${2.8 * dpmm}px ${FONT_UI}`;
    ctx.fillText('Basketball Tactics Studio', m, H - m + 3 * dpmm);
    if (pi > 0) doc.addPage();
    doc.addImage(canvas.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, pageW, pageH);
    await nextFrame();
  }
  onProgress?.(1, 'Сборка файла');
  const blob = doc.output('blob');
  return { blob, filename: `${safeFilename(play.name)}.pdf`, mime: 'application/pdf' };
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number, maxLines = 99): number {
  const paragraphs = text.split('\n');
  let lines = 0;
  for (const para of paragraphs) {
    const words = para.split(/\s+/);
    let line = '';
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, y);
        y += lh;
        line = w;
        if (++lines >= maxLines) return y;
      } else line = test;
    }
    if (line) {
      ctx.fillText(line, x, y);
      y += lh;
      if (++lines >= maxLines) return y;
    }
  }
  return y;
}

/* ------------------------------------------------------------------ delivery */

export async function downloadBlob(blob: Blob, filename: string): Promise<void> {
  const host = await hostDownloads();
  if (host) {
    try {
      await host.save({ filename, data: blob });
    } catch (e) {
      const code = (e as { code?: string })?.code;
      if (code === 'declined') return;
      throw new Error(code === 'host_unavailable' ? 'Здесь приложение не может сохранять файлы. Откройте страницу в браузере, чтобы скачать.' : `Не удалось скачать (${code ?? 'неизвестная ошибка'}).`);
    }
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function canShareFile(blob: Blob, filename: string): boolean {
  try {
    const file = new File([blob], filename, { type: blob.type });
    return !!navigator.canShare?.({ files: [file] });
  } catch {
    return false;
  }
}

export async function shareFile(blob: Blob, filename: string, title: string) {
  const file = new File([blob], filename, { type: blob.type });
  await navigator.share({ files: [file], title });
}
