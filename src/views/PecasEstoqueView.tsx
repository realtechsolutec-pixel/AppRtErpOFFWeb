import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  Database,
  ExternalLink,
  ImagePlus,
  Loader2,
  Minus,
  Package,
  Pencil,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {CotacaoPreco, OrdemServico, OsPrioridade, PecaEstoque, PedidoPeca} from '../types/database';
import {
  applyMeterMarker,
  extractErrorMessage,
  formatCurrency,
  isProductByMeter,
  normalizeSearchText,
  stripMeterMarker,
} from '../lib/formatters';
import {ESTOQUE_FINANCEIRO_OS_SQL_SCRIPT} from '../lib/estoqueOsSql';
import {supabase, uploadImageAsWebP} from '../lib/supabase';

interface Props {
  ownerId: string;
  isBlocked: boolean;
  currentUserName: string;
  pecas: PecaEstoque[];
  pedidosPecas: PedidoPeca[];
  cotacoes: CotacaoPreco[];
  ordens: OrdemServico[];
  onRefresh: () => Promise<void>;
}

interface PecaResearchResult {
  query: string;
  precoMedioCompra: number | null;
  precoMedioVenda: number | null;
  faixaPrecoTexto: string;
  resumo: string;
  imagens: string[];
  sources: Array<{title: string; url: string}>;
  googleImagesUrl: string;
  googleShoppingUrl: string;
}

