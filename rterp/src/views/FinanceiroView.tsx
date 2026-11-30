import React, {useMemo, useState} from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {TransacaoFinanceira} from '../types/database';
import {extractErrorMessage, formatCurrency, formatDate, todayIsoDate} from '../lib/formatters';
import {supabase} from '../lib/supabase';

interface Props {
  ownerId: string;
  isBlocked: boolean;
  transacoes: TransacaoFinanceira[];
  onRefresh: () => Promise<void>;
}

export const FinanceiroView: React.FC<Props> = ({
  ownerId,
  isBlocked,
  transacoes,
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
  const [error, setError] = useState<string | null>(null);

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
      await onRefresh();
      setModalOpen(false);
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
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Saldo Realizado</p>
          <p
            className={`mt-1 text-xl font-display font-bold font-mono tabular-nums ${
              totals.saldo >= 0 ? 'text-slate-900 dark:text-white' : 'text-red-600 dark:text-red-400'
            }`}
          >
            {formatCurrency(totals.saldo)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Entradas Pagas</p>
          <p className="mt-1 text-xl font-display font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatCurrency(totals.recebido)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">A Receber (Pendente)</p>
          <p className="mt-1 text-xl font-display font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
            {formatCurrency(totals.aReceber)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">A Pagar (Pendente)</p>
          <p className="mt-1 text-xl font-display font-bold font-mono tabular-nums text-red-600 dark:text-red-400">
            {formatCurrency(totals.aPagar)}
          </p>
        </div>
      </div>

      {/* Filters & Action */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            {(['LOJA', 'PESSOAL', 'TODOS'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setEscopoFilter(s)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  escopoFilter === s
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {s === 'LOJA' ? 'Oficina / Loja' : s === 'PESSOAL' ? 'Pessoal' : 'Todos'}
              </button>
            ))}
          </div>

          <select
            value={tipoFilter}
            onChange={(e) => setTipoFilter(e.target.value as 'TODOS' | 'RECEBER' | 'PAGAR')}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <option value="TODOS">Entradas e Saídas</option>
            <option value="RECEBER">Somente A Receber</option>
            <option value="PAGAR">Somente A Pagar</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'TODOS' | 'PENDENTE' | 'PAGO')}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <option value="TODOS">Todos os Status</option>
            <option value="PAGO">Pago</option>
            <option value="PENDENTE">Pendente</option>
          </select>

          <div className="relative min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar lançamento..."
              className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={openCreate}
          disabled={isBlocked}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer shrink-0"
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

      {/* Ledger Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {scopedList.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Nenhuma transação financeira encontrada para estes filtros.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Descrição</th>
                  <th className="py-3 px-4 hidden md:table-cell">Vencimento / Forma</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Valor</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {scopedList.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        {t.tipo === 'RECEBER' ? (
                          <ArrowDownLeft className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4 text-red-600 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 dark:text-white truncate">{t.descricao}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {t.categoria} · {t.escopo}
                            {t.is_conta_fixa ? ' · Conta Fixa' : ''}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 hidden md:table-cell text-xs text-slate-600 dark:text-slate-400">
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
                      <button
                        type="button"
                        onClick={() => openEdit(t)}
                        disabled={isBlocked}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(t.id)}
                        disabled={isBlocked}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 cursor-pointer ml-1"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                {editing ? 'Editar Lançamento' : 'Novo Lançamento Financeiro'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Descrição *
                </label>
                <input
                  type="text"
                  required
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Tipo
                  </label>
                  <select
                    value={tipo}
                    onChange={(e) => setTipo(e.target.value as 'RECEBER' | 'PAGAR')}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="RECEBER">Entrada (Receber)</option>
                    <option value="PAGAR">Saída (Pagar)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Escopo
                  </label>
                  <select
                    value={escopo}
                    onChange={(e) => setEscopo(e.target.value as 'LOJA' | 'PESSOAL')}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="LOJA">Oficina / Loja</option>
                    <option value="PESSOAL">Pessoal</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'PENDENTE' | 'PAGO')}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="PAGO">Pago</option>
                    <option value="PENDENTE">Pendente</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Valor (R$) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={valor}
                    onChange={(e) => setValor(e.target.value)}
                    className="w-full font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Categoria
                  </label>
                  <input
                    type="text"
                    value={categoria}
                    onChange={(e) => setCategoria(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Data Vencimento
                  </label>
                  <input
                    type="date"
                    required
                    value={dataVencimento}
                    onChange={(e) => setDataVencimento(e.target.value)}
                    className="w-full font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Forma de Pagamento
                  </label>
                  <select
                    value={formaPagamento}
                    onChange={(e) => setFormaPagamento(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="PIX">PIX</option>
                    <option value="DINHEIRO">Dinheiro</option>
                    <option value="CARTAO">Cartão</option>
                    <option value="BOLETO">Boleto</option>
                    <option value="TRANSFERENCIA">Transferência</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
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
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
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
