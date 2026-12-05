import React, {useMemo, useState} from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Calculator,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Lock,
  Pencil,
  Plus,
  Printer,
  Search,
  Share2,
  Trash2,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import type {
  ConfiguracoesOficina,
  OrdemServico,
  OsStatus,
  PecaEstoque,
  StatusOsConfig,
  TransacaoFinanceira,
} from '../types/database';
import {
  classifyOsFinanceiroTab,
  extractErrorMessage,
  type FinanceiroOsTabKey,
  formatCurrency,
  formatDate,
  getOsStatusOptions,
  isOsPaidStatus,
  normalizeSearchText,
  resolveOsStatusMeta,
  todayIsoDate,
} from '../lib/formatters';
import {
  buildNotaServicoTransacaoPdf,
  buildOsPdf,
  sharePdfViaWhatsApp,
  type OsDocumentKind,
  type WhatsAppShareResult,
} from '../lib/pdfShare';
import {supabase} from '../lib/supabase';

interface Props {
  ownerId: string;
  isBlocked: boolean;
  config: ConfiguracoesOficina | null;
  transacoes: TransacaoFinanceira[];
  ordens: OrdemServico[];
  pecas?: PecaEstoque[];
  customStatuses?: StatusOsConfig[];
  onPrintTransacao: (t: TransacaoFinanceira) => void;
  onPrintOs?: (os: OrdemServico, kind?: OsDocumentKind) => void;
  onRefresh: () => Promise<void>;
}

const MS_PER_DAY = 1000 * 60 * 60 * 24;

function getOsWaitingDays(os: OrdemServico): number {
  const refIso = os.data_saida || os.data_entrada;
  if (!refIso) return 0;
  const parsed = new Date(refIso);
  if (Number.isNaN(parsed.getTime())) return 0;
  return Math.max(0, Math.floor((Date.now() - parsed.getTime()) / MS_PER_DAY));
}

function estimateOsPartsCost(
  os: OrdemServico,
  pecas: PecaEstoque[],
  fallbackCostPct: number,
): {cost: number; matchedFromStock: boolean} {
  const valorPecas = Math.max(0, Number(os.valor_pecas || 0));
  if (valorPecas <= 0 && !os.pecas_utilizadas) {
    return {cost: 0, matchedFromStock: false};
  }

  const rawText = (os.pecas_utilizadas || '').trim();
  if (rawText && pecas.length > 0) {
    let matchedCost = 0;
    let matchedCount = 0;

    // Parse entries such as "30 m × Fio Aço Inox, 2 un. × Conector BNC" or plain names
    const segments = rawText
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const seg of segments) {
      const qtyMatch = seg.match(/^(\d+(?:[.,]\d+)?)\s*(?:m|un\.?|x)?\s*[×x]?\s*(.+)$/i);
      const qty = qtyMatch ? Math.max(0.01, Number(qtyMatch[1].replace(',', '.')) || 1) : 1;
      const itemNameNorm = normalizeSearchText(qtyMatch ? qtyMatch[2] : seg);
      if (!itemNameNorm || itemNameNorm.length < 2) continue;

      const stockMatch = pecas.find((p) => {
        const pNorm = normalizeSearchText(p.nome);
        return pNorm === itemNameNorm || pNorm.includes(itemNameNorm) || itemNameNorm.includes(pNorm);
      });

      if (stockMatch) {
        matchedCount += 1;
        matchedCost += qty * Math.max(0, Number(stockMatch.preco_custo || 0));
      }
    }

    if (matchedCount > 0) {
      return {
        cost: Math.round(matchedCost * 100) / 100,
        matchedFromStock: true,
      };
    }
  }

  const pct = Math.min(100, Math.max(0, fallbackCostPct)) / 100;
  return {
    cost: Math.round(valorPecas * pct * 100) / 100,
    matchedFromStock: false,
  };
}

