import React, {useEffect, useMemo, useState} from 'react';
import {
  CheckCircle2,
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
  const {isInstallable, isInstalled, isIOS, isInIframe, swReady, installing, installNotice, install} =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // If opened in a new tab via ?install_pwa=1, automatically prompt or show ready modal
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('install_pwa') === '1') {
      url.searchParams.delete('install_pwa');
      window.history.replaceState({}, '', url.toString());
      if (!isInIframe && !isInstalled) {
        setShowGuide(true);
      }
    }
  }, [isInIframe, isInstalled]);

  const directTabUrl = useMemo(() => {
    if (typeof window === 'undefined') return '/';
    const url = new URL(window.location.href);
    url.searchParams.set('install_pwa', '1');
    return url.toString();
  }, []);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        setShowGuide(true);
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
              : 'Baixar / Instalar aplicativo RTerp'
        }
        className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold shadow-xs hover:-translate-y-0.5 active:scale-95 disabled:opacity-60 transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer group ${
          isInstallable
            ? 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
            : 'border-blue-200 dark:border-blue-800 bg-blue-50/80 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-600 hover:text-white hover:border-blue-600 dark:hover:bg-blue-600 dark:hover:text-white'
        }`}
      >
        <Download
          className={`w-3.5 h-3.5 transition-colors ${
            isInstallable
              ? 'text-white'
              : 'text-blue-600 dark:text-blue-400 group-hover:text-white'
          }`}
        />
        <span className={compact ? 'hidden sm:inline' : ''}>{label}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="pwa-guide-title" className="text-lg font-semibold text-zinc-950 dark:text-white">
                  Instalar RTerp como Aplicativo
                </h3>
                <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                  Tenha acesso rápido em janela dedicada no celular ou computador.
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

            {isInstallable && (
              <div className="mt-4 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Instalador pronto neste navegador!</span>
                </div>
                <button
                  type="button"
                  disabled={installing}
                  onClick={async () => {
                    const ok = await install();
                    if (ok) setShowGuide(false);
                  }}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{installing ? 'Abrindo instalador...' : 'Baixar e Instalar Agora'}</span>
                </button>
              </div>
            )}

            {installNotice && (
              <div className="mt-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 p-3 text-xs text-amber-900 dark:text-amber-200">
                {installNotice}
              </div>
            )}

            {isInIframe && (
              <div className="mt-4 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 p-4 space-y-3">
                <p className="text-xs font-medium text-blue-950 dark:text-blue-100 leading-relaxed">
                  Você está visualizando o sistema dentro de um painel incorporado. Por segurança do navegador, o botão de instalação direta só funciona quando o sistema está aberto em uma aba própria.
                </p>
                <a
                  href={directTabUrl}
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

            {!isInIframe && !isInstallable && !isIOS && (
              <div className="mt-4 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 p-3.5 space-y-1.5">
                <p className="text-xs font-semibold text-blue-950 dark:text-blue-100">
                  {swReady ? 'PWA ativo e pronto neste endereço' : 'Instalação direta pelo menu do navegador'}
                </p>
                <p className="text-xs text-blue-900/80 dark:text-blue-200/80 leading-relaxed">
                  Se o prompt automático não aparecer imediatamente, clique no ícone de instalação na barra de endereços ou abra o menu <strong>⋮</strong> do navegador e toque em <strong>Instalar aplicativo / Adicionar à tela inicial</strong>.
                </p>
              </div>
            )}

            <div className="mt-4 space-y-3 text-sm text-zinc-700 dark:text-zinc-300">
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-2">
                <div className="flex items-center gap-2 font-semibold text-zinc-950 dark:text-white">
                  <Monitor className="w-4 h-4 text-blue-600" />
                  <span>Android / Windows (Chrome ou Edge)</span>
                </div>
                <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                  Em aba direta, clique no ícone{' '}
                  <strong className="text-zinc-950 dark:text-zinc-200">Instalar RTerp</strong> na barra de endereços ou acesse o menu{' '}
                  <strong className="text-zinc-950 dark:text-zinc-200">⋮ &gt; Instalar aplicativo</strong>.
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
