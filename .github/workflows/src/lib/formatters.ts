import type {
  OrdemServico,
  OsPrioridade,
  StatusOsCategoria,
  StatusOsConfig,
  TransacaoFinanceira,
} from '../types/database';

export function formatCurrency(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number.isFinite(num) ? num : 0);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  // Handle YYYY-MM-DD without timezone drift
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-');
    return `${d}/${m}/${y}`;
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR').format(d);
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(d);
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function extractErrorMessage(err: unknown): string {
  if (!err) return 'Erro inesperado ao processar solicitação.';
  if (typeof err === 'string') return err;
  const anyErr = err as {message?: string; code?: string; details?: string; hint?: string};
  const msg = anyErr.message || '';
  const lowerMsg = msg.toLowerCase();
  if (lowerMsg.includes('bloqueada') || lowerMsg.includes('assinatura')) {
    return 'Esta função está bloqueada porque a assinatura da oficina está vencida. Contacte o suporte.';
  }
  if (msg.includes('Limite máximo de 4')) {
    return 'Limite máximo de 4 acessos de funcionários por oficina atingido.';
  }
  const parts = [anyErr.message, anyErr.details, anyErr.hint].filter(
    (part): part is string => Boolean(part && part.trim()),
  );
  if (parts.length > 0) {
    return anyErr.code ? `[${anyErr.code}] ${parts.join(' — ')}` : parts.join(' — ');
  }
  return 'Erro ao comunicar com o banco de dados.';
}

export interface OsStatusMetaItem {
  label: string;
  shortLabel: string;
  colorClass: string;
  kanbanVisible: boolean;
  categoria: StatusOsCategoria;
}

export const OS_STATUS_META: Record<string, OsStatusMetaItem> = {
  ABERTA: {
    label: 'Aberta',
    shortLabel: 'Aberta',
    colorClass: 'bg-white text-zinc-950 border-blue-300 dark:bg-zinc-950 dark:text-white dark:border-blue-800',
    kanbanVisible: true,
    categoria: 'ANDAMENTO',
  },
  EM_ANALISE: {
    label: 'Em Análise',
    shortLabel: 'Em Análise',
    colorClass: 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/70 dark:text-blue-200 dark:border-blue-800',
    kanbanVisible: true,
    categoria: 'ANDAMENTO',
  },
  AGUARDANDO_PECA: {
    label: 'Aguardando Peça',
    shortLabel: 'Aguard. Peça',
    colorClass: 'bg-blue-50 text-blue-900 border-blue-300 dark:bg-blue-950/70 dark:text-blue-200 dark:border-blue-700',
    kanbanVisible: true,
    categoria: 'ANDAMENTO',
  },
  AGUARDANDO_PECA_FABRICA: {
    label: 'Aguard. Peça Fábrica',
    shortLabel: 'Peça Fábrica',
    colorClass: 'bg-blue-50 text-blue-900 border-blue-300 dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-800',
    kanbanVisible: false,
    categoria: 'ANDAMENTO',
  },
  AGUARDANDO_VALIDACAO_FABRICANTE: {
    label: 'Valid. Fabricante',
    shortLabel: 'Valid. Fabr.',
    colorClass: 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
    kanbanVisible: false,
    categoria: 'ANDAMENTO',
  },
  AUDITORIA_FABRICA: {
    label: 'Auditoria Fábrica',
    shortLabel: 'Auditoria',
    colorClass: 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
    kanbanVisible: false,
    categoria: 'ANDAMENTO',
  },
  APROVADA: {
    label: 'Aprovada',
    shortLabel: 'Aprovada',
    colorClass: 'bg-blue-600 text-white border-blue-600 dark:bg-blue-600 dark:text-white dark:border-blue-500',
    kanbanVisible: true,
    categoria: 'ANDAMENTO',
  },
  PRONTA: {
    label: 'Pronta p/ Retirada',
    shortLabel: 'Pronta',
    colorClass: 'bg-zinc-950 text-white border-zinc-950 dark:bg-white dark:text-zinc-950 dark:border-white',
    kanbanVisible: true,
    categoria: 'ANDAMENTO',
  },
  AGUARDANDO_PAGAMENTO: {
    label: 'Aguardando pagamento',
    shortLabel: 'Aguardando pagamento',
    colorClass: 'bg-blue-50 text-blue-900 border-blue-300 dark:bg-blue-950/70 dark:text-blue-200 dark:border-blue-700',
    kanbanVisible: true,
    categoria: 'FINANCEIRO',
  },
  FINALIZADO_AGUARDANDO_PAGAMENTO: {
    label: 'Finalizado, aguardando pagamento',
    shortLabel: 'Finalizado, aguard. pgto',
    colorClass: 'bg-zinc-950 text-blue-200 border-blue-600 dark:bg-zinc-950 dark:text-blue-200 dark:border-blue-500',
    kanbanVisible: true,
    categoria: 'FINANCEIRO',
  },
  PAGO_RETIRADA_PENDENTE: {
    label: 'Pago, retirada pendente',
    shortLabel: 'Pago, retirada pendente',
    colorClass: 'bg-blue-600 text-white border-blue-600 dark:bg-blue-600 dark:text-white dark:border-blue-500',
    kanbanVisible: true,
    categoria: 'FINANCEIRO',
  },
  FINALIZADO_PAGO_ENTREGUE: {
    label: 'Finalizado, pago, entregue',
    shortLabel: 'Finalizado, pago, entregue',
    colorClass: 'bg-zinc-950 text-white border-blue-500 dark:bg-blue-700 dark:text-white dark:border-blue-400',
    kanbanVisible: true,
    categoria: 'FINANCEIRO',
  },
  ENTREGUE: {
    label: 'Entregue',
    shortLabel: 'Entregue',
    colorClass: 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/70 dark:text-blue-300 dark:border-blue-800',
    kanbanVisible: true,
    categoria: 'FINANCEIRO',
  },
  FINALIZADO: {
    label: 'Finalizado (Retirado e Pago)',
    shortLabel: 'Finalizado',
    colorClass: 'bg-zinc-950 text-white border-blue-600 dark:bg-blue-600 dark:text-white dark:border-blue-500',
    kanbanVisible: true,
    categoria: 'FINANCEIRO',
  },
  ABANDONADO: {
    label: 'Abandonado',
    shortLabel: 'Abandonado',
    colorClass: 'bg-white text-zinc-900 border-zinc-400 dark:bg-zinc-900 dark:text-zinc-200 dark:border-zinc-700',
    kanbanVisible: false,
    categoria: 'ANDAMENTO',
  },
};

