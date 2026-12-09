import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BellRing,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  DollarSign,
  MapPin,
  Package,
  Pencil,
  Target,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  AppSection,
  ConfigAgendamento,
  MetasOficina,
  OrdemServico,
  PecaEstoque,
  StatusOsConfig,
  TransacaoFinanceira,
  Venda,
  VisitaTecnica,
} from '../types/database';
import {
  extractErrorMessage,
  formatCurrency,
  formatDate,
  isOsFinancialStatus,
  resolveOsStatusMeta,
  todayIsoDate,
} from '../lib/formatters';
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
  visitas?: VisitaTecnica[];
  configAgendamento?: ConfigAgendamento | null;
  customStatuses?: StatusOsConfig[];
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
  visitas = [],
  configAgendamento = null,
  customStatuses = [],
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

  const todayStr = todayIsoDate();
  const osAbertas = ordens.filter(
    (o) => !isOsFinancialStatus(o.status, customStatuses) && o.status !== 'ABANDONADO',
  );
  const osProntas = ordens.filter((o) => o.status === 'PRONTA');
  const pecasBaixas = pecas.filter((p) => p.quantidade <= p.estoque_minimo);

  const scheduleSummary = useMemo(() => {
    const active = visitas.filter((v) => v.status !== 'Concluída' && v.status !== 'Cancelada');
    const hoje = active
      .filter((v) => v.data_visita === todayStr)
      .sort((a, b) => (a.turno_horario || '').localeCompare(b.turno_horario || ''));
    const proximos = active
      .filter((v) => v.data_visita > todayStr)
      .sort((a, b) => a.data_visita.localeCompare(b.data_visita));
    const aguardando = active.filter((v) => v.status === 'Aguardando Confirmação').length;
    return {hoje, proximos, aguardando, totalAtivas: active.length};
  }, [visitas, todayStr]);

  const vendasMes = vendas.filter((v) => {
    if (v.status === 'CANCELADA') return false;
    const d = new Date(v.data_venda);
    return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
  });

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

      setEditingMetas(false);
      await onRefresh();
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
  const totalPipeline = Math.max(1, pipelineCounts.reduce((s, i) => s + i.count, 0));

  return (
    <div className="space-y-6">
      {/* Top KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 shadow-[0_1px_2px_rgba(37,99,235,0.06)]">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-600 dark:text-zinc-400">
            <span>Ordens em Andamento</span>
            <span className="p-2 rounded-lg bg-blue-600 text-white">
              <ClipboardList className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-display font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
            {osAbertas.length}
          </p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            <span className="font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
              {osProntas.length}
            </span>{' '}
            prontas para retirada
          </p>
        </div>

        <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 shadow-[0_1px_2px_rgba(37,99,235,0.06)]">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-600 dark:text-zinc-400">
            <span>Estoque Crítico</span>
            <span className="p-2 rounded-lg bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-400 border border-blue-100 dark:border-blue-900/50">
              <Package className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-display font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
            {pecasBaixas.length}
          </p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            de <span className="font-mono tabular-nums">{pecas.length}</span> itens cadastrados
          </p>
        </div>

        {isAdmin ? (
          <>
            <div className="rounded-xl border border-blue-700 bg-gradient-to-br from-blue-600 to-blue-700 text-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-medium text-blue-100">
                <span>Recebido no Mês (Loja)</span>
                <span className="p-2 rounded-lg bg-white/15 text-white">
                  <DollarSign className="w-4 h-4" />
                </span>
              </div>
              <p className="mt-2 text-2xl font-display font-bold font-mono tabular-nums text-white">
                {formatCurrency(lojaReceberPagoMes)}
              </p>
              <p className="mt-1 text-xs text-blue-100">
                A receber:{' '}
                <span className="font-mono tabular-nums font-semibold text-white">
                  {formatCurrency(aReceberPendente)}
                </span>
              </p>
            </div>

            <div className="rounded-xl border border-zinc-900 dark:border-blue-900/60 bg-zinc-950 text-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-medium text-zinc-300">
                <span>Resultado Líquido (Mês)</span>
                <span className="p-2 rounded-lg bg-blue-600 text-white">
                  <TrendingUp className="w-4 h-4" />
                </span>
              </div>
              <p
                className={`mt-2 text-2xl font-display font-bold font-mono tabular-nums ${
                  lojaReceberPagoMes - lojaPagarPagoMes >= 0 ? 'text-white' : 'text-red-400'
                }`}
              >
                {formatCurrency(lojaReceberPagoMes - lojaPagarPagoMes)}
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Saídas pagas:{' '}
                <span className="font-mono tabular-nums text-blue-300">{formatCurrency(lojaPagarPagoMes)}</span>
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="rounded-xl border border-blue-700 bg-gradient-to-br from-blue-600 to-blue-700 text-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-medium text-blue-100">
                <span>Vendas PDV (Mês)</span>
                <span className="p-2 rounded-lg bg-white/15 text-white">
                  <CheckCircle2 className="w-4 h-4" />
                </span>
              </div>
              <p className="mt-2 text-2xl font-display font-bold font-mono tabular-nums text-white">
                {vendasMes.length}
              </p>
              <p className="mt-1 text-xs text-blue-100">
                Total:{' '}
                <span className="font-mono tabular-nums font-semibold text-white">
                  {formatCurrency(vendasMes.reduce((s, v) => s + Number(v.valor_total || 0), 0))}
                </span>
              </p>
            </div>

            <div className="rounded-xl border border-zinc-900 dark:border-blue-900/60 bg-zinc-950 text-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-medium text-zinc-300">
                <span>OS Entregues (Total)</span>
                <span className="p-2 rounded-lg bg-blue-600 text-white">
                  <TrendingUp className="w-4 h-4" />
                </span>
              </div>
              <p className="mt-2 text-2xl font-display font-bold font-mono tabular-nums text-white">
                {ordens.filter((o) => o.status === 'ENTREGUE').length}
              </p>
              <p className="mt-1 text-xs text-blue-300">Acesso Operacional</p>
            </div>
          </>
        )}
      </div>

      {/* Metas da Oficina (ADMIN ONLY) */}
      {isAdmin && (
        <section className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 sm:p-6 shadow-[0_1px_2px_rgba(37,99,235,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-blue-100 dark:border-zinc-800">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-blue-600 text-white">
                <Target className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-zinc-950 dark:text-white">
                  Metas Diárias e Ponto de Equilíbrio
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Acompanhamento mensal de faturamento da oficina · {metas?.dias_uteis_restantes ?? 15} dias úteis restantes
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={openEditMetas}
              disabled={isBlocked}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-2 text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer shadow-sm"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Configurar Metas</span>
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-5 space-y-2.5">
              <div className="flex items-baseline justify-between text-xs">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">Progresso da Meta Mensal</span>
                <span className="font-mono tabular-nums font-bold text-blue-600 dark:text-blue-400">
                  {progressoMetaPct.toFixed(1)}%
                </span>
              </div>
              <div className="h-3 w-full rounded-full bg-blue-100/80 dark:bg-zinc-900 overflow-hidden border border-blue-200/80 dark:border-zinc-800">
                <div
                  className="h-full bg-blue-600 transition-all duration-300"
                  style={{width: `${progressoMetaPct}%`}}
                />
              </div>
              <div className="flex items-center justify-between text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                <span>Realizado: {formatCurrency(lojaReceberPagoMes)}</span>
                <span>Meta: {formatCurrency(metaMensalVal)}</span>
              </div>
            </div>

            <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="rounded-lg bg-blue-600 text-white border border-blue-700 p-3">
                <p className="text-xs text-blue-100">Meta Diária</p>
                <p className="mt-1 text-base font-bold font-mono tabular-nums text-white">
                  {formatCurrency(metaDiaria)}
                </p>
              </div>
              <div className="rounded-lg bg-blue-50/80 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 p-3">
                <p className="text-xs text-blue-900/70 dark:text-zinc-400">Falta Atingir</p>
                <p className="mt-1 text-base font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
                  {formatCurrency(faltaParaMeta)}
                </p>
              </div>
              <div className="rounded-lg bg-blue-50/80 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 p-3">
                <p className="text-xs text-blue-900/70 dark:text-zinc-400">Custos Fixos</p>
                <p className="mt-1 text-base font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
                  {formatCurrency(custosFixosVal)}
                </p>
              </div>
              <div className="rounded-lg bg-zinc-950 text-white border border-zinc-800 p-3">
                <p className="text-xs text-blue-300">OS/Dia Estimadas</p>
                <p className="mt-1 text-base font-bold font-mono tabular-nums text-white">
                  {atendimentosDia} un.
                </p>
              </div>
            </div>
          </div>

          {aPagarPendente > 0 && (
            <div className="mt-4 pt-3 border-t border-blue-100 dark:border-zinc-800 flex items-center justify-between text-xs text-zinc-600 dark:text-zinc-400">
              <span>Contas a pagar pendentes na loja:</span>
              <span className="font-mono tabular-nums font-semibold text-red-600 dark:text-red-400">
                {formatCurrency(aPagarPendente)}
              </span>
            </div>
          )}
        </section>
      )}

      {/* PAINEL DE AGENDAMENTOS — Visitas e Compromissos do Dia (White, Black, Blue) */}
      <section className="rounded-xl border border-blue-200 dark:border-blue-900/70 bg-white dark:bg-zinc-950 p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(37,99,235,0.06)]">
        {/* Highlight Banner for Compromissos do Dia & Próximos Horários */}
        <div className="rounded-xl bg-gradient-to-r from-zinc-950 via-zinc-950 to-blue-900 border border-blue-600/80 text-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <BellRing className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm sm:text-base font-display font-bold text-white">
                  Painel de Agendamentos — Compromissos do Dia e Próximos Horários
                </h2>
                <span className="px-2 py-0.5 rounded bg-blue-600 text-white text-[11px] font-mono tabular-nums font-bold">
                  {scheduleSummary.hoje.length} hoje
                </span>
              </div>
              <p className="text-xs text-blue-100 mt-0.5">
                {scheduleSummary.hoje.length > 0
                  ? `Próximo compromisso hoje: ${scheduleSummary.hoje[0].cliente_nome} (${scheduleSummary.hoje[0].turno_horario} · ${scheduleSummary.hoje[0].tipo_servico}).`
                  : scheduleSummary.proximos.length > 0
                    ? `Sem visitas hoje. Próximo agendamento em ${formatDate(scheduleSummary.proximos[0].data_visita)} (${scheduleSummary.proximos[0].turno_horario}) — ${scheduleSummary.proximos[0].cliente_nome}.`
                    : 'Nenhum compromisso técnico pendente no momento.'}
                {scheduleSummary.aguardando > 0
                  ? ` · ${scheduleSummary.aguardando} aguardando confirmação do suporte.`
                  : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('agendamentos')}
            className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 text-xs font-semibold shrink-0 cursor-pointer transition-colors"
          >
            <CalendarClock className="w-4 h-4" />
            <span>Abrir Agenda</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Today & Upcoming Schedule Grid (strictly White, Black, Blue) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-zinc-950 p-4 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-blue-100 dark:border-blue-900/50">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-950 dark:text-white uppercase tracking-wide">
                <Clock className="w-4 h-4 text-blue-600" />
                <span>Compromissos de Hoje ({formatDate(todayStr)})</span>
              </div>
              <span className="font-mono tabular-nums text-xs font-bold text-blue-600 dark:text-blue-400">
                {scheduleSummary.hoje.length}
              </span>
            </div>

            {scheduleSummary.hoje.length === 0 ? (
              <p className="text-xs text-zinc-600 dark:text-zinc-400 py-3">
                Nenhuma visita marcada para hoje. Turnos configurados:{' '}
                <strong className="text-zinc-950 dark:text-white">
                  {configAgendamento?.horario_manha || '08:30 às 11:30'}
                </strong>{' '}
                e{' '}
                <strong className="text-zinc-950 dark:text-white">
                  {configAgendamento?.horario_tarde || '13:30 às 17:30'}
                </strong>
                .
              </p>
            ) : (
              <div className="space-y-2.5">
                {scheduleSummary.hoje.slice(0, 4).map((v) => (
                  <div
                    key={v.id}
                    className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/30 p-3 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-bold text-zinc-950 dark:text-white truncate">
                        {v.cliente_nome} · <span className="text-blue-600 dark:text-blue-400">{v.tipo_servico}</span>
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-blue-800 dark:text-blue-300 font-semibold">
                        {v.turno_horario}
                      </p>
                      <p className="text-[11px] text-zinc-700 dark:text-zinc-300 truncate flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-blue-600 shrink-0" />
                        <span>{v.endereco}</span>
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-zinc-950 dark:bg-blue-600 text-white text-[10px] font-semibold shrink-0">
                      {v.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-zinc-950 p-4 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-blue-100 dark:border-blue-900/50">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-950 dark:text-white uppercase tracking-wide">
                <CalendarClock className="w-4 h-4 text-blue-600" />
                <span>Próximos Horários Agendados</span>
              </div>
              <span className="font-mono tabular-nums text-xs font-bold text-blue-600 dark:text-blue-400">
                {scheduleSummary.proximos.length}
              </span>
            </div>

            {scheduleSummary.proximos.length === 0 ? (
              <p className="text-xs text-zinc-600 dark:text-zinc-400 py-3">
                Nenhum agendamento futuro registrado na agenda.
              </p>
            ) : (
              <div className="space-y-2.5">
                {scheduleSummary.proximos.slice(0, 4).map((v) => (
                  <div
                    key={v.id}
                    className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-zinc-950 p-3 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-bold text-zinc-950 dark:text-white truncate">
                        {v.cliente_nome} · <span className="text-blue-600 dark:text-blue-400">{v.tipo_servico}</span>
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-zinc-800 dark:text-blue-300 font-semibold">
                        {formatDate(v.data_visita)} · {v.turno_horario}
                      </p>
                      <p className="text-[11px] text-zinc-600 dark:text-zinc-400 truncate">
                        {v.endereco}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded border border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-200 text-[10px] font-semibold shrink-0">
                      {v.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Pipeline + Recent OS & Low Stock */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 shadow-[0_1px_2px_rgba(37,99,235,0.06)]">
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-blue-100 dark:border-zinc-800">
            <h2 className="text-base font-semibold text-zinc-950 dark:text-white">
              Fila de Ordens de Serviço
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('ordens')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              <span>Ver todas</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Pipeline counters with blue/black bars */}
          <div className="grid grid-cols-5 gap-2 py-4 border-b border-blue-100 dark:border-zinc-800 text-center">
            {pipelineCounts.map((item, idx) => (
              <div key={item.label} className="py-1 space-y-1.5">
                <p className="text-lg font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
                  {item.count}
                </p>
                <div className="h-1.5 w-full rounded-full bg-blue-100 dark:bg-zinc-900 overflow-hidden">
                  <div
                    className={`h-full ${idx % 2 === 0 ? 'bg-blue-600' : 'bg-zinc-950 dark:bg-blue-400'}`}
                    style={{width: `${Math.min(100, (item.count / totalPipeline) * 100)}%`}}
                  />
                </div>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400 truncate">{item.label}</p>
              </div>
            ))}
          </div>

          {ordens.length === 0 ? (
            <div className="py-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Nenhuma ordem de serviço cadastrada ainda.
            </div>
          ) : (
            <div className="divide-y divide-blue-50 dark:divide-zinc-800">
              {ordens.slice(0, 6).map((os) => (
                <div key={os.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                      <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                        OS #{os.numero_os}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate text-zinc-700 dark:text-zinc-300 font-medium">{os.cliente_nome}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatDate(os.data_entrada)}</span>
                    </div>
                    <p className="text-sm font-medium text-zinc-950 dark:text-white truncate">
                      {os.equipamento} {os.marca_modelo ? `— ${os.marca_modelo}` : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    {(() => {
                      const statusMeta = resolveOsStatusMeta(os.status, customStatuses);
                      return (
                        <span
                          className={`inline-block px-2 py-0.5 text-[11px] font-medium rounded border ${statusMeta.colorClass}`}
                        >
                          {statusMeta.shortLabel}
                        </span>
                      );
                    })()}
                    <p className="mt-1 text-xs font-mono tabular-nums font-semibold text-zinc-950 dark:text-white">
                      {formatCurrency(os.valor_total)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Low Stock Alert */}
        <div className="lg:col-span-5 rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 shadow-[0_1px_2px_rgba(37,99,235,0.06)]">
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-blue-100 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-blue-600" />
              <h2 className="text-base font-semibold text-zinc-950 dark:text-white">
                Alertas de Estoque Mínimo
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('estoque')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              <span>Abrir Estoque</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {pecasBaixas.length === 0 ? (
            <div className="py-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Todos os itens estão acima do estoque mínimo.
            </div>
          ) : (
            <div className="divide-y divide-blue-50 dark:divide-zinc-800">
              {pecasBaixas.slice(0, 7).map((p) => (
                <div key={p.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-zinc-950 dark:text-white truncate">{p.nome}</p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      {p.codigo_sku ? `SKU ${p.codigo_sku} · ` : ''}
                      {p.categoria}
                    </p>
                  </div>
                  <div className="text-right shrink-0 font-mono tabular-nums">
                    <span className="text-sm font-bold text-red-600 dark:text-red-400">{p.quantidade}</span>
                    <span className="text-xs text-zinc-500 dark:text-zinc-400"> / mín {p.estoque_minimo}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Edit Metas Modal */}
      {editingMetas && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="text-base font-semibold text-zinc-950 dark:text-white">
                Configurar Metas da Oficina
              </h3>
              <button
                type="button"
                onClick={() => setEditingMetas(false)}
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"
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
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Meta de Faturamento Mensal (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={metaMensal}
                  onChange={(e) => setMetaMensal(e.target.value)}
                  className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Custos Fixos Mensais (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={custosFixos}
                  onChange={(e) => setCustosFixos(e.target.value)}
                  className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Dias Úteis no Mês
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    required
                    value={diasUteisMes}
                    onChange={(e) => setDiasUteisMes(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Dias Úteis Restantes
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="31"
                    required
                    value={diasRestantes}
                    onChange={(e) => setDiasRestantes(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Ticket Médio Estimado (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  value={ticketMedio}
                  onChange={(e) => setTicketMedio(e.target.value)}
                  className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingMetas(false)}
                  className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer"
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
