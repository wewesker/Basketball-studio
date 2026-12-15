import { Smartphone, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, Modal } from './ui';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    listeners.forEach((l) => l());
  });
}

const isStandalone = () => typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);
const isIOS = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent);

/** "Install app" button: native prompt on Android/Chrome, instructions on iPhone. */
export function InstallButton() {
  const [, force] = useState(0);
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  if (isStandalone() || (!deferred && !isIOS())) return null;
  return (
    <>
      <Button
        onClick={async () => {
          if (deferred) {
            await deferred.prompt();
            deferred = null;
            force((n) => n + 1);
          } else setHelp(true);
        }}
        data-testid="install"
      >
        <Smartphone size={16} /> Установить
      </Button>
      <Modal open={help} onClose={() => setHelp(false)} title="Установить на iPhone">
        <ol className="list-decimal space-y-2 pl-5 text-sm text-chalk/85">
          <li>Откройте этот сайт в Safari.</li>
          <li>Нажмите кнопку «Поделиться» внизу экрана.</li>
          <li>Выберите «На экран „Домой“».</li>
        </ol>
        <p className="mt-4 text-sm text-mute">После установки приложение открывается с иконки и работает без интернета.</p>
      </Modal>
    </>
  );
}

export function OfflineBadge() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  if (online) return null;
  return (
    <span className="flex items-center gap-1.5 rounded-full bg-raised px-2.5 py-1 text-xs font-semibold text-chalk/80 ring-1 ring-edge" role="status">
      <WifiOff size={13} /> Без интернета — всё работает
    </span>
  );
}
