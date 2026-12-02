import React from 'react';
import {AlertTriangle, ExternalLink, Lock} from 'lucide-react';
import type {AssinaturaSaas} from '../types/database';
import {formatCurrency, formatDate} from '../lib/formatters';
import {sanitizeExternalUrl} from '../lib/supabase';

interface Props {
  assinatura: AssinaturaSaas | null;
  isBlocked: boolean;
  daysRemaining: number | null;
}

export const SaaSBlockedBanner: React.FC<Props> = ({assinatura, isBlocked, daysRemaining}) => {
  if (!assinatura) return null;

  const safePaymentUrl = sanitizeExternalUrl(assinatura.link_pagamento);

  if (isBlocked) {
    return (
      <div className="no-print mb-6 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="p-2.5 rounded-lg bg-red-100 dark:bg-red-900/60 text-red-700 dark:text-red-300 shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-red-900 dark:text-red-100">
                Assinatura SaaS Vencida ou Bloqueada — Modo Somente Leitura
              </h2>
              <p className="mt-1 text-xs sm:text-sm text-red-800 dark:text-red-200">
                Esta função de gravação está bloqueada no banco de dados. Regularize o plano{' '}
                <strong className="font-semibold">{assinatura.plano}</strong> (vencimento em{' '}
                <span className="font-mono tabular-nums">{formatDate(assinatura.data_vencimento)}</span> ·{' '}
                <span className="font-mono tabular-nums">{formatCurrency(assinatura.valor_mensalidade)}</span>/mês) ou contacte o suporte.
              </p>
            </div>
          </div>
          {safePaymentUrl && (
            <a
              href={safePaymentUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-700 hover:bg-red-800 px-4 py-2.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
            >
              <span>Regularizar Assinatura</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>
    );
  }

  if (daysRemaining !== null && daysRemaining >= 0 && daysRemaining <= 5) {
    return (
      <div className="no-print mb-6 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 p-3.5 sm:px-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
            <p className="text-xs sm:text-sm text-amber-900 dark:text-amber-200">
              Sua assinatura <strong className="font-semibold">{assinatura.plano}</strong> vence em{' '}
              <span className="font-mono tabular-nums font-semibold">
                {daysRemaining === 0 ? 'hoje' : `${daysRemaining} dia(s)`}
              </span>{' '}
              ({formatDate(assinatura.data_vencimento)}).
            </p>
          </div>
          {safePaymentUrl && (
            <a
              href={safePaymentUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200 underline hover:no-underline whitespace-nowrap shrink-0"
            >
              <span>Renovar agora</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>
    );
  }

  return null;
};
