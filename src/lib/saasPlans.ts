import type {
  AssinaturaSaas,
  ConfigIaEmpresa,
  ConfigIaEmpresaDto,
  ConfiguracoesOficina,
  SaasPlanCode,
} from '../types/database';
import {sanitizeExternalUrl, supabase} from './supabase';

export interface SaasPlanMeta {
  code: SaasPlanCode;
  iaPlanKey: 'basico' | 'pro_ia';
  shortName: string;
  fullName: string;
  price: number;
  priceLabel: string;
  description: string;
  features: string[];
}

export const SAAS_PLANS: Record<SaasPlanCode, SaasPlanMeta> = {
  APP_BASICO: {
    code: 'APP_BASICO',
    iaPlanKey: 'basico',
    shortName: 'Plano 1: Gestão Essencial',
    fullName: 'Plano 1: Gestão Essencial (Só o App)',
    price: 69.9,
    priceLabel: 'R$ 69,90/mês',
    description:
      'Libera todos os módulos operacionais e financeiros do RTerp (OS, Estoque, PDV, Clientes, Visitas, Financeiro, Metas, Comissões e Catálogo Online).',
    features: [
      'Ordens de Serviço, Estoque, PDV e Clientes',
      'Agenda de Visitas Técnicas e Catálogo Online',
      'Financeiro, Metas e Comissões em tempo real',
    ],
  },
  APP_PRO_IA: {
    code: 'APP_PRO_IA',
    iaPlanKey: 'pro_ia',
    shortName: 'Plano 2: Gestão + Atendimento IA',
    fullName: 'Plano 2: Gestão + Atendimento IA (Completo)',
    price: 149.9,
    priceLabel: 'R$ 149,90/mês',
    description:
      'Tudo do Plano 1 + Atendente Virtual IA 24h no WhatsApp com consulta automática de OS e estoque, agendamento automático e mural de avisos temporários.',
    features: [
      'Todos os módulos operacionais e financeiros do RTerp',
      'Conexão WhatsApp via QR Code e Grupo de Notificações',
      'Consulta automática de OS e peças em estoque pela IA',
      'Agendamento automático de visitas e Mural de Avisos do Dia',
    ],
  },
};

export function createDefaultConfigIaEmpresa(
  partial?: Partial<ConfigIaEmpresaDto> | null,
): ConfigIaEmpresaDto {
  return {
    id: partial?.id || '',
    owner_id: partial?.owner_id || '',
    instancia: partial?.instancia || '',
    plano: partial?.plano || 'basico',
    ia_ativa: Boolean(partial?.ia_ativa ?? false),
    aviso_temporario: partial?.aviso_temporario || '',
    nome_empresa: partial?.nome_empresa || '',
    whatsapp_responsavel: partial?.whatsapp_responsavel || '',
    grupo_transbordo: partial?.grupo_transbordo || '',
    prompt_personalizado: partial?.prompt_personalizado || '',
    mensagem_boas_vindas: partial?.mensagem_boas_vindas || '',
    notificar_vendas_pdv: partial?.notificar_vendas_pdv ?? true,
    notificar_transbordo: partial?.notificar_transbordo ?? true,
    whatsapp_conectado: Boolean(partial?.whatsapp_conectado ?? false),
    created_at: partial?.created_at || '',
    updated_at: partial?.updated_at || '',
  };
}

export function normalizeConfigIaEmpresa(
  raw: Partial<ConfigIaEmpresa> | null | undefined,
): ConfigIaEmpresaDto | null {
  if (!raw) return null;
  return createDefaultConfigIaEmpresa(raw);
}

/**
 * Regra oficial de liberação da Atendente IA:
 * Liberado somente quando a assinatura NÃO estiver bloqueada/vencida E
 * (configIaEmpresa.ia_ativa == true OU configIaEmpresa.plano == "pro_ia" OU
 *  assinatura.plano for "APP_PRO_IA" / "PRO_IA" / "TRIAL").
 */
export function hasAtendenteIaAccess(params: {
  isBlocked: boolean;
  configIa: Partial<ConfigIaEmpresa> | null | undefined;
  assinatura: AssinaturaSaas | null | undefined;
}): boolean {
  if (params.isBlocked) return false;

  const iaAtiva = Boolean(params.configIa?.ia_ativa);
  const iaPlano = (params.configIa?.plano || '').trim().toLowerCase();
  const assPlano = (params.assinatura?.plano || '').trim().toUpperCase();

  return (
    iaAtiva ||
    iaPlano === 'pro_ia' ||
    iaPlano === 'app_pro_ia' ||
    assPlano === 'APP_PRO_IA' ||
    assPlano === 'PRO_IA' ||
    assPlano === 'TRIAL'
  );
}

