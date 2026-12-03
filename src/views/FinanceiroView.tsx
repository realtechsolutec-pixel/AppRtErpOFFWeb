import React, {useMemo, useState} from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Pencil,
  Plus,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import type {ConfiguracoesOficina, OrdemServico, TransacaoFinanceira} from '../types/database';
import {extractErrorMessage, formatCurrency, formatDate, todayIsoDate} from '../lib/formatters';
import {
  buildNotaServicoTransacaoPdf,
  sharePdfViaWhatsApp,
  type WhatsAppShareResult,
} from '../lib/pdfShare';
import {supabase} from '../lib/supabase';

interface Props {
  ownerId: string;
  isBlocked: boolean;
  config: ConfiguracoesOficina | null;
  transacoes: TransacaoFinanceira[];
  ordens: OrdemServico[];
  onPrintTransacao: (t: TransacaoFinanceira) => void;
  onRefresh: () => Promise<void>;
}

export const FinanceiroView: React.FC<Props> = ({
  ownerId,
  isBlocked,
  config,
  transacoes,
  ordens,
  onPrintTransacao,
  onRefresh,
}) => {
  const [escopoFilter, setEscopoFilter] = useState<'TODOS' | 'LOJA' | 'PESSOAL'>('LOJA');
  const [tipoFilter, setTipoFilter] = useState<'TODOS' | 'RECEBER' | 'PAGAR'>('TODOS');
  const [statusFilter, setStatusFilter] = useState<'TODOS' | 'PENDENTE' | 'PAGO'>('TODOS');
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TransacaoFinanceira | null>(null);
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
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [shareFeedback, setShareFeedback] = useState<WhatsAppShareResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleShareNotaServico = async (t: TransacaoFinanceira) => {
    setSharingId(t.id);
    setError(null);
    setShareFeedback(null);
    try {
      const linkedOs = t.os_id ? ordens.find((o) => o.id === t.os_id) || null : null;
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

  const scopedList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transacoes.filter((t) => {
      if (escopoFilter !== 'TODOS' && t.escopo !== escopoFilter) return false;
      if (tipoFilter !== 'TODOS' && t.tipo !== tipoFilter) return false;
      if (statusFilter !== 'TODOS' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.descricao.toLowerCase().includes(q) ||
        t.categoria.toLowerCase().includes(q) ||
        (t.forma_pagamento || '').toLowerCase().includes(q)
      );
    });
  }, [transacoes, escopoFilter, tipoFilter, statusFilter, search]);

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

  const openCreate = () => {
    setEditing(null);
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
      {/* KPI Cards */}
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
        <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Entradas Pagas</p>
          <p className="mt-1 text-xl font-display font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatCurrency(totals.recebido)}
          </p>
        </div>
        <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">A Receber (Pendente)</p>
          <p className="mt-1 text-xl font-display font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
            {formatCurrency(totals.aReceber)}
          </p>
        </div>
        <div className="rounded-xl border border-zinc-900 dark:border-zinc-800 bg-zinc-950 text-white p-4 shadow-sm">
          <p className="text-xs text-zinc-300">A Pagar (Pendente)</p>
          <p className="mt-1 text-xl font-display font-bold font-mono tabular-nums text-red-400">
            {formatCurrency(totals.aPagar)}
          </p>
        </div>
      </div>

      {/* Filters & Action */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-blue-50 dark:bg-zinc-800 border border-blue-100 dark:border-zinc-700">
            {(['LOJA', 'PESSOAL', 'TODOS'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setEscopoFilter(s)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  escopoFilter === s
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-blue-900/70 dark:text-zinc-400 hover:text-blue-700'
                }`}
              >
                {s === 'LOJA' ? 'Oficina / Loja' : s === 'PESSOAL' ? 'Pessoal' : 'Todos'}
              </button>
            ))}
          </div>

          <select
            value={tipoFilter}
            onChange={(e) => setTipoFilter(e.target.value as 'TODOS' | 'RECEBER' | 'PAGAR')}
            className="rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200"
          >
            <option value="TODOS">Entradas e Saídas</option>
            <option value="RECEBER">Somente A Receber</option>
            <option value="PAGAR">Somente A Pagar</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'TODOS' | 'PENDENTE' | 'PAGO')}
            className="rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200"
          >
            <option value="TODOS">Todos os Status</option>
            <option value="PAGO">Pago</option>
            <option value="PENDENTE">Pendente</option>
          </select>

          <div className="relative min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-blue-600 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar lançamento..."
              className="w-full pl-8 pr-3 py-2 rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={openCreate}
          disabled={isBlocked}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer shrink-0 shadow-sm"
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
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 p-3 text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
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
              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white whitespace-nowrap"
            >
              <span>Abrir WhatsApp</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      )}

      {/* Ledger Table */}
      <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
        {scopedList.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
            Nenhuma transação financeira encontrada para estes filtros.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-blue-100 dark:border-zinc-800 bg-blue-50/80 dark:bg-blue-950/30 text-xs font-semibold text-blue-950 dark:text-blue-100">
                  <th className="py-3 px-4">Descrição</th>
                  <th className="py-3 px-4 hidden md:table-cell">Vencimento / Forma</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Valor</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-50 dark:divide-zinc-800 text-sm">
                {scopedList.map((t) => (
                  <tr key={t.id} className="hover:bg-blue-50/40 dark:hover:bg-zinc-800/40">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        {t.tipo === 'RECEBER' ? (
                          <ArrowDownLeft className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4 text-red-600 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="font-medium text-zinc-900 dark:text-white truncate">{t.descricao}</p>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400">
                            {t.categoria} · {t.escopo}
                            {t.is_conta_fixa ? ' · Conta Fixa' : ''}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 hidden md:table-cell text-xs text-zinc-600 dark:text-zinc-400">
                      <p className="font-mono tabular-nums">{formatDate(t.data_vencimento)}</p>
                      <p>{t.forma_pagamento || 'PIX'}</p>
                    </td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        disabled={isBlocked}
                        onClick={() => toggleStatus(t)}
                        className={`inline-flex items-center gap-1 text-xs font-medium cursor-pointer ${
                          t.status === 'PAGO'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {t.status === 'PAGO' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <Clock className="w-3.5 h-3.5" />
                        )}
                        <span>{t.status === 'PAGO' ? 'Pago' : 'Pendente'}</span>
                      </button>
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                        t.tipo === 'RECEBER'
                          ? 'text-emerald-700 dark:text-emerald-400'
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
                            className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 disabled:opacity-40 cursor-pointer"
                            title="Enviar PDF da Nota de Serviço via WhatsApp"
                          >
                            <Share2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onPrintTransacao(t)}
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-blue-600 cursor-pointer ml-1"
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
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-blue-600 cursor-pointer ml-1"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(t.id)}
                        disabled={isBlocked}
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 cursor-pointer ml-1"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-white">
                {editing ? 'Editar Lançamento' : 'Novo Lançamento Financeiro'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-zinc-500 cursor-pointer"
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
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Descrição *
                </label>
                <input
                  type="text"
                  required
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Tipo
                  </label>
                  <select
                    value={tipo}
                    onChange={(e) => setTipo(e.target.value as 'RECEBER' | 'PAGAR')}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
                  >
                    <option value="RECEBER">Entrada (Receber)</option>
                    <option value="PAGAR">Saída (Pagar)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Escopo
                  </label>
                  <select
                    value={escopo}
                    onChange={(e) => setEscopo(e.target.value as 'LOJA' | 'PESSOAL')}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
                  >
                    <option value="LOJA">Oficina / Loja</option>
                    <option value="PESSOAL">Pessoal</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'PENDENTE' | 'PAGO')}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
                  >
                    <option value="PAGO">Pago</option>
                    <option value="PENDENTE">Pendente</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Valor (R$) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={valor}
                    onChange={(e) => setValor(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Categoria
                  </label>
                  <input
                    type="text"
                    value={categoria}
                    onChange={(e) => setCategoria(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Data Vencimento
                  </label>
                  <input
                    type="date"
                    required
                    value={dataVencimento}
                    onChange={(e) => setDataVencimento(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Forma de Pagamento
                  </label>
                  <select
                    value={formaPagamento}
                    onChange={(e) => setFormaPagamento(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
                  >
                    <option value="PIX">PIX</option>
                    <option value="DINHEIRO">Dinheiro</option>
                    <option value="CARTAO">Cartão</option>
                    <option value="BOLETO">Boleto</option>
                    <option value="TRANSFERENCIA">Transferência</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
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
                  className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-blue-600 text-xs font-semibold text-white cursor-pointer"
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