export interface DefaultOsStatusDef {
  codigo: string;
  nome: string;
  categoria: StatusOsCategoria;
  cor: 'blue' | 'black' | 'light_blue' | 'outline_blue';
  ordem: number;
}

export const DEFAULT_OS_STATUS_LIST: DefaultOsStatusDef[] = [
  {codigo: 'ABERTA', nome: 'Aberta', categoria: 'ANDAMENTO', cor: 'outline_blue', ordem: 10},
  {codigo: 'EM_ANALISE', nome: 'Em Análise', categoria: 'ANDAMENTO', cor: 'light_blue', ordem: 20},
  {codigo: 'AGUARDANDO_PECA', nome: 'Aguardando Peça', categoria: 'ANDAMENTO', cor: 'light_blue', ordem: 30},
  {codigo: 'APROVADA', nome: 'Aprovada', categoria: 'ANDAMENTO', cor: 'blue', ordem: 40},
  {codigo: 'PRONTA', nome: 'Pronta para Retirada', categoria: 'ANDAMENTO', cor: 'black', ordem: 50},
  {codigo: 'AGUARDANDO_PAGAMENTO', nome: 'Aguardando pagamento', categoria: 'FINANCEIRO', cor: 'light_blue', ordem: 60},
  {
    codigo: 'FINALIZADO_AGUARDANDO_PAGAMENTO',
    nome: 'Finalizado, aguardando pagamento',
    categoria: 'FINANCEIRO',
    cor: 'black',
    ordem: 70,
  },
  {codigo: 'PAGO_RETIRADA_PENDENTE', nome: 'Pago, retirada pendente', categoria: 'FINANCEIRO', cor: 'blue', ordem: 80},
  {
    codigo: 'FINALIZADO_PAGO_ENTREGUE',
    nome: 'Finalizado, pago, entregue',
    categoria: 'FINANCEIRO',
    cor: 'black',
    ordem: 90,
  },
  {codigo: 'ENTREGUE', nome: 'Entregue', categoria: 'FINANCEIRO', cor: 'light_blue', ordem: 95},
  {codigo: 'FINALIZADO', nome: 'Finalizado (Retirado e Pago)', categoria: 'FINANCEIRO', cor: 'blue', ordem: 96},
  {codigo: 'ABANDONADO', nome: 'Abandonado', categoria: 'ANDAMENTO', cor: 'outline_blue', ordem: 110},
];

