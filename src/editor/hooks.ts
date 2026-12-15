import { useEffect } from 'react';
import { StorageService, clearEmergencyBackup, emergencyBackup } from '../services/StorageService';
import { useEditor, type Tool } from '../store/editor';
import { useLibrary } from '../store/library';
import { deleteSelection } from './ops';
import { TOOLS } from './Toolbar';
import { stepOps, transport } from './Timeline';

/**
 * Autosave: every change is written to IndexedDB after a short debounce.
 * "Saved" is shown only after the transaction has committed.
 */
export function useAutosave() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inflight: Promise<void> | null = null;

    const save = async () => {
      timer = null;
      const p = useEditor.getState().play;
      if (!p) return;
      const run = async () => {
        try {
          await StorageService.savePlay(p);
          useLibrary.getState().upsertLocal(p);
          if (useEditor.getState().play === p) {
            useEditor.getState().setSaveStatus('saved');
            clearEmergencyBackup();
          }
        } catch (e) {
          console.error('Autosave failed', e);
          emergencyBackup(p);
          useEditor.getState().setSaveStatus('error', e instanceof Error ? e.message : String(e));
        }
      };
      inflight = (inflight ?? Promise.resolve()).then(run);
      await inflight;
    };

    const unsub = useEditor.subscribe((s, prev) => {
      if (!s.play || s.play === prev.play) return;
      if (!prev.play || s.play.id !== prev.play.id) return; // a play was just opened
      if (timer) clearTimeout(timer);
      if (s.saveStatus !== 'saving') s.setSaveStatus('saving');
      timer = setTimeout(save, 350);
    });

    const flush = () => {
      if (!timer) return;
      clearTimeout(timer);
      const p = useEditor.getState().play;
      if (p) emergencyBackup(p); // synchronous safety net if the tab is closing
      void save();
    };
    const onVis = () => document.visibilityState === 'hidden' && flush();
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (useEditor.getState().saveStatus === 'saving') {
        flush();
        e.preventDefault();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      unsub();
      flush();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, []);
}

const isTyping = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
};

export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useEditor.getState();
      if (!s.play) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        if (isTyping(e)) return;
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        if (isTyping(e)) return;
        e.preventDefault();
        s.redo();
        return;
      }
      if (isTyping(e) || mod || e.altKey) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && s.selection) {
        e.preventDefault();
        const sel = s.selection;
        s.update((d) => void deleteSelection(d, sel, s.stepIndex));
        s.select(null);
        return;
      }
      if (e.key === 'Escape') {
        s.select(null);
        if (s.playhead !== null) transport.stop();
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        transport.toggle();
        return;
      }
      if (e.key === '[') return s.setStep(s.stepIndex - 1);
      if (e.key === ']') return s.setStep(s.stepIndex + 1);
      if (e.key === 'N' && e.shiftKey) return stepOps.add();
      const tool = TOOLS.find((t) => t.key && t.key.toLowerCase() === e.key.toLowerCase());
      if (tool) s.setTool(tool.id as Tool);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
