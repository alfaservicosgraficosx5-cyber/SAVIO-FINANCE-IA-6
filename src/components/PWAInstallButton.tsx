import React, { useEffect, useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { Sheet } from './Sheet';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="flex items-center gap-1.5 rounded-[var(--sf-btn-radius)] bg-[var(--sf-button-bg)] hover:bg-[var(--sf-button-hover)] text-[var(--sf-button-text)] px-3 min-h-10 text-xs font-bold transition cursor-pointer shrink-0"
        title="Instalar Sávio Finanças como aplicativo"
      >
        <Download size={15} />
        <span>{compact ? 'Instalar' : 'Instalar App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="flex items-center gap-1.5 rounded-[var(--sf-btn-radius)] border border-[var(--sf-border)] bg-[var(--sf-surface-muted)] hover:border-[var(--sf-border-hover)] text-[var(--sf-text)] px-3 min-h-10 text-xs font-semibold cursor-pointer shrink-0"
        >
          <Smartphone size={15} className="text-[var(--sf-icon)]" />
          <span>{compact ? 'App iOS' : 'Instalar no iPhone'}</span>
        </button>

        <Sheet
          open={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          title="Instalar no iPhone / iPad"
          subtitle="Acesso rápido na tela inicial com funcionamento offline"
        >
          <ol className="space-y-3 text-sm text-[var(--sf-text)] list-decimal pl-5">
            <li>
              Toque no botão <strong>Compartilhar</strong> na barra inferior do Safari.
            </li>
            <li>
              Role para baixo e escolha <strong>Adicionar à Tela de Início</strong>.
            </li>
            <li>
              Confirme em <strong>Adicionar</strong> para abrir em tela cheia sem barra do navegador.
            </li>
          </ol>

          <button
            type="button"
            onClick={() => setShowIOSGuide(false)}
            className="sf-btn-primary w-full px-4 text-sm cursor-pointer"
          >
            Entendi
          </button>
        </Sheet>
      </>
    );
  }

  return null;
};