export function getStatusColorClass(cor?: string): string {
  switch (cor) {
    case 'blue':
      return 'bg-blue-600 text-white border-blue-600 dark:bg-blue-600 dark:text-white dark:border-blue-500';
    case 'black':
      return 'bg-zinc-950 text-white border-blue-600 dark:bg-zinc-950 dark:text-white dark:border-blue-500';
    case 'light_blue':
      return 'bg-blue-50 text-blue-900 border-blue-300 dark:bg-blue-950/70 dark:text-blue-200 dark:border-blue-700';
    case 'outline_blue':
    default:
      return 'bg-white text-zinc-950 border-blue-300 dark:bg-zinc-950 dark:text-white dark:border-blue-800';
  }
}

export function buildStatusCodeFromName(nome: string): string {
  return (
    nome
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || `CUSTOM_${Date.now()}`
  );
}

export interface MergedOsStatusOption {
  codigo: string;
  nome: string;
  shortLabel: string;
  categoria: StatusOsCategoria;
  colorClass: string;
  isPadrao: boolean;
  ordem: number;
}

export function getOsStatusOptions(customStatuses: StatusOsConfig[] = []): MergedOsStatusOption[] {
  const map = new Map<string, MergedOsStatusOption>();

  for (const def of DEFAULT_OS_STATUS_LIST) {
    const meta = OS_STATUS_META[def.codigo];
    map.set(def.codigo, {
      codigo: def.codigo,
      nome: def.nome,
      shortLabel: meta?.shortLabel || def.nome,
      categoria: def.categoria,
      colorClass: meta?.colorClass || getStatusColorClass(def.cor),
      isPadrao: true,
      ordem: def.ordem,
    });
  }

  for (const item of customStatuses) {
    if (!item.ativo) continue;
    const meta = OS_STATUS_META[item.codigo];
    map.set(item.codigo, {
      codigo: item.codigo,
      nome: item.nome,
      shortLabel: item.nome,
      categoria: item.categoria,
      colorClass: item.is_padrao && meta ? meta.colorClass : getStatusColorClass(item.cor),
      isPadrao: item.is_padrao,
      ordem: item.ordem ?? 200,
    });
  }

  return Array.from(map.values()).sort((a, b) => a.ordem - b.ordem);
}

export function resolveOsStatusMeta(
  statusValue: string | null | undefined,
  customStatuses: StatusOsConfig[] = [],
): OsStatusMetaItem {
  const raw = (statusValue || 'ABERTA').trim();
  if (OS_STATUS_META[raw]) {
    const customOverride = customStatuses.find((s) => s.codigo === raw);
    if (customOverride) {
      return {
        ...OS_STATUS_META[raw],
        label: customOverride.nome,
        shortLabel: customOverride.nome,
        categoria: customOverride.categoria,
      };
    }
    return OS_STATUS_META[raw];
  }

  const norm = normalizeSearchText(raw);
  const customMatch = customStatuses.find(
    (s) => s.codigo === raw || normalizeSearchText(s.nome) === norm,
  );
  if (customMatch) {
    return {
      label: customMatch.nome,
      shortLabel: customMatch.nome,
      colorClass: getStatusColorClass(customMatch.cor),
      kanbanVisible: true,
      categoria: customMatch.categoria,
    };
  }

  for (const [key, meta] of Object.entries(OS_STATUS_META)) {
    if (normalizeSearchText(meta.label) === norm || normalizeSearchText(key) === norm) {
      return meta;
    }
  }

  return {
    label: raw,
    shortLabel: raw,
    colorClass: getStatusColorClass('outline_blue'),
    kanbanVisible: true,
    categoria: 'ANDAMENTO',
  };
}

export type FinanceiroOsTabKey =
  | 'AGUARDANDO_PAGAMENTO'
  | 'PAGO_RETIRADA_PENDENTE'
  | 'FINALIZADO_PAGO_ENTREGUE';

