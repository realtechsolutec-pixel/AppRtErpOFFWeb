import React, {useCallback, useEffect, useRef, useState} from 'react';
import {CheckCircle2, FileText, Lock, ShieldCheck} from 'lucide-react';
import {TERMS_CLAUSES, TERMS_VERSION} from '../lib/termsOfUse';

interface Props {
  onAccept: () => Promise<void> | void;
  submitting?: boolean;
  errorMessage?: string | null;
  actionLabel?: string;
  userEmail?: string | null;
}

export const TermsAcceptanceModal: React.FC<Props> = ({
  onAccept,
  submitting = false,
  errorMessage,
  actionLabel = 'Acessar Sistema',
  userEmail,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [hasScrolledToBottom, setHasScrolledToBottom] = useState(false);
  const [checked, setChecked] = useState(false);

  const checkScrollProgress = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 16;
    if (atBottom) {
      setHasScrolledToBottom(true);
    }
  }, []);

  useEffect(() => {
    checkScrollProgress();
    window.addEventListener('resize', checkScrollProgress);
    return () => window.removeEventListener('resize', checkScrollProgress);
  }, [checkScrollProgress]);

  const handleConfirm = async () => {
    if (!checked || submitting) return;
    await onAccept();
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-[#0F172A]/90 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="terms-modal-title"
    >
      <div className="w-full max-w-3xl max-h-[92vh] rounded-2xl border-2 border-[#0F172A] bg-white shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-[#0F172A] text-white px-5 py-4 flex items-center justify-between gap-4 border-b border-blue-600">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="terms-modal-title"
                  className="text-base sm:text-lg font-display font-bold text-white"
                >
                  Termos de Uso e Política de Privacidade
                </h2>
                <span className="text-[11px] font-mono font-bold text-blue-200 border border-blue-500/50 rounded-md px-2 py-0.5">
                  Versão {TERMS_VERSION}
                </span>
              </div>
              <p className="text-xs text-blue-100 mt-0.5 truncate">
                {userEmail
                  ? `Aceite obrigatório para ${userEmail} continuar utilizando o RTerp`
                  : 'Leitura e aceite obrigatórios para liberar o acesso ao RTerp'}
              </p>
            </div>
          </div>
          <Lock className="w-5 h-5 text-blue-400 shrink-0 hidden sm:block" />
        </div>

        {/* Scrollable Legal Document */}
        <div
          ref={scrollRef}
          onScroll={checkScrollProgress}
          className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 bg-white text-[#0F172A]"
        >
          <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 flex items-start gap-2.5 text-xs text-[#0F172A]">
            <FileText className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Por favor, leia atentamente todas as cláusulas abaixo até o final do documento. O
              aceite eletrônico registra a versão <strong>{TERMS_VERSION}</strong> vinculada à sua
              conta empresarial.
            </p>
          </div>

          <div className="space-y-4">
            {TERMS_CLAUSES.map((clause) => (
              <section
                key={clause.number}
                className="rounded-xl border border-blue-100 bg-white p-4 space-y-2"
              >
                <h3 className="text-sm font-display font-bold text-[#0F172A]">
                  {clause.number}. {clause.title}
                </h3>
                {clause.paragraphs.map((p, idx) => (
                  <p key={idx} className="text-xs sm:text-[13px] text-zinc-700 leading-relaxed">
                    {p}
                  </p>
                ))}
              </section>
            ))}
          </div>

          <div className="pt-2 border-t border-blue-100 text-[11px] text-zinc-600 flex items-center justify-between gap-2">
            <span>Realtech Soluções · Plataforma SaaS RTerp</span>
            <span className="font-mono">Documento v{TERMS_VERSION}</span>
          </div>
        </div>

        {/* Footer Acceptance Controls */}
        <div className="border-t border-blue-200 bg-blue-50/50 px-5 py-4 space-y-3">
          {errorMessage && (
            <div className="rounded-lg border border-[#0F172A] bg-white px-3 py-2 text-xs font-semibold text-[#0F172A]">
              {errorMessage}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 text-xs">
            {hasScrolledToBottom ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-blue-700">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Leitura concluída — marque a caixa abaixo para confirmar
              </span>
            ) : (
              <span className="font-medium text-zinc-700">
                Role o documento acima até o fim para habilitar a caixa de aceite.
              </span>
            )}
          </div>

          <label
            className={`flex items-start gap-2.5 rounded-xl border p-3 transition-colors ${
              hasScrolledToBottom
                ? 'border-blue-300 bg-white cursor-pointer hover:border-blue-600'
                : 'border-zinc-200 bg-zinc-100/80 opacity-75 cursor-not-allowed'
            }`}
          >
            <input
              type="checkbox"
              disabled={!hasScrolledToBottom || submitting}
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-blue-400 text-blue-600 focus:ring-blue-600 cursor-pointer disabled:cursor-not-allowed"
            />
            <span className="text-xs sm:text-sm font-semibold text-[#0F172A] select-none">
              Li e concordo com os Termos de Uso e Política de Privacidade
            </span>
          </label>

          <button
            type="button"
            disabled={!checked || submitting}
            onClick={handleConfirm}
            className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-zinc-300 disabled:text-zinc-600 disabled:cursor-not-allowed px-5 py-3 text-sm font-semibold text-white transition-colors cursor-pointer shadow-xs"
          >
            {submitting ? 'Registrando aceite...' : actionLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
