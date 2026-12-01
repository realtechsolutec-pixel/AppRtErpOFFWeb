import React, {useState} from 'react';
import {
  Download,
  ExternalLink,
  Monitor,
  PlusSquare,
  Share,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';
import {useOnlineStatus} from '../hooks/useOnlineStatus';

export const PWAInstallButton: React.FC<{compact?: boolean}> = ({compact = false}) => {
  const {isInstallable, isInstalled, isIOS, isInIframe, installing, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        // User dismissed or native prompt was unavailable
        return;
      }
    } else {
      setShowGuide(true);
    }
  };

  const label = installing
    ? 'Instalando...'
    : isInstallable
      ? 'Instalar App'
      : isIOS
        ? 'Instalar no iOS'
        : 'Instalar PWA';

  const currentUrl = typeof window !== 'undefined' ? window.location.href : '/';

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        disabled={installing}
        title={
          isInstallable
            ? 'Baixar e instalar o aplicativo RTerp neste dispositivo'
            : isIOS
              ? 'Instalar no iPhone / Safari'
              : 'Instalar aplicativo RTerp'
        }
        className="inline-flex items-center gap-2 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/80 dark:bg-blue-950/50 px-3.5 py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 shadow-xs hover:bg-blue-600 hover:text-white hover:border-blue-600 dark:hover:bg-blue-600 dark:hover:text-white hover:-translate-y-0.5 active:scale-95 disabled:opacity-60 transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer group"
      >
        <Download className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 group-hover:text-white transition-colors" />
        <span className={compact ? 'hidden sm:inline' : ''}>{label}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="pwa-guide-title" className="text-lg font-semibold text-zinc-950 dark:text-white">
                  Instalar RTerp como Aplicativo
                </h3>
                <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                  Tenha acesso rápido em janela dedicada no seu dispositivo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-2 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"
                aria-label="Fechar guia"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isInIframe && (
              <div className="mt-4 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 p-4 space-y-3">
                <p className="text-xs font-medium text-blue-950 dark:text-blue-100 leading-relaxed">
                  Você está visualizando o sistema dentro de um quadro de pré-visualização. Os navegadores só liberam o download/instalação direta do PWA quando o aplicativo está aberto em uma aba própria.
                </p>
                <a
                  href={currentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setShowGuide(false)}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Abrir App em Nova Aba para Instalar</span>
                </a>
              </div>
            )}

            <div className="mt-4 space-y-3 text-sm text-zinc-700 dark:text-zinc-300">
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-2">
                <div className="flex items-center gap-2 font-semibold text-zinc-950 dark:text-white">
                  <Monitor className="w-4 h-4 text-blue-600" />
                  <span>Windows (Chrome / Edge)</span>
                </div>
                <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                  Em aba direta, clique no ícone de instalação{' '}
                  <strong className="text-zinc-950 dark:text-zinc-200">Instalar RTerp</strong> na barra de endereços (canto superior direito) ou acesse o menu do navegador{' '}
                  <strong className="text-zinc-950 dark:text-zinc-200">Aplicativos &gt; Instalar RTerp</strong>.
                </p>
              </div>

              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-2">
                <div className="flex items-center gap-2 font-semibold text-zinc-950 dark:text-white">
                  <Smartphone className="w-4 h-4 text-blue-600" />
                  <span>iPhone / iPad (Safari)</span>
                </div>
                <ol className="space-y-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                  <li className="flex items-center gap-1.5">
                    <span>1. Toque no botão</span>
                    <Share className="w-3.5 h-3.5 inline text-blue-600 shrink-0" />
                    <strong className="text-zinc-950 dark:text-zinc-200">Compartilhar</strong>
                    <span>na barra do Safari.</span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <span>2. Role e toque em</span>
                    <PlusSquare className="w-3.5 h-3.5 inline text-blue-600 shrink-0" />
                    <strong className="text-zinc-950 dark:text-zinc-200">Adicionar à Tela de Início</strong>.
                  </li>
                </ol>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-blue-600 dark:hover:bg-blue-700 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="no-print fixed bottom-20 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border border-blue-400 bg-blue-700 px-3.5 py-2 text-xs font-medium text-white shadow-lg">
      <WifiOff className="w-3.5 h-3.5 text-white shrink-0" />
      <span>Modo Offline — Sem conexão com a internet</span>
    </div>
  );
};
