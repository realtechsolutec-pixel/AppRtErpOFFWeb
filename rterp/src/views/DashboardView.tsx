import React, {useState} from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ClipboardList,
  DollarSign,
  Package,
  Pencil,
  Target,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  AppSection,
  MetasOficina,
  OrdemServico,
  PecaEstoque,
  TransacaoFinanceira,
  Venda,
} from '../types/database';
import {extractErrorMessage, formatCurrency, formatDate, OS_STATUS_META} from '../lib/formatters';
import {supabase} from '../lib/supabase';

interface Props {
  isAdmin: boolean;
  ownerId: string;
  isBlocked: boolean;
  ordens: OrdemServico[];
  pecas: PecaEstoque[];
  transacoes: TransacaoFinanceira[];
  vendas: Venda[];
  metas: MetasOficina | null;
  onNavigate: (section: AppSection) => void;
  onRefresh: () => Promise<void>;
}

export const DashboardView: React.FC<Props> = ({
  isAdmin,
  ownerId,
  isBlocked,
  ordens,
  pecas,
  transacoes,
  vendas,
  metas,
  onNavigate,
  onRefresh,
}) => {
  const [editingMetas, setEditingMetas] = useState(false);
  const [metaMensal, setMetaMensal] = useState(String(metas?.meta_mensal ?? 15000));
  const [custosFixos, setCustosFixos] = useState(String(metas?.custos_fixos_mensais ?? 3500));
  const [diasUteisMes, setDiasUteisMes] = useState(String(metas?.dias_uteis_mes ?? 22));
  const [diasRestantes, setDiasRestantes] = useState(String(metas?.dias_uteis_restantes ?? 15));
  const [ticketMedio, setTicketMedio] = useState(String(metas?.ticket_medio_estimado ?? 250));
  const [savingMetas, setSavingMetas] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);

  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();

  const osAbertas = ordens.filter((o) => !['ENTREGUE', 'ABANDONADO'].includes(o.status));
  const osProntas = ordens.filter((o) => o.status === 'PRONTA');
  const pecasBaixas = pecas.filter((p) => p.quantidade <= p.estoque_minimo);

  const vendasMes = vendas.filter((v) => {
    if (v.status === 'CANCELADA') return false;
    const d = new Date(v.data_venda);
    return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
  });

  // Financial calculations (ADMIN only; RLS restricts transacoes for FUNCIONARIO)
  const lojaReceberPagoMes = transacoes
    .filter((t) => {
      if (t.escopo !== 'LOJA' || t.tipo !== 'RECEBER' || t.status !== 'PAGO') return false;
      const refDate = t.data_pagamento || t.data_vencimento;
      const d = new Date(`${refDate}T12:00:00`);
      return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
    })
    .reduce((acc, t) => acc + Number(t.valor || 0), 0);

  const lojaPagarPagoMes = transacoes
    .filter((t) => {
      if (t.escopo !== 'LOJA' || t.tipo !== 'PAGAR' || t.status !== 'PAGO') return false;
      const refDate = t.data_pagamento || t.data_vencimento;
      const d = new Date(`${refDate}T12:00:00`);
      return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
    })
    .reduce((acc, t) => acc + Number(t.valor || 0), 0);

  const aReceberPendente = transacoes
    .filter((t) => t.escopo === 'LOJA' && t.tipo === 'RECEBER' && t.status === 'PENDENTE')
    .reduce((acc, t) => acc + Number(t.valor || 0), 0);

  const aPagarPendente = transacoes
    .filter((t) => t.escopo === 'LOJA' && t.tipo === 'PAGAR' && t.status === 'PENDENTE')
    .reduce((acc, t) => acc + Number(t.valor || 0), 0);

  const metaMensalVal = Number(metas?.meta_mensal ?? 15000);
  const custosFixosVal = Number(metas?.custos_fixos_mensais ?? 3500);
  const diasRestantesVal = Math.max(1, Number(metas?.dias_uteis_restantes ?? 15));
  const ticketMedioVal = Math.max(1, Number(metas?.ticket_medio_estimado ?? 250));

  const faltaParaMeta = Math.max(0, metaMensalVal - lojaReceberPagoMes);
  const metaDiaria = faltaParaMeta / diasRestantesVal;
  const atendimentosDia = Math.ceil(metaDiaria / ticketMedioVal);
  const progressoMetaPct = metaMensalVal > 0 ? Math.min(100, (lojaReceberPagoMes / metaMensalVal) * 100) : 0;

  const openEditMetas = () => {
    setMetaMensal(String(metas?.meta_mensal ?? 15000));
    setCustosFixos(String(metas?.custos_fixos_mensais ?? 3500));
    setDiasUteisMes(String(metas?.dias_uteis_mes ?? 22));
    setDiasRestantes(String(metas?.dias_uteis_restantes ?? 15));
    setTicketMedio(String(metas?.ticket_medio_estimado ?? 250));
    setMetaError(null);
    setEditingMetas(true);
  };

  const handleSaveMetas = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingMetas(true);
    setMetaError(null);
    try {
      const payload = {
        user_id: ownerId,
        meta_mensal: Math.max(0, Number(metaMensal) || 0),
        custos_fixos_mensais: Math.max(0, Number(custosFixos) || 0),
        dias_uteis_mes: Math.max(1, parseInt(diasUteisMes, 10) || 22),
        dias_uteis_restantes: Math.max(0, parseInt(diasRestantes, 10) || 0),
        ticket_medio_estimado: Math.max(1, Number(ticketMedio) || 250),
      };

      const {error} = await supabase
        .from('metas_oficina')
        .upsert(payload, {onConflict: 'user_id'});
      if (error) throw error;

      await onRefresh();
      setEditingMetas(false);
    } catch (err) {
      setMetaError(extractErrorMessage(err));
    } finally {
      setSavingMetas(false);
    }
  };

  const pipelineCounts = [
    {label: 'Abertas', count: ordens.filter((o) => o.status === 'ABERTA').length},
    {label: 'Em Análise', count: ordens.filter((o) => o.status === 'EM_ANALISE').length},
    {
      label: 'Aguard. Peça',
      count: ordens.filter((o) => o.status === 'AGUARDANDO_PECA' || o.status === 'AGUARDANDO_PECA_FABRICA').length,
    },
    {label: 'Aprovadas', count: ordens.filter((o) => o.status === 'APROVADA').length},
    {label: 'Prontas', count: osProntas.length},
  ];

  return (
    <div className="space-y-6">
      {/* Top KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Ordens em Andamento</span>
            <ClipboardList className="w-4 h-4 text-blue-600" />
          </div>
          <p className="mt-2 text-2xl font-display font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {osAbertas.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono tabular-nums font-medium text-emerald-600 dark:text-emerald-400">
              {osProntas.length}
            </span>{' '}
            prontas para retirada
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Estoque Crítico</span>
            <Package className="w-4 h-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-display font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {pecasBaixas.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            de <span className="font-mono tabular-nums">{pecas.length}</span> itens cadastrados
          </p>
        </div>

        {isAdmin ? (
          <>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Recebido no Mês (Loja)</span>
                <DollarSign className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-2xl font-display font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatCurrency(lojaReceberPagoMes)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                A receber:{' '}
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {formatCurrency(aReceberPendente)}
                </span>
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Resultado Líquido (Mês)</span>
                <TrendingUp className="w-4 h-4 text-blue-600" />
              </div>
              <p
                className={`mt-2 text-2xl font-display font-bold font-mono tabular-nums ${
                  lojaReceberPagoMes - lojaPagarPagoMes >= 0
                    ? 'text-slate-900 dark:text-white'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {formatCurrency(lojaReceberPagoMes - lojaPagarPagoMes)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Saídas pagas:{' '}
                <span className="font-mono tabular-nums">{formatCurrency(lojaPagarPagoMes)}</span>
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Vendas PDV (Mês)</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-2xl font-display font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {vendasMes.length}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Total:{' '}
                <span className="font-mono tabular-nums">
                  {formatCurrency(vendasMes.reduce((s, v) => s + Number(v.valor_total || 0), 0))}
                </span>
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>OS Entregues (Total)</span>
                <TrendingUp className="w-4 h-4 text-blue-600" />
              </div>
              <p className="mt-2 text-2xl font-display font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {ordens.filter((o) => o.status === 'ENTREGUE').length}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Acesso Operacional</p>
            </div>
          </>
        )}
      </div>

      {/* Metas da Oficina (ADMIN ONLY) */}
      {isAdmin && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <Target className="w-5 h-5 text-blue-600" />
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Metas Diárias e Ponto de Equilíbrio
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Acompanhamento mensal de faturamento da oficina · {metas?.dias_uteis_restantes ?? 15} dias úteis restantes
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={openEditMetas}
              disabled={isBlocked}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Configurar Metas</span>
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-5 space-y-2.5">
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-400">Progresso da Meta Mensal</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {progressoMetaPct.toFixed(1)}%
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-300"
                  style={{width: `${progressoMetaPct}%`}}
                />
              </div>
              <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>Realizado: {formatCurrency(lojaReceberPagoMes)}</span>
                <span>Meta: {formatCurrency(metaMensalVal)}</span>
              </div>
            </div>

            <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Meta Diária</p>
                <p className="mt-1 text-base font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                  {formatCurrency(metaDiaria)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Falta Atingir</p>
                <p className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                  {formatCurrency(faltaParaMeta)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Custos Fixos</p>
                <p className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                  {formatCurrency(custosFixosVal)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">OS/Dia Estimadas</p>
                <p className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                  {atendimentosDia} un.
                </p>
              </div>
            </div>
          </div>

          {aPagarPendente > 0 && (
            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <span>Contas a pagar pendentes na loja:</span>
              <span className="font-mono tabular-nums font-semibold text-red-600 dark:text-red-400">
                {formatCurrency(aPagarPendente)}
              </span>
            </div>
          )}
        </section>
      )}

      {/* Pipeline + Recent OS & Low Stock */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recent OS */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Fila de Ordens de Serviço
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('ordens')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              <span>Ver todas</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Pipeline counters */}
          <div className="grid grid-cols-5 gap-2 py-3 border-b border-slate-100 dark:border-slate-800 text-center">
            {pipelineCounts.map((item) => (
              <div key={item.label} className="py-1">
                <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                  {item.count}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{item.label}</p>
              </div>
            ))}
          </div>

          {ordens.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Nenhuma ordem de serviço cadastrada ainda.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {ordens.slice(0, 6).map((os) => (
                <div key={os.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono font-semibold text-slate-900 dark:text-white">
                        OS #{os.numero_os}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{os.cliente_nome}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatDate(os.data_entrada)}</span>
                    </div>
                    <p className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate">
                      {os.equipamento} {os.marca_modelo ? `— ${os.marca_modelo}` : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="inline-block px-2 py-0.5 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                      {OS_STATUS_META[os.status]?.shortLabel || os.status}
                    </span>
                    <p className="mt-1 text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                      {formatCurrency(os.valor_total)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Low Stock Alert */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Alertas de Estoque Mínimo
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('estoque')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              <span>Abrir Estoque</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {pecasBaixas.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Todos os itens estão acima do estoque mínimo.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {pecasBaixas.slice(0, 7).map((p) => (
                <div key={p.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{p.nome}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {p.codigo_sku ? `SKU ${p.codigo_sku} · ` : ''}
                      {p.categoria}
                    </p>
                  </div>
                  <div className="text-right shrink-0 font-mono tabular-nums">
                    <span className="text-sm font-bold text-red-600 dark:text-red-400">{p.quantidade}</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400"> / mín {p.estoque_minimo}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Edit Metas Modal */}
      {editingMetas && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Configurar Metas da Oficina
              </h3>
              <button
                type="button"
                onClick={() => setEditingMetas(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {metaError && (
              <div className="mt-4 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 p-3 text-xs text-red-700 dark:text-red-300">
                {metaError}
              </div>
            )}

            <form onSubmit={handleSaveMetas} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Meta de Faturamento Mensal (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={metaMensal}
                  onChange={(e) => setMetaMensal(e.target.value)}
                  className="w-full font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Custos Fixos Mensais (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={custosFixos}
                  onChange={(e) => setCustosFixos(e.target.value)}
                  className="w-full font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Dias Úteis no Mês
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    required
                    value={diasUteisMes}
                    onChange={(e) => setDiasUteisMes(e.target.value)}
                    className="w-full font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Dias Úteis Restantes
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="31"
                    required
                    value={diasRestantes}
                    onChange={(e) => setDiasRestantes(e.target.value)}
                    className="w-full font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Ticket Médio Estimado (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  value={ticketMedio}
                  onChange={(e) => setTicketMedio(e.target.value)}
                  className="w-full font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingMetas(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingMetas}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                >
                  {savingMetas ? 'Salvando...' : 'Salvar Metas'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
