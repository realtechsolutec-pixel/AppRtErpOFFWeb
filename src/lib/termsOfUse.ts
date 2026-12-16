import type {AssinaturaSaas} from '../types/database';
import {isSupabaseConfigured, supabase} from './supabase';

export const TERMS_VERSION = '1.0';
export const TERMS_STORAGE_KEY = 'termos_aceitos_v1';
export const TERMS_PENDING_SYNC_KEY = 'termos_aceitos_v1_pending_ts';

export interface TermsClause {
  number: string;
  title: string;
  paragraphs: string[];
}

export const TERMS_CLAUSES: TermsClause[] = [
  {
    number: '1',
    title: 'Objeto e Licença de Uso',
    paragraphs: [
      'Estes Termos de Uso e Política de Privacidade regulam a utilização da plataforma SaaS RTerp ("Plataforma"), de titularidade da Realtech Soluções.',
      'Mediante aceite eletrônico e manutenção de assinatura ativa, é concedida à empresa contratante ("Usuário") uma licença temporária, não exclusiva, revogável e intransferível para uso do software de gestão de assistência técnica, vendas PDV, controle de estoque, financeiro, agendamento de visitas técnicas e automação de atendimento.',
      'É vedada a engenharia reversa, redistribuição, sublicenciamento, cópia não autorizada do código-fonte ou exploração comercial da Plataforma fora dos limites da licença contratada.',
    ],
  },
  {
    number: '2',
    title: 'Responsabilidade pelos Dados e Backups',
    paragraphs: [
      'O Usuário é integralmente responsável pela veracidade, legalidade, precisão e integridade das informações inseridas na Plataforma, incluindo cadastros de clientes, ordens de serviço, valores financeiros, estoque, documentos fiscais e credenciais de acesso da sua equipe.',
      'Embora a Plataforma utilize infraestrutura em nuvem com rotinas de segurança e replicação, recomenda-se ao Usuário manter cópias de segurança (backups/exportações periódicas) de relatórios e registros comerciais críticos para sua operação contábil e fiscal.',
    ],
  },
  {
    number: '3',
    title: 'Conformidade com a LGPD (Lei nº 13.709/2018)',
    paragraphs: [
      'No âmbito do tratamento de dados pessoais de consumidores finais inseridos na Plataforma (como nome, telefone, endereço, CPF/CNPJ e histórico de equipamentos), a empresa Usuária atua como Controladora dos Dados, cabendo à Realtech Soluções o papel de Operadora, realizando o armazenamento e processamento estritamente para viabilizar as funcionalidades contratadas.',
      'O Usuário declara possuir base legal legítima para coletar e tratar os dados de seus clientes na Plataforma e compromete-se a atender eventuais solicitações de acesso, correção ou exclusão formuladas pelos titulares.',
      'Os dados cadastrais e operacionais são isolados por empresa (multi-tenant) e não são comercializados ou compartilhados com terceiros alheios à prestação do serviço.',
    ],
  },
  {
    number: '4',
    title: 'Uso da Automação e WhatsApp (Atendente IA)',
    paragraphs: [
      'Nos planos que incluem o módulo de Atendente IA via WhatsApp, o Usuário é o único responsável pelas conexões realizadas com seu número comercial, pelo conteúdo das mensagens personalizadas, avisos temporários e pelo cumprimento integral dos Termos de Serviço do WhatsApp / Meta.',
      'A Realtech Soluções não se responsabiliza por eventuais bloqueios, restrições ou suspensões de números telefônicos decorrentes de envio de spam, disparos em massa não solicitados ou uso inadequado da automação pelo Usuário.',
    ],
  },
  {
    number: '5',
    title: 'Planos, Pagamentos e Suspensão',
    paragraphs: [
      'O acesso às funcionalidades da Plataforma segue o plano comercial contratado (Plano 1: Gestão Essencial ou Plano 2: Gestão + Atendimento IA), com cobrança recorrente conforme vigência e valores vigentes apresentados no painel de assinatura.',
      'O não pagamento até a data de vencimento poderá acarretar a suspensão temporária ou bloqueio automático do acesso operacional e dos recursos de automação até a devida regularização financeira via Mercado Pago ou canal oficial de cobrança.',
    ],
  },
  {
    number: '6',
    title: 'Disponibilidade e Limitação de Responsabilidade',
    paragraphs: [
      'A Realtech Soluções emprega melhores esforços técnicos para manter a Plataforma disponível 24 horas por dia, 7 dias por semana, ressalvadas janelas programadas de manutenção, atualizações de segurança e falhas externas de conectividade, provedores de nuvem ou operadoras de telecomunicação.',
      'Em nenhuma hipótese a responsabilidade total da licenciante por eventuais danos diretos comprovados excederá o valor efetivamente pago pelo Usuário nos últimos 3 (três) meses de assinatura, excluindo-se lucros cessantes ou perdas indiretas.',
    ],
  },
  {
    number: '7',
    title: 'Vigência, Atualizações e Foro',
    paragraphs: [
      'Estes Termos permanecem vigentes enquanto durar o vínculo de uso ou assinatura ativa na Plataforma. Eventuais atualizações relevantes gerarão nova versão sujeita a novo aceite eletrônico.',
      'Fica eleito o foro da comarca da sede da licenciante (Realtech Soluções), com renúncia expressa a qualquer outro por mais privilegiado que seja, para dirimir quaisquer controvérsias oriundas deste instrumento.',
    ],
  },
];

