import React, {useEffect, useMemo, useState} from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Minus,
  Package,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import type {CatalogoPublicoResponse} from '../types/database';
import {
  buildPixPayload,
  extractErrorMessage,
  formatCurrency,
  isProductByMeter,
  stripMeterMarker,
} from '../lib/formatters';
import {sanitizeExternalUrl, supabase} from '../lib/supabase';

interface Props {
  ownerId: string;
  onExitPublic?: () => void;
}

interface CartItem {
  peca_id: string;
  nome: string;
  preco_venda: number;
  quantidade: number;
  max: number;
  porMetro: boolean;
}

export const PublicCatalogoView: React.FC<Props> = ({ownerId, onExitPublic}) => {
  const [data, setData] = useState<CatalogoPublicoResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('TODAS');
  const [cart, setCart] = useState<CartItem[]>([]);

  const [clienteNome, setClienteNome] = useState('');
  const [clienteTel, setClienteTel] = useState('');
  const [formaPgto, setFormaPgto] = useState<'PIX' | 'CARTAO' | 'COMBINAR'>('PIX');
  const [obs, setObs] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [orderResult, setOrderResult] = useState<{numero_pedido: number; total: number} | null>(null);
  const [pixQrUrl, setPixQrUrl] = useState<string>('');
  const [pixPayload, setPixPayload] = useState<string>('');
  const [copiedPix, setCopiedPix] = useState(false);

  useEffect(() => {
    const cleanId = ownerId.trim();
    if (!cleanId) {
      setError('Link de catálogo inválido.');
      setLoading(false);
      return;
    }

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const {data: res, error: rpcErr} = await supabase.rpc('get_catalogo_publico', {
          p_owner_id: cleanId,
        });
        if (rpcErr) throw rpcErr;
        if (!res) {
          setError('Catálogo não encontrado para esta loja.');
          setData(null);
        } else {
          setData(res as CatalogoPublicoResponse);
        }
      } catch (err) {
        setError(extractErrorMessage(err));
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [ownerId]);

  const total = useMemo(
    () => cart.reduce((acc, i) => acc + i.preco_venda * i.quantidade, 0),
    [cart],
  );

  useEffect(() => {
    const genPix = async () => {
      const chave = data?.oficina?.chave_pix?.trim();
      if (!chave || total <= 0) {
        setPixPayload('');
        setPixQrUrl('');
        return;
      }
      const payload = buildPixPayload({
        chave,
        nomeRecebedor: data?.oficina?.nome_recebedor_pix || data?.oficina?.nome_loja || 'RTERP',
        cidade: data?.oficina?.cidade_pix || 'SAO PAULO',
        valor: total,
        txid: 'RTERP',
      });
      setPixPayload(payload);
      try {
        const url = await QRCode.toDataURL(payload, {width: 200, margin: 1});
        setPixQrUrl(url);
      } catch {
        setPixQrUrl('');
      }
    };
    genPix();
  }, [data, total]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of data?.produtos || []) {
      if (p.categoria?.trim()) set.add(p.categoria.trim());
    }
    return ['TODAS', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'))];
  }, [data]);

  const filteredProducts = useMemo(() => {
    const list = data?.produtos || [];
    const q = search.trim().toLowerCase();
    return list.filter((p) => {
      if (selectedCategory !== 'TODAS' && (p.categoria || '').trim() !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        p.nome.toLowerCase().includes(q) ||
        p.categoria.toLowerCase().includes(q) ||
        p.codigo_sku.toLowerCase().includes(q)
      );
    });
  }, [data, search, selectedCategory]);

  const addToCart = (p: CatalogoPublicoResponse['produtos'][number]) => {
    const byMeter = isProductByMeter(p);
    setOrderResult(null);
    setCart((prev) => {
      const existing = prev.find((i) => i.peca_id === p.id);
      if (existing) {
        if (existing.quantidade >= p.quantidade) return prev;
        return prev.map((i) => (i.peca_id === p.id ? {...i, quantidade: i.quantidade + 1} : i));
      }
      return [
        ...prev,
        {
          peca_id: p.id,
          nome: p.nome,
          preco_venda: Number(p.preco_venda),
          quantidade: 1,
          max: p.quantidade,
          porMetro: byMeter,
        },
      ];
    });
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const {data: res, error: rpcErr} = await supabase.rpc('finalizar_pedido_catalogo_online', {
        p_owner_id: ownerId.trim(),
        p_cliente_nome: clienteNome.trim(),
        p_cliente_telefone: clienteTel.trim(),
        p_forma_pagamento: formaPgto,
        p_referencia_pagamento: formaPgto === 'PIX' && pixPayload ? 'PIX_QRCODE' : '',
        p_confirmar_pagamento_online: false,
        p_observacoes: obs.trim(),
        p_itens: cart.map((i) => ({
          peca_id: i.peca_id,
          quantidade: i.quantidade,
        })),
      });
      if (rpcErr) throw rpcErr;
      const pedido = (res as {pedido?: {numero_pedido?: number; valor_total?: number}})?.pedido;
      setOrderResult({
        numero_pedido: pedido?.numero_pedido || 1,
        total: Number(pedido?.valor_total ?? total),
      });
      setCart([]);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const safeCardUrl = sanitizeExternalUrl(data?.oficina?.link_checkout_cartao);

  return (
    <div className="min-h-screen bg-[#EEF4FF] dark:bg-[#050914] text-zinc-950 dark:text-white flex flex-col">
      <header className="bg-gradient-to-r from-blue-700 to-blue-800 text-white border-b border-blue-900 px-4 sm:px-8 py-4 shadow-sm">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            {data?.oficina?.logo_url ? (
              <img
                src={data.oficina.logo_url}
                alt={data.oficina.nome_loja || 'Logo'}
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-xl object-contain border border-white/25 bg-white p-1 shadow-sm shrink-0"
              />
            ) : (
              <div className="w-14 h-14 rounded-xl bg-zinc-950 text-white border border-blue-400/50 shadow-sm flex items-center justify-center font-display font-extrabold text-lg shrink-0">
                RT
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <h1 className="text-lg sm:text-2xl font-display font-extrabold leading-tight tracking-tight text-white break-words">
                {data?.oficina?.nome_loja || 'Catálogo Online'}
              </h1>
              {(data?.oficina?.telefone || data?.oficina?.endereco) && (
                <p className="text-xs leading-relaxed text-blue-100 break-words">
                  {data?.oficina?.telefone ? `Contato: ${data.oficina.telefone}` : ''}
                  {data?.oficina?.telefone && data?.oficina?.endereco ? ' · ' : ''}
                  {data?.oficina?.endereco || ''}
                </p>
              )}
            </div>
          </div>
          {onExitPublic && (
            <button
              type="button"
              onClick={onExitPublic}
              className="self-start sm:self-auto inline-flex items-center gap-1.5 rounded-lg border border-blue-400/40 bg-zinc-950 hover:bg-zinc-900 px-3 py-2 text-xs font-medium text-white cursor-pointer shrink-0 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-white" />
              <span>Voltar ao Sistema</span>
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-8">
        {loading ? (
          <div className="py-16 text-center text-sm text-blue-800 dark:text-blue-300">
            Carregando catálogo da loja...
          </div>
        ) : error ? (
          <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-4 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        ) : data && !data.catalogo_ativo ? (
          <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-zinc-950 p-10 text-center text-sm text-zinc-700 dark:text-zinc-300">
            O catálogo online desta oficina está temporariamente desativado.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-start">
            <div className="lg:col-span-7 space-y-4">
              {data?.oficina?.observacao_catalogo && (
                <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-zinc-950 p-4 text-xs text-zinc-800 dark:text-blue-100">
                  {data.oficina.observacao_catalogo}
                </div>
              )}

              <div className="relative">
                <Search className="w-4 h-4 text-blue-600 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar produtos, peças ou código..."
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-blue-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm text-zinc-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {categories.length > 2 && (
                <div className="flex flex-wrap items-center gap-2 pb-1">
                  {categories.map((cat) => {
                    const active = selectedCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategory(cat)}
                        className={`px-3 py-1.5 rounded-lg text-xs leading-snug font-semibold cursor-pointer border transition-colors ${
                          active
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'bg-white dark:bg-zinc-950 border-blue-200 dark:border-zinc-800 text-zinc-900 dark:text-blue-200 hover:bg-blue-50 dark:hover:bg-zinc-900'
                        }`}
                      >
                        {cat === 'TODAS' ? 'Todas Categorias' : cat}
                      </button>
                    );
                  })}
                </div>
              )}

              {filteredProducts.length === 0 ? (
                <div className="rounded-xl border border-blue-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-8 text-center text-xs text-zinc-600 dark:text-zinc-400">
                  Nenhum produto disponível para os filtros selecionados.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {filteredProducts.map((p) => {
                    const byMeter = isProductByMeter(p);
                    const cleanDesc = stripMeterMarker(p.descricao_detalhada);
                    return (
                      <div
                        key={p.id}
                        className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden flex flex-col justify-between shadow-[0_1px_2px_rgba(37,99,235,0.06)]"
                      >
                        <div className="min-w-0">
                          {p.foto_url ? (
                            <div className="w-full h-40 bg-blue-50/50 dark:bg-zinc-900 border-b border-blue-100 dark:border-zinc-800 flex items-center justify-center p-2">
                              <img
                                src={p.foto_url}
                                alt={p.nome}
                                referrerPolicy="no-referrer"
                                className="max-h-full max-w-full object-contain"
                              />
                            </div>
                          ) : (
                            <div className="w-full h-32 bg-blue-50/70 dark:bg-zinc-900 border-b border-blue-100 dark:border-zinc-800 flex items-center justify-center text-blue-500">
                              <Package className="w-8 h-8" />
                            </div>
                          )}
                          <div className="p-4 space-y-2 min-w-0">
                            <p className="text-[11px] font-semibold leading-snug text-blue-700 dark:text-blue-400 break-words">
                              {p.categoria}
                              {byMeter ? ' · Venda por metro (m)' : ''}
                            </p>
                            <h3 className="text-sm font-semibold leading-snug text-zinc-950 dark:text-white line-clamp-2 break-words">
                              {p.nome}
                            </h3>
                            {cleanDesc && (
                              <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400 line-clamp-2 break-words">
                                {cleanDesc}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="px-4 py-3 border-t border-blue-50 dark:border-zinc-900 flex flex-wrap items-center justify-between gap-2.5">
                          <span className="font-mono tabular-nums font-bold text-base text-zinc-950 dark:text-white whitespace-nowrap">
                            {formatCurrency(p.preco_venda)}
                            {byMeter ? ' / m' : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => addToCart(p)}
                            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer shrink-0 whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Adicionar</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Cart & Checkout */}
            <div className="lg:col-span-5 rounded-xl border border-blue-200 dark:border-blue-900/70 bg-white dark:bg-zinc-950 p-5 space-y-4 lg:sticky lg:top-4 shadow-[0_1px_2px_rgba(37,99,235,0.06)]">
              <div className="flex items-center justify-between pb-3 border-b border-blue-100 dark:border-zinc-800">
                <div className="flex items-center gap-2">
                  <ShoppingCart className="w-4 h-4 text-blue-600" />
                  <h2 className="text-base font-semibold text-zinc-950 dark:text-white">Seu Pedido</h2>
                </div>
                {cart.length > 0 && (
                  <span className="px-2 py-0.5 rounded bg-blue-600 text-white text-[11px] font-mono font-bold">
                    {cart.length} {cart.length === 1 ? 'item' : 'itens'}
                  </span>
                )}
              </div>

              {orderResult && (
                <div className="rounded-xl border border-blue-600 bg-zinc-950 p-4 text-xs text-white space-y-1">
                  <div className="flex items-center gap-2 font-semibold text-blue-300">
                    <CheckCircle2 className="w-4 h-4 text-blue-400" />
                    <span>Pedido #{orderResult.numero_pedido} enviado com sucesso!</span>
                  </div>
                  <p className="text-zinc-200">
                    Total: <strong className="font-mono text-white">{formatCurrency(orderResult.total)}</strong>. A loja confirmará seu pedido em breve.
                  </p>
                </div>
              )}

              {cart.length === 0 ? (
                <p className="py-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  Selecione itens do catálogo para montar seu pedido.
                </p>
              ) : (
                <>
                  <div className="divide-y divide-blue-100 dark:divide-zinc-800">
                    {cart.map((item) => (
                      <div key={item.peca_id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="font-semibold leading-snug text-zinc-950 dark:text-white line-clamp-2 break-words">
                            {item.nome}
                          </p>
                          <p className="font-mono text-zinc-500 dark:text-zinc-400">
                            {formatCurrency(item.preco_venda)}
                            {item.porMetro ? ' / m' : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev
                                  .map((i) =>
                                    i.peca_id === item.peca_id ? {...i, quantidade: i.quantidade - 1} : i,
                                  )
                                  .filter((i) => i.quantidade > 0),
                              )
                            }
                            className="p-1.5 rounded border border-blue-200 dark:border-zinc-700 cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="font-mono min-w-[2.2rem] text-center font-semibold">
                            {item.quantidade}
                            {item.porMetro ? 'm' : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((i) =>
                                  i.peca_id === item.peca_id && i.quantidade < i.max
                                    ? {...i, quantidade: i.quantidade + 1}
                                    : i,
                                ),
                              )
                            }
                            className="p-1.5 rounded border border-blue-200 dark:border-zinc-700 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          {item.porMetro && (
                            <button
                              type="button"
                              onClick={() =>
                                setCart((prev) =>
                                  prev.map((i) =>
                                    i.peca_id === item.peca_id
                                      ? {...i, quantidade: Math.min(i.max, i.quantidade + 5)}
                                      : i,
                                  ),
                                )
                              }
                              className="px-1.5 py-1 rounded border border-blue-200 dark:border-zinc-700 text-[10px] font-mono text-blue-600 cursor-pointer"
                              title="Adicionar 5 metros"
                            >
                              +5m
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setCart((prev) => prev.filter((i) => i.peca_id !== item.peca_id))}
                            className="p-1 text-zinc-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex justify-between items-baseline pt-2 border-t border-blue-100 dark:border-zinc-800 font-bold text-zinc-950 dark:text-white">
                    <span className="text-sm">Total</span>
                    <span className="font-mono tabular-nums text-lg">{formatCurrency(total)}</span>
                  </div>

                  <form onSubmit={handleCheckout} className="space-y-3 pt-2">
                    <input
                      type="text"
                      required
                      placeholder="Seu Nome Completo *"
                      value={clienteNome}
                      onChange={(e) => setClienteNome(e.target.value)}
                      className="w-full rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2.5 text-xs text-zinc-950 dark:text-white"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Seu WhatsApp / Telefone *"
                      value={clienteTel}
                      onChange={(e) => setClienteTel(e.target.value)}
                      className="w-full rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2.5 text-xs text-zinc-950 dark:text-white"
                    />

                    <select
                      value={formaPgto}
                      onChange={(e) => setFormaPgto(e.target.value as 'PIX' | 'CARTAO' | 'COMBINAR')}
                      className="w-full rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2.5 text-xs text-zinc-950 dark:text-white"
                    >
                      <option value="PIX">PIX (QR Code / Copia e Cola)</option>
                      {data?.oficina?.aceita_cartao_online && (
                        <option value="CARTAO">Cartão Online (Link Checkout)</option>
                      )}
                      <option value="COMBINAR">Combinar na Retirada</option>
                    </select>

                    {formaPgto === 'PIX' && pixQrUrl && (
                      <div className="rounded-xl border border-blue-200 dark:border-zinc-800 bg-blue-50/40 dark:bg-zinc-900 p-3 text-center space-y-2">
                        <img src={pixQrUrl} alt="QR Code PIX" className="w-36 h-36 mx-auto rounded-lg bg-white p-1" />
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(pixPayload);
                            setCopiedPix(true);
                            setTimeout(() => setCopiedPix(false), 2000);
                          }}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>{copiedPix ? 'Código PIX Copiado!' : 'Copiar PIX Copia e Cola'}</span>
                        </button>
                      </div>
                    )}

                    {formaPgto === 'CARTAO' && safeCardUrl && (
                      <a
                        href={safeCardUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-center gap-2 rounded-lg border border-blue-300 bg-blue-50 py-2.5 text-xs font-semibold text-blue-700"
                      >
                        <CreditCard className="w-4 h-4" />
                        <span>Abrir Checkout no Cartão</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}

                    <textarea
                      rows={2}
                      placeholder="Observações (entrega, retirada, detalhes...)"
                      value={obs}
                      onChange={(e) => setObs(e.target.value)}
                      className="w-full rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs text-zinc-950 dark:text-white"
                    />

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full min-h-[42px] py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer"
                    >
                      {submitting ? 'Enviando Pedido...' : 'Confirmar Pedido'}
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>
        )}
      </main>

      <footer className="max-w-6xl w-full mx-auto px-4 py-6 text-center text-xs text-zinc-600 dark:text-zinc-400">
        Desenvolvido por{' '}
        <span className="font-semibold text-blue-700 dark:text-blue-400">Realtech Soluções</span>
      </footer>
    </div>
  );
};
