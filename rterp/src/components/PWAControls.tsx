import React, {useState} from 'react';
import {Download, Share, PlusSquare, WifiOff, X, Smartphone, Monitor} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';
import {useOnlineStatus} from '../hooks/useOnlineStatus';

export const PWAInstallButton: React.FC<{compact?: boolean}> = ({compact = false}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title={isIOS ? 'Instalar no iPhone / Safari' : 'Instalar aplicativo RTerp'}
        className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
        <span className={compact ? 'hidden sm:inline' : ''}>
          {isInstallable ? 'Instalar App' : isIOS ? 'Instalar no iOS' : 'Instalar PWA'}
        </span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="pwa-guide-title" className="text-lg font-semibold text-slate-900 dark:text-white">
                  Instalar RTerp como Aplicativo
                </h3>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Tenha acesso rápido em janela dedicada no seu dispositivo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Fechar guia"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-5 space-y-4 text-sm text-slate-700 dark:text-slate-300">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                  <Smartphone className="w-4 h-4 text-blue-600" />
                  <span>iPhone / iPad (Safari)</span>
                </div>
                <ol className="list-decimal list-inside space-y-1.5 text-slate-600 dark:text-slate-400">
                  <li className="flex items-center gap-1.5">
                    <span>1. Toque no botão</span>
                    <Share className="w-4 h-4 inline text-blue-600 shrink-0" />
                    <strong className="text-slate-900 dark:text-slate-200">Compartilhar</strong>
                    <span>na barra do Safari.</span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <span>2. Role e toque em</span>
                    <PlusSquare className="w-4 h-4 inline text-blue-600 shrink-0" />
                    <strong className="text-slate-900 dark:text-slate-200">Adicionar à Tela de Início</strong>.
                  </li>
                </ol>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                  <Monitor className="w-4 h-4 text-blue-600" />
                  <span>Windows (Chrome / Edge)</span>
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  Clique no ícone de instalação na barra de endereços ou acesse o menu do navegador{' '}
                  <strong className="text-slate-900 dark:text-slate-200">Aplicativos &gt; Instalar RTerp</strong>.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-lg bg-slate-900 dark:bg-blue-600 py-2.5 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-700 transition-colors cursor-pointer"
            >
              Entendi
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
    <div className="no-print fixed bottom-20 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950 px-3.5 py-2 text-xs font-medium text-amber-900 dark:text-amber-200 shadow-lg">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Modo Offline — Sem conexão com a internet</span>
    </div>
  );
};