export const FinanceiroView: React.FC<Props> = ({
  ownerId,
  isBlocked,
  config,
  transacoes,
  ordens,
  pecas = [],
  customStatuses = [],
  onPrintTransacao,
  onPrintOs,
  onRefresh,
}) => {
  const [financeiroSection, setFinanceiroSection] = useState<'OS' | 'CAIXA'>('OS');
  const [osTab, setOsTab] = useState<FinanceiroOsTabKey>('AGUARDANDO_PAGAMENTO');
  const [osSearch, setOsSearch] = useState('');
  const [profitScope, setProfitScope] = useState<'TODAS' | 'PAGAS' | 'PENDENTES'>('TODAS');
  const [fallbackPartsCostPct, setFallbackPartsCostPct] = useState('50');

  const [escopoFilter, setEscopoFilter] = useState<'TODOS' | 'LOJA' | 'PESSOAL'>('LOJA');
  const [tipoFilter, setTipoFilter] = useState<'TODOS' | 'RECEBER' | 'PAGAR'>('TODOS');
  const [statusFilter, setStatusFilter] = useState<'TODOS' | 'PENDENTE' | 'PAGO'>('TODOS');
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TransacaoFinanceira | null>(null);
  const [linkedOsStatus, setLinkedOsStatus] = useState<OsStatus>('ABERTA');
  const [descricao, setDescricao] = useState('');
  const [categoria, setCategoria] = useState('Serviços / Reparo');
  const [tipo, setTipo] = useState<'RECEBER' | 'PAGAR'>('RECEBER');
  const [escopo, setEscopo] = useState<'LOJA' | 'PESSOAL'>('LOJA');
  const [status, setStatus] = useState<'PENDENTE' | 'PAGO'>('PAGO');
  const [valor, setValor] = useState('');
  const [formaPagamento, setFormaPagamento] = useState('PIX');
  const [dataVencimento, setDataVencimento] = useState(todayIsoDate());
  const [dataPagamento, setDataPagamento] = useState(todayIsoDate());
  const [isContaFixa, setIsContaFixa] = useState(false);
  const [observacoes, setObservacoes] = useState('');
  const [saving, setSaving] = useState(false);
  const [updatingOsId, setUpdatingOsId] = useState<string | null>(null);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [shareFeedback, setShareFeedback] = useState<WhatsAppShareResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const statusOptions = useMemo(() => getOsStatusOptions(customStatuses), [customStatuses]);

  const ordensById = useMemo(() => {
    const map = new Map<string, OrdemServico>();
    ordens.forEach((o) => map.set(o.id, o));
    return map;
  }, [ordens]);

  const transacoesByOsId = useMemo(() => {
    const map = new Map<string, TransacaoFinanceira[]>();
    transacoes.forEach((t) => {
      if (!t.os_id) return;
      const arr = map.get(t.os_id) || [];
      arr.push(t);
      map.set(t.os_id, arr);
    });
    return map;
  }, [transacoes]);

  // Classify OS into the 3 Financeiro tabs
  const osBuckets = useMemo(() => {
    const aguardando: OrdemServico[] = [];
    const pagaRetirada: OrdemServico[] = [];
    const finalizada: OrdemServico[] = [];

    for (const os of ordens) {
      const linkedTrans = transacoesByOsId.get(os.id) || [];
      let bucket = classifyOsFinanceiroTab(os, linkedTrans);

      // If OS is linked in financeiro or custom FIN status without matching standard string, route via transaction status
      if (!bucket && linkedTrans.length > 0) {
        const hasPending = linkedTrans.some((t) => t.tipo === 'RECEBER' && t.status === 'PENDENTE');
        bucket = hasPending ? 'AGUARDANDO_PAGAMENTO' : 'FINALIZADO_PAGO_ENTREGUE';
      } else if (!bucket) {
        const meta = resolveOsStatusMeta(os.status, customStatuses);
        if (meta.categoria === 'FINANCEIRO') {
          bucket = isOsPaidStatus(os.status) ? 'FINALIZADO_PAGO_ENTREGUE' : 'AGUARDANDO_PAGAMENTO';
        }
      }

      if (bucket === 'AGUARDANDO_PAGAMENTO') {
        aguardando.push(os);
      } else if (bucket === 'PAGO_RETIRADA_PENDENTE') {
        pagaRetirada.push(os);
      } else if (bucket === 'FINALIZADO_PAGO_ENTREGUE') {
        finalizada.push(os);
      }
    }

    return {aguardando, pagaRetirada, finalizada};
  }, [ordens, transacoesByOsId, customStatuses]);

  const overdueAwaitingCount = useMemo(
    () => osBuckets.aguardando.filter((os) => getOsWaitingDays(os) > 30).length,
    [osBuckets.aguardando],
  );

  const totalOsAguardandoPagamento = useMemo(
    () => osBuckets.aguardando.reduce((sum, os) => sum + Number(os.valor_total || 0), 0),
    [osBuckets.aguardando],
  );

  // Automatic Profit Calculator (exclusively in Financeiro)
  const profitSummary = useMemo(() => {
    let sourceList: OrdemServico[] = [];
    if (profitScope === 'PENDENTES') {
      sourceList = osBuckets.aguardando;
    } else if (profitScope === 'PAGAS') {
      sourceList = [...osBuckets.pagaRetirada, ...osBuckets.finalizada];
    } else {
      sourceList = [...osBuckets.aguardando, ...osBuckets.pagaRetirada, ...osBuckets.finalizada];
    }

    const fallbackPctNum = Math.min(100, Math.max(0, Number(fallbackPartsCostPct) || 0));

    let brutoServicos = 0;
    let brutoPecas = 0;
    let custoPecas = 0;
    let comissoes = 0;
    let descontos = 0;
    let matchedStockCount = 0;

    for (const os of sourceList) {
      const maoObra = Math.max(0, Number(os.valor_mao_obra || 0));
      const vPecas = Math.max(0, Number(os.valor_pecas || 0));
      const desc = Math.max(0, Number(os.desconto || 0));
      const totalOs = Math.max(0, Number(os.valor_total || 0));
      const comPct = Math.min(100, Math.max(0, Number(os.comissao_percentual || 0)));

      brutoServicos += maoObra;
      brutoPecas += vPecas;
      descontos += desc;
      comissoes += (totalOs * comPct) / 100;

      const {cost, matchedFromStock} = estimateOsPartsCost(os, pecas, fallbackPctNum);
      custoPecas += cost;
      if (matchedFromStock) matchedStockCount += 1;
    }

    const lucroPecas = brutoPecas - custoPecas;
    const lucroServicos = brutoServicos - comissoes - descontos;
    const lucroLiquidoTotal = lucroPecas + lucroServicos;
    const faturamentoOsTotal = brutoServicos + brutoPecas - descontos;

    return {
      osCount: sourceList.length,
      matchedStockCount,
      brutoServicos,
      brutoPecas,
      custoPecas,
      comissoes,
      descontos,
      lucroPecas,
      lucroServicos,
      lucroLiquidoTotal,
      faturamentoOsTotal,
    };
  }, [osBuckets, profitScope, pecas, fallbackPartsCostPct]);

  const activeTabOsList = useMemo(() => {
    const base =
      osTab === 'AGUARDANDO_PAGAMENTO'
        ? osBuckets.aguardando
        : osTab === 'PAGO_RETIRADA_PENDENTE'
          ? osBuckets.pagaRetirada
          : osBuckets.finalizada;

    const q = normalizeSearchText(osSearch);
    if (!q) return base;
    return base.filter(
      (os) =>
        String(os.numero_os).includes(q) ||
        normalizeSearchText(os.cliente_nome).includes(q) ||
        normalizeSearchText(os.equipamento).includes(q) ||
        normalizeSearchText(os.tecnico_nome).includes(q),
    );
  }, [osBuckets, osTab, osSearch]);

  const scopedList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transacoes.filter((t) => {
      if (escopoFilter !== 'TODOS' && t.escopo !== escopoFilter) return false;
      if (tipoFilter !== 'TODOS' && t.tipo !== tipoFilter) return false;
      if (statusFilter !== 'TODOS' && t.status !== statusFilter) return false;
      if (!q) return true;
      const linkedOs = t.os_id ? ordensById.get(t.os_id) : undefined;
      return (
        t.descricao.toLowerCase().includes(q) ||
        t.categoria.toLowerCase().includes(q) ||
        (t.forma_pagamento || '').toLowerCase().includes(q) ||
        (linkedOs ? String(linkedOs.numero_os).includes(q) : false)
      );
    });
  }, [transacoes, escopoFilter, tipoFilter, statusFilter, search, ordensById]);

  const totals = useMemo(() => {
    const base = transacoes.filter((t) => escopoFilter === 'TODOS' || t.escopo === escopoFilter);
    const recebido = base
      .filter((t) => t.tipo === 'RECEBER' && t.status === 'PAGO')
      .reduce((s, t) => s + Number(t.valor || 0), 0);
    const pago = base
      .filter((t) => t.tipo === 'PAGAR' && t.status === 'PAGO')
      .reduce((s, t) => s + Number(t.valor || 0), 0);
    const aReceber = base
      .filter((t) => t.tipo === 'RECEBER' && t.status === 'PENDENTE')
      .reduce((s, t) => s + Number(t.valor || 0), 0);
    const aPagar = base
      .filter((t) => t.tipo === 'PAGAR' && t.status === 'PENDENTE')
      .reduce((s, t) => s + Number(t.valor || 0), 0);
    return {recebido, pago, saldo: recebido - pago, aReceber, aPagar};
  }, [transacoes, escopoFilter]);

  const syncTransactionForOs = async (os: OrdemServico, nextStatus: OsStatus) => {
    const isPaid = isOsPaidStatus(nextStatus);
    const statusLabel = resolveOsStatusMeta(nextStatus, customStatuses).label;
    const {data: existingFin} = await supabase
      .from('transacoes_financeiras')
      .select('id')
      .eq('os_id', os.id)
      .eq('tipo', 'RECEBER')
      .limit(1)
      .maybeSingle();

    if (existingFin) {
      const {error: finErr} = await supabase
        .from('transacoes_financeiras')
        .update({
          status: isPaid ? 'PAGO' : 'PENDENTE',
          data_pagamento: isPaid ? todayIsoDate() : null,
          valor: Number(os.valor_total || 0),
          observacoes: `Atualizado pelo Financeiro (${statusLabel})`,
        })
        .eq('id', existingFin.id);
      if (finErr) throw finErr;
    } else if (Number(os.valor_total || 0) > 0) {
      const {error: finInErr} = await supabase.from('transacoes_financeiras').insert({
        user_id: ownerId,
        os_id: os.id,
        descricao: `OS #${os.numero_os} - ${os.cliente_nome}`,
        categoria: 'Serviços / Reparo',
        tipo: 'RECEBER',
        escopo: 'LOJA',
        status: isPaid ? 'PAGO' : 'PENDENTE',
        valor: Number(os.valor_total || 0),
        forma_pagamento: 'PIX',
        data_vencimento: todayIsoDate(),
        data_pagamento: isPaid ? todayIsoDate() : null,
        is_conta_fixa: false,
        observacoes: `Lançamento vinculado à OS #${os.numero_os} (${statusLabel})`,
      });
      if (finInErr) throw finInErr;
    }
  };

  const handleOsStatusUpdateFromFinanceiro = async (os: OrdemServico, nextStatus: OsStatus) => {
    if (isBlocked) return;
    setUpdatingOsId(os.id);
    setError(null);
    try {
      const isPaid = isOsPaidStatus(nextStatus);
      const {error: osErr} = await supabase
        .from('ordens_servico')
        .update({
          status: nextStatus,
          data_saida: isPaid ? os.data_saida || new Date().toISOString() : os.data_saida,
        })
        .eq('id', os.id);
      if (osErr) throw osErr;

      await syncTransactionForOs(os, nextStatus);
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setUpdatingOsId(null);
    }
  };

  const handleShareOsFromFinanceiro = async (os: OrdemServico) => {
    setSharingId(os.id);
    setError(null);
    setShareFeedback(null);
    try {
      const kind: OsDocumentKind = isOsPaidStatus(os.status) ? 'nota_servico' : 'os';
      const {doc, fileName, message} = await buildOsPdf(os, config, kind);
      const result = await sharePdfViaWhatsApp({
        doc,
        fileName,
        phone: os.cliente_telefone,
        message,
      });
      if (result.method !== 'cancelled') {
        setShareFeedback(result);
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSharingId(null);
    }
  };

  const handleShareNotaServico = async (t: TransacaoFinanceira) => {
    setSharingId(t.id);
    setError(null);
    setShareFeedback(null);
    try {
      const linkedOs = t.os_id ? ordensById.get(t.os_id) || null : null;
      const {doc, fileName, message} = await buildNotaServicoTransacaoPdf(t, config, linkedOs);
      const result = await sharePdfViaWhatsApp({
        doc,
        fileName,
        phone: linkedOs?.cliente_telefone,
        message,
      });
      if (result.method !== 'cancelled') {
        setShareFeedback(result);
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSharingId(null);
    }
  };

  const openCreate = () => {
    setEditing(null);
    setLinkedOsStatus('ABERTA');
    setDescricao('');
    setCategoria('Serviços / Reparo');
    setTipo('RECEBER');
    setEscopo(escopoFilter === 'PESSOAL' ? 'PESSOAL' : 'LOJA');
    setStatus('PAGO');
    setValor('');
    setFormaPagamento('PIX');
    setDataVencimento(todayIsoDate());
    setDataPagamento(todayIsoDate());
    setIsContaFixa(false);
    setObservacoes('');
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (t: TransacaoFinanceira) => {
    setEditing(t);
    const linked = t.os_id ? ordensById.get(t.os_id) : undefined;
    setLinkedOsStatus(linked?.status || 'ABERTA');
    setDescricao(t.descricao);
    setCategoria(t.categoria);
    setTipo(t.tipo);
    setEscopo(t.escopo);
    setStatus(t.status);
    setValor(String(t.valor));
    setFormaPagamento(t.forma_pagamento || 'PIX');
    setDataVencimento(t.data_vencimento || todayIsoDate());
    setDataPagamento(t.data_pagamento || todayIsoDate());
    setIsContaFixa(t.is_conta_fixa);
    setObservacoes(t.observacoes || '');
    setError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        user_id: ownerId,
        descricao: descricao.trim(),
        categoria: categoria.trim() || 'Geral',
        tipo,
        escopo,
        status,
        valor: Math.max(0, Number(valor) || 0),
        forma_pagamento: formaPagamento,
        data_vencimento: dataVencimento,
        data_pagamento: status === 'PAGO' ? dataPagamento || todayIsoDate() : null,
        is_conta_fixa: isContaFixa,
        observacoes: observacoes.trim(),
      };
      if (editing) {
        const {error: upErr} = await supabase
          .from('transacoes_financeiras')
          .update(payload)
          .eq('id', editing.id);
        if (upErr) throw upErr;

        if (editing.os_id) {
          const linked = ordensById.get(editing.os_id);
          if (linked && linked.status !== linkedOsStatus) {
            const isPaid = isOsPaidStatus(linkedOsStatus);
            const {error: osUpErr} = await supabase
              .from('ordens_servico')
              .update({
                status: linkedOsStatus,
                data_saida: isPaid ? linked.data_saida || new Date().toISOString() : linked.data_saida,
              })
              .eq('id', linked.id);
            if (osUpErr) throw osUpErr;
          }
        }
      } else {
        const {error: inErr} = await supabase.from('transacoes_financeiras').insert(payload);
        if (inErr) throw inErr;
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (t: TransacaoFinanceira) => {
    setError(null);
    const nextStatus = t.status === 'PAGO' ? 'PENDENTE' : 'PAGO';
    try {
      const {error: upErr} = await supabase
        .from('transacoes_financeiras')
        .update({
          status: nextStatus,
          data_pagamento: nextStatus === 'PAGO' ? todayIsoDate() : null,
        })
        .eq('id', t.id);
      if (upErr) throw upErr;
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleLinkedOsStatusChange = async (
    t: TransacaoFinanceira,
    linkedOs: OrdemServico,
    nextStatus: OsStatus,
  ) => {
    setUpdatingOsId(linkedOs.id);
    setError(null);
    try {
      const isPaid = isOsPaidStatus(nextStatus);
      const {error: osErr} = await supabase
        .from('ordens_servico')
        .update({
          status: nextStatus,
          data_saida: isPaid ? linkedOs.data_saida || new Date().toISOString() : linkedOs.data_saida,
        })
        .eq('id', linkedOs.id);
      if (osErr) throw osErr;

      const {error: finErr} = await supabase
        .from('transacoes_financeiras')
        .update({
          status: isPaid ? 'PAGO' : 'PENDENTE',
          data_pagamento: isPaid ? todayIsoDate() : null,
        })
        .eq('id', t.id);
      if (finErr) throw finErr;

      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setUpdatingOsId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      const {error: delErr} = await supabase.from('transacoes_financeiras').delete().eq('id', id);
      if (delErr) throw delErr;
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  return (
    <div className="space-y-5">
      {/* EXCLUSIVE TOP FINANCEIRO INDICATORS: Total Aguardando Pagamento + Calculadora de Lucro */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Card: Soma total de OS aguardando pagamento */}
        <div className="xl:col-span-4 rounded-xl border border-blue-700 bg-zinc-950 text-white p-5 flex flex-col justify-between gap-4 shadow-sm">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-300 uppercase tracking-wide">
                <Clock className="w-4 h-4 text-blue-400" />
                <span>Total OS Aguardando Pagamento</span>
              </span>
              <span className="px-2 py-0.5 rounded-md bg-blue-600 text-white text-[11px] font-mono tabular-nums font-bold">
                {osBuckets.aguardando.length} OS
              </span>
            </div>
            <p className="text-3xl font-display font-bold font-mono tabular-nums text-white">
              {formatCurrency(totalOsAguardandoPagamento)}
            </p>
            <p className="text-xs text-blue-200/80">
              Valor pendente de OS que ainda falta entrar no caixa da assistência.
            </p>
          </div>

          <div className="pt-3 border-t border-blue-900/70 flex items-center justify-between text-xs">
            <span className="text-zinc-300">
              {overdueAwaitingCount > 0 ? (
                <span className="inline-flex items-center gap-1.5 text-red-400 font-semibold">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{overdueAwaitingCount} OS há +30 dias em atraso</span>
                </span>
              ) : (
                <span className="text-blue-300">Nenhuma OS com atraso +30 dias</span>
              )}
            </span>
            <button
              type="button"
              onClick={() => {
                setFinanceiroSection('OS');
                setOsTab('AGUARDANDO_PAGAMENTO');
              }}
              className="text-xs font-semibold text-blue-400 hover:underline cursor-pointer"
            >
              Ver lista →
            </button>
          </div>
        </div>

        {/* Card: Calculadora / Resumo de Lucro (Peças & Serviços) */}
        <div className="xl:col-span-8 rounded-xl border border-blue-200/90 dark:border-blue-900/70 bg-white dark:bg-zinc-950 p-5 space-y-4 shadow-[0_1px_2px_rgba(37,99,235,0.06)]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-blue-100 dark:border-blue-900/60">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
                <Calculator className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-zinc-950 dark:text-white">
                  Calculadora / Resumo de Lucro das OS
                </h2>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  Cálculo automático de lucro líquido em peças e serviços ({profitSummary.osCount} OS)
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-blue-50 dark:bg-zinc-900 border border-blue-200 dark:border-blue-900/60">
                {(
                  [
                    {id: 'TODAS', label: 'Todas'},
                    {id: 'PAGAS', label: 'Pagas'},
                    {id: 'PENDENTES', label: 'Pendentes'},
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setProfitScope(item.id)}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                      profitScope === item.id
                        ? 'bg-blue-600 text-white'
                        : 'text-blue-900/80 dark:text-zinc-300 hover:text-blue-600'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-1.5 text-xs text-zinc-700 dark:text-zinc-300 bg-blue-50/70 dark:bg-zinc-900 border border-blue-200 dark:border-blue-900/60 rounded-lg px-2.5 py-1.5">
                <span>Custo padrão peças (%):</span>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={fallbackPartsCostPct}
                  onChange={(e) => setFallbackPartsCostPct(e.target.value)}
                  className="w-12 font-mono text-xs font-bold text-center bg-white dark:bg-zinc-950 border border-blue-200 dark:border-blue-800 rounded px-1 py-0.5 text-zinc-950 dark:text-white"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/30 p-3.5">
              <p className="text-xs font-medium text-blue-900 dark:text-blue-300">
                Lucro Líquido em Peças
              </p>
              <p className="mt-1 text-xl font-display font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
                {formatCurrency(profitSummary.lucroPecas)}
              </p>
              <p className="mt-1 text-[11px] font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                Venda: {formatCurrency(profitSummary.brutoPecas)} · Custo: {formatCurrency(profitSummary.custoPecas)}
              </p>
            </div>

            <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/30 p-3.5">
              <p className="text-xs font-medium text-blue-900 dark:text-blue-300">
                Lucro Líquido em Serviços
              </p>
              <p className="mt-1 text-xl font-display font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
                {formatCurrency(profitSummary.lucroServicos)}
              </p>
              <p className="mt-1 text-[11px] font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                Mão de obra: {formatCurrency(profitSummary.brutoServicos)} · Comissões/Desc:{' '}
                {formatCurrency(profitSummary.comissoes + profitSummary.descontos)}
              </p>
            </div>

            <div className="rounded-xl border border-blue-600 bg-gradient-to-br from-blue-600 to-blue-700 text-white p-3.5">
              <p className="text-xs font-medium text-blue-100">Lucro Líquido Total (OS)</p>
              <p className="mt-1 text-xl font-display font-bold font-mono tabular-nums text-white">
                {formatCurrency(profitSummary.lucroLiquidoTotal)}
              </p>
              <p className="mt-1 text-[11px] font-mono tabular-nums text-blue-100">
                Bruto total: {formatCurrency(profitSummary.faturamentoOsTotal)}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Section Switcher: Gestão de OS (3 Abas) | Fluxo de Caixa e Contas */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="grid grid-cols-2 sm:inline-flex gap-1.5 p-1 rounded-xl bg-white dark:bg-zinc-950 border border-blue-200 dark:border-blue-900/60">
          <button
            type="button"
            onClick={() => setFinanceiroSection('OS')}
            className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              financeiroSection === 'OS'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-zinc-800 dark:text-zinc-200 hover:bg-blue-50 dark:hover:bg-blue-950/50'
            }`}
          >
            <Wrench className="w-4 h-4" />
            <span>Gestão de OS ({osBuckets.aguardando.length + osBuckets.pagaRetirada.length + osBuckets.finalizada.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setFinanceiroSection('CAIXA')}
            className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              financeiroSection === 'CAIXA'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-zinc-800 dark:text-zinc-200 hover:bg-blue-50 dark:hover:bg-blue-950/50'
            }`}
          >
            <Wallet className="w-4 h-4" />
            <span>Fluxo de Caixa e Contas</span>
          </button>
        </div>

        <button
          type="button"
          onClick={openCreate}
          disabled={isBlocked}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer shrink-0 shadow-sm"
        >
          <Plus className="w-4 h-4" />
          <span>Novo Lançamento</span>
        </button>
      </div>

      {error && !modalOpen && (
        <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {shareFeedback && !modalOpen && (
        <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 p-3 text-xs text-blue-950 dark:text-blue-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
            <span>
              {shareFeedback.method === 'native_share'
                ? `PDF "${shareFeedback.fileName}" compartilhado via WhatsApp!`
                : `PDF "${shareFeedback.fileName}" baixado! Anexe o arquivo na conversa do WhatsApp.`}
            </span>
          </div>
          {shareFeedback.method === 'download_and_link' && (
            <a
              href={shareFeedback.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-[11px] font-semibold text-white whitespace-nowrap"
            >
              <span>Abrir WhatsApp</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      )}

      {/* ==================== SECTION 1: OS MANAGEMENT (3 TABS, NO YELLOW CONTAINER) ==================== */}
      {financeiroSection === 'OS' ? (
        <div className="space-y-4">
          {/* Thin subtle dark/blue lock bar at the top (replaces any yellow box completely) */}
          <div className="flex items-center gap-2.5 rounded-xl bg-zinc-950 text-white border border-blue-800/70 px-4 py-2.5 text-xs">
            <Lock className="w-4 h-4 text-blue-400 shrink-0" />
            <span className="font-medium text-blue-100">
              OS Entregues / Concluídas - Status e lançamento bloqueados na tela de OS — gerencie aqui:
            </span>
          </div>

          {/* 3 Responsive Touch Tabs + Search */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 flex-1">
              <button
                type="button"
                onClick={() => setOsTab('AGUARDANDO_PAGAMENTO')}
                className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                  osTab === 'AGUARDANDO_PAGAMENTO'
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                    : 'bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white border-blue-200 dark:border-blue-900/60 hover:border-blue-500'
                }`}
              >
                <span className="text-xs font-semibold">OS Aguardando Pagamento</span>
                <span
                  className={`px-2 py-0.5 rounded-md text-xs font-mono tabular-nums font-bold ${
                    osTab === 'AGUARDANDO_PAGAMENTO'
                      ? 'bg-zinc-950 text-white'
                      : 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300'
                  }`}
                >
                  {osBuckets.aguardando.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setOsTab('PAGO_RETIRADA_PENDENTE')}
                className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                  osTab === 'PAGO_RETIRADA_PENDENTE'
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                    : 'bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white border-blue-200 dark:border-blue-900/60 hover:border-blue-500'
                }`}
              >
                <span className="text-xs font-semibold">OS Paga, Aguardando Retirada</span>
                <span
                  className={`px-2 py-0.5 rounded-md text-xs font-mono tabular-nums font-bold ${
                    osTab === 'PAGO_RETIRADA_PENDENTE'
                      ? 'bg-zinc-950 text-white'
                      : 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300'
                  }`}
                >
                  {osBuckets.pagaRetirada.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setOsTab('FINALIZADO_PAGO_ENTREGUE')}
                className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                  osTab === 'FINALIZADO_PAGO_ENTREGUE'
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                    : 'bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white border-blue-200 dark:border-blue-900/60 hover:border-blue-500'
                }`}
              >
                <span className="text-xs font-semibold">OS Paga, Entregue e Finalizada</span>
                <span
                  className={`px-2 py-0.5 rounded-md text-xs font-mono tabular-nums font-bold ${
                    osTab === 'FINALIZADO_PAGO_ENTREGUE'
                      ? 'bg-zinc-950 text-white'
                      : 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300'
                  }`}
                >
                  {osBuckets.finalizada.length}
                </span>
              </button>
            </div>

            <div className="relative w-full lg:w-72 shrink-0">
              <Search className="w-4 h-4 text-blue-600 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={osSearch}
                onChange={(e) => setOsSearch(e.target.value)}
                placeholder="Buscar OS #, cliente, aparelho..."
                className="w-full min-h-[44px] pl-9 pr-3.5 py-2 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {/* Individual Loose OS Cards (Zero yellow wrapper or yellow border) */}
          {activeTabOsList.length === 0 ? (
            <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-white dark:bg-zinc-950 p-10 text-center text-sm text-zinc-600 dark:text-zinc-400">
              Nenhuma OS encontrada nesta aba financeira.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {activeTabOsList.map((os) => {
                const statusMeta = resolveOsStatusMeta(os.status, customStatuses);
                const waitingDays = getOsWaitingDays(os);
                const isOverdue30 = osTab === 'AGUARDANDO_PAGAMENTO' && waitingDays > 30;
                const {cost: partsCost} = estimateOsPartsCost(
                  os,
                  pecas,
                  Number(fallbackPartsCostPct) || 50,
                );
                const netProfit =
                  Number(os.valor_total || 0) -
                  partsCost -
                  (Number(os.valor_total || 0) * Math.max(0, Number(os.comissao_percentual || 0))) / 100;

                return (
                  <div
                    key={os.id}
                    className="rounded-xl border border-blue-200/80 dark:border-blue-900/70 bg-white dark:bg-zinc-950 p-4 sm:p-5 space-y-3 shadow-[0_1px_2px_rgba(37,99,235,0.05)]"
                  >
                    {/* Overdue > 30 days alert in Tab 1 (discrete dark/blue/red styling — zero yellow) */}
                    {isOverdue30 && (
                      <div className="rounded-lg bg-zinc-950 border border-red-500/80 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-red-400">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span>OS em atraso de pagamento</span>
                        </span>
                        <span className="font-mono tabular-nums text-[11px] font-bold text-white bg-red-600 px-2 py-0.5 rounded">
                          {waitingDays} dias
                        </span>
                      </div>
                    )}

                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-sm text-blue-600 dark:text-blue-400">
                            OS #{os.numero_os}
                          </span>
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${statusMeta.colorClass}`}
                          >
                            {statusMeta.label}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-zinc-950 dark:text-white truncate">
                          {os.cliente_nome}
                        </p>
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate">
                          {os.equipamento}
                          {os.marca_modelo ? ` · ${os.marca_modelo}` : ''}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                          Entrada: {formatDate(os.data_entrada)}
                          {os.data_saida ? ` · Ref: ${formatDate(os.data_saida)}` : ''}
                          {os.tecnico_nome ? ` · Téc: ${os.tecnico_nome}` : ''}
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="text-lg font-display font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
                          {formatCurrency(os.valor_total)}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-blue-600 dark:text-blue-400">
                          Lucro est.: {formatCurrency(netProfit)}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 p-2.5 text-[11px] font-mono tabular-nums">
                      <div>
                        <span className="text-zinc-600 dark:text-zinc-400 block font-sans">Serviço</span>
                        <span className="font-semibold text-zinc-950 dark:text-white">
                          {formatCurrency(os.valor_mao_obra)}
                        </span>
                      </div>
                      <div>
                        <span className="text-zinc-600 dark:text-zinc-400 block font-sans">Peças</span>
                        <span className="font-semibold text-zinc-950 dark:text-white">
                          {formatCurrency(os.valor_pecas)}
                        </span>
                      </div>
                      <div>
                        <span className="text-zinc-600 dark:text-zinc-400 block font-sans">Desconto</span>
                        <span className="font-semibold text-zinc-950 dark:text-white">
                          {formatCurrency(os.desconto)}
                        </span>
                      </div>
                    </div>

                    {/* Controls & Status Transition */}
                    <div className="pt-2 border-t border-blue-100 dark:border-blue-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <select
                        value={os.status}
                        disabled={isBlocked || updatingOsId === os.id}
                        onChange={(e) => handleOsStatusUpdateFromFinanceiro(os, e.target.value as OsStatus)}
                        aria-label={`Alterar status da OS #${os.numero_os}`}
                        className="min-h-[40px] flex-1 rounded-lg border border-blue-300 dark:border-blue-800 bg-white dark:bg-zinc-950 px-3 py-1.5 text-xs font-semibold text-zinc-950 dark:text-white cursor-pointer disabled:opacity-50"
                      >
                        {statusOptions.map((opt) => (
                          <option key={opt.codigo} value={opt.codigo}>
                            {opt.nome}
                          </option>
                        ))}
                        {!statusOptions.some((o) => o.codigo === os.status) && (
                          <option value={os.status}>{os.status}</option>
                        )}
                      </select>

                      <div className="flex flex-wrap items-center gap-1.5 justify-end">
                        {osTab === 'AGUARDANDO_PAGAMENTO' && (
                          <button
                            type="button"
                            disabled={isBlocked || updatingOsId === os.id}
                            onClick={() => handleOsStatusUpdateFromFinanceiro(os, 'FINALIZADO_PAGO_ENTREGUE')}
                            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                          >
                            Confirmar Pgto + Entrega
                          </button>
                        )}
                        {osTab === 'PAGO_RETIRADA_PENDENTE' && (
                          <button
                            type="button"
                            disabled={isBlocked || updatingOsId === os.id}
                            onClick={() => handleOsStatusUpdateFromFinanceiro(os, 'FINALIZADO_PAGO_ENTREGUE')}
                            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                          >
                            Marcar Entregue
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={sharingId === os.id}
                          onClick={() => handleShareOsFromFinanceiro(os)}
                          className="min-h-[40px] px-2.5 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-600 hover:text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                          title="Compartilhar Nota / OS via WhatsApp"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                        </button>
                        {onPrintOs && (
                          <button
                            type="button"
                            onClick={() => onPrintOs(os, isOsPaidStatus(os.status) ? 'nota_servico' : 'os')}
                            className="min-h-[40px] px-2.5 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-zinc-950 text-zinc-700 dark:text-zinc-200 hover:text-blue-600 text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                            title="Imprimir / PDF"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* ==================== SECTION 2: CASH FLOW & ACCOUNTS ==================== */
        <div className="space-y-4">
          {/* Cash Flow KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-blue-700 bg-gradient-to-br from-blue-600 to-blue-700 text-white p-4 shadow-sm">
              <p className="text-xs text-blue-100">Saldo Realizado</p>
              <p
                className={`mt-1 text-xl font-display font-bold font-mono tabular-nums ${
                  totals.saldo >= 0 ? 'text-white' : 'text-red-200'
                }`}
              >
                {formatCurrency(totals.saldo)}
              </p>
            </div>
            <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-white dark:bg-zinc-950 p-4 shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
              <p className="text-xs text-zinc-600 dark:text-zinc-400">Entradas Pagas</p>
              <p className="mt-1 text-xl font-display font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400">
                {formatCurrency(totals.recebido)}
              </p>
            </div>
            <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-white dark:bg-zinc-950 p-4 shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
              <p className="text-xs text-zinc-600 dark:text-zinc-400">A Receber (Pendente)</p>
              <p className="mt-1 text-xl font-display font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                {formatCurrency(totals.aReceber)}
              </p>
            </div>
            <div className="rounded-xl border border-zinc-900 dark:border-blue-900/60 bg-zinc-950 text-white p-4 shadow-sm">
              <p className="text-xs text-blue-200">A Pagar (Pendente)</p>
              <p className="mt-1 text-xl font-display font-bold font-mono tabular-nums text-red-400">
                {formatCurrency(totals.aPagar)}
              </p>
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-blue-50 dark:bg-zinc-950 border border-blue-200 dark:border-blue-900/60">
              {(['LOJA', 'PESSOAL', 'TODOS'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setEscopoFilter(s)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                    escopoFilter === s
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-blue-900/70 dark:text-zinc-300 hover:text-blue-700'
                  }`}
                >
                  {s === 'LOJA' ? 'Oficina / Loja' : s === 'PESSOAL' ? 'Pessoal' : 'Todos'}
                </button>
              ))}
            </div>

            <select
              value={tipoFilter}
              onChange={(e) => setTipoFilter(e.target.value as 'TODOS' | 'RECEBER' | 'PAGAR')}
              className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200"
            >
              <option value="TODOS">Entradas e Saídas</option>
              <option value="RECEBER">Somente A Receber</option>
              <option value="PAGAR">Somente A Pagar</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'TODOS' | 'PENDENTE' | 'PAGO')}
              className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200"
            >
              <option value="TODOS">Todos os Status</option>
              <option value="PAGO">Pago</option>
              <option value="PENDENTE">Pendente</option>
            </select>

            <div className="relative min-w-[200px] flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-blue-600 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar lançamento ou OS #..."
                className="w-full pl-8 pr-3 py-2 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {/* Ledger Table */}
          <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-white dark:bg-zinc-950 overflow-hidden shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
            {scopedList.length === 0 ? (
              <div className="p-10 text-center text-sm text-zinc-600 dark:text-zinc-400">
                Nenhuma transação financeira encontrada para estes filtros.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-blue-100 dark:border-blue-900/60 bg-blue-50/80 dark:bg-blue-950/30 text-xs font-semibold text-blue-950 dark:text-blue-100">
                      <th className="py-3 px-4">Descrição</th>
                      <th className="py-3 px-4 hidden md:table-cell">Vencimento / Forma</th>
                      <th className="py-3 px-4">Status & OS Vinculada</th>
                      <th className="py-3 px-4 text-right">Valor</th>
                      <th className="py-3 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-50 dark:divide-blue-950 text-sm">
                    {scopedList.map((t) => {
                      const linkedOs = t.os_id ? ordensById.get(t.os_id) : undefined;
                      return (
                        <tr key={t.id} className="hover:bg-blue-50/40 dark:hover:bg-blue-950/30">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5">
                              {t.tipo === 'RECEBER' ? (
                                <ArrowDownLeft className="w-4 h-4 text-blue-600 shrink-0" />
                              ) : (
                                <ArrowUpRight className="w-4 h-4 text-red-600 shrink-0" />
                              )}
                              <div className="min-w-0">
                                <p className="font-medium text-zinc-950 dark:text-white truncate">
                                  {t.descricao}
                                </p>
                                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                                  {t.categoria} · {t.escopo}
                                  {t.is_conta_fixa ? ' · Conta Fixa' : ''}
                                  {linkedOs ? ` · OS #${linkedOs.numero_os}` : ''}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 hidden md:table-cell text-xs text-zinc-600 dark:text-zinc-400">
                            <p className="font-mono tabular-nums">{formatDate(t.data_vencimento)}</p>
                            <p>{t.forma_pagamento || 'PIX'}</p>
                          </td>
                          <td className="py-3 px-4 space-y-1.5">
                            <div>
                              <button
                                type="button"
                                disabled={isBlocked}
                                onClick={() => toggleStatus(t)}
                                className={`inline-flex items-center gap-1 text-xs font-semibold cursor-pointer ${
                                  t.status === 'PAGO'
                                    ? 'text-blue-700 dark:text-blue-400'
                                    : 'text-zinc-900 dark:text-zinc-200'
                                }`}
                              >
                                {t.status === 'PAGO' ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
                                ) : (
                                  <Clock className="w-3.5 h-3.5 text-blue-600" />
                                )}
                                <span>{t.status === 'PAGO' ? 'Pago' : 'Pendente'}</span>
                              </button>
                            </div>

                            {linkedOs && (
                              <div className="flex items-center gap-1.5">
                                <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                                  OS #{linkedOs.numero_os}:
                                </span>
                                <select
                                  value={linkedOs.status}
                                  disabled={isBlocked || updatingOsId === linkedOs.id}
                                  onChange={(e) =>
                                    handleLinkedOsStatusChange(t, linkedOs, e.target.value as OsStatus)
                                  }
                                  title="Alterar status da OS vinculada pelo Financeiro"
                                  className={`rounded-md border px-1.5 py-0.5 text-[11px] font-medium cursor-pointer disabled:opacity-50 ${
                                    resolveOsStatusMeta(linkedOs.status, customStatuses).colorClass
                                  }`}
                                >
                                  {statusOptions.map((opt) => (
                                    <option
                                      key={opt.codigo}
                                      value={opt.codigo}
                                      className="bg-white dark:bg-zinc-950 text-zinc-950 dark:text-white"
                                    >
                                      {opt.nome}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                              t.tipo === 'RECEBER'
                                ? 'text-blue-700 dark:text-blue-400'
                                : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {t.tipo === 'RECEBER' ? '+' : '-'} {formatCurrency(t.valor)}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {t.tipo === 'RECEBER' && (
                              <>
                                <button
                                  type="button"
                                  disabled={sharingId === t.id}
                                  onClick={() => handleShareNotaServico(t)}
                                  className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/50 disabled:opacity-40 cursor-pointer"
                                  title="Enviar PDF da Nota de Serviço via WhatsApp"
                                >
                                  <Share2 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onPrintTransacao(t)}
                                  className="p-1.5 rounded-lg text-zinc-600 dark:text-zinc-300 hover:text-blue-600 cursor-pointer ml-1"
                                  title="Nota de Serviço (PDF / Impressão)"
                                >
                                  <FileText className="w-4 h-4" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => openEdit(t)}
                              disabled={isBlocked}
                              className="p-1.5 rounded-lg text-zinc-600 dark:text-zinc-300 hover:text-blue-600 cursor-pointer ml-1"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(t.id)}
                              disabled={isBlocked}
                              className="p-1.5 rounded-lg text-zinc-600 dark:text-zinc-300 hover:text-red-600 cursor-pointer ml-1"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Novo / Editar Lançamento */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-2xl border border-blue-200 dark:border-blue-800 bg-white dark:bg-zinc-950 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-blue-100 dark:border-blue-900">
              <h3 className="text-base font-semibold text-zinc-950 dark:text-white">
                {editing ? 'Editar Lançamento' : 'Novo Lançamento Financeiro'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-zinc-600 dark:text-zinc-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {error && (
              <div className="mt-4 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-3 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}
            <form onSubmit={handleSave} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                  Descrição *
                </label>
                <input
                  type="text"
                  required
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  className="w-full rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Tipo
                  </label>
                  <select
                    value={tipo}
                    onChange={(e) => setTipo(e.target.value as 'RECEBER' | 'PAGAR')}
                    className="w-full rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-950 dark:text-white"
                  >
                    <option value="RECEBER">Entrada (Receber)</option>
                    <option value="PAGAR">Saída (Pagar)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Escopo
                  </label>
                  <select
                    value={escopo}
                    onChange={(e) => setEscopo(e.target.value as 'LOJA' | 'PESSOAL')}
                    className="w-full rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-950 dark:text-white"
                  >
                    <option value="LOJA">Oficina / Loja</option>
                    <option value="PESSOAL">Pessoal</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Status Financeiro
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'PENDENTE' | 'PAGO')}
                    className="w-full rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-950 dark:text-white"
                  >
                    <option value="PAGO">Pago</option>
                    <option value="PENDENTE">Pendente</option>
                  </select>
                </div>
              </div>

              {editing?.os_id && ordensById.has(editing.os_id) && (
                <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 p-3">
                  <label className="block text-xs font-semibold text-blue-900 dark:text-blue-200 mb-1">
                    Status da OS Vinculada (#{ordensById.get(editing.os_id)?.numero_os})
                  </label>
                  <select
                    value={linkedOsStatus}
                    onChange={(e) => setLinkedOsStatus(e.target.value as OsStatus)}
                    className="w-full rounded-lg border border-blue-300 dark:border-blue-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-950 dark:text-white"
                  >
                    {statusOptions.map((opt) => (
                      <option key={opt.codigo} value={opt.codigo}>
                        {opt.nome}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Valor (R$) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={valor}
                    onChange={(e) => setValor(e.target.value)}
                    className="w-full font-mono rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Categoria
                  </label>
                  <input
                    type="text"
                    value={categoria}
                    onChange={(e) => setCategoria(e.target.value)}
                    className="w-full rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Data Vencimento
                  </label>
                  <input
                    type="date"
                    required
                    value={dataVencimento}
                    onChange={(e) => setDataVencimento(e.target.value)}
                    className="w-full font-mono rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Forma de Pagamento
                  </label>
                  <select
                    value={formaPagamento}
                    onChange={(e) => setFormaPagamento(e.target.value)}
                    className="w-full rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-950 dark:text-white"
                  >
                    <option value="PIX">PIX</option>
                    <option value="DINHEIRO">Dinheiro</option>
                    <option value="CARTAO">Cartão</option>
                    <option value="BOLETO">Boleto</option>
                    <option value="TRANSFERENCIA">Transferência</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isContaFixa}
                  onChange={(e) => setIsContaFixa(e.target.checked)}
                />
                <span>Marcar como Conta Fixa Mensal (aluguel, energia, internet...)</span>
              </label>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-blue-200 dark:border-blue-900 text-xs font-medium text-zinc-800 dark:text-zinc-200 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer"
                >
                  {saving ? 'Salvando...' : 'Salvar Lançamento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