export function getFriendlySaasPlanName(
  assinatura: AssinaturaSaas | null | undefined,
  configIa?: Partial<ConfigIaEmpresa> | null,
): string {
  const assPlano = (assinatura?.plano || '').trim().toUpperCase();
  const iaPlano = (configIa?.plano || '').trim().toLowerCase();
  const iaAtiva = Boolean(configIa?.ia_ativa);

  if (
    assPlano === 'APP_PRO_IA' ||
    assPlano === 'PRO_IA' ||
    assPlano === 'TRIAL' ||
    iaPlano === 'pro_ia' ||
    iaPlano === 'app_pro_ia' ||
    iaAtiva
  ) {
    return assPlano === 'TRIAL'
      ? 'Plano 2: Gestão + Atendimento IA (Período de Teste)'
      : SAAS_PLANS.APP_PRO_IA.shortName;
  }

  return SAAS_PLANS.APP_BASICO.shortName;
}

export async function createMercadoPagoCheckout(params: {
  planCode: SaasPlanCode;
  ownerId: string;
  assinatura?: AssinaturaSaas | null;
}): Promise<{checkoutUrl: string; fallback: boolean; message?: string}> {
  const {data} = await supabase.auth.getSession();
  const token = data.session?.access_token || '';

  const resp = await fetch('/api/saas/checkout', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? {Authorization: `Bearer ${token}`} : {}),
    },
    body: JSON.stringify({
      planCode: params.planCode,
      ownerId: params.ownerId,
    }),
  });

  const payload = (await resp.json().catch(() => ({}))) as {
    checkoutUrl?: string;
    error?: string;
  };

  if (resp.ok && payload.checkoutUrl) {
    const safe = sanitizeExternalUrl(payload.checkoutUrl);
    if (safe) {
      return {checkoutUrl: safe, fallback: false};
    }
  }

  const savedLink = sanitizeExternalUrl(params.assinatura?.link_pagamento);
  if (savedLink) {
    return {
      checkoutUrl: savedLink,
      fallback: true,
      message: payload.error,
    };
  }

  throw new Error(
    payload.error ||
      'Não foi possível gerar o checkout do Mercado Pago no momento. Verifique MERCADOPAGO_ACCESS_TOKEN ou entre em contato com o suporte.',
  );
}

export async function verifyMercadoPagoPayment(ownerId: string): Promise<{
  verified: boolean;
  activated: boolean;
  message: string;
}> {
  const {data} = await supabase.auth.getSession();
  const token = data.session?.access_token || '';

  const resp = await fetch('/api/saas/verify-payment', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? {Authorization: `Bearer ${token}`} : {}),
    },
    body: JSON.stringify({ownerId}),
  });

  const payload = (await resp.json().catch(() => ({}))) as {
    verified?: boolean;
    activated?: boolean;
    message?: string;
    error?: string;
  };

  if (!resp.ok) {
    return {
      verified: false,
      activated: false,
      message: payload.error || 'Sincronizando status da assinatura diretamente com o Supabase.',
    };
  }

  return {
    verified: Boolean(payload.verified),
    activated: Boolean(payload.activated),
    message:
      payload.message ||
      (payload.activated
        ? 'Pagamento confirmado! Assinatura liberada.'
        : 'Nenhum pagamento aprovado pendente encontrado ainda. Se você acabou de pagar via Pix ou Cartão, aguarde alguns segundos e tente novamente.'),
  };
}

export function openExternalCheckoutLink(url: string): void {
  const safe = sanitizeExternalUrl(url);
  if (!safe || typeof document === 'undefined') return;
  const anchor = document.createElement('a');
  anchor.href = safe;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export function buildSupportWhatsAppUrl(
  config?: ConfiguracoesOficina | null,
  assinatura?: AssinaturaSaas | null,
): string {
  const envPhone = ((import.meta.env.VITE_SUPORTE_WHATSAPP as string | undefined) || '').replace(
    /\D/g,
    '',
  );
  const storePhone = (config?.telefone || '').replace(/\D/g, '');
  const rawDigits = envPhone || storePhone;
  const normalizedPhone =
    rawDigits.length >= 10
      ? rawDigits.startsWith('55')
        ? rawDigits
        : `55${rawDigits}`
      : '';

  const lojaNome = config?.nome_loja?.trim() || 'Oficina RTerp';
  const planoAtual = getFriendlySaasPlanName(assinatura, null);
  const message = `Olá suporte RTerp! Preciso de ajuda com a assinatura (${planoAtual}) da oficina "${lojaNome}".`;
  const encodedMsg = encodeURIComponent(message);

  return normalizedPhone
    ? `https://wa.me/${normalizedPhone}?text=${encodedMsg}`
    : `https://wa.me/?text=${encodedMsg}`;
}
