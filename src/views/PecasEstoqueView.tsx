import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  ImagePlus,
  Minus,
  Package,
  Pencil,
  Plus,
  Search,
  ShoppingBag,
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

  // Peça Modal
  const [pecaModal, setPecaModal] = useState(false);
  const [editingPeca, setEditingPeca] = useState<PecaEstoque | null>(null);
  const [sku, setSku] = useState('');
  const [nome, setNome] = useState('');
  const [categoria, setCategoria] = useState('Componentes Eletrônicos');
  const [fornecedor, setFornecedor] = useState('');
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
    const q = search.trim().toLowerCase();
    return pecas.filter((p) => {
      if (onlyLow && p.quantidade > p.estoque_minimo) return false;
      if (!q) return true;
      return (
        p.nome.toLowerCase().includes(q) ||
        (p.codigo_sku || '').toLowerCase().includes(q) ||
        (p.categoria || '').toLowerCase().includes(q) ||
        (p.fornecedor || '').toLowerCase().includes(q)
      );
    });
  }, [pecas, search, onlyLow]);

  const duplicatePecas = useMemo(() => {
    const normNome = normalizeSearchText(nome);
    const normSku = sku.trim().toLowerCase();
    if (normNome.length < 3 && !normSku) return [] as PecaEstoque[];
    return pecas.filter((p) => {
      if (editingPeca && p.id === editingPeca.id) return false;
      const pSku = (p.codigo_sku || '').trim().toLowerCase();
      const pNome = normalizeSearchText(p.nome);
      const skuMatch = normSku !== '' && pSku !== '' && pSku === normSku;
      const exactName = normNome.length >= 3 && pNome === normNome;
      const partialName =
        normNome.length >= 5 && (pNome.includes(normNome) || normNome.includes(pNome));
      return skuMatch || exactName || partialName;
    });
  }, [pecas, nome, sku, editingPeca]);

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
    setNome('');
    setCategoria('Componentes Eletrônicos');
    setFornecedor('');
    setLocalizacao('');
    setQuantidade('0');
    setEstoqueMinimo('3');
    setPrecoCusto('0');
    setPrecoVenda('0');
    setFotoUrl('');
    setDescricaoDet('');
    setUnidadeVenda('UN');
    setConfirmDuplicatePeca(false);
    setError(null);
    setPecaModal(true);
  };

  const openEditPeca = (p: PecaEstoque) => {
    setEditingPeca(p);
    setSku(p.codigo_sku || '');
    setNome(p.nome);
    setCategoria(p.categoria || 'Componentes Eletrônicos');
    setFornecedor(p.fornecedor || '');
    setLocalizacao(p.localizacao || '');
    setQuantidade(String(p.quantidade));
    setEstoqueMinimo(String(p.estoque_minimo));
    setPrecoCusto(String(p.preco_custo));
    setPrecoVenda(String(p.preco_venda));
    setFotoUrl(p.foto_url || '');
    setDescricaoDet(stripMeterMarker(p.descricao_detalhada));
    setUnidadeVenda(isProductByMeter(p) ? 'M' : 'UN');
    setConfirmDuplicatePeca(false);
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

  const handleSavePeca = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hasExactDuplicatePeca && !confirmDuplicatePeca) {
      setConfirmDuplicatePeca(true);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        user_id: ownerId,
        codigo_sku: sku.trim() || '',
        nome: nome.trim() || '',
        categoria: categoria.trim() || 'Componentes Eletrônicos',
        fornecedor: fornecedor.trim() || null,
        localizacao: localizacao.trim() || null,
        quantidade: Math.max(0, parseInt(quantidade, 10) || 0),
        estoque_minimo: Math.max(0, parseInt(estoqueMinimo, 10) || 0),
        preco_custo: Math.max(0, Number(precoCusto) || 0),
        preco_venda: Math.max(0, Number(precoVenda) || 0),
        foto_url: fotoUrl || '',
        descricao_detalhada: applyMeterMarker(descricaoDet.trim(), unidadeVenda === 'M'),
      };
      if (editingPeca) {
        const {error: upErr} = await supabase.from('pecas_estoque').update(payload).eq('id', editingPeca.id);
        if (upErr) throw upErr;
      } else {
        const {error: inErr} = await supabase.from('pecas_estoque').insert(payload);
        if (inErr) throw inErr;
      }
      setPecaModal(false);
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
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
        .eq('id', p.id);
      if (upErr) throw upErr;
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleDeletePeca = async (id: string) => {
    setError(null);
    try {
      const {error: delErr} = await supabase.from('pecas_estoque').delete().eq('id', id);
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

  return (
    <div className="space-y-5">
      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-blue-50 dark:bg-zinc-800 border border-blue-100 dark:border-zinc-700">
          <button
            type="button"
            onClick={() => setActiveTab('estoque')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              activeTab === 'estoque'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-900/70 dark:text-zinc-400 hover:text-blue-700'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            <span>Peças & Estoque ({pecas.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('pedidos')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              activeTab === 'pedidos'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-900/70 dark:text-zinc-400 hover:text-blue-700'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>Pedidos de Peças ({pedidosPecas.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('cotacoes')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              activeTab === 'cotacoes'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-900/70 dark:text-zinc-400 hover:text-blue-700'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            <span>Cotações ({cotacoes.length})</span>
          </button>
        </div>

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

      {error && !pecaModal && !pedidoModal && !cotModal && (
        <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* TAB 1: ESTOQUE */}
      {activeTab === 'estoque' && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-blue-600 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar peça, SKU, categoria ou fornecedor..."
                className="w-full pl-9 pr-3.5 py-2 rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <button
              type="button"
              onClick={() => setOnlyLow((prev) => !prev)}
              className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                onlyLow
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Somente Estoque Baixo</span>
            </button>
          </div>

          <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
            {filteredPecas.length === 0 ? (
              <div className="p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
                Nenhuma peça cadastrada para os filtros atuais.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-blue-100 dark:border-zinc-800 bg-blue-50/80 dark:bg-blue-950/30 text-xs font-semibold text-blue-950 dark:text-blue-100">
                      <th className="py-3 px-4">Item / SKU</th>
                      <th className="py-3 px-4 hidden md:table-cell">Local / Fornecedor</th>
                      <th className="py-3 px-4 text-center">Saldo</th>
                      <th className="py-3 px-4 text-right hidden sm:table-cell">Custo</th>
                      <th className="py-3 px-4 text-right">Venda</th>
                      <th className="py-3 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-50 dark:divide-zinc-800 text-sm">
                    {filteredPecas.map((p) => {
                      const isLow = p.quantidade <= p.estoque_minimo;
                      const byMeter = isProductByMeter(p);
                      return (
                        <tr key={p.id} className="hover:bg-blue-50/40 dark:hover:bg-zinc-800/40">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3">
                              {p.foto_url ? (
                                <img
                                  src={p.foto_url}
                                  alt={p.nome}
                                  referrerPolicy="no-referrer"
                                  className="w-10 h-10 rounded-lg object-cover border border-zinc-200 dark:border-zinc-700 shrink-0"
                                />
                              ) : (
                                <div className="w-10 h-10 rounded-lg bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-400 shrink-0">
                                  <Package className="w-4 h-4" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="font-medium text-zinc-900 dark:text-white truncate">{p.nome}</p>
                                <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                                  {p.codigo_sku ? `SKU ${p.codigo_sku} · ` : ''}
                                  {p.categoria}
                                  {byMeter ? ' · Venda por metro (m)' : ''}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 hidden md:table-cell text-xs text-zinc-600 dark:text-zinc-400">
                            <p>{p.localizacao || 'Sem prateleira'}</p>
                            <p className="truncate">{p.fornecedor || '—'}</p>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center justify-center gap-1 font-mono tabular-nums whitespace-nowrap">
                              {byMeter && (
                                <button
                                  type="button"
                                  disabled={isBlocked || p.quantidade <= 0}
                                  onClick={() => handleAdjustStock(p, -10)}
                                  className="px-1.5 py-0.5 rounded border border-zinc-200 dark:border-zinc-700 text-[10px] hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                                  title="Remover 10 metros"
                                >
                                  -10
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isBlocked || p.quantidade <= 0}
                                onClick={() => handleAdjustStock(p, -1)}
                                className="p-1 rounded border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span
                                className={`min-w-[3.2rem] text-center font-bold ${
                                  isLow ? 'text-red-600 dark:text-red-400' : 'text-zinc-900 dark:text-white'
                                }`}
                              >
                                {p.quantidade}
                                {byMeter ? ' m' : ''}
                              </span>
                              <button
                                type="button"
                                disabled={isBlocked}
                                onClick={() => handleAdjustStock(p, 1)}
                                className="p-1 rounded border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                              {byMeter && (
                                <button
                                  type="button"
                                  disabled={isBlocked}
                                  onClick={() => handleAdjustStock(p, 10)}
                                  className="px-1.5 py-0.5 rounded border border-zinc-200 dark:border-zinc-700 text-[10px] hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                                  title="Adicionar 10 metros"
                                >
                                  +10
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-zinc-500 dark:text-zinc-400 hidden sm:table-cell whitespace-nowrap">
                            {formatCurrency(p.preco_custo)}
                            {byMeter ? '/m' : ''}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-zinc-900 dark:text-white whitespace-nowrap">
                            {formatCurrency(p.preco_venda)}
                            {byMeter ? ' / m' : ''}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openEditPeca(p)}
                              disabled={isBlocked}
                              className="p-1.5 rounded-lg text-zinc-500 hover:text-blue-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePeca(p.id)}
                              disabled={isBlocked}
                              className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer ml-1"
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
        </>
      )}

      {/* TAB 2: PEDIDOS DE PEÇAS */}
      {activeTab === 'pedidos' && (
        <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
          {pedidosPecas.length === 0 ? (
            <div className="p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Nenhuma solicitação de peça registrada.
            </div>
          ) : (
            <div className="divide-y divide-blue-50 dark:divide-zinc-800">
              {pedidosPecas.map((ped) => (
                <div key={ped.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                      <span className="font-semibold text-zinc-900 dark:text-white">{ped.nome_peca}</span>
                      <span>·</span>
                      <span className="font-mono tabular-nums">Qtd: {ped.quantidade}</span>
                      {ped.numero_os && (
                        <>
                          <span>·</span>
                          <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">OS #{ped.numero_os}</span>
                        </>
                      )}
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                      Motivo: {ped.motivo === 'PARA_OS' ? 'Para concluir OS' : 'Reposição / Faltante'} · Solicitado por:{' '}
                      {ped.solicitado_por || 'Equipe'}
                      {ped.fornecedor_sugerido ? ` · Forn: ${ped.fornecedor_sugerido}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      value={ped.status}
                      disabled={isBlocked}
                      onChange={(e) => handleUpdatePedidoStatus(ped.id, e.target.value as PedidoPeca['status'])}
                      className="rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-200"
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
        <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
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
                        <p className="font-medium text-zinc-900 dark:text-white">{c.produto_nome}</p>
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
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-zinc-900 dark:text-white">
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-xl rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-xl my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-white">
                {editingPeca ? 'Editar Peça / Produto' : 'Cadastrar Peça / Produto'}
              </h3>
              <button
                type="button"
                onClick={() => setPecaModal(false)}
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                {error}
              </div>
            )}

            {duplicatePecas.length > 0 && (
              <div className="mt-4 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 p-3 text-xs text-amber-950 dark:text-amber-200 space-y-1.5">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Aviso de duplicidade no estoque ({duplicatePecas.length})</span>
                </div>
                <ul className="space-y-0.5 pl-5 list-disc">
                  {duplicatePecas.slice(0, 4).map((dup) => (
                    <li key={dup.id}>
                      <strong>{dup.nome}</strong>
                      {dup.codigo_sku ? ` (SKU: ${dup.codigo_sku})` : ''} — Saldo atual:{' '}
                      <span className="font-mono font-semibold">
                        {dup.quantidade}
                        {isProductByMeter(dup) ? ' m' : ' un.'}
                      </span>
                    </li>
                  ))}
                </ul>
                {confirmDuplicatePeca && (
                  <p className="font-semibold text-amber-800 dark:text-amber-300 pt-1">
                    Já existe item idêntico cadastrado. Clique em &quot;Salvar Mesmo Assim&quot; para confirmar.
                  </p>
                )}
              </div>
            )}

            <form onSubmit={handleSavePeca} className="mt-4 space-y-3.5">
              <div className="rounded-xl border border-blue-200/80 dark:border-zinc-700 bg-blue-50/50 dark:bg-zinc-950/60 p-3 space-y-2">
                <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Forma de Venda / Unidade de Estoque
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setUnidadeVenda('UN')}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer text-left ${
                      unidadeVenda === 'UN'
                        ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                        : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300'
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
                        : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    Por Metro (m) — Fios, cabos e arames
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Nome da Peça / Produto *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={
                      unidadeVenda === 'M'
                        ? 'Ex: Arame Aço Inox Cerca Elétrica / Cabo Coaxial 4mm'
                        : 'Ex: Fonte 12V 2A, Placa Central, Bateria...'
                    }
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Código SKU
                  </label>
                  <input
                    type="text"
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Fornecedor
                  </label>
                  <input
                    type="text"
                    value={fornecedor}
                    onChange={(e) => setFornecedor(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Localização / Gaveta
                  </label>
                  <input
                    type="text"
                    value={localizacao}
                    onChange={(e) => setLocalizacao(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    {unidadeVenda === 'M' ? 'Metragem Estoque (m)' : 'Quantidade'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={quantidade}
                    onChange={(e) => setQuantidade(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    {unidadeVenda === 'M' ? 'Estoque Mínimo (m)' : 'Estoque Mínimo'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={estoqueMinimo}
                    onChange={(e) => setEstoqueMinimo(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    {unidadeVenda === 'M' ? 'Custo p/ Metro (R$)' : 'Preço Custo (R$)'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={precoCusto}
                    onChange={(e) => setPrecoCusto(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    {unidadeVenda === 'M' ? 'Venda p/ Metro (R$)' : 'Preço Venda (R$)'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={precoVenda}
                    onChange={(e) => setPrecoVenda(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="flex items-center gap-4">
                {fotoUrl && (
                  <img
                    src={fotoUrl}
                    alt="Prévia da peça"
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-lg object-cover border border-zinc-200 dark:border-zinc-700"
                  />
                )}
                <label className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer">
                  <ImagePlus className="w-4 h-4 text-blue-600" />
                  <span>{uploadingFoto ? 'Enviando WebP...' : 'Enviar Foto para Catálogo/Estoque'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    disabled={uploadingFoto}
                    className="hidden"
                  />
                </label>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Descrição Detalhada (Exibida no Catálogo Online)
                </label>
                <textarea
                  rows={2}
                  value={descricaoDet}
                  onChange={(e) => setDescricaoDet(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPecaModal(false)}
                  className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer ${
                    confirmDuplicatePeca
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-blue-600 hover:bg-blue-700'
                  }`}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-white">Solicitar Peça</h3>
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
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Nome da Peça *
                </label>
                <input
                  type="text"
                  required
                  value={pedNomePeca}
                  onChange={(e) => setPedNomePeca(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Quantidade
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={pedQtd}
                    onChange={(e) => setPedQtd(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Motivo
                  </label>
                  <select
                    value={pedMotivo}
                    onChange={(e) => setPedMotivo(e.target.value as 'FALTANTE' | 'PARA_OS')}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  >
                    <option value="PARA_OS">Para OS</option>
                    <option value="FALTANTE">Faltante no Estoque</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Vincular OS (Opcional)
                  </label>
                  <select
                    value={pedOsId}
                    onChange={(e) => setPedOsId(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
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
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Prioridade
                  </label>
                  <select
                    value={pedPrioridade}
                    onChange={(e) => setPedPrioridade(e.target.value as OsPrioridade)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  >
                    <option value="BAIXA">Baixa</option>
                    <option value="NORMAL">Normal</option>
                    <option value="ALTA">Alta</option>
                    <option value="URGENTE">Urgente</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Fornecedor Sugerido
                </label>
                <input
                  type="text"
                  value={pedFornecedor}
                  onChange={(e) => setPedFornecedor(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPedidoModal(false)}
                  className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium cursor-pointer"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-white">Nova Cotação</h3>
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
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Produto / Peça *
                </label>
                <input
                  type="text"
                  required
                  value={cotProduto}
                  onChange={(e) => setCotProduto(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Fornecedor *
                  </label>
                  <input
                    type="text"
                    required
                    value={cotFornecedor}
                    onChange={(e) => setCotFornecedor(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    SKU
                  </label>
                  <input
                    type="text"
                    value={cotSku}
                    onChange={(e) => setCotSku(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Preço Unit. (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={cotPreco}
                    onChange={(e) => setCotPreco(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Frete (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={cotFrete}
                    onChange={(e) => setCotFrete(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Prazo (dias)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={cotPrazo}
                    onChange={(e) => setCotPrazo(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCotModal(false)}
                  className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium cursor-pointer"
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
    </div>
  );
};
