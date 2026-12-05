import {useCallback, useEffect, useState} from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{outcome: 'accepted' | 'dismissed'; platform: string}>;
}

declare global {
  interface Window {
    __rterpInstallPrompt?: BeforeInstallPromptEvent | null;
    __rterpInstalled?: boolean;
  }
}

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.__rterpInstalled === true ||
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as {standalone?: boolean}).standalone === true
  );
}

function checkIsIOS(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  const isTouchMac = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return /iphone|ipad|ipod/.test(ua) || isTouchMac;
}

function checkIsInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window !== 'undefined' ? window.__rterpInstallPrompt || null : null,
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => checkIsStandalone());
  const [isIOS] = useState<boolean>(() => checkIsIOS());
  const [isInIframe] = useState<boolean>(() => checkIsInIframe());
  const [installing, setInstalling] = useState(false);
  const [installNotice, setInstallNotice] = useState<string | null>(null);
  const [swReady, setSwReady] = useState(false);

  useEffect(() => {
    setIsInstalled(checkIsStandalone());
    if (window.__rterpInstallPrompt) {
      setDeferredPrompt(window.__rterpInstallPrompt);
    }

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.ready
        .then(() => setSwReady(true))
        .catch(() => setSwReady(false));
    }

    const syncFromGlobal = () => {
      setDeferredPrompt(window.__rterpInstallPrompt || null);
      if (checkIsStandalone()) {
        setIsInstalled(true);
      }
    };

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      window.__rterpInstallPrompt = e as BeforeInstallPromptEvent;
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setInstallNotice(null);
    };

    const onAppInstalled = () => {
      window.__rterpInstallPrompt = null;
      window.__rterpInstalled = true;
      setIsInstalled(true);
      setDeferredPrompt(null);
      setInstallNotice(null);
    };

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const onDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        window.__rterpInstalled = true;
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    window.addEventListener('rterp-pwa-prompt-ready', syncFromGlobal);
    window.addEventListener('rterp-pwa-prompt-consumed', syncFromGlobal);
    window.addEventListener('rterp-pwa-installed', onAppInstalled);
    mediaQuery.addEventListener?.('change', onDisplayModeChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
      window.removeEventListener('rterp-pwa-prompt-ready', syncFromGlobal);
      window.removeEventListener('rterp-pwa-prompt-consumed', syncFromGlobal);
      window.removeEventListener('rterp-pwa-installed', onAppInstalled);
      mediaQuery.removeEventListener?.('change', onDisplayModeChange);
    };
  }, []);

  const install = useCallback(async () => {
    const promptEvent = window.__rterpInstallPrompt || deferredPrompt;
    if (!promptEvent) return false;

    setInstalling(true);
    setInstallNotice(null);
    try {
      await promptEvent.prompt();
      const {outcome} = await promptEvent.userChoice;
      window.__rterpInstallPrompt = null;
      setDeferredPrompt(null);
      window.dispatchEvent(new Event('rterp-pwa-prompt-consumed'));

      if (outcome === 'accepted') {
        window.__rterpInstalled = true;
        setIsInstalled(true);
        window.dispatchEvent(new Event('rterp-pwa-installed'));
        return true;
      }
      setInstallNotice('Instalação cancelada. Você pode instalar pelo menu do navegador.');
      return false;
    } catch {
      window.__rterpInstallPrompt = null;
      setDeferredPrompt(null);
      window.dispatchEvent(new Event('rterp-pwa-prompt-consumed'));
      setInstallNotice('Não foi possível abrir o diálogo automático. Use as opções abaixo.');
      return false;
    } finally {
      setInstalling(false);
    }
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isInIframe,
    swReady,
    installing,
    installNotice,
    install,
  };
}
