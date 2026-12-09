import React, {useMemo, useState} from 'react';
import {
  Ban,
  CheckCircle2,
  ExternalLink,
  History,
  MessageSquareText,
  Minus,
  Package,
  Plus,
  Printer,
  Search,
  Share2,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import type {Cliente, ConfiguracoesOficina, Funcionario, PecaEstoque, Venda} from '../types/database';
import {
  extractErrorMessage,
  formatCurrency,
  formatDateTime,
  formatMetersNumber,
  formatMixedPaymentLabel,
  isProductByMeter,
  parseDecimalInput,
} from '../lib/formatters';
import {buildVendaPdf, sharePdfViaWhatsApp, type WhatsAppShareResult} from '../lib/pdfShare';
import {supabase} from '../lib/supabase';

interface Props {
  isBlocked: boolean;
  currentUserName: string;
  config: ConfiguracoesOficina | null;
  pecas: PecaEstoque[];
  clientes: Cliente[];
  funcionarios: Funcionario[];
  vendas: Venda[];
  onPrintVenda: (venda: Venda) => void;
  onRefresh: () => Promise<void>;
}

interface CartItem {
  peca_id: string | null;
  codigo_sku: string;
  nome: string;
  quantidade: number;
  preco_unitario: number;
  maxEstoque: number;
  porMetro: boolean;
}

export const PdvVendasView: React.FC<Props> = ({
  isBlocked,
  currentUserName,
  config,
  pecas,
  clientes,
  funcionarios,
  vendas,
  onPrintVenda,
  onRefresh,
}) => {
  const [tab, setTab] = useState<'pdv' | 'historico'>('pdv');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);

  const [clienteId, setClienteId] = useState('');
  const [clienteNome, setClienteNome] = useState('Consumidor Final');
  const [clienteTelefone, setClienteTelefone] = useState('');
  const [vendedorId, setVendedorId] = useState('');
  const [vendedorNome, setVendedorNome] = useState(currentUserName);
  const [formaPagamento, setFormaPagamento] = useState('PIX');
  const [pixValorStr, setPixValorStr] = useState('');
  const [dinheiroValorStr, setDinheiroValorStr] = useState('');
  const [cartaoValorStr, setCartaoValorStr] = useState('');
  const [desconto, setDesconto] = useState('0');
  const [pagamentoPendente, setPagamentoPendente] = useState(false);
  const [observacoes, setObservacoes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [sharingVendaId, setSharingVendaId] = useState<string | null>(null);
  const [shareFeedback, setShareFeedback] = useState<WhatsAppShareResult | null>(null);
  const [lastVenda, setLastVenda] = useState<Venda | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const availableProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pecas.filter((p) => {
      if (!q) return true;
      return (
        p.nome.toLowerCase().includes(q) ||
        (p.codigo_sku || '').toLowerCase().includes(q) ||
        (p.categoria || '').toLowerCase().includes(q)
      );
    });
  }, [pecas, search]);

  const subtotal = useMemo(
    () => cart.reduce((acc, item) => acc + item.preco_unitario * item.quantidade, 0),
    [cart],
  );
  const discountVal = Math.max(0, Number(desconto) || 0);
  const total = Math.max(0, subtotal - discountVal);
  const mixedReceivedSum = useMemo(
    () =>
      Math.round(
        (parseDecimalInput(pixValorStr) +
          parseDecimalInput(dinheiroValorStr) +
          parseDecimalInput(cartaoValorStr)) *
          100,
      ) / 100,
    [pixValorStr, dinheiroValorStr, cartaoValorStr],
  );

  const addToCart = (p: PecaEstoque) => {
    if (p.quantidade <= 0) return;
    const byMeter = isProductByMeter(p);
    setError(null);
    setSuccessMsg(null);
    setCart((prev) => {
      const existing = prev.find((i) => i.peca_id === p.id);
      if (existing) {
        const nextQty = Math.round((existing.quantidade + 1) * 100) / 100;
        if (nextQty > p.quantidade) return prev;
        return prev.map((i) =>
          i.peca_id === p.id ? {...i, quantidade: nextQty} : i,
        );
      }
      return [
        ...prev,
        {
          peca_id: p.id,
          codigo_sku: p.codigo_sku || '',
          nome: p.nome,
          quantidade: 1,
          preco_unitario: Number(p.preco_venda || 0),
          maxEstoque: p.quantidade,
          porMetro: byMeter,
        },
      ];
    });
  };

  const updateCartQty = (idx: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((item, i) => {
          if (i !== idx) return item;
          const next = Math.round((item.quantidade + delta) * 100) / 100;
          if (next <= 0) return null;
          if (item.peca_id && next > item.maxEstoque) {
            return {...item, quantidade: item.maxEstoque};
          }
          return {...item, quantidade: next};
        })
        .filter(Boolean) as CartItem[],
    );
  };

  const setCartExactQty = (idx: number, raw: string) => {
    const normalized = raw.replace(',', '.');
    const parsed = Number(normalized);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    setCart((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const clamped = item.peca_id ? Math.min(parsed, item.maxEstoque) : parsed;
        const clean = item.porMetro ? Math.round(clamped * 100) / 100 : Math.max(1, Math.round(clamped));
        return {...item, quantidade: clean};
      }),
    );
  };

  const handleClienteChange = (id: string) => {
    setClienteId(id);
    const c = clientes.find((item) => item.id === id);
    if (c) {
      setClienteNome(c.nome);
      setClienteTelefone(c.telefone || '');
    } else {
      setClienteNome('Consumidor Final');
      setClienteTelefone('');
    }
  };

  const handleVendedorChange = (id: string) => {
    setVendedorId(id);
    const f = funcionarios.find((item) => item.id === id);
    setVendedorNome(f ? f.nome : currentUserName);
  };

  const handleFinalizeSale = async () => {
    if (cart.length === 0) {
      setError('Adicione pelo menos 1 item ao carrinho.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const fractionalMeterAdjustments: Array<{pecaId: string; deductMeters: number; currentStock: number}> = [];
      const rpcItens = cart.map((i) => {
        if (!i.porMetro) {
          return {
            peca_id: i.peca_id,
            codigo_sku: i.codigo_sku,
            nome: i.nome,
            quantidade: Math.max(1, Math.round(i.quantidade)),
            preco_unitario: i.preco_unitario,
          };
        }
        if (Number.isInteger(i.quantidade)) {
          return {
            peca_id: i.peca_id,
            codigo_sku: i.codigo_sku,
            nome: i.nome,
            quantidade: i.quantidade,
            preco_unitario: i.preco_unitario,
          };
        }
        const exactSubtotal = Math.round(i.preco_unitario * i.quantidade * 100) / 100;
        if (i.peca_id) {
          fractionalMeterAdjustments.push({
            pecaId: i.peca_id,
            deductMeters: Math.max(1, Math.round(i.quantidade)),
            currentStock: i.maxEstoque,
          });
        }
        return {
          peca_id: null,
          codigo_sku: i.codigo_sku,
          nome: `${i.nome} (${formatMetersNumber(i.quantidade)} m × ${formatCurrency(i.preco_unitario)}/m)`,
          quantidade: 1,
          preco_unitario: exactSubtotal,
        };
      });

      const pixNum = parseDecimalInput(pixValorStr);
      const dinNum = parseDecimalInput(dinheiroValorStr);
      const carNum = parseDecimalInput(cartaoValorStr);
      const hasSplit = pixNum > 0 || dinNum > 0 || carNum > 0;
      const effectiveForma =
        formaPagamento === 'MISTO' || hasSplit
          ? formatMixedPaymentLabel({
              pix: pixNum,
              dinheiro: dinNum,
              cartao: carNum,
              fallbackForma: formaPagamento === 'MISTO' ? 'Misto' : formaPagamento,
            })
          : formaPagamento;

      const {data, error: rpcErr} = await supabase.rpc('registrar_venda_completa', {
        p_cliente_id: clienteId || null,
        p_cliente_nome: clienteNome.trim() || 'Consumidor Final',
        p_cliente_telefone: clienteTelefone.trim(),
        p_vendedor_id: vendedorId || null,
        p_vendedor_nome: vendedorNome.trim(),
        p_forma_pagamento: effectiveForma,
        p_desconto: discountVal,
        p_pagamento_pendente: pagamentoPendente,
        p_observacoes: observacoes.trim(),
        p_itens: rpcItens,
      });

      if (rpcErr) throw rpcErr;

      if (fractionalMeterAdjustments.length > 0) {
        for (const adj of fractionalMeterAdjustments) {
          const livePeca = pecas.find((p) => p.id === adj.pecaId);
          const baseStock = livePeca ? livePeca.quantidade : adj.currentStock;
          const nextQty = Math.max(0, baseStock - adj.deductMeters);
          await supabase.from('pecas_estoque').update({quantidade: nextQty}).eq('id', adj.pecaId);
        }
      }

      const createdVenda = (Array.isArray(data) ? data[0] : data) as Venda | null;
      setLastVenda(createdVenda || null);
      setCart([]);
      setDesconto('0');
      setPixValorStr('');
      setDinheiroValorStr('');
      setCartaoValorStr('');
      setObservacoes('');
      setPagamentoPendente(false);
      setSuccessMsg(
        `Venda #${createdVenda?.numero_venda ?? ''} registrada com baixa automática de estoque e lançamento financeiro.`,
      );
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleShareVendaPdf = async (venda: Venda) => {
    setSharingVendaId(venda.id);
    setError(null);
    setShareFeedback(null);
    try {
      const {doc, fileName, message} = await buildVendaPdf(venda, config, pecas);
      const result = await sharePdfViaWhatsApp({
        doc,
        fileName,
        phone: venda.cliente_telefone,
        message,
      });
      if (result.method !== 'cancelled') {
        setShareFeedback(result);
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSharingVendaId(null);
    }
  };

  const handleCancelSale = async (venda: Venda) => {
    setError(null);
    try {
      const {error: rpcErr} = await supabase.rpc('cancelar_venda_completa', {
        p_venda_id: venda.id,
      });
      if (rpcErr) throw rpcErr;
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-blue-50 dark:bg-zinc-800 border border-blue-100 dark:border-zinc-700">
          <button
            type="button"
            onClick={() => setTab('pdv')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              tab === 'pdv'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-900/70 dark:text-zinc-400 hover:text-blue-700'
            }`}
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            <span>Frente de Caixa (PDV)</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('historico')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              tab === 'historico'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-900/70 dark:text-zinc-400 hover:text-blue-700'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Histórico de Vendas ({vendas.length})</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 p-3 text-xs text-emerald-800 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
          {lastVenda && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={sharingVendaId === lastVenda.id}
                onClick={() => handleShareVendaPdf(lastVenda)}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Enviar PDF WhatsApp</span>
              </button>
              <button
                type="button"
                onClick={() => onPrintVenda(lastVenda)}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 hover:bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Imprimir Nota</span>
              </button>
            </div>
          )}
        </div>
      )}

      {shareFeedback && (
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

      {tab === 'pdv' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Products Grid */}
          <div className="lg:col-span-7 space-y-4">
            <div className="relative">
              <Search className="w-4 h-4 text-blue-600 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar produto ou peça por nome ou código SKU..."
                className="w-full pl-9 pr-3.5 py-2.5 rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {availableProducts.length === 0 ? (
              <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
                Nenhum item disponível no estoque.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {availableProducts.map((p) => {
                  const outOfStock = p.quantidade <= 0;
                  const byMeter = isProductByMeter(p);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={outOfStock || isBlocked}
                      onClick={() => addToCart(p)}
                      className="text-left rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 hover:border-blue-600 hover:bg-blue-50/30 disabled:opacity-50 transition-colors cursor-pointer flex items-start justify-between gap-3 overflow-hidden"
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        {p.foto_url ? (
                          <img
                            src={p.foto_url}
                            alt={p.nome}
                            referrerPolicy="no-referrer"
                            className="w-12 h-12 rounded-lg object-contain bg-blue-50/50 dark:bg-zinc-950 border border-blue-200 dark:border-zinc-700 shrink-0 p-0.5"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-lg bg-blue-50 dark:bg-zinc-800 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                            <Package className="w-5 h-5" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-sm font-semibold leading-snug text-zinc-900 dark:text-white line-clamp-2 break-words">
                            {p.nome}
                          </p>
                          <p className="text-xs leading-normal text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                            {outOfStock
                              ? 'Sem estoque'
                              : byMeter
                                ? `Disp: ${p.quantidade} m · Metro`
                                : `Disp: ${p.quantidade} un.`}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0 pl-2">
                        <p className="text-sm font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 whitespace-nowrap">
                          {formatCurrency(p.preco_venda)}
                          {byMeter ? '/m' : ''}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Checkout Cart */}
          <div className="lg:col-span-5 rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4 shadow-[0_1px_2px_rgba(37,99,235,0.06)]">
            <h3 className="text-base font-semibold text-zinc-900 dark:text-white pb-3 border-b border-blue-100 dark:border-zinc-800">
              Carrinho da Venda
            </h3>

            {cart.length === 0 ? (
              <p className="py-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Clique nos produtos ao lado para adicionar ao caixa.
              </p>
            ) : (
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-72 overflow-y-auto">
                {cart.map((item, idx) => (
                  <div key={item.peca_id || idx} className="py-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-zinc-900 dark:text-white truncate">{item.nome}</p>
                        <p className="text-[11px] font-mono tabular-nums text-zinc-500">
                          {formatCurrency(item.preco_unitario)} {item.porMetro ? '/ m' : 'un.'} ·{' '}
                          <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                            {formatCurrency(item.preco_unitario * item.quantidade)}
                          </span>
                        </p>
                      </div>
                      <div className="flex items-center gap-1 font-mono tabular-nums shrink-0">
                        <button
                          type="button"
                          onClick={() => updateCartQty(idx, -1)}
                          className="p-1 rounded border border-zinc-200 dark:border-zinc-700 cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        {item.porMetro ? (
                          <div className="flex items-center gap-0.5">
                            <input
                              type="number"
                              min="0.1"
                              step="0.5"
                              max={item.maxEstoque}
                              value={item.quantidade}
                              onChange={(e) => setCartExactQty(idx, e.target.value)}
                              aria-label={`Metragem de ${item.nome}`}
                              className="w-14 text-center text-xs font-semibold rounded border border-blue-200 dark:border-zinc-700 bg-blue-50/40 dark:bg-zinc-950 py-0.5 text-zinc-900 dark:text-white"
                            />
                            <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-400">m</span>
                          </div>
                        ) : (
                          <span className="w-6 text-center text-xs font-semibold">{item.quantidade}</span>
                        )}
                        <button
                          type="button"
                          onClick={() => updateCartQty(idx, 1)}
                          className="p-1 rounded border border-zinc-200 dark:border-zinc-700 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-zinc-400 hover:text-red-600 cursor-pointer ml-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    {item.porMetro && (
                      <div className="flex items-center gap-1.5 text-[10px] font-mono">
                        <span className="font-sans text-zinc-500">Atalhos:</span>
                        {[5, 10, 25, 50].map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => updateCartQty(idx, m)}
                            disabled={item.quantidade >= item.maxEstoque}
                            className="px-1.5 py-0.5 rounded border border-blue-200 dark:border-zinc-700 bg-blue-50/60 dark:bg-zinc-800 text-blue-700 dark:text-blue-300 hover:bg-blue-600 hover:text-white disabled:opacity-40 cursor-pointer"
                          >
                            +{m}m
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-3 pt-3 border-t border-zinc-200 dark:border-zinc-800">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Cliente
                  </label>
                  <select
                    value={clienteId}
                    onChange={(e) => handleClienteChange(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-2 text-xs text-zinc-900 dark:text-white"
                  >
                    <option value="">Consumidor Final</option>
                    {clientes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Vendedor
                  </label>
                  <select
                    value={vendedorId}
                    onChange={(e) => handleVendedorChange(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-2 text-xs text-zinc-900 dark:text-white"
                  >
                    <option value="">{currentUserName}</option>
                    {funcionarios.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.nome}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Forma de Pagamento
                  </label>
                  <select
                    value={formaPagamento}
                    onChange={(e) => setFormaPagamento(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-2 text-xs text-zinc-900 dark:text-white"
                  >
                    <option value="PIX">PIX</option>
                    <option value="DINHEIRO">Dinheiro</option>
                    <option value="CARTAO_CREDITO">Cartão de Crédito</option>
                    <option value="CARTAO_DEBITO">Cartão de Débito</option>
                    <option value="MISTO">Pagamento Misto (Pix / Dinheiro / Cartão)</option>
                    <option value="TRANSFERENCIA">Transferência</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Desconto (R$)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={desconto}
                    onChange={(e) => setDesconto(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-2 text-xs text-zinc-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Pagamento Misto 100% Editável */}
              <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-zinc-950 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-blue-900 dark:text-blue-200">
                    Dividir Recebimento (opcional)
                  </span>
                  <span className="font-mono font-bold text-blue-700 dark:text-blue-300">
                    Soma: {formatCurrency(mixedReceivedSum)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] text-zinc-600 dark:text-zinc-400 mb-0.5">
                      Pix (R$)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={pixValorStr}
                      onChange={(e) => setPixValorStr(e.target.value)}
                      placeholder="0,00"
                      className="w-full font-mono rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-1.5 text-xs text-zinc-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-600 dark:text-zinc-400 mb-0.5">
                      Dinheiro (R$)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={dinheiroValorStr}
                      onChange={(e) => setDinheiroValorStr(e.target.value)}
                      placeholder="0,00"
                      className="w-full font-mono rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-1.5 text-xs text-zinc-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-600 dark:text-zinc-400 mb-0.5">
                      Cartão (R$)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={cartaoValorStr}
                      onChange={(e) => setCartaoValorStr(e.target.value)}
                      placeholder="0,00"
                      className="w-full font-mono rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-1.5 text-xs text-zinc-900 dark:text-white"
                    />
                  </div>
                </div>
              </div>

              {/* Balão de Observações da Nota */}
              <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-zinc-950 p-3 space-y-1">
                <label className="flex items-center gap-1.5 text-[11px] font-semibold text-blue-900 dark:text-blue-200">
                  <MessageSquareText className="w-3.5 h-3.5 text-blue-600" />
                  <span>Observações da Nota de Venda</span>
                </label>
                <textarea
                  rows={2}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  placeholder="Anotações para exibir na Nota de Venda..."
                  className="w-full rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-900 dark:text-white"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pagamentoPendente}
                  onChange={(e) => setPagamentoPendente(e.target.checked)}
                />
                <span>Registrar como pagamento pendente (fiado / a prazo)</span>
              </label>

              <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-1 font-mono tabular-nums text-xs">
                <div className="flex justify-between text-zinc-500">
                  <span>Subtotal</span>
                  <span>{formatCurrency(subtotal)}</span>
                </div>
                <div className="flex justify-between text-base font-bold text-zinc-900 dark:text-white">
                  <span className="font-sans">Total a Pagar</span>
                  <span>{formatCurrency(total)}</span>
                </div>
              </div>

              <button
                type="button"
                disabled={isBlocked || submitting || cart.length === 0}
                onClick={handleFinalizeSale}
                className="w-full py-3 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                {submitting ? 'Finalizando Venda...' : 'Finalizar Venda no PDV'}
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Histórico de Vendas */
        <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
          {vendas.length === 0 ? (
            <div className="p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Nenhuma venda realizada até o momento.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-blue-100 dark:border-zinc-800 bg-blue-50/80 dark:bg-blue-950/30 text-xs font-semibold text-blue-950 dark:text-blue-100">
                    <th className="py-3 px-4">Venda</th>
                    <th className="py-3 px-4">Cliente & Pagamento</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Total</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-50 dark:divide-zinc-800 text-sm">
                  {vendas.map((v) => (
                    <tr key={v.id} className="hover:bg-blue-50/40 dark:hover:bg-zinc-800/40">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <p className="font-mono font-bold text-blue-700 dark:text-blue-400">
                          #{v.numero_venda}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-zinc-500">
                          {formatDateTime(v.data_venda)}
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-zinc-900 dark:text-white">{v.cliente_nome}</p>
                        <p className="text-xs text-zinc-500">
                          {v.forma_pagamento} · {(v.itens || []).length} item(ns)
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs font-medium">
                        <span
                          className={
                            v.status === 'CONCLUIDA'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : v.status === 'PENDENTE'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-red-600 dark:text-red-400'
                          }
                        >
                          {v.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                        {formatCurrency(v.valor_total)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={sharingVendaId === v.id}
                          onClick={() => handleShareVendaPdf(v)}
                          className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 disabled:opacity-40 cursor-pointer"
                          title="Enviar PDF da Nota de Venda via WhatsApp"
                        >
                          <Share2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onPrintVenda(v)}
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-blue-600 cursor-pointer ml-1"
                          title="Imprimir Nota de Venda A4 / 80mm"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                        {v.status !== 'CANCELADA' && (
                          <button
                            type="button"
                            disabled={isBlocked}
                            onClick={() => handleCancelSale(v)}
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 disabled:opacity-40 cursor-pointer ml-1"
                            title="Cancelar Venda e Estornar Estoque"
                          >
                            <Ban className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
