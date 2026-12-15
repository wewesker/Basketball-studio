import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { hasExplicitRoute, navigate, useRoute } from './lib/router';
import EditorPage from './pages/EditorPage';
import PlaybookPage from './pages/PlaybookPage';
import { StorageService, clearEmergencyBackup, readEmergencyBackup } from './services/StorageService';
import { useEditor } from './store/editor';
import { useLibrary } from './store/library';

export default function App() {
  const route = useRoute();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        await StorageService.init();
        // If the tab closed before an autosave finished, recover the newer copy.
        const rescue = readEmergencyBackup();
        if (rescue) {
          const stored = await StorageService.getPlay(rescue.id);
          if (!stored || stored.updatedAt < rescue.updatedAt) await StorageService.savePlay(rescue);
          clearEmergencyBackup();
        }
        await useLibrary.getState().refresh();
        // Restore the last open play when the app starts without a specific page.
        if (!hasExplicitRoute()) {
          const last = await StorageService.getMeta<string>('lastOpen');
          if (last && useLibrary.getState().plays.some((p) => p.id === last)) navigate({ name: 'editor', id: last });
        }
      } catch (e) {
        console.error(e);
        await useLibrary.getState().refresh();
      } finally {
        setReady(true);
      }
    })();
  }, []);

  useEffect(() => {
    if (route.name === 'playbook') {
      // Leaving the editor: forget the last-open play so the library stays the start page.
      if (useEditor.getState().play) {
        useEditor.getState().close();
        void StorageService.setMeta('lastOpen', null).catch(() => undefined);
      }
    }
  }, [route.name]);

  if (!ready)
    return (
      <div className="flex h-full items-center justify-center text-mute">
        <Loader2 className="animate-spin" />
      </div>
    );
  return route.name === 'editor' ? <EditorPage key={route.id} id={route.id} /> : <PlaybookPage />;
}