export const TERMS_ASSINATURAS_SQL = `-- Colunas de aceite obrigatório de Termos de Uso (v${TERMS_VERSION}) na tabela assinaturas_saas
ALTER TABLE public.assinaturas_saas
  ADD COLUMN IF NOT EXISTS termos_aceitos BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS termos_aceitos_em TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS termos_versao TEXT NOT NULL DEFAULT '${TERMS_VERSION}';`;

export function hasLocalTermsAccepted(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(TERMS_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function markLocalTermsAccepted(isoTimestamp?: string): string {
  const ts = isoTimestamp || new Date().toISOString();
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(TERMS_STORAGE_KEY, 'true');
      window.localStorage.setItem(TERMS_PENDING_SYNC_KEY, ts);
    } catch {
      // Ignore storage quota errors
    }
  }
  return ts;
}

export function clearPendingTermsSync(): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(TERMS_PENDING_SYNC_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

export async function syncTermsAcceptanceToSupabase(
  ownerId: string,
  assinatura?: AssinaturaSaas | null,
  acceptedAtIso?: string,
): Promise<{synced: boolean; acceptedAt: string; sqlMissing?: boolean}> {
  const acceptedAt = acceptedAtIso || new Date().toISOString();
  markLocalTermsAccepted(acceptedAt);

  if (!isSupabaseConfigured || !ownerId) {
    return {synced: false, acceptedAt};
  }

  const updatePayload = {
    termos_aceitos: true,
    termos_aceitos_em: acceptedAt,
    termos_versao: TERMS_VERSION,
  };

  try {
    if (assinatura?.id) {
      const {error} = await supabase
        .from('assinaturas_saas')
        .update(updatePayload)
        .eq('id', assinatura.id);
      if (!error) {
        clearPendingTermsSync();
        return {synced: true, acceptedAt};
      }
      if (['42703', 'PGRST204'].includes(error.code || '')) {
        return {synced: false, acceptedAt, sqlMissing: true};
      }
    }

    const {data: updatedRows, error: ownerErr} = await supabase
      .from('assinaturas_saas')
      .update(updatePayload)
      .eq('owner_user_id', ownerId)
      .select('id');

    if (!ownerErr && updatedRows && updatedRows.length > 0) {
      clearPendingTermsSync();
      return {synced: true, acceptedAt};
    }

    if (ownerErr && ['42703', 'PGRST204'].includes(ownerErr.code || '')) {
      return {synced: false, acceptedAt, sqlMissing: true};
    }

    // Fallback for legacy schemas using user_id on assinaturas_saas
    const {error: legacyErr} = await supabase
      .from('assinaturas_saas')
      .update(updatePayload)
      .eq('user_id', ownerId);

    if (!legacyErr) {
      clearPendingTermsSync();
      return {synced: true, acceptedAt};
    }

    return {synced: false, acceptedAt};
  } catch {
    return {synced: false, acceptedAt};
  }
}
