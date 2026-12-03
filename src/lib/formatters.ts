import type {OsPrioridade, OsStatus} from '../types/database';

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

export const OS_STATUS_META: Record<
  OsStatus,
  {label: string; shortLabel: string; colorClass: string; kanbanVisible: boolean}
> = {
  ABERTA: {
    label: 'Aberta',
    shortLabel: 'Aberta',
    colorClass: 'bg-zinc-100 text-zinc-950 border-zinc-300 dark:bg-zinc-900 dark:text-white dark:border-zinc-700',
    kanbanVisible: true,
  },
  EM_ANALISE: {
    label: 'Em Análise',
    shortLabel: 'Em Análise',
    colorClass: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/70 dark:text-blue-300 dark:border-blue-800',
    kanbanVisible: true,
  },
  AGUARDANDO_PECA: {
    label: 'Aguardando Peça',
    shortLabel: 'Aguard. Peça',
    colorClass: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    kanbanVisible: true,
  },
  AGUARDANDO_PECA_FABRICA: {
    label: 'Aguard. Peça Fábrica',
    shortLabel: 'Peça Fábrica',
    colorClass: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    kanbanVisible: false,
  },
  AGUARDANDO_VALIDACAO_FABRICANTE: {
    label: 'Valid. Fabricante',
    shortLabel: 'Valid. Fabr.',
    colorClass: 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
    kanbanVisible: false,
  },
  AUDITORIA_FABRICA: {
    label: 'Auditoria Fábrica',
    shortLabel: 'Auditoria',
    colorClass: 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
    kanbanVisible: false,
  },
  APROVADA: {
    label: 'Aprovada',
    shortLabel: 'Aprovada',
    colorClass: 'bg-blue-600 text-white border-blue-600 dark:bg-blue-600 dark:text-white dark:border-blue-500',
    kanbanVisible: true,
  },
  PRONTA: {
    label: 'Pronta p/ Retirada',
    shortLabel: 'Pronta',
    colorClass: 'bg-zinc-950 text-white border-zinc-950 dark:bg-white dark:text-zinc-950 dark:border-white',
    kanbanVisible: true,
  },
  ENTREGUE: {
    label: 'Entregue',
    shortLabel: 'Entregue',
    colorClass: 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/70 dark:text-blue-300 dark:border-blue-800',
    kanbanVisible: true,
  },
  FINALIZADO: {
    label: 'Finalizado (Retirado e Pago)',
    shortLabel: 'Finalizado',
    colorClass: 'bg-emerald-600 text-white border-emerald-600 dark:bg-emerald-600 dark:text-white dark:border-emerald-500',
    kanbanVisible: true,
  },
  ABANDONADO: {
    label: 'Abandonado',
    shortLabel: 'Abandonado',
    colorClass: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
    kanbanVisible: false,
  },
};

export const OS_PRIORIDADE_META: Record<OsPrioridade, {label: string; className: string}> = {
  BAIXA: {label: 'Baixa', className: 'text-zinc-600 dark:text-zinc-400'},
  NORMAL: {label: 'Normal', className: 'text-blue-700 dark:text-blue-400'},
  ALTA: {label: 'Alta', className: 'text-amber-700 dark:text-amber-400'},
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