export function classifyOsFinanceiroTab(
  os: OrdemServico,
  linkedTransacoes: TransacaoFinanceira[] = [],
): FinanceiroOsTabKey | null {
  const raw = (os.status || '').trim();
  const norm = normalizeSearchText(raw);

  if (
    raw === 'AGUARDANDO_PAGAMENTO' ||
    raw === 'FINALIZADO_AGUARDANDO_PAGAMENTO' ||
    norm === 'aguardando pagamento' ||
    norm === 'finalizado, aguardando pagamento' ||
    norm === 'finalizado aguardando pagamento'
  ) {
    return 'AGUARDANDO_PAGAMENTO';
  }

  if (
    raw === 'PAGO_RETIRADA_PENDENTE' ||
    norm === 'pago, retirada pendente' ||
    norm === 'pago retirada pendente'
  ) {
    return 'PAGO_RETIRADA_PENDENTE';
  }

  if (
    raw === 'FINALIZADO_PAGO_ENTREGUE' ||
    raw === 'FINALIZADO' ||
    norm === 'finalizado, pago, entregue' ||
    norm === 'finalizado pago entregue' ||
    norm === 'finalizado (retirado e pago)'
  ) {
    return 'FINALIZADO_PAGO_ENTREGUE';
  }

  if (raw === 'ENTREGUE' || norm === 'entregue') {
    const hasPendingReceivable = linkedTransacoes.some(
      (t) => t.os_id === os.id && t.tipo === 'RECEBER' && t.status === 'PENDENTE',
    );
    return hasPendingReceivable ? 'AGUARDANDO_PAGAMENTO' : 'FINALIZADO_PAGO_ENTREGUE';
  }

  return null;
}

export function isOsPaidStatus(status: string | null | undefined): boolean {
  const raw = (status || '').trim();
  const norm = normalizeSearchText(raw);
  return (
    raw === 'PAGO_RETIRADA_PENDENTE' ||
    raw === 'FINALIZADO_PAGO_ENTREGUE' ||
    raw === 'FINALIZADO' ||
    raw === 'ENTREGUE' ||
    norm === 'pago, retirada pendente' ||
    norm === 'pago retirada pendente' ||
    norm === 'finalizado, pago, entregue' ||
    norm === 'finalizado pago entregue'
  );
}

export function isOsFinancialStatus(
  status: string | null | undefined,
  customStatuses: StatusOsConfig[] = [],
): boolean {
  const raw = (status || '').trim();
  const norm = normalizeSearchText(raw);
  if (
    raw === 'AGUARDANDO_PAGAMENTO' ||
    raw === 'FINALIZADO_AGUARDANDO_PAGAMENTO' ||
    raw === 'PAGO_RETIRADA_PENDENTE' ||
    raw === 'FINALIZADO_PAGO_ENTREGUE' ||
    raw === 'ENTREGUE' ||
    raw === 'FINALIZADO' ||
    norm === 'aguardando pagamento' ||
    norm === 'finalizado, aguardando pagamento' ||
    norm === 'pago, retirada pendente' ||
    norm === 'finalizado, pago, entregue'
  ) {
    return true;
  }
  const match = customStatuses.find(
    (s) => s.codigo === raw || normalizeSearchText(s.nome) === norm,
  );
  return match?.categoria === 'FINANCEIRO';
}

export const OS_PRIORIDADE_META: Record<OsPrioridade, {label: string; className: string}> = {
  BAIXA: {label: 'Baixa', className: 'text-zinc-600 dark:text-zinc-400'},
  NORMAL: {label: 'Normal', className: 'text-blue-700 dark:text-blue-400'},
  ALTA: {label: 'Alta', className: 'text-blue-900 dark:text-blue-300 font-semibold'},
  URGENTE: {label: 'Urgente', className: 'text-red-600 dark:text-red-400 font-semibold'},
};

/**
 * Generates an EMV-Co PIX "Copia e Cola" BR Code with valid CRC16-CCITT.
 */
