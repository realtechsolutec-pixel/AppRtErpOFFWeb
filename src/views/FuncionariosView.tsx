import React, {useMemo, useState} from 'react';
import {Copy, Pencil, Plus, Trash2, Users, X} from 'lucide-react';
import type {Funcionario, OrdemServico} from '../types/database';
import {extractErrorMessage, formatCurrency} from '../lib/formatters';
import {supabase} from '../lib/supabase';

interface Props {
  ownerId: string;
  isBlocked: boolean;
  funcionarios: Funcionario[];
  ordens: OrdemServico[];
  onRefresh: () => Promise<void>;
}

export const FuncionariosView: React.FC<Props> = ({
  ownerId,
  isBlocked,
  funcionarios,
  ordens,
  onRefresh,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Funcionario | null>(null);
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [cargo, setCargo] = useState('Técnico Operacional');
  const [comissao, setComissao] = useState('50');
  const [ativo, setAtivo] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  const commissionReport = useMemo(() => {
    return funcionarios.map((f) => {
      const osList = ordens.filter(
        (o) =>
          (o.tecnico_id === f.id ||
            (o.tecnico_email && o.tecnico_email.toLowerCase() === f.email.toLowerCase())) &&
          ['PRONTA', 'ENTREGUE', 'FINALIZADO'].includes(o.status),
      );
      const totalMaoObra = osList.reduce((s, o) => s + Number(o.valor_mao_obra || 0), 0);
      const totalComissao = osList.reduce((s, o) => {
        const pct = Number(o.comissao_percentual || f.comissao_percentual || 0);
        return s + (Number(o.valor_mao_obra || 0) * pct) / 100;
      }, 0);

      return {
        funcionario: f,
        osCount: osList.length,
        totalMaoObra,
        totalComissao,
      };
    });
  }, [funcionarios, ordens]);

  const openCreate = () => {
    setEditing(null);
    setNome('');
    setEmail('');
    setCargo('Técnico Operacional');
    setComissao('50');
    setAtivo(true);
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (f: Funcionario) => {
    setEditing(f);
    setNome(f.nome);
    setEmail(f.email);
    setCargo(f.cargo || 'Técnico Operacional');
    setComissao(String(f.comissao_percentual ?? 50));
    setAtivo(f.ativo);
    setError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        owner_id: ownerId,
        nome: nome.trim(),
        email: email.trim().toLowerCase(),
        cargo: cargo.trim() || 'Técnico Operacional',
        comissao_percentual: Math.min(100, Math.max(0, Number(comissao) || 0)),
        ativo,
      };
      if (editing) {
        const {error: upErr} = await supabase
          .from('funcionarios')
          .update(payload)
          .eq('id', editing.id)
          .eq('owner_id', ownerId);
        if (upErr) throw upErr;
      } else {
        const {error: inErr} = await supabase.from('funcionarios').insert(payload);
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
      const {error: delErr} = await supabase
        .from('funcionarios')
        .delete()
        .eq('id', id)
        .eq('owner_id', ownerId);
      if (delErr) throw delErr;
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const copyOwnerId = async () => {
    try {
      await navigator.clipboard.writeText(ownerId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6">
      {/* Owner ID Info & New Employee Button */}
      <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-white">
            <Users className="w-4 h-4 text-blue-600" />
            <span>Equipe Operacional ({funcionarios.length}/4 acessos)</span>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Cadastre o e-mail do técnico aqui antes dele criar a conta como <strong>FUNCIONARIO</strong> (ou informe o ID da oficina:{' '}
            <code className="font-mono text-blue-700 dark:text-blue-400">{ownerId}</code>).
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={copyOwnerId}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-zinc-700 bg-blue-50/60 dark:bg-zinc-950 px-3 py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>{copiedId ? 'ID Copiado' : 'Copiar ID Oficina'}</span>
          </button>
          <button
            type="button"
            onClick={openCreate}
            disabled={isBlocked || funcionarios.length >= 4}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Funcionário</span>
          </button>
        </div>
      </div>

      {error && !modalOpen && (
        <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Team & Commissions Table */}
      <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
        {funcionarios.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
            Nenhum técnico ou funcionário cadastrado ainda.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-blue-100 dark:border-zinc-800 bg-blue-50/80 dark:bg-blue-950/30 text-xs font-semibold text-blue-950 dark:text-blue-100">
                  <th className="py-3 px-4">Funcionário</th>
                  <th className="py-3 px-4">Cargo / Status</th>
                  <th className="py-3 px-4 text-right">Comissão %</th>
                  <th className="py-3 px-4 text-right">OS Concluídas</th>
                  <th className="py-3 px-4 text-right">Mão de Obra</th>
                  <th className="py-3 px-4 text-right">Comissão Gerada</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-50 dark:divide-zinc-800 text-sm">
                {commissionReport.map(({funcionario: f, osCount, totalMaoObra, totalComissao}) => (
                  <tr key={f.id} className="hover:bg-blue-50/40 dark:hover:bg-zinc-800/40">
                    <td className="py-3 px-4">
                      <p className="font-medium text-zinc-900 dark:text-white">{f.nome}</p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">{f.email}</p>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <p className="text-zinc-700 dark:text-zinc-300">{f.cargo}</p>
                      <p className={f.ativo ? 'text-emerald-600' : 'text-zinc-400'}>
                        {f.ativo ? 'Ativo' : 'Inativo'}
                        {f.funcionario_user_id ? ' · Conta Vinculada' : ' · Aguardando Cadastro'}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {Number(f.comissao_percentual).toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{osCount}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(totalMaoObra)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-blue-600 dark:text-blue-400">
                      {formatCurrency(totalComissao)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEdit(f)}
                        disabled={isBlocked}
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-blue-600 cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(f.id)}
                        disabled={isBlocked}
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 cursor-pointer ml-1"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-white">
                {editing ? 'Editar Funcionário' : 'Novo Funcionário'}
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
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                {error}
              </div>
            )}
            <form onSubmit={handleSave} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Nome *
                </label>
                <input
                  type="text"
                  required
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  E-mail de Acesso *
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Cargo
                  </label>
                  <input
                    type="text"
                    value={cargo}
                    onChange={(e) => setCargo(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Comissão (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    required
                    value={comissao}
                    onChange={(e) => setComissao(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ativo}
                  onChange={(e) => setAtivo(e.target.checked)}
                />
                <span>Acesso ativo</span>
              </label>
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
                  {saving ? 'Salvando...' : 'Salvar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
