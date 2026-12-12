import React, {useState} from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Lock,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type {
  AssinaturaSaas,
  ConfigIaEmpresa,
  ConfiguracoesOficina,
  SaasPlanCode,
} from '../types/database';
import {extractErrorMessage, formatCurrency, formatDate} from '../lib/formatters';
import {
  buildSupportWhatsAppUrl,
  createMercadoPagoCheckout,
  getFriendlySaasPlanName,
  openExternalCheckoutLink,
  SAAS_PLANS,
  verifyMercadoPagoPayment,
} from '../lib/saasPlans';

interface Props {
  assinatura: AssinaturaSaas | null;
  configIa?: ConfigIaEmpresa | null;
  config?: ConfiguracoesOficina | null;
  ownerId: string;
  isBlocked: boolean;
  daysRemaining: number | null;
  onRefresh: () => Promise<void>;
}

export const SaaSBlockedBanner: React.FC<Props> = ({
  assinatura,
  configIa = null,
  config = null,
  ownerId,
  isBlocked,
  daysRemaining,
  onRefresh,
}) => {
  const [loadingPlan, setLoadingPlan] = useState<SaasPlanCode | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [checkoutPlanLabel, setCheckoutPlanLabel] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!assinatura) return null;

  const friendlyPlanName = getFriendlySaasPlanName(assinatura, configIa);
  const supportUrl = buildSupportWhatsAppUrl(config, assinatura);

  const handleCheckout = async (planCode: SaasPlanCode) => {
    setLoadingPlan(planCode);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await createMercadoPagoCheckout({
        planCode,
        ownerId,
        assinatura,
      });
      setCheckoutUrl(result.checkoutUrl);
      setCheckoutPlanLabel(SAAS_PLANS[planCode].shortName);
      openExternalCheckoutLink(result.checkoutUrl);
      setStatusMessage(
        result.fallback
          ? 'Link de pagamento carregado. Conclua o pagamento e depois clique em "Já paguei / Verificar Liberação".'
          : 'Checkout Mercado Pago aberto! Após concluir o pagamento, clique em "Já paguei / Verificar Liberação".',
      );
    } catch (err) {
      setErrorMessage(extractErrorMessage(err));
    } finally {
      setLoadingPlan(null);
    }
  };

  const handleVerifyPayment = async () => {
    setVerifying(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const verification = await verifyMercadoPagoPayment(ownerId);
      await onRefresh();
      setStatusMessage(verification.message);
    } catch (err) {
      setErrorMessage(extractErrorMessage(err));
    } finally {
      setVerifying(false);
    }
  };

  if (isBlocked) {
    return (
      <div className="no-print mb-6 rounded-2xl border-2 border-[#0F172A] bg-white p-5 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#0F172A] text-white flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5 text-blue-400" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#2563EB]">
                Modo Somente Leitura · Assinatura Vencida ou Bloqueada
              </p>
              <h2 className="text-base sm:text-lg font-display font-bold text-[#0F172A] mt-0.5">
                {friendlyPlanName}
              </h2>
              <p className="mt-1 text-xs sm:text-sm text-zinc-700">
                As gravações estão temporariamente pausadas (vencimento em{' '}
                <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                  {formatDate(assinatura.data_vencimento)}
                </span>{' '}
                ·{' '}
                <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                  {formatCurrency(assinatura.valor_mensalidade)}/mês
                </span>
                ). Escolha abaixo o plano desejado para liberar imediatamente via Mercado Pago:
              </p>
            </div>
          </div>
        </div>

        {/* 2 Botões de Planos Mercado Pago */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <button
            type="button"
            disabled={loadingPlan !== null}
            onClick={() => handleCheckout('APP_BASICO')}
            className="min-h-[54px] w-full flex items-center justify-between gap-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 px-4 py-3 text-left text-white transition-colors cursor-pointer shadow-xs"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                {loadingPlan === 'APP_BASICO' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-white truncate">
                  Plano 1: Só o App — R$ 69,90/mês
                </p>
                <p className="text-[11px] text-blue-100 truncate">
                  Gestão Essencial completa (sem IA WhatsApp)
                </p>
              </div>
            </div>
            <ExternalLink className="w-4 h-4 shrink-0 text-white" />
          </button>

          <button
            type="button"
            disabled={loadingPlan !== null}
            onClick={() => handleCheckout('APP_PRO_IA')}
            className="min-h-[54px] w-full flex items-center justify-between gap-3 rounded-xl bg-[#0F172A] hover:bg-black disabled:opacity-60 border border-[#2563EB] px-4 py-3 text-left text-white transition-colors cursor-pointer shadow-xs"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-[#2563EB] flex items-center justify-center shrink-0">
                {loadingPlan === 'APP_PRO_IA' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Bot className="w-4 h-4 text-white" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-white truncate">
                  Plano 2: App + IA WhatsApp — R$ 149,90/mês
                </p>
                <p className="text-[11px] text-blue-200 truncate">
                  Sistema completo + Atendente IA 24h no WhatsApp
                </p>
              </div>
            </div>
            <ExternalLink className="w-4 h-4 shrink-0 text-blue-400" />
          </button>
        </div>

        {/* Link direto + Verificar Liberação + Suporte WhatsApp */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-blue-100">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={verifying}
              onClick={handleVerifyPayment}
              className="min-h-[42px] inline-flex items-center gap-2 rounded-xl border-2 border-[#2563EB] bg-white hover:bg-blue-50 disabled:opacity-60 px-4 py-2 text-xs font-bold text-[#2563EB] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
              <span>{verifying ? 'Verificando...' : 'Já paguei / Verificar Liberação'}</span>
            </button>

            <a
              href={supportUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-white hover:bg-blue-50 px-4 py-2 text-xs font-semibold text-[#0F172A] cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>Suporte via WhatsApp</span>
            </a>
          </div>

          {checkoutUrl && (
            <a
              href={checkoutUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] px-4 py-2 text-xs font-bold text-white"
            >
              <span>Abrir Checkout ({checkoutPlanLabel})</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>

        {statusMessage && (
          <div className="rounded-xl border border-[#2563EB] bg-blue-50 px-4 py-2.5 text-xs font-medium text-[#0F172A] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#2563EB] shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div className="rounded-xl border-2 border-[#0F172A] bg-white px-4 py-2.5 text-xs font-semibold text-[#0F172A]">
            {errorMessage}
          </div>
        )}
      </div>
    );
  }

  if (daysRemaining !== null && daysRemaining >= 0 && daysRemaining <= 5) {
    return (
      <div className="no-print mb-6 rounded-2xl border border-[#2563EB] bg-white p-4 sm:px-5 space-y-3 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <p className="text-xs sm:text-sm text-[#0F172A]">
              Sua assinatura <strong className="font-bold text-[#2563EB]">{friendlyPlanName}</strong> vence em{' '}
              <span className="font-mono tabular-nums font-bold">
                {daysRemaining === 0 ? 'hoje' : `${daysRemaining} dia(s)`}
              </span>{' '}
              ({formatDate(assinatura.data_vencimento)}).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loadingPlan !== null}
              onClick={() => handleCheckout('APP_BASICO')}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              <span>Plano 1: R$ 69,90</span>
              <ExternalLink className="w-3 h-3" />
            </button>
            <button
              type="button"
              disabled={loadingPlan !== null}
              onClick={() => handleCheckout('APP_PRO_IA')}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] hover:bg-black px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              <span>Plano 2 (IA): R$ 149,90</span>
              <ExternalLink className="w-3 h-3 text-blue-400" />
            </button>
            <button
              type="button"
              disabled={verifying}
              onClick={handleVerifyPayment}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-[#2563EB] bg-white hover:bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#2563EB] cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${verifying ? 'animate-spin' : ''}`} />
              <span>Já paguei</span>
            </button>
          </div>
        </div>

        {(statusMessage || errorMessage || checkoutUrl) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-blue-100 text-xs">
            <span className="text-[#0F172A] font-medium">
              {errorMessage || statusMessage}
            </span>
            {checkoutUrl && (
              <a
                href={checkoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-bold text-[#2563EB] underline"
              >
                <span>Abrir Link Mercado Pago</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        )}
      </div>
    );
  }

  return null;
};