export function buildPixPayload(params: {
  chave: string;
  nomeRecebedor: string;
  cidade: string;
  valor?: number;
  txid?: string;
}): string {
  const cleanText = (str: string, maxLen: number) =>
    str
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9 ]/g, '')
      .trim()
      .slice(0, maxLen) || 'RTERP';

  const tlv = (id: string, val: string) => {
    const len = String(val.length).padStart(2, '0');
    return `${id}${len}${val}`;
  };

  const gui = tlv('00', 'br.gov.bcb.pix');
  const key = tlv('01', params.chave.trim());
  const merchantAccount = tlv('26', `${gui}${key}`);

  const payloadParts = [
    tlv('00', '01'),
    merchantAccount,
    tlv('52', '0000'),
    tlv('53', '986'),
  ];

  if (params.valor && params.valor > 0) {
    payloadParts.push(tlv('54', params.valor.toFixed(2)));
  }

  payloadParts.push(tlv('58', 'BR'));
  payloadParts.push(tlv('59', cleanText(params.nomeRecebedor, 25).toUpperCase()));
  payloadParts.push(tlv('60', cleanText(params.cidade, 15).toUpperCase()));
  payloadParts.push(tlv('62', tlv('05', cleanText(params.txid || 'RTERP', 25) || '***')));
  const withoutCrc = `${payloadParts.join('')}6304`;

  let crc = 0xffff;
  for (let i = 0; i < withoutCrc.length; i++) {
    crc ^= withoutCrc.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }

  return `${withoutCrc}${crc.toString(16).toUpperCase().padStart(4, '0')}`;
}

export const METER_SALE_MARKER = '[VENDA:METRO]';

export function isProductByMeter(
  item?: {descricao_detalhada?: string | null; nome?: string | null} | null,
): boolean {
  if (!item) return false;
  const desc = item.descricao_detalhada || '';
  return desc.includes(METER_SALE_MARKER) || desc.includes('[POR METRO]');
}

export function stripMeterMarker(desc?: string | null): string {
  if (!desc) return '';
  return desc
    .replace(/\[VENDA:METRO\]/g, '')
    .replace(/\[POR METRO\]/g, '')
    .trim();
}

export function applyMeterMarker(desc: string, byMeter: boolean): string {
  const clean = stripMeterMarker(desc);
  if (!byMeter) return clean;
  return clean ? `${clean}\n${METER_SALE_MARKER}` : METER_SALE_MARKER;
}

export function formatMetersNumber(qty: number): string {
  if (!Number.isFinite(qty)) return '0';
  if (Number.isInteger(qty)) return String(qty);
  return qty.toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
}

export function formatQuantityWithUnit(qty: number, byMeter: boolean): string {
  return byMeter ? `${formatMetersNumber(qty)} m` : `${qty} un.`;
}

export function normalizeSearchText(value?: string | null): string {
  if (!value) return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseDecimalInput(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? Math.round(raw * 100) / 100 : 0;
  }
  const str = String(raw || '').trim();
  if (!str) return 0;
  // Support Brazilian comma ("100,50" or "1.200,50") and standard dot ("100.50")
  const hasComma = str.includes(',');
  const cleaned = hasComma
    ? str.replace(/\./g, '').replace(',', '.').replace(/[^0-9.]/g, '')
    : str.replace(/[^0-9.]/g, '');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) / 100 : 0;
}

export function formatMixedPaymentLabel(params: {
  pix: number;
  dinheiro: number;
  cartao: number;
  fallbackForma?: string;
}): string {
  const parts: Array<{key: string; label: string; value: number}> = [];
  if (params.pix > 0) parts.push({key: 'PIX', label: 'Pix', value: params.pix});
  if (params.dinheiro > 0) parts.push({key: 'DINHEIRO', label: 'Dinheiro', value: params.dinheiro});
  if (params.cartao > 0) parts.push({key: 'CARTAO', label: 'Cartão', value: params.cartao});

  if (parts.length === 0) return params.fallbackForma || 'PIX';
  if (parts.length === 1) return parts[0].key;

  const details = parts.map((p) => `${p.label}: ${formatCurrency(p.value)}`).join(' + ');
  return `Misto (${details})`;
}

export function isSchemaColumnMissingError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as {code?: string; message?: string};
  const msg = (anyErr.message || '').toLowerCase();
  return (
    anyErr.code === 'PGRST204' ||
    anyErr.code === '42703' ||
    (msg.includes('column') && (msg.includes('schema cache') || msg.includes('does not exist')))
  );
}

