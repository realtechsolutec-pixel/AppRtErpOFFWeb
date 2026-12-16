import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  Calculator,
  ExternalLink,
  Globe,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type {ConfiguracoesOficina, ServicoCatalogo} from '../types/database';
import {extractErrorMessage, formatCurrency, normalizeSearchText} from '../lib/formatters';
import {supabase} from '../lib/supabase';

interface Props {
  ownerId: string;
  isBlocked: boolean;
  config: ConfiguracoesOficina | null;
  servicos: ServicoCatalogo[];
  onRefresh: () => Promise<void>;
}

interface SearchSource {
  title: string;
  uri: string;
}

interface SearchResponse {
  query: string;
  answer: string;
  sources: SearchSource[];
  googleAiSearchUrl: string;
}

const QUICK_SUGGESTIONS = [
  'Troca de tela Smart TV LED 43 polegadas mão de obra',
  'Instalação de câmera CFTV por ponto valor serviço',
  'Manutenção e troca de arame cerca elétrica por metro',
  'Reparo em placa eletrônica nobreak e fonte',
];

export const ServicosPrecificacaoView: React.FC<Props> = ({
  ownerId,
  isBlocked,
  config,
  servicos,
  onRefresh,
}) => {
  // AI + Google Search State (NO region filter)
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResult, setSearchResult] = useState<SearchResponse | null>(null);

  // Pricing Calculator State
  const [calcCustoMaterial, setCalcCustoMaterial] = useState('0');
  const [calcOutrosCustos, setCalcOutrosCustos] = useState('0');
  const [calcHoras, setCalcHoras] = useState('1.5');
  const [calcValorHora, setCalcValorHora] = useState('90');
  const [calcMargemPct, setCalcMargemPct] = useState('35');

  // Services CRUD + Duplicate Warning
  const [serviceSearch, setServiceSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ServicoCatalogo | null>(null);
  const [nome, setNome] = useState('');
  const [categoria, setCategoria] = useState(
    config?.categorias_equipamento?.[0] || 'Eletrônica Geral',
  );
  const [valorPadrao, setValorPadrao] = useState('0');
  const [garantiaDias, setGarantiaDias] = useState(String(config?.garantia_padrao_dias ?? 90));
  const [tempoEstimado, setTempoEstimado] = useState('1 a 2 dias úteis');
  const [descricao, setDescricao] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [crudError, setCrudError] = useState<string | null>(null);

  const googleAiDirectUrl = useMemo(() => {
    const clean = query.trim();
    return clean
      ? `https://www.google.com/search?udm=50&q=${encodeURIComponent(clean)}`
      : 'https://www.google.com/search?udm=50';
  }, [query]);

  const calcTotals = useMemo(() => {
    const mat = Math.max(0, Number(calcCustoMaterial) || 0);
    const out = Math.max(0, Number(calcOutrosCustos) || 0);
    const hrs = Math.max(0, Number(calcHoras) || 0);
    const vHora = Math.max(0, Number(calcValorHora) || 0);
    const margem = Math.max(0, Number(calcMargemPct) || 0);
    const custoBase = mat + out + hrs * vHora;
    const precoSugerido = Math.round(custoBase * (1 + margem / 100) * 100) / 100;
    const lucro = Math.max(0, precoSugerido - mat - out);
    return {custoBase, precoSugerido, lucro};
  }, [calcCustoMaterial, calcOutrosCustos, calcHoras, calcValorHora, calcMargemPct]);

  const duplicateServicos = useMemo(() => {
    const norm = normalizeSearchText(nome);
    if (norm.length < 3) return [] as ServicoCatalogo[];
    return servicos.filter((s) => {
      if (editing && s.id === editing.id) return false;
      return normalizeSearchText(s.nome) === norm;
    });
  }, [servicos, nome, editing]);

  const filteredServicos = useMemo(() => {
    const q = normalizeSearchText(serviceSearch);
    if (!q) return servicos;
    return servicos.filter(
      (s) =>
        normalizeSearchText(s.nome).includes(q) ||
        normalizeSearchText(s.categoria).includes(q) ||
        normalizeSearchText(s.descricao).includes(q),
    );
  }, [servicos, serviceSearch]);

  const runSearch = async (customQuery?: string) => {
    const term = (customQuery ?? query).trim();
    if (!term) {
      setSearchError('Digite o serviço ou peça que deseja pesquisar.');
      return;
    }
    if (customQuery !== undefined) {
      setQuery(customQuery);
    }
    setSearching(true);
    setSearchError(null);
    try {
      const response = await fetch('/api/precificacao/pesquisar', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({query: term}),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || 'Não foi possível consultar os preços no momento.');
      }
      setSearchResult(data as SearchResponse);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Erro ao pesquisar preços.');
    } finally {
      setSearching(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runSearch();
  };

  const openCreateService = (prefillName = '', prefillPrice = '0', prefillTime = '1 a 2 dias úteis') => {
    setEditing(null);
    setNome(prefillName);
    setCategoria(config?.categorias_equipamento?.[0] || 'Eletrônica Geral');
    setValorPadrao(prefillPrice);
    setGarantiaDias(String(config?.garantia_padrao_dias ?? 90));
    setTempoEstimado(prefillTime);
    setDescricao('');
    setConfirmDuplicate(false);
    setCrudError(null);
    setModalOpen(true);
  };

  const openEditService = (s: ServicoCatalogo) => {
    setEditing(s);
    setNome(s.nome);
    setCategoria(s.categoria || 'Eletrônica Geral');
    setValorPadrao(String(s.valor_padrao ?? 0));
    setGarantiaDias(String(s.garantia_dias ?? 90));
    setTempoEstimado(s.tempo_estimado || '');
    setDescricao(s.descricao || '');
    setConfirmDuplicate(false);
    setCrudError(null);
    setModalOpen(true);
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nome.trim()) {
      setCrudError('Informe o nome do serviço.');
      return;
    }
    if (duplicateServicos.length > 0 && !confirmDuplicate) {
      setConfirmDuplicate(true);
      return;
    }
    setSaving(true);
    setCrudError(null);
    try {
      const payload = {
        user_id: ownerId,
        nome: nome.trim(),
        categoria: categoria.trim() || 'Eletrônica Geral',
        valor_padrao: Math.max(0, Number(valorPadrao) || 0),
        garantia_dias: Math.max(0, parseInt(garantiaDias, 10) || 90),
        tempo_estimado: tempoEstimado.trim(),
        descricao: descricao.trim(),
      };
      if (editing) {
        const {error: upErr} = await supabase
          .from('servicos_catalogo')
          .update(payload)
          .eq('id', editing.id)
          .eq('user_id', ownerId);
        if (upErr) throw upErr;
      } else {
        const {error: inErr} = await supabase.from('servicos_catalogo').insert(payload);
        if (inErr) throw inErr;
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setCrudError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteService = async (id: string) => {
    setCrudError(null);
    try {
      const {error: delErr} = await supabase
        .from('servicos_catalogo')
        .delete()
        .eq('id', id)
        .eq('user_id', ownerId);
      if (delErr) throw delErr;
      await onRefresh();
    } catch (err) {
      setCrudError(extractErrorMessage(err));
    }
  };

  const categories = config?.categorias_equipamento?.length
    ? config.categorias_equipamento
    : ['Eletrônica Geral', 'CFTV / Câmeras & DVR', 'Alarme / Cerca Elétrica', 'Nobreak / Fonte'];

  return (
    <div className="space-y-6">
      {/* Top Grid: Google AI Search + Pricing Calculator */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Google AI Mode Research Card */}
        <section className="xl:col-span-7 rounded-2xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-[0_1px_2px_rgba(37,99,235,0.05)] flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                  Pesquisa de Preços — Google Modo IA
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Pesquise valores de mão de obra ou serviços na web e abra diretamente no Google Modo IA já preenchido.
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleSearchSubmit} className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-blue-600 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Ex: Quanto cobrar para trocar LED de TV 43 ou instalar 4 câmeras..."
                  className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <button
                type="submit"
                disabled={searching}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer whitespace-nowrap shadow-xs"
              >
                {searching ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Pesquisando...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Buscar Resposta IA</span>
                  </>
                )}
              </button>
              <a
                href={googleAiDirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/40 px-3.5 py-2.5 text-xs font-semibold text-blue-700 dark:text-blue-300 whitespace-nowrap"
                title="Abrir esta busca diretamente na página do Google no Modo IA"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Google Modo IA</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => runSearch(s)}
                  className="text-[11px] rounded-lg border border-blue-100 dark:border-zinc-700 bg-blue-50/50 dark:bg-zinc-950 px-2.5 py-1 text-blue-800 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-zinc-800 cursor-pointer text-left"
                >
                  {s}
                </button>
              ))}
            </div>
          </form>

          {searchError && (
            <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 p-3 text-xs text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-2">
              <span>{searchError}</span>
              <a
                href={googleAiDirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white"
              >
                <span>Abrir no Google Modo IA</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}

          {searchResult ? (
            <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-blue-50/30 dark:bg-zinc-950/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-100 dark:border-zinc-800 pb-2.5">
                <p className="text-xs font-semibold text-blue-950 dark:text-blue-200">
                  Resultado para: &quot;{searchResult.query}&quot;
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isBlocked}
                    onClick={() => openCreateService(searchResult.query, '0')}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Cadastrar Serviço</span>
                  </button>
                  <a
                    href={searchResult.googleAiSearchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50"
                  >
                    <span>Ver no Google Modo IA</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>

              <div className="text-xs sm:text-sm leading-relaxed text-zinc-800 dark:text-zinc-200 whitespace-pre-line">
                {searchResult.answer}
              </div>

              {searchResult.sources.length > 0 && (
                <div className="pt-2 border-t border-blue-100 dark:border-zinc-800 space-y-1.5">
                  <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                    Fontes consultadas no Google:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {searchResult.sources.map((src, i) => (
                      <a
                        key={`${src.uri}-${i}`}
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-1 text-[11px] text-blue-700 dark:text-blue-300 hover:underline max-w-[260px]"
                      >
                        <span className="truncate">{src.title}</span>
                        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            !searching && (
              <div className="rounded-xl border border-dashed border-blue-200 dark:border-zinc-700 bg-blue-50/20 dark:bg-zinc-950/30 p-6 text-center space-y-2">
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  Digite o serviço na caixa acima e clique em <strong>Buscar Resposta IA</strong> para obter estimativas reais com fontes da web, ou clique em <strong>Google Modo IA</strong> para abrir a página oficial já preenchida.
                </p>
              </div>
            )
          )}
        </section>

        {/* Pricing Calculator Card */}
        <section className="xl:col-span-5 rounded-2xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-[0_1px_2px_rgba(37,99,235,0.05)] flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-zinc-950 dark:bg-blue-700 text-white flex items-center justify-center shrink-0">
                <Calculator className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                  Calculadora de Precificação
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Calcule seu preço ideal considerando horas técnicas, peças e margem.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Peças / Material (R$)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={calcCustoMaterial}
                  onChange={(e) => setCalcCustoMaterial(e.target.value)}
                  className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Deslocamento / Outros (R$)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={calcOutrosCustos}
                  onChange={(e) => setCalcOutrosCustos(e.target.value)}
                  className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Horas de Trabalho
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={calcHoras}
                  onChange={(e) => setCalcHoras(e.target.value)}
                  className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Valor Hora Técnica (R$)
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={calcValorHora}
                  onChange={(e) => setCalcValorHora(e.target.value)}
                  className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Margem de Lucro / Reserva Técnica (%)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={calcMargemPct}
                onChange={(e) => setCalcMargemPct(e.target.value)}
                className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
              />
            </div>
          </div>

          <div className="rounded-xl bg-gradient-to-br from-blue-600 to-blue-700 text-white p-4 space-y-3">
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <p className="text-blue-100">Custo Base</p>
                <p className="font-mono tabular-nums font-semibold text-sm">
                  {formatCurrency(calcTotals.custoBase)}
                </p>
              </div>
              <div>
                <p className="text-blue-100">Margem Bruta</p>
                <p className="font-mono tabular-nums font-semibold text-sm">
                  {formatCurrency(calcTotals.lucro)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-blue-100">Preço Sugerido</p>
                <p className="font-mono tabular-nums font-bold text-lg">
                  {formatCurrency(calcTotals.precoSugerido)}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={isBlocked}
              onClick={() =>
                openCreateService(
                  query.trim(),
                  String(calcTotals.precoSugerido),
                  `${calcHoras}h estimadas`,
                )
              }
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-zinc-950 hover:bg-zinc-900 disabled:opacity-50 px-3 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Salvar Preço na Tabela de Serviços</span>
            </button>
          </div>
        </section>
      </div>

      {/* Services Table Section */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-blue-600 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={serviceSearch}
              onChange={(e) => setServiceSearch(e.target.value)}
              placeholder="Filtrar serviços cadastrados..."
              className="w-full pl-9 pr-3.5 py-2 rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <button
            type="button"
            disabled={isBlocked}
            onClick={() => openCreateService()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Serviço</span>
          </button>
        </div>

        {crudError && !modalOpen && (
          <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-3 text-xs text-red-700 dark:text-red-300">
            {crudError}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredServicos.length === 0 ? (
            <div className="md:col-span-2 lg:col-span-3 rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Nenhum serviço cadastrado ainda. Utilize a busca ou a calculadora acima para criar o primeiro serviço!
            </div>
          ) : (
            filteredServicos.map((s) => (
              <div
                key={s.id}
                className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 flex flex-col justify-between gap-3 shadow-[0_1px_2px_rgba(37,99,235,0.05)]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Wrench className="w-4 h-4 text-blue-600 shrink-0" />
                      <h3 className="text-sm font-semibold text-zinc-900 dark:text-white truncate">
                        {s.nome}
                      </h3>
                    </div>
                    <span className="text-sm font-mono tabular-nums font-bold text-blue-700 dark:text-blue-400 shrink-0">
                      {formatCurrency(s.valor_padrao)}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                    {s.categoria} · Garantia {s.garantia_dias}d
                    {s.tempo_estimado ? ` · ${s.tempo_estimado}` : ''}
                  </p>
                  {s.descricao && (
                    <p className="text-xs text-zinc-600 dark:text-zinc-300 mt-2 line-clamp-2">
                      {s.descricao}
                    </p>
                  )}
                </div>

                <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => runSearch(s.nome)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Pesquisar Preço IA</span>
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isBlocked}
                      onClick={() => openEditService(s)}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-blue-600 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isBlocked}
                      onClick={() => handleDeleteService(s.id)}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Service Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-white">
                {editing ? 'Editar Serviço' : 'Novo Serviço / Precificação'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-zinc-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {crudError && (
              <div className="mt-4 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-3 text-xs text-red-700 dark:text-red-300">
                {crudError}
              </div>
            )}

            {duplicateServicos.length > 0 && (
              <div className="mt-4 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Aviso de duplicidade de serviço ({duplicateServicos.length})</span>
                </div>
                <ul className="list-disc pl-5">
                  {duplicateServicos.slice(0, 3).map((d) => (
                    <li key={d.id}>
                      <strong>{d.nome}</strong> — {formatCurrency(d.valor_padrao)}
                    </li>
                  ))}
                </ul>
                {confirmDuplicate && (
                  <p className="font-semibold text-amber-800 dark:text-amber-300">
                    Já existe serviço com este nome. Clique em &quot;Salvar Mesmo Assim&quot; para confirmar.
                  </p>
                )}
              </div>
            )}

            <form onSubmit={handleSaveService} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Nome do Serviço *
                </label>
                <input
                  type="text"
                  required
                  value={nome}
                  onChange={(e) => {
                    setNome(e.target.value);
                    setConfirmDuplicate(false);
                  }}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Categoria
                  </label>
                  <select
                    value={categoria}
                    onChange={(e) => setCategoria(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  >
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Valor Padrão (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={valorPadrao}
                    onChange={(e) => setValorPadrao(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Garantia (dias)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={garantiaDias}
                    onChange={(e) => setGarantiaDias(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Tempo Estimado
                  </label>
                  <input
                    type="text"
                    value={tempoEstimado}
                    onChange={(e) => setTempoEstimado(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Descrição
                </label>
                <textarea
                  rows={2}
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>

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
                  className={`px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer ${
                    confirmDuplicate
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-blue-600 hover:bg-blue-700'
                  }`}
                >
                  {saving
                    ? 'Salvando...'
                    : confirmDuplicate
                      ? 'Salvar Mesmo Assim'
                      : 'Salvar Serviço'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
