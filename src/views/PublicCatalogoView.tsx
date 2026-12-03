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
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const {data: res, error: rpcErr} = await supabase.rpc('get_catalogo_publico', {
          p_owner_id: ownerId,
        });
        if (rpcErr) throw rpcErr;
        setData(res as CatalogoPublicoResponse);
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

  const filteredProducts = useMemo(() => {
    const list = data?.produtos || [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (p) =>
        p.nome.toLowerCase().includes(q) ||
        p.categoria.toLowerCase().includes(q) ||
        p.codigo_sku.toLowerCase().includes(q),
    );
  }, [data, search]);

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
        p_owner_id: ownerId,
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
    <div className="min-h-screen bg-[#EEF4FF] dark:bg-[#050914]">
      <header className="bg-gradient-to-r from-blue-700 to-blue-800 text-white border-b border-blue-900 px-4 sm:px-8 py-4 shadow-sm">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {data?.oficina?.logo_url && (
              <img
                src={data.oficina.logo_url}
                alt={data.oficina.nome_loja || 'Logo'}
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-xl object-contain border border-white/25 bg-white p-1 shadow-sm shrink-0"
              />
            )}
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-display font-extrabold tracking-tight text-white truncate">
                {data?.oficina?.nome_loja || 'Catálogo Online'}
              </h1>
              {data?.oficina?.telefone && (
                <p className="text-xs text-blue-100 mt-0.5">
                  Contato: {data.oficina.telefone} {data.oficina.endereco ? `· ${data.oficina.endereco}` : ''}
                </p>
              )}
            </div>
          </div>
          {onExitPublic && (
            <button
              type="button"
              onClick={onExitPublic}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-400/40 bg-zinc-950 hover:bg-zinc-900 px-3 py-2 text-xs font-medium text-white cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-white" />
              <span>Voltar ao Sistema</span>
            </button>
          )}
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 sm:p-8">
        {loading ? (
          <div className="py-16 text-center text-sm text-blue-800 dark:text-blue-300">Carregando catálogo da loja...</div>
        ) : error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
        ) : data && !data.catalogo_ativo ? (
          <div className="rounded-xl border border-blue-200 bg-white p-10 text-center text-sm text-zinc-600">
            O catálogo online desta oficina está temporariamente desativado.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 space-y-4">
              {data?.oficina?.observacao_catalogo && (
                <div className="rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50/80 dark:bg-blue-950/30 p-4 text-xs text-blue-950 dark:text-blue-100">
                  {data.oficina.observacao_catalogo}
                </div>
              )}

              <div className="relative">
                <Search className="w-4 h-4 text-blue-600 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar produtos e peças..."
                  className="w-full pl-9 pr-3.5 py-2.5 rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {filteredProducts.map((p) => {
                  const byMeter = isProductByMeter(p);
                  const cleanDesc = stripMeterMarker(p.descricao_detalhada);
                  return (
                    <div
                      key={p.id}
                      className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden flex flex-col justify-between shadow-[0_1px_2px_rgba(37,99,235,0.06)]"
                    >
                      <div>
                        {p.foto_url ? (
                          <img
                            src={p.foto_url}
                            alt={p.nome}
                            referrerPolicy="no-referrer"
                            className="w-full h-40 object-cover bg-blue-50"
                          />
                        ) : (
                          <div className="w-full h-32 bg-blue-50/70 dark:bg-zinc-800 flex items-center justify-center text-blue-400">
                            <Package className="w-8 h-8" />
                          </div>
                        )}
                        <div className="p-4 space-y-1">
                          <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                            {p.categoria}
                            {byMeter ? ' · Venda por metro (m)' : ''}
                          </p>
                          <h3 className="text-sm font-semibold text-zinc-900 dark:text-white">{p.nome}</h3>
                          {cleanDesc && (
                            <p className="text-xs text-zinc-600 dark:text-zinc-400 line-clamp-2">
                              {cleanDesc}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="px-4 pb-4 flex items-center justify-between gap-2">
                        <span className="font-mono tabular-nums font-bold text-base text-zinc-950 dark:text-white whitespace-nowrap">
                          {formatCurrency(p.preco_venda)}
                          {byMeter ? ' / m' : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => addToCart(p)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-2 text-xs font-semibold text-white cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Adicionar</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Cart & Checkout */}
            <div className="lg:col-span-5 rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4 sticky top-4 shadow-[0_1px_2px_rgba(37,99,235,0.06)]">
              <div className="flex items-center gap-2 pb-3 border-b border-blue-100 dark:border-zinc-800">
                <ShoppingCart className="w-4 h-4 text-blue-600" />
                <h2 className="text-base font-semibold text-zinc-900 dark:text-white">Seu Pedido</h2>
              </div>

              {orderResult && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900 space-y-1">
                  <div className="flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Pedido #{orderResult.numero_pedido} enviado!</span>
                  </div>
                  <p>
                    Total: <strong className="font-mono">{formatCurrency(orderResult.total)}</strong>. A loja confirmará seu pedido em breve.
                  </p>
                </div>
              )}

              {cart.length === 0 ? (
                <p className="py-6 text-center text-xs text-zinc-500">
                  Selecione itens do catálogo para montar seu pedido.
                </p>
              ) : (
                <>
                  <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {cart.map((item) => (
                      <div key={item.peca_id} className="py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-medium text-zinc-900 dark:text-white truncate">{item.nome}</p>
                          <p className="font-mono text-zinc-500">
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
                            className="p-1 rounded border border-zinc-200 dark:border-zinc-700 cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="font-mono min-w-[2.2rem] text-center">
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
                            className="p-1 rounded border border-zinc-200 dark:border-zinc-700 cursor-pointer"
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
                              className="px-1.5 py-0.5 rounded border border-blue-200 dark:border-zinc-700 text-[10px] font-mono text-blue-600 cursor-pointer"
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

                  <div className="flex justify-between items-baseline pt-2 border-t border-zinc-200 dark:border-zinc-800 font-bold text-zinc-900 dark:text-white">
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
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Seu WhatsApp / Telefone *"
                      value={clienteTel}
                      onChange={(e) => setClienteTel(e.target.value)}
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
                    />

                    <select
                      value={formaPgto}
                      onChange={(e) => setFormaPgto(e.target.value as 'PIX' | 'CARTAO' | 'COMBINAR')}
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
                    >
                      <option value="PIX">PIX (QR Code / Copia e Cola)</option>
                      {data?.oficina?.aceita_cartao_online && (
                        <option value="CARTAO">Cartão Online (Link Checkout)</option>
                      )}
                      <option value="COMBINAR">Combinar na Retirada</option>
                    </select>

                    {formaPgto === 'PIX' && pixQrUrl && (
                      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3 text-center space-y-2">
                        <img src={pixQrUrl} alt="QR Code PIX" className="w-36 h-36 mx-auto" />
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(pixPayload);
                            setCopiedPix(true);
                            setTimeout(() => setCopiedPix(false), 2000);
                          }}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 cursor-pointer"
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
                        className="flex items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 py-2 text-xs font-semibold text-blue-700"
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
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
                    />

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer"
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

      <footer className="max-w-6xl mx-auto px-4 py-6 text-center text-xs text-zinc-600 dark:text-zinc-400">
        Desenvolvido por{' '}
        <span className="font-semibold text-blue-700 dark:text-blue-400">Realtech Soluções</span>
      </footer>
    </div>
  );
};
