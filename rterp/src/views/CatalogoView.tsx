import React, {useState} from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Pencil,
  Plus,
  ShoppingBag,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type {ConfiguracoesOficina, PedidoCatalogo, ServicoCatalogo} from '../types/database';
import {extractErrorMessage, formatCurrency, formatDateTime} from '../lib/formatters';
import {supabase} from '../lib/supabase';

interface Props {
  ownerId: string;
  isBlocked: boolean;
  config: ConfiguracoesOficina | null;
  servicos: ServicoCatalogo[];
  pedidosCatalogo: PedidoCatalogo[];
  onRefresh: () => Promise<void>;
  onOpenPublicPreview: () => void;
}

export const CatalogoView: React.FC<Props> = ({
  ownerId,
  isBlocked,
  config,
  servicos,
  pedidosCatalogo,
  onRefresh,
  onOpenPublicPreview,
}) => {
  const [tab, setTab] = useState<'servicos' | 'pedidos'>('servicos');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  // Service Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ServicoCatalogo | null>(null);
  const [nome, setNome] = useState('');
  const [categoria, setCategoria] = useState('Eletrônica Geral');
  const [valorPadrao, setValorPadrao] = useState('0');
  const [garantiaDias, setGarantiaDias] = useState('90');
  const [tempoEstimado, setTempoEstimado] = useState('1 a 2 dias úteis');
  const [descricao, setDescricao] = useState('');
  const [saving, setSaving] = useState(false);

  const publicUrl = `${window.location.origin}/?catalogo=${ownerId}`;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard fallback
    }
  };

  const openCreate = () => {
    setEditing(null);
    setNome('');
    setCategoria(config?.categorias_equipamento?.[0] || 'Eletrônica Geral');
    setValorPadrao('0');
    setGarantiaDias(String(config?.garantia_padrao_dias ?? 90));
    setTempoEstimado('1 a 2 dias úteis');
    setDescricao('');
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (s: ServicoCatalogo) => {
    setEditing(s);
    setNome(s.nome);
    setCategoria(s.categoria);
    setValorPadrao(String(s.valor_padrao));
    setGarantiaDias(String(s.garantia_dias));
    setTempoEstimado(s.tempo_estimado || '');
    setDescricao(s.descricao || '');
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
        nome: nome.trim(),
        categoria: categoria.trim() || 'Eletrônica Geral',
        valor_padrao: Math.max(0, Number(valorPadrao) || 0),
        garantia_dias: Math.max(0, parseInt(garantiaDias, 10) || 90),
        tempo_estimado: tempoEstimado.trim(),
        descricao: descricao.trim(),
      };
      if (editing) {
        const {error: upErr} = await supabase.from('servicos_catalogo').update(payload).eq('id', editing.id);
        if (upErr) throw upErr;
      } else {
        const {error: inErr} = await supabase.from('servicos_catalogo').insert(payload);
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

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      const {error: delErr} = await supabase.from('servicos_catalogo').delete().eq('id', id);
      if (delErr) throw delErr;
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleConfirmOrderPayment = async (pedido: PedidoCatalogo) => {
    setConfirmingId(pedido.id);
    setError(null);
    try {
      const {error: rpcErr} = await supabase.rpc('confirmar_pagamento_pedido_catalogo', {
        p_pedido_id: pedido.id,
        p_forma_pagamento: pedido.forma_pagamento || 'PIX',
        p_referencia_pagamento: pedido.referencia_pagamento || null,
      });
      if (rpcErr) throw rpcErr;
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setConfirmingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Public Storefront Share Banner */}
      <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
            Vitrine Pública do Catálogo Online ({config?.catalogo_ativo === false ? 'Desativada' : 'Ativa'})
          </h2>
          <p className="text-xs text-blue-700 dark:text-blue-400 mt-0.5 break-all font-mono">
            {publicUrl}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyLink}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-zinc-700 bg-blue-50/60 dark:bg-zinc-950 px-3 py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>{copied ? 'Link Copiado!' : 'Copiar Link'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenPublicPreview}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer shadow-sm"
          >
            <span>Abrir Vitrine do Cliente</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-blue-50 dark:bg-zinc-800 border border-blue-100 dark:border-zinc-700">
          <button
            type="button"
            onClick={() => setTab('servicos')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              tab === 'servicos'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-900/70 dark:text-zinc-400 hover:text-blue-700'
            }`}
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>Serviços Prestados ({servicos.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('pedidos')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              tab === 'pedidos'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-blue-900/70 dark:text-zinc-400 hover:text-blue-700'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>Pedidos Online ({pedidosCatalogo.length})</span>
          </button>
        </div>

        {tab === 'servicos' && (
          <button
            type="button"
            onClick={openCreate}
            disabled={isBlocked}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Serviço</span>
          </button>
        )}
      </div>

      {error && !modalOpen && (
        <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {tab === 'servicos' ? (
        <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
          {servicos.length === 0 ? (
            <div className="p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Nenhum serviço cadastrado na tabela de preços padrão.
            </div>
          ) : (
            <div className="divide-y divide-blue-50 dark:divide-zinc-800">
              {servicos.map((s) => (
                <div key={s.id} className="p-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-zinc-900 dark:text-white">{s.nome}</p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      {s.categoria} · Garantia {s.garantia_dias} dias
                      {s.tempo_estimado ? ` · Prazo: ${s.tempo_estimado}` : ''}
                    </p>
                    {s.descricao && (
                      <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">{s.descricao}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono tabular-nums font-bold text-sm text-zinc-900 dark:text-white">
                      {formatCurrency(s.valor_padrao)}
                    </span>
                    <button
                      type="button"
                      onClick={() => openEdit(s)}
                      disabled={isBlocked}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-blue-600 cursor-pointer"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(s.id)}
                      disabled={isBlocked}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
          {pedidosCatalogo.length === 0 ? (
            <div className="p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Nenhum pedido recebido pelo catálogo online ainda.
            </div>
          ) : (
            <div className="divide-y divide-blue-50 dark:divide-zinc-800">
              {pedidosCatalogo.map((p) => (
                <div key={p.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                      <span className="font-mono font-bold text-zinc-900 dark:text-white">
                        Pedido #{p.numero_pedido}
                      </span>
                      <span>·</span>
                      <span>{p.cliente_nome}</span>
                      <span>·</span>
                      <span className="font-mono tabular-nums">{formatDateTime(p.created_at)}</span>
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-300 mt-1">
                      {p.forma_pagamento} · Status: <strong>{p.status}</strong> ·{' '}
                      {(p.itens || []).length} item(ns)
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono tabular-nums font-bold text-sm text-zinc-900 dark:text-white">
                      {formatCurrency(p.valor_total)}
                    </span>
                    {p.status === 'AGUARDANDO_PAGAMENTO' && !p.venda_id && (
                      <button
                        type="button"
                        disabled={isBlocked || confirmingId === p.id}
                        onClick={() => handleConfirmOrderPayment(p)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{confirmingId === p.id ? 'Confirmando...' : 'Confirmar Pagamento'}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal Service */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-white">
                {editing ? 'Editar Serviço' : 'Novo Serviço'}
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
            <form onSubmit={handleSave} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Nome do Serviço *
                </label>
                <input
                  type="text"
                  required
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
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
                  className="px-4 py-2 rounded-lg bg-blue-600 text-xs font-semibold text-white cursor-pointer"
                >
                  {saving ? 'Salvando...' : 'Salvar Serviço'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