export const PecasEstoqueView: React.FC<Props> = ({
  ownerId,
  isBlocked,
  currentUserName,
  pecas,
  pedidosPecas,
  cotacoes,
  ordens,
  onRefresh,
}) => {
  const [activeTab, setActiveTab] = useState<'estoque' | 'pedidos' | 'cotacoes'>('estoque');
  const [search, setSearch] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSqlModal, setShowSqlModal] = useState(false);
  const [needsSchemaSql, setNeedsSchemaSql] = useState(false);

  // Peça Modal
  const [pecaModal, setPecaModal] = useState(false);
  const [editingPeca, setEditingPeca] = useState<PecaEstoque | null>(null);
  const [sku, setSku] = useState('');
  const [referencia, setReferencia] = useState('');
  const [nome, setNome] = useState('');
  const [categoria, setCategoria] = useState('Componentes Eletrônicos');
  const [fornecedor, setFornecedor] = useState('');
  const [numeroGaveta, setNumeroGaveta] = useState('');
  const [numeroAmpola, setNumeroAmpola] = useState('');
  const [localizacao, setLocalizacao] = useState('');
  const [quantidade, setQuantidade] = useState('0');
  const [estoqueMinimo, setEstoqueMinimo] = useState('3');
  const [precoCusto, setPrecoCusto] = useState('0');
  const [precoVenda, setPrecoVenda] = useState('0');
  const [fotoUrl, setFotoUrl] = useState('');
  const [descricaoDet, setDescricaoDet] = useState('');
  const [unidadeVenda, setUnidadeVenda] = useState<'UN' | 'M'>('UN');
  const [uploadingFoto, setUploadingFoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDuplicatePeca, setConfirmDuplicatePeca] = useState(false);

  // Image + Average Price Lookup
  const [researching, setResearching] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);
  const [researchResult, setResearchResult] = useState<PecaResearchResult | null>(null);

  // Pedido Peça Modal
  const [pedidoModal, setPedidoModal] = useState(false);
  const [pedNomePeca, setPedNomePeca] = useState('');
  const [pedSku, setPedSku] = useState('');
  const [pedQtd, setPedQtd] = useState('1');
  const [pedMotivo, setPedMotivo] = useState<'FALTANTE' | 'PARA_OS'>('PARA_OS');
  const [pedPrioridade, setPedPrioridade] = useState<OsPrioridade>('NORMAL');
  const [pedOsId, setPedOsId] = useState('');
  const [pedFornecedor, setPedFornecedor] = useState('');
  const [pedObs, setPedObs] = useState('');

  // Cotação Modal
  const [cotModal, setCotModal] = useState(false);
  const [cotProduto, setCotProduto] = useState('');
  const [cotSku, setCotSku] = useState('');
  const [cotFornecedor, setCotFornecedor] = useState('');
  const [cotPreco, setCotPreco] = useState('0');
  const [cotFrete, setCotFrete] = useState('0');
  const [cotPrazo, setCotPrazo] = useState('2');
  const [cotObs, setCotObs] = useState('');

  const filteredPecas = useMemo(() => {
    const q = normalizeSearchText(search);
    return pecas.filter((p) => {
      if (onlyLow && p.quantidade > p.estoque_minimo) return false;
      if (!q) return true;
      return (
        normalizeSearchText(p.nome).includes(q) ||
        normalizeSearchText(p.referencia).includes(q) ||
        normalizeSearchText(p.codigo_sku).includes(q) ||
        normalizeSearchText(p.numero_gaveta).includes(q) ||
        normalizeSearchText(p.numero_ampola).includes(q) ||
        normalizeSearchText(p.localizacao).includes(q) ||
        normalizeSearchText(p.categoria).includes(q) ||
        normalizeSearchText(p.fornecedor).includes(q)
      );
    });
  }, [pecas, search, onlyLow]);

  // Automatic Financial & Profit Totals over displayed/filtered stock
  const stockSummary = useMemo(() => {
    let totalCompra = 0;
    let totalVenda = 0;
    let totalQuantidade = 0;
    let somaLucroUnitario = 0;

    for (const p of filteredPecas) {
      const qtd = Math.max(0, Number(p.quantidade || 0));
      const custo = Math.max(0, Number(p.preco_custo || 0));
      const venda = Math.max(0, Number(p.preco_venda || 0));
      totalCompra += custo * qtd;
      totalVenda += venda * qtd;
      totalQuantidade += qtd;
      somaLucroUnitario += venda - custo;
    }

    const lucroTotalEstimado = totalVenda - totalCompra;
    const lucroMedioPorItem =
      filteredPecas.length > 0 ? somaLucroUnitario / filteredPecas.length : 0;
    const lucroMedioPorUnidade =
      totalQuantidade > 0 ? lucroTotalEstimado / totalQuantidade : 0;

    return {
      totalCompra,
      totalVenda,
      lucroTotalEstimado,
      lucroMedioPorItem,
      lucroMedioPorUnidade,
      totalQuantidade,
      itemCount: filteredPecas.length,
    };
  }, [filteredPecas]);

  const duplicatePecas = useMemo(() => {
    const normNome = normalizeSearchText(nome);
    const normSku = sku.trim().toLowerCase();
    const normRef = normalizeSearchText(referencia);
    if (normNome.length < 3 && !normSku && normRef.length < 2) return [] as PecaEstoque[];
    return pecas.filter((p) => {
      if (editingPeca && p.id === editingPeca.id) return false;
      const pSku = (p.codigo_sku || '').trim().toLowerCase();
      const pNome = normalizeSearchText(p.nome);
      const pRef = normalizeSearchText(p.referencia);
      const skuMatch = normSku !== '' && pSku !== '' && pSku === normSku;
      const refMatch = normRef !== '' && pRef !== '' && pRef === normRef;
      const exactName = normNome.length >= 3 && pNome === normNome;
      const partialName =
        normNome.length >= 5 && (pNome.includes(normNome) || normNome.includes(pNome));
      return skuMatch || refMatch || exactName || partialName;
    });
  }, [pecas, nome, sku, referencia, editingPeca]);

  const hasExactDuplicatePeca = useMemo(() => {
    const normNome = normalizeSearchText(nome);
    const normSku = sku.trim().toLowerCase();
    return duplicatePecas.some((p) => {
      const pSku = (p.codigo_sku || '').trim().toLowerCase();
      const pNome = normalizeSearchText(p.nome);
      return (normSku !== '' && pSku === normSku) || (normNome !== '' && pNome === normNome);
    });
  }, [duplicatePecas, nome, sku]);

  const openCreatePeca = () => {
    setEditingPeca(null);
    setSku('');
    setReferencia('');
    setNome('');
    setCategoria('Componentes Eletrônicos');
    setFornecedor('');
    setNumeroGaveta('');
    setNumeroAmpola('');
    setLocalizacao('');
    setQuantidade('0');
    setEstoqueMinimo('3');
    setPrecoCusto('0');
    setPrecoVenda('0');
    setFotoUrl('');
    setDescricaoDet('');
    setUnidadeVenda('UN');
    setConfirmDuplicatePeca(false);
    setResearchResult(null);
    setResearchError(null);
    setNeedsSchemaSql(false);
    setError(null);
    setPecaModal(true);
  };

  const openEditPeca = (p: PecaEstoque) => {
    setEditingPeca(p);
    setSku(p.codigo_sku || '');
    setReferencia(p.referencia || '');
    setNome(p.nome);
    setCategoria(p.categoria || 'Componentes Eletrônicos');
    setFornecedor(p.fornecedor || '');
    setNumeroGaveta(p.numero_gaveta || '');
    setNumeroAmpola(p.numero_ampola || '');
    setLocalizacao(p.localizacao || '');
    setQuantidade(String(p.quantidade));
    setEstoqueMinimo(String(p.estoque_minimo));
    setPrecoCusto(String(p.preco_custo));
    setPrecoVenda(String(p.preco_venda));
    setFotoUrl(p.foto_url || '');
    setDescricaoDet(stripMeterMarker(p.descricao_detalhada));
    setUnidadeVenda(isProductByMeter(p) ? 'M' : 'UN');
    setConfirmDuplicatePeca(false);
    setResearchResult(null);
    setResearchError(null);
    setNeedsSchemaSql(false);
    setError(null);
    setPecaModal(true);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFoto(true);
    setError(null);
    try {
      const url = await uploadImageAsWebP(file, ownerId, 'pecas', 960);
      setFotoUrl(url);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setUploadingFoto(false);
      e.target.value = '';
    }
  };

  const handleResearchPeca = async () => {
    const cleanName = nome.trim();
    const cleanRef = referencia.trim();
    const cleanSku = sku.trim();
    if (!cleanName && !cleanRef && !cleanSku) {
      setResearchError('Digite o nome, referência ou código da peça antes de pesquisar.');
      return;
    }
    setResearching(true);
    setResearchError(null);
    try {
      const resp = await fetch('/api/estoque/pesquisar-peca', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          nome: cleanName,
          referencia: cleanRef,
          codigo_sku: cleanSku,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error || 'Não foi possível pesquisar imagem e preço no momento.');
      }
      setResearchResult(data as PecaResearchResult);
    } catch (err) {
      setResearchError(err instanceof Error ? err.message : 'Erro ao pesquisar imagem e preço.');
    } finally {
      setResearching(false);
    }
  };

  const handleSavePeca = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hasExactDuplicatePeca && !confirmDuplicatePeca) {
      setConfirmDuplicatePeca(true);
      return;
    }
    setSaving(true);
    setError(null);
    setNeedsSchemaSql(false);
    try {
      const composedLoc =
        localizacao.trim() ||
        [
          numeroGaveta.trim() ? `Gaveta ${numeroGaveta.trim()}` : '',
          numeroAmpola.trim() ? `Ampola ${numeroAmpola.trim()}` : '',
        ]
          .filter(Boolean)
          .join(' · ') ||
        null;

      const payload = {
        user_id: ownerId,
        codigo_sku: sku.trim() || '',
        referencia: referencia.trim() || null,
        nome: nome.trim() || '',
        categoria: categoria.trim() || 'Componentes Eletrônicos',
        fornecedor: fornecedor.trim() || null,
        localizacao: composedLoc,
        numero_gaveta: numeroGaveta.trim() || null,
        numero_ampola: numeroAmpola.trim() || null,
        quantidade: Math.max(0, parseInt(quantidade, 10) || 0),
        estoque_minimo: Math.max(0, parseInt(estoqueMinimo, 10) || 0),
        preco_custo: Math.max(0, Number(precoCusto) || 0),
        preco_venda: Math.max(0, Number(precoVenda) || 0),
        foto_url: fotoUrl.trim() || '',
        descricao_detalhada: applyMeterMarker(descricaoDet.trim(), unidadeVenda === 'M'),
      };
      if (editingPeca) {
        const {error: upErr} = await supabase
          .from('pecas_estoque')
          .update(payload)
          .eq('id', editingPeca.id)
          .eq('user_id', ownerId);
        if (upErr) throw upErr;
      } else {
        const {error: inErr} = await supabase.from('pecas_estoque').insert(payload);
        if (inErr) throw inErr;
      }
      setPecaModal(false);
      await onRefresh();
    } catch (err) {
      const anyErr = err as {code?: string; message?: string};
      const msg = extractErrorMessage(err);
      if (
        anyErr?.code === 'PGRST204' ||
        msg.includes('referencia') ||
        msg.includes('numero_gaveta') ||
        msg.includes('numero_ampola')
      ) {
        setNeedsSchemaSql(true);
      }
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleAdjustStock = async (p: PecaEstoque, delta: number) => {
    const nextQty = Math.max(0, p.quantidade + delta);
    setError(null);
    try {
      const {error: upErr} = await supabase
        .from('pecas_estoque')
        .update({quantidade: nextQty})
        .eq('id', p.id)
        .eq('user_id', ownerId);
      if (upErr) throw upErr;
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleDeletePeca = async (id: string) => {
    setError(null);
    try {
      const {error: delErr} = await supabase
        .from('pecas_estoque')
        .delete()
        .eq('id', id)
        .eq('user_id', ownerId);
      if (delErr) throw delErr;
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleSavePedido = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const linkedOs = ordens.find((o) => o.id === pedOsId);
      const {error: inErr} = await supabase.from('pedidos_pecas').insert({
        user_id: ownerId,
        peca_id: null,
        os_id: pedOsId || null,
        numero_os: linkedOs ? linkedOs.numero_os : null,
        nome_peca: pedNomePeca.trim() || '',
        codigo_sku: pedSku.trim() || '',
        quantidade: Math.max(1, parseInt(pedQtd, 10) || 1),
        motivo: pedMotivo,
        status: 'PENDENTE',
        prioridade: pedPrioridade,
        solicitado_por: currentUserName || '',
        fornecedor_sugerido: pedFornecedor.trim() || '',
        observacoes: pedObs.trim() || '',
      });
      if (inErr) throw inErr;
      setPedidoModal(false);
      setPedNomePeca('');
      setPedSku('');
      setPedObs('');
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleUpdatePedidoStatus = async (id: string, status: PedidoPeca['status']) => {
    setError(null);
    try {
      const {error: upErr} = await supabase.from('pedidos_pecas').update({status}).eq('id', id);
      if (upErr) throw upErr;
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleSaveCotacao = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const {error: inErr} = await supabase.from('cotacoes_precos').insert({
        user_id: ownerId,
        produto_nome: cotProduto.trim() || '',
        codigo_sku: cotSku.trim() || null,
        fornecedor: cotFornecedor.trim() || '',
        preco_unitario: Math.max(0, Number(cotPreco) || 0),
        frete: Math.max(0, Number(cotFrete) || 0),
        prazo_entrega_dias: Math.max(0, parseInt(cotPrazo, 10) || 2),
        observacoes: cotObs.trim() || null,
      });
      if (inErr) throw inErr;
      setCotModal(false);
      setCotProduto('');
      setCotFornecedor('');
      setCotSku('');
      setCotObs('');
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCotacao = async (id: string) => {
    setError(null);
    try {
      const {error: delErr} = await supabase.from('cotacoes_precos').delete().eq('id', id);
      if (delErr) throw delErr;
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const googleQuickImgLink = useMemo(() => {
    const q = [nome.trim(), referencia.trim(), sku.trim()].filter(Boolean).join(' ');
    return q
      ? `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(q)}`
      : 'https://www.google.com/imghp';
  }, [nome, referencia, sku]);

  return (
    <div className="space-y-5">
      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-blue-50 dark:bg-zinc-950 border border-blue-200 dark:border-blue-900/60">
          <button
            type="button"
            onClick={() => setActiveTab('estoque')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              activeTab === 'estoque'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-zinc-900 dark:text-blue-200 hover:bg-white dark:hover:bg-zinc-900'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            <span>Peças & Estoque ({pecas.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('pedidos')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              activeTab === 'pedidos'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-zinc-900 dark:text-blue-200 hover:bg-white dark:hover:bg-zinc-900'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>Pedidos de Peças ({pedidosPecas.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('cotacoes')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              activeTab === 'cotacoes'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-zinc-900 dark:text-blue-200 hover:bg-white dark:hover:bg-zinc-900'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            <span>Cotações ({cotacoes.length})</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSqlModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-zinc-950 px-3 py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5" />
            <span>SQL Supabase</span>
          </button>
          {activeTab === 'estoque' && (
            <button
              type="button"
              onClick={openCreatePeca}
              disabled={isBlocked}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nova Peça / Produto</span>
            </button>
          )}
          {activeTab === 'pedidos' && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setPedidoModal(true);
              }}
              disabled={isBlocked}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Solicitar Peça</span>
            </button>
          )}
          {activeTab === 'cotacoes' && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setCotModal(true);
              }}
              disabled={isBlocked}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nova Cotação</span>
            </button>
          )}
        </div>
      </div>

      {error && !pecaModal && !pedidoModal && !cotModal && (
        <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* TAB 1: ESTOQUE */}
      {activeTab === 'estoque' && (
        <>
          {/* TOP FINANCIAL & PROFIT SUMMARY */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <div className="rounded-xl border border-blue-200 dark:border-blue-900/70 bg-white dark:bg-zinc-950 p-4 shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-400">
                Valor Total de Compra
              </p>
              <p className="mt-1 text-xl font-display font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
                {formatCurrency(stockSummary.totalCompra)}
              </p>
              <p className="mt-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                Custo × Quantidade ({stockSummary.itemCount} itens)
              </p>
            </div>

            <div className="rounded-xl border border-blue-200 dark:border-blue-900/70 bg-white dark:bg-zinc-950 p-4 shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-400">
                Valor Total em Produtos
              </p>
              <p className="mt-1 text-xl font-display font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
                {formatCurrency(stockSummary.totalVenda)}
              </p>
              <p className="mt-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                Venda × Quantidade ({stockSummary.totalQuantidade} un./m)
              </p>
            </div>

            <div className="rounded-xl border border-blue-600 bg-gradient-to-br from-blue-600 to-blue-700 text-white p-4 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-100">
                Lucro Total Estimado
              </p>
              <p className="mt-1 text-xl font-display font-bold font-mono tabular-nums text-white">
                {formatCurrency(stockSummary.lucroTotalEstimado)}
              </p>
              <p className="mt-1 text-[11px] text-blue-100">
                Venda total − Compra total
              </p>
            </div>

            <div className="rounded-xl border border-blue-800 bg-zinc-950 text-white p-4 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-300">
                  Lucro Médio por Item
                </p>
                <BarChart3 className="w-4 h-4 text-blue-400 shrink-0" />
              </div>
              <p className="mt-1 text-xl font-display font-bold font-mono tabular-nums text-white">
                {formatCurrency(stockSummary.lucroMedioPorItem)}
              </p>
              <p className="mt-1 text-[11px] text-blue-200 font-mono tabular-nums">
                Média unitária: {formatCurrency(stockSummary.lucroMedioPorUnidade)}/un.
              </p>
            </div>
          </div>

          {/* Multi-field Search & Low Stock Filter */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative flex-1 max-w-xl">
              <Search className="w-4 h-4 text-blue-600 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nome, referência, código, gaveta ou ampola..."
                className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-blue-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm text-zinc-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <button
              type="button"
              onClick={() => setOnlyLow((prev) => !prev)}
              className={`inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                onlyLow
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-blue-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-800 dark:text-zinc-200 hover:border-blue-400'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Somente Estoque Baixo</span>
            </button>
          </div>

          {/* THUMBNAIL COMPACT CARD GRID */}
          {filteredPecas.length === 0 ? (
            <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Nenhuma peça encontrada para os filtros atuais.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {filteredPecas.map((p) => {
                const isLow = p.quantidade <= p.estoque_minimo;
                const byMeter = isProductByMeter(p);
                const gavetaDisplay = (p.numero_gaveta || p.localizacao || '').trim();
                const ampolaDisplay = (p.numero_ampola || '').trim();
                const unitProfit = Number(p.preco_venda || 0) - Number(p.preco_custo || 0);

                return (
                  <article
                    key={p.id}
                    className="rounded-xl border border-blue-200/90 dark:border-blue-900/70 bg-white dark:bg-zinc-950 overflow-hidden flex flex-col justify-between shadow-[0_1px_2px_rgba(37,99,235,0.05)]"
                  >
                    {/* Top Thumbnail Area */}
                    <div>
                      <div className="relative h-36 w-full bg-blue-50/60 dark:bg-zinc-900 border-b border-blue-100 dark:border-zinc-800 flex items-center justify-center overflow-hidden">
                        {p.foto_url ? (
                          <img
                            src={p.foto_url}
                            alt={p.nome}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain p-2"
                          />
                        ) : (
                          <div className="flex flex-col items-center justify-center gap-1 text-blue-400 dark:text-blue-500">
                            <Package className="w-8 h-8" />
                            <span className="text-[10px] font-medium">Sem foto</span>
                          </div>
                        )}
                      </div>

                      {/* Card Body */}
                      <div className="p-3.5 space-y-2.5">
                        {/* Status tags strip (non-overlapping) */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-[10px] font-semibold text-blue-800 dark:text-blue-300 leading-tight max-w-full truncate">
                            {p.categoria}
                          </span>
                          {byMeter && (
                            <span className="px-2 py-0.5 rounded bg-zinc-950 text-white text-[10px] font-semibold leading-tight">
                              Metro (m)
                            </span>
                          )}
                          {isLow && (
                            <span className="px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-semibold leading-tight">
                              Estoque Baixo
                            </span>
                          )}
                        </div>

                        <h3 className="text-sm font-semibold text-zinc-950 dark:text-white leading-snug line-clamp-2 break-words min-h-[2.4rem]">
                          {p.nome}
                        </h3>

                        {/* Referência / Código / Gaveta / Ampola */}
                        <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-blue-50/50 dark:bg-zinc-900 border border-blue-100 dark:border-zinc-800 p-2 text-[11px]">
                          <div className="min-w-0">
                            <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block">Referência</span>
                            <span className="font-mono font-semibold text-zinc-900 dark:text-white truncate block">
                              {p.referencia || '—'}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block">Código</span>
                            <span className="font-mono font-semibold text-zinc-900 dark:text-white truncate block">
                              {p.codigo_sku || '—'}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block">Gaveta</span>
                            <span className="font-mono font-semibold text-blue-700 dark:text-blue-300 truncate block">
                              {gavetaDisplay || '—'}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block">Ampola</span>
                            <span className="font-mono font-semibold text-blue-700 dark:text-blue-300 truncate block">
                              {ampolaDisplay || '—'}
                            </span>
                          </div>
                        </div>

                        {/* Cost vs Sale Price */}
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <div>
                            <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block">
                              Preço de Custo
                            </span>
                            <span className="font-mono tabular-nums text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                              {formatCurrency(p.preco_custo)}
                              {byMeter ? '/m' : ''}
                            </span>
                          </div>
                          <div className="text-right">
                            <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block">
                              Preço de Venda
                            </span>
                            <span className="font-mono tabular-nums text-sm font-bold text-blue-700 dark:text-blue-400">
                              {formatCurrency(p.preco_venda)}
                              {byMeter ? '/m' : ''}
                            </span>
                          </div>
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-zinc-600 dark:text-zinc-400 flex items-center justify-between">
                          <span>Lucro unit.:</span>
                          <span
                            className={`font-semibold ${
                              unitProfit >= 0 ? 'text-blue-700 dark:text-blue-300' : 'text-red-600'
                            }`}
                          >
                            {formatCurrency(unitProfit)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Quantity Adjusters & Actions */}
                    <div className="px-3.5 pb-3.5 pt-2.5 border-t border-blue-100 dark:border-zinc-800 space-y-2.5">
                      <div className="flex items-center justify-between gap-1 font-mono tabular-nums">
                        <span className="text-[11px] font-sans font-medium text-zinc-600 dark:text-zinc-400">
                          Qtd:
                        </span>
                        <div className="flex items-center gap-1">
                          {byMeter && (
                            <button
                              type="button"
                              disabled={isBlocked || p.quantidade <= 0}
                              onClick={() => handleAdjustStock(p, -10)}
                              className="px-1.5 py-1 rounded border border-blue-200 dark:border-zinc-700 text-[10px] hover:bg-blue-50 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                            >
                              -10
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBlocked || p.quantidade <= 0}
                            onClick={() => handleAdjustStock(p, -1)}
                            className="p-1.5 rounded border border-blue-200 dark:border-zinc-700 hover:bg-blue-50 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                            aria-label="Diminuir quantidade"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span
                            className={`min-w-[2.8rem] text-center text-xs font-bold ${
                              isLow ? 'text-red-600 dark:text-red-400' : 'text-zinc-950 dark:text-white'
                            }`}
                          >
                            {p.quantidade}
                            {byMeter ? 'm' : ''}
                          </span>
                          <button
                            type="button"
                            disabled={isBlocked}
                            onClick={() => handleAdjustStock(p, 1)}
                            className="p-1.5 rounded border border-blue-200 dark:border-zinc-700 hover:bg-blue-50 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                            aria-label="Aumentar quantidade"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          {byMeter && (
                            <button
                              type="button"
                              disabled={isBlocked}
                              onClick={() => handleAdjustStock(p, 10)}
                              className="px-1.5 py-1 rounded border border-blue-200 dark:border-zinc-700 text-[10px] hover:bg-blue-50 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                            >
                              +10
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditPeca(p)}
                          disabled={isBlocked}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-zinc-900 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-600 hover:text-white disabled:opacity-40 cursor-pointer transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Editar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePeca(p.id)}
                          disabled={isBlocked}
                          className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:text-red-600 hover:border-red-300 disabled:opacity-40 cursor-pointer"
                          aria-label="Excluir peça"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* TAB 2: PEDIDOS DE PEÇAS */}
      {activeTab === 'pedidos' && (
        <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
          {pedidosPecas.length === 0 ? (
            <div className="p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Nenhuma solicitação de peça registrada.
            </div>
          ) : (
            <div className="divide-y divide-blue-50 dark:divide-zinc-800">
              {pedidosPecas.map((ped) => (
                <div key={ped.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                      <span className="font-semibold text-zinc-950 dark:text-white">{ped.nome_peca}</span>
                      <span>·</span>
                      <span className="font-mono tabular-nums">Qtd: {ped.quantidade}</span>
                      {ped.numero_os && (
                        <>
                          <span>·</span>
                          <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                            OS #{ped.numero_os}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                      Motivo: {ped.motivo === 'PARA_OS' ? 'Para concluir OS' : 'Reposição / Faltante'} · Solicitado por:{' '}
                      {ped.solicitado_por || 'Equipe'}
                      {ped.fornecedor_sugerido ? ` · Forn: ${ped.fornecedor_sugerido}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      value={ped.status}
                      disabled={isBlocked}
                      onChange={(e) => handleUpdatePedidoStatus(ped.id, e.target.value as PedidoPeca['status'])}
                      className="rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-200"
                    >
                      <option value="PENDENTE">Pendente</option>
                      <option value="PEDIDO_FEITO">Pedido Feito</option>
                      <option value="RECEBIDA">Recebida</option>
                    </select>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: COTAÇÕES DE FORNECEDORES */}
      {activeTab === 'cotacoes' && (
        <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
          {cotacoes.length === 0 ? (
            <div className="p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Nenhuma cotação de fornecedor cadastrada.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-blue-100 dark:border-zinc-800 bg-blue-50/80 dark:bg-blue-950/30 text-xs font-semibold text-blue-950 dark:text-blue-100">
                    <th className="py-3 px-4">Produto</th>
                    <th className="py-3 px-4">Fornecedor</th>
                    <th className="py-3 px-4 text-right">Unitário</th>
                    <th className="py-3 px-4 text-right">Frete</th>
                    <th className="py-3 px-4 text-right">Total c/ Frete</th>
                    <th className="py-3 px-4 text-right">Prazo</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-50 dark:divide-zinc-800 text-sm">
                  {cotacoes.map((c) => (
                    <tr key={c.id}>
                      <td className="py-3 px-4">
                        <p className="font-medium text-zinc-950 dark:text-white">{c.produto_nome}</p>
                        {c.codigo_sku && (
                          <p className="text-xs font-mono text-zinc-500 dark:text-zinc-400">{c.codigo_sku}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-zinc-700 dark:text-zinc-300">{c.fornecedor}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatCurrency(c.preco_unitario)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-500">
                        {formatCurrency(c.frete)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-zinc-950 dark:text-white">
                        {formatCurrency(Number(c.preco_unitario) + Number(c.frete))}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                        {c.prazo_entrega_dias}d
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteCotacao(c.id)}
                          disabled={isBlocked}
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 cursor-pointer"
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
      )}

      {/* Modal Peça */}
      {pecaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl border border-blue-200 dark:border-blue-900/70 bg-white dark:bg-zinc-950 p-6 shadow-xl my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-blue-100 dark:border-zinc-800">
              <h3 className="text-base font-semibold text-zinc-950 dark:text-white">
                {editingPeca ? 'Editar Peça / Produto' : 'Cadastrar Peça / Produto'}
              </h3>
              <button
                type="button"
                onClick={() => setPecaModal(false)}
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-blue-50 dark:hover:bg-zinc-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <div className="mt-4 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-3 text-xs text-red-700 dark:text-red-300 space-y-2">
                <p>{error}</p>
                {needsSchemaSql && (
                  <button
                    type="button"
                    onClick={() => setShowSqlModal(true)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-zinc-950 text-white px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5 text-blue-400" />
                    <span>Ver SQL para atualizar tabela pecas_estoque</span>
                  </button>
                )}
              </div>
            )}

            {duplicatePecas.length > 0 && (
              <div className="mt-4 rounded-xl border border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/50 p-3 text-xs text-blue-950 dark:text-blue-200 space-y-1.5">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>Aviso de duplicidade no estoque ({duplicatePecas.length})</span>
                </div>
                <ul className="space-y-0.5 pl-5 list-disc">
                  {duplicatePecas.slice(0, 4).map((dup) => (
                    <li key={dup.id}>
                      <strong>{dup.nome}</strong>
                      {dup.referencia ? ` · Ref: ${dup.referencia}` : ''}
                      {dup.codigo_sku ? ` · Cód: ${dup.codigo_sku}` : ''} — Saldo:{' '}
                      <span className="font-mono font-semibold">
                        {dup.quantidade}
                        {isProductByMeter(dup) ? ' m' : ' un.'}
                      </span>
                    </li>
                  ))}
                </ul>
                {confirmDuplicatePeca && (
                  <p className="font-semibold text-blue-800 dark:text-blue-300 pt-1">
                    Já existe item idêntico cadastrado. Clique em &quot;Salvar Mesmo Assim&quot; para confirmar.
                  </p>
                )}
              </div>
            )}

            <form onSubmit={handleSavePeca} className="mt-4 space-y-3.5">
              <div className="rounded-xl border border-blue-200 dark:border-zinc-800 bg-blue-50/50 dark:bg-zinc-900 p-3 space-y-2">
                <p className="text-xs font-semibold text-zinc-900 dark:text-white">
                  Forma de Venda / Unidade de Estoque
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setUnidadeVenda('UN')}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer text-left ${
                      unidadeVenda === 'UN'
                        ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                        : 'border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-800 dark:text-zinc-300'
                    }`}
                  >
                    Por Unidade (un) — Peças em geral
                  </button>
                  <button
                    type="button"
                    onClick={() => setUnidadeVenda('M')}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer text-left ${
                      unidadeVenda === 'M'
                        ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                        : 'border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-800 dark:text-zinc-300'
                    }`}
                  >
                    Por Metro (m) — Fios, cabos e arames
                  </button>
                </div>
              </div>

              {/* Nome, Referência, Código */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-6">
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Nome da Peça / Produto *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={
                      unidadeVenda === 'M'
                        ? 'Ex: Arame Aço Inox Cerca Elétrica / Cabo Coaxial 4mm'
                        : 'Ex: Fonte 12V 2A, Placa Central, Barra LED TV...'
                    }
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    className="w-full rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Referência
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: BN44-00807A"
                    value={referencia}
                    onChange={(e) => setReferencia(e.target.value)}
                    className="w-full font-mono rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Código / SKU
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: 1042"
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="w-full font-mono rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
              </div>

              {/* Search Image & Average Price Bar */}
              <div className="rounded-xl border border-blue-300 dark:border-blue-800 bg-zinc-950 text-white p-3.5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div>
                    <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                      <span>Pesquisar Imagem e Média de Preço</span>
                    </p>
                    <p className="text-[11px] text-blue-200">
                      Usa o nome e referência informados acima para buscar foto e faixa de preço no mercado.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={researching}
                      onClick={handleResearchPeca}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      {researching ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Pesquisando...</span>
                        </>
                      ) : (
                        <>
                          <Search className="w-3.5 h-3.5" />
                          <span>Buscar Imagem e Preço</span>
                        </>
                      )}
                    </button>
                    <a
                      href={googleQuickImgLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-500/60 bg-zinc-900 hover:bg-zinc-800 px-2.5 py-1.5 text-[11px] font-semibold text-blue-200"
                    >
                      <span>Google Imagens</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>

                {researchError && (
                  <p className="text-xs text-red-400">{researchError}</p>
                )}

                {researchResult && (
                  <div className="pt-2.5 border-t border-blue-900/70 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs space-y-0.5">
                        {researchResult.faixaPrecoTexto && (
                          <p className="font-semibold text-blue-300">
                            Faixa encontrada: {researchResult.faixaPrecoTexto}
                          </p>
                        )}
                        <p className="text-zinc-200">{researchResult.resumo}</p>
                      </div>
                      {(researchResult.precoMedioCompra !== null ||
                        researchResult.precoMedioVenda !== null) && (
                        <button
                          type="button"
                          onClick={() => {
                            if (researchResult.precoMedioCompra !== null) {
                              setPrecoCusto(String(researchResult.precoMedioCompra));
                            }
                            if (researchResult.precoMedioVenda !== null) {
                              setPrecoVenda(String(researchResult.precoMedioVenda));
                            }
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer shrink-0"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>
                            Aplicar Média (
                            {researchResult.precoMedioCompra !== null
                              ? `C: ${formatCurrency(researchResult.precoMedioCompra)} `
                              : ''}
                            {researchResult.precoMedioVenda !== null
                              ? `V: ${formatCurrency(researchResult.precoMedioVenda)}`
                              : ''}
                            )
                          </span>
                        </button>
                      )}
                    </div>

                    {researchResult.imagens.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-[11px] text-blue-200 font-medium">
                          Clique em uma imagem encontrada para aplicar no cadastro:
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {researchResult.imagens.map((imgUrl) => (
                            <button
                              key={imgUrl}
                              type="button"
                              onClick={() => setFotoUrl(imgUrl)}
                              className={`w-16 h-16 rounded-lg border-2 overflow-hidden bg-white p-0.5 cursor-pointer transition-all ${
                                fotoUrl === imgUrl
                                  ? 'border-blue-400 ring-2 ring-blue-500'
                                  : 'border-zinc-700 hover:border-blue-400'
                              }`}
                            >
                              <img
                                src={imgUrl}
                                alt="Sugestão de produto"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-contain"
                                onError={(e) => {
                                  (e.currentTarget.parentElement as HTMLElement).style.display = 'none';
                                }}
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {researchResult.sources.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {researchResult.sources.map((src) => (
                          <a
                            key={src.url}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded bg-zinc-900 border border-blue-900 px-2 py-0.5 text-[10px] text-blue-300 hover:underline max-w-[200px]"
                          >
                            <span className="truncate">{src.title}</span>
                            <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Gaveta, Ampola, Categoria, Fornecedor */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Nº da Gaveta
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: G-12"
                    value={numeroGaveta}
                    onChange={(e) => setNumeroGaveta(e.target.value)}
                    className="w-full font-mono rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Nº da Ampola
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: A-04"
                    value={numeroAmpola}
                    onChange={(e) => setNumeroAmpola(e.target.value)}
                    className="w-full font-mono rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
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
                    className="w-full rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Fornecedor
                  </label>
                  <input
                    type="text"
                    value={fornecedor}
                    onChange={(e) => setFornecedor(e.target.value)}
                    className="w-full rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    {unidadeVenda === 'M' ? 'Metragem (m)' : 'Quantidade'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={quantidade}
                    onChange={(e) => setQuantidade(e.target.value)}
                    className="w-full font-mono rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    {unidadeVenda === 'M' ? 'Mínimo (m)' : 'Estoque Mín.'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={estoqueMinimo}
                    onChange={(e) => setEstoqueMinimo(e.target.value)}
                    className="w-full font-mono rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    {unidadeVenda === 'M' ? 'Custo/m (R$)' : 'Preço Custo (R$)'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={precoCusto}
                    onChange={(e) => setPrecoCusto(e.target.value)}
                    className="w-full font-mono rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    {unidadeVenda === 'M' ? 'Venda/m (R$)' : 'Preço Venda (R$)'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={precoVenda}
                    onChange={(e) => setPrecoVenda(e.target.value)}
                    className="w-full font-mono rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                {fotoUrl && (
                  <img
                    src={fotoUrl}
                    alt="Prévia da peça"
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-lg object-contain bg-blue-50/40 border border-blue-200 dark:border-zinc-700 shrink-0"
                  />
                )}
                <div className="flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-2 rounded-lg border border-blue-200 dark:border-zinc-700 px-3 py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-zinc-900 cursor-pointer">
                      <ImagePlus className="w-4 h-4 text-blue-600" />
                      <span>{uploadingFoto ? 'Enviando WebP...' : 'Enviar Foto do Aparelho/PC'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handlePhotoUpload}
                        disabled={uploadingFoto}
                        className="hidden"
                      />
                    </label>
                    {fotoUrl && (
                      <button
                        type="button"
                        onClick={() => setFotoUrl('')}
                        className="text-xs text-red-600 hover:underline cursor-pointer"
                      >
                        Remover foto
                      </button>
                    )}
                  </div>
                  <input
                    type="url"
                    placeholder="Ou cole a URL da imagem aqui (https://...)"
                    value={fotoUrl}
                    onChange={(e) => setFotoUrl(e.target.value)}
                    className="w-full rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs text-zinc-950 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                  Descrição Detalhada (Exibida no Catálogo Online)
                </label>
                <textarea
                  rows={2}
                  value={descricaoDet}
                  onChange={(e) => setDescricaoDet(e.target.value)}
                  className="w-full rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPecaModal(false)}
                  className="px-4 py-2 rounded-lg border border-blue-200 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer"
                >
                  {saving
                    ? 'Salvando...'
                    : confirmDuplicatePeca
                      ? 'Salvar Mesmo Assim'
                      : 'Salvar Peça'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Pedido Peça */}
      {pedidoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-blue-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-blue-100 dark:border-zinc-800">
              <h3 className="text-base font-semibold text-zinc-950 dark:text-white">Solicitar Peça</h3>
              <button
                type="button"
                onClick={() => setPedidoModal(false)}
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
            <form onSubmit={handleSavePedido} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                  Nome da Peça *
                </label>
                <input
                  type="text"
                  required
                  value={pedNomePeca}
                  onChange={(e) => setPedNomePeca(e.target.value)}
                  className="w-full rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Quantidade
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={pedQtd}
                    onChange={(e) => setPedQtd(e.target.value)}
                    className="w-full font-mono rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Motivo
                  </label>
                  <select
                    value={pedMotivo}
                    onChange={(e) => setPedMotivo(e.target.value as 'FALTANTE' | 'PARA_OS')}
                    className="w-full rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  >
                    <option value="PARA_OS">Para OS</option>
                    <option value="FALTANTE">Faltante no Estoque</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Vincular OS (Opcional)
                  </label>
                  <select
                    value={pedOsId}
                    onChange={(e) => setPedOsId(e.target.value)}
                    className="w-full rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  >
                    <option value="">Sem OS</option>
                    {ordens.map((o) => (
                      <option key={o.id} value={o.id}>
                        OS #{o.numero_os} - {o.cliente_nome}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Prioridade
                  </label>
                  <select
                    value={pedPrioridade}
                    onChange={(e) => setPedPrioridade(e.target.value as OsPrioridade)}
                    className="w-full rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  >
                    <option value="BAIXA">Baixa</option>
                    <option value="NORMAL">Normal</option>
                    <option value="ALTA">Alta</option>
                    <option value="URGENTE">Urgente</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                  Fornecedor Sugerido
                </label>
                <input
                  type="text"
                  value={pedFornecedor}
                  onChange={(e) => setPedFornecedor(e.target.value)}
                  className="w-full rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPedidoModal(false)}
                  className="px-4 py-2 rounded-lg border border-blue-200 dark:border-zinc-700 text-xs font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-blue-600 text-xs font-semibold text-white cursor-pointer"
                >
                  {saving ? 'Enviando...' : 'Solicitar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Cotação */}
      {cotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-blue-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-blue-100 dark:border-zinc-800">
              <h3 className="text-base font-semibold text-zinc-950 dark:text-white">Nova Cotação</h3>
              <button
                type="button"
                onClick={() => setCotModal(false)}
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
            <form onSubmit={handleSaveCotacao} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                  Produto / Peça *
                </label>
                <input
                  type="text"
                  required
                  value={cotProduto}
                  onChange={(e) => setCotProduto(e.target.value)}
                  className="w-full rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Fornecedor *
                  </label>
                  <input
                    type="text"
                    required
                    value={cotFornecedor}
                    onChange={(e) => setCotFornecedor(e.target.value)}
                    className="w-full rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    SKU
                  </label>
                  <input
                    type="text"
                    value={cotSku}
                    onChange={(e) => setCotSku(e.target.value)}
                    className="w-full font-mono rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Preço Unit. (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={cotPreco}
                    onChange={(e) => setCotPreco(e.target.value)}
                    className="w-full font-mono rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Frete (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={cotFrete}
                    onChange={(e) => setCotFrete(e.target.value)}
                    className="w-full font-mono rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                    Prazo (dias)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={cotPrazo}
                    onChange={(e) => setCotPrazo(e.target.value)}
                    className="w-full font-mono rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-950 dark:text-white"
                  />
                </div>
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCotModal(false)}
                  className="px-4 py-2 rounded-lg border border-blue-200 dark:border-zinc-700 text-xs font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-blue-600 text-xs font-semibold text-white cursor-pointer"
                >
                  {saving ? 'Salvando...' : 'Salvar Cotação'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SQL Modal */}
      {showSqlModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-blue-700 bg-white dark:bg-zinc-950 p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-blue-100 dark:border-zinc-800">
              <h3 className="text-base font-semibold text-zinc-950 dark:text-white">
                Script SQL Supabase (Estoque, Pagamento Misto e OS Sequencial)
              </h3>
              <button
                type="button"
                onClick={() => setShowSqlModal(false)}
                className="p-1.5 rounded-lg text-zinc-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="max-h-80 overflow-auto rounded-xl bg-zinc-950 text-blue-100 border border-blue-900 p-4 text-[11px] font-mono leading-relaxed">
              {ESTOQUE_FINANCEIRO_OS_SQL_SCRIPT}
            </pre>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(ESTOQUE_FINANCEIRO_OS_SQL_SCRIPT);
                }}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer"
              >
                Copiar SQL
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
