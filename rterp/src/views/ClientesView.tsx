import React, {useMemo, useRef, useState} from 'react';
import {
  Building2,
  ClipboardList,
  Copy,
  History,
  Pencil,
  Plus,
  Printer,
  Search,
  ShoppingBag,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type {Cliente, OrdemServico, Venda} from '../types/database';
import {extractErrorMessage, formatCurrency, formatDate, OS_STATUS_META} from '../lib/formatters';
import {supabase} from '../lib/supabase';

const CLIENTES_SQL_FIX = `ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'PF';
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS documento TEXT DEFAULT '';
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS telefone TEXT NOT NULL DEFAULT '';
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS email TEXT DEFAULT '';
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS endereco TEXT DEFAULT '';
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS observacoes TEXT DEFAULT '';
ALTER TABLE public.clientes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "clientes_select_own" ON public.clientes;
CREATE POLICY "clientes_select_own" ON public.clientes FOR SELECT USING (user_id = (SELECT public.get_workshop_owner_id()));
DROP POLICY IF EXISTS "clientes_insert_own" ON public.clientes;
CREATE POLICY "clientes_insert_own" ON public.clientes FOR INSERT WITH CHECK (user_id = (SELECT public.get_workshop_owner_id()));
DROP POLICY IF EXISTS "clientes_update_own" ON public.clientes;
CREATE POLICY "clientes_update_own" ON public.clientes FOR UPDATE USING (user_id = (SELECT public.get_workshop_owner_id())) WITH CHECK (user_id = (SELECT public.get_workshop_owner_id()));`;

function readClientField(cliente: Cliente, primary: keyof Cliente, ...aliases: string[]): string {
  const record = cliente as unknown as Record<string, unknown>;
  const primaryVal = record[primary as string];
  if (typeof primaryVal === 'string' && primaryVal.trim() !== '') return primaryVal;
  for (const alias of aliases) {
    const val = record[alias];
    if (typeof val === 'string' && val.trim() !== '') return val;
  }
  return typeof primaryVal === 'string' ? primaryVal : '';
}

interface Props {
  ownerId: string;
  isBlocked: boolean;
  clientesLoadError?: string | null;
  clientes: Cliente[];
  ordens: OrdemServico[];
  vendas: Venda[];
  onPrintOs: (os: OrdemServico) => void;
  onPrintVenda: (venda: Venda) => void;
  onRefresh: () => Promise<void>;
}

type HistoryTab = 'TODOS' | 'OS' | 'FINALIZADAS' | 'PDV';

export const ClientesView: React.FC<Props> = ({
  ownerId,
  isBlocked,
  clientesLoadError,
  clientes,
  ordens,
  vendas,
  onPrintOs,
  onPrintVenda,
  onRefresh,
}) => {
  const [search, setSearch] = useState('');
  const [tipoFilter, setTipoFilter] = useState<'TODOS' | 'PF' | 'PJ'>('TODOS');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Cliente | null>(null);
  const [historyClient, setHistoryClient] = useState<Cliente | null>(null);
  const [historyTab, setHistoryTab] = useState<HistoryTab>('TODOS');

  const [nome, setNome] = useState('');
  const [tipo, setTipo] = useState<'PF' | 'PJ'>('PF');
  const [documento, setDocumento] = useState('');
  const [telefone, setTelefone] = useState('');
  const [email, setEmail] = useState('');
  const [endereco, setEndereco] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsSqlFix, setNeedsSqlFix] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const modalCardRef = useRef<HTMLDivElement>(null);

  const clientStatsMap = useMemo(() => {
    const map = new Map<string, {osCount: number; vendasCount: number; totalGasto: number}>();
    clientes.forEach((c) => {
      const cNameLower = (c.nome || '').trim().toLowerCase();
      const matchingOs = ordens.filter(
        (o) =>
          o.cliente_id === c.id ||
          (cNameLower !== '' && (o.cliente_nome || '').trim().toLowerCase() === cNameLower),
      );
      const matchingVendas = vendas.filter(
        (v) =>
          v.status !== 'CANCELADA' &&
          (v.cliente_id === c.id ||
            (cNameLower !== '' && (v.cliente_nome || '').trim().toLowerCase() === cNameLower)),
      );
      const totalOs = matchingOs.reduce((sum, o) => sum + Number(o.valor_total || 0), 0);
      const totalVendas = matchingVendas.reduce((sum, v) => sum + Number(v.valor_total || 0), 0);
      map.set(c.id, {
        osCount: matchingOs.length,
        vendasCount: matchingVendas.length,
        totalGasto: totalOs + totalVendas,
      });
    });
    return map;
  }, [clientes, ordens, vendas]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clientes.filter((c) => {
      const cTipo = String(c.tipo || 'PF').toUpperCase() === 'PJ' ? 'PJ' : 'PF';
      if (tipoFilter !== 'TODOS' && cTipo !== tipoFilter) return false;
      if (!q) return true;
      const docVal = readClientField(c, 'documento', 'cpf_cnpj', 'cpf', 'cnpj');
      const phoneVal = readClientField(c, 'telefone', 'celular', 'whatsapp');
      return (
        (c.nome || '').toLowerCase().includes(q) ||
        phoneVal.toLowerCase().includes(q) ||
        docVal.toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q)
      );
    });
  }, [clientes, search, tipoFilter]);

  const openCreate = () => {
    setEditing(null);
    setNome('');
    setTipo('PF');
    setDocumento('');
    setTelefone('');
    setEmail('');
    setEndereco('');
    setObservacoes('');
    setError(null);
    setNeedsSqlFix(false);
    setModalOpen(true);
  };

  const openEdit = (c: Cliente) => {
    setEditing(c);
    setNome(c.nome || '');
    setTipo(String(c.tipo || 'PF').toUpperCase() === 'PJ' ? 'PJ' : 'PF');
    setDocumento(readClientField(c, 'documento', 'cpf_cnpj', 'cpf', 'cnpj'));
    setTelefone(readClientField(c, 'telefone', 'celular', 'whatsapp'));
    setEmail(c.email || '');
    setEndereco(c.endereco || '');
    setObservacoes(readClientField(c, 'observacoes', 'obs'));
    setError(null);
    setNeedsSqlFix(false);
    setModalOpen(true);
  };

  const openHistory = (c: Cliente) => {
    setHistoryClient(c);
    setHistoryTab('TODOS');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const nomeTrimmed = nome.trim();
    const telefoneTrimmed = telefone.trim();
    if (!nomeTrimmed) {
      setError('Informe o nome ou razão social do cliente.');
      modalCardRef.current?.scrollTo({top: 0, behavior: 'smooth'});
      return;
    }
    if (!telefoneTrimmed) {
      setError('Informe o telefone / WhatsApp do cliente.');
      modalCardRef.current?.scrollTo({top: 0, behavior: 'smooth'});
      return;
    }

    setSaving(true);
    setError(null);
    setNeedsSqlFix(false);

    try {
      let effectiveOwnerId = ownerId.trim();
      let authUserId = '';
      if (!effectiveOwnerId) {
        const {data: userData} = await supabase.auth.getUser();
        authUserId = userData.user?.id || '';
        effectiveOwnerId = authUserId;
      }

      if (!effectiveOwnerId) {
        throw new Error('Sessão expirada. Faça login novamente para cadastrar clientes.');
      }

      const sampleKeys = clientes.length > 0 ? new Set(Object.keys(clientes[0])) : null;
      const ownerField =
        sampleKeys && !sampleKeys.has('user_id') && sampleKeys.has('owner_id')
          ? 'owner_id'
          : 'user_id';
      const phoneField =
        sampleKeys && !sampleKeys.has('telefone') && sampleKeys.has('celular')
          ? 'celular'
          : 'telefone';
      const docField =
        sampleKeys && !sampleKeys.has('documento') && sampleKeys.has('cpf_cnpj')
          ? 'cpf_cnpj'
          : 'documento';
      const obsField =
        sampleKeys && !sampleKeys.has('observacoes') && sampleKeys.has('obs')
          ? 'obs'
          : 'observacoes';

      const payload: Record<string, unknown> = {
        [ownerField]: effectiveOwnerId,
        nome: nomeTrimmed,
        [phoneField]: telefoneTrimmed,
      };

      if (!sampleKeys || sampleKeys.has('tipo')) payload.tipo = tipo;
      if (!sampleKeys || sampleKeys.has(docField)) payload[docField] = documento.trim();
      if (!sampleKeys || sampleKeys.has('email')) payload.email = email.trim();
      if (!sampleKeys || sampleKeys.has('endereco')) payload.endereco = endereco.trim();
      if (!sampleKeys || sampleKeys.has(obsField)) payload[obsField] = observacoes.trim();

      let currentOwnerKey: string | null = ownerField;
      let triedCpfCnpj = docField === 'cpf_cnpj';
      let triedCpfAlias = false;
      let triedObsAlias = obsField === 'obs';
      let triedNotasAlias = false;
      let triedCelularAlias = phoneField === 'celular';
      let triedWhatsappAlias = false;
      let triedOwnerAlias = ownerField === 'owner_id';
      let triedOficinaAlias = false;
      let triedAuthUidRls = false;
      let tipoCheckStep = 0;

      const writePayload = async (data: Record<string, unknown>) => {
        if (editing) {
          const {error: upErr} = await supabase.from('clientes').update(data).eq('id', editing.id);
          return upErr;
        }
        const {error: inErr} = await supabase.from('clientes').insert(data);
        return inErr;
      };

      let lastErr: {code?: string; message?: string; details?: string; hint?: string} | null = null;
      for (let attempt = 0; attempt < 14; attempt++) {
        const dbErr = await writePayload(payload);
        if (!dbErr) {
          lastErr = null;
          break;
        }

        lastErr = dbErr as {code?: string; message?: string; details?: string; hint?: string};
        const msg = lastErr.message || '';
        const code = lastErr.code || '';

        // 1) Missing column on older Android schema (PostgREST PGRST204 or Postgres 42703)
        if (code === 'PGRST204' || code === '42703' || msg.includes('schema cache')) {
          const match =
            msg.match(/Could not find the '([^']+)' column/i) ||
            msg.match(/column\s+(?:["']?[a-zA-Z0-9_]+["']?\.)?["']?([a-zA-Z0-9_]+)["']?/i);
          const missingCol = match?.[1];

          if (missingCol === 'documento' && !triedCpfCnpj) {
            delete payload.documento;
            payload.cpf_cnpj = documento.trim();
            triedCpfCnpj = true;
            continue;
          }
          if (missingCol === 'cpf_cnpj' && !triedCpfAlias) {
            delete payload.cpf_cnpj;
            payload.cpf = documento.trim();
            triedCpfAlias = true;
            continue;
          }
          if (missingCol === 'observacoes' && !triedObsAlias) {
            delete payload.observacoes;
            payload.obs = observacoes.trim();
            triedObsAlias = true;
            continue;
          }
          if (missingCol === 'obs' && !triedNotasAlias) {
            delete payload.obs;
            payload.notas = observacoes.trim();
            triedNotasAlias = true;
            continue;
          }
          if (missingCol === 'telefone' && !triedCelularAlias) {
            delete payload.telefone;
            payload.celular = telefoneTrimmed;
            triedCelularAlias = true;
            continue;
          }
          if (missingCol === 'celular' && !triedWhatsappAlias) {
            delete payload.celular;
            payload.whatsapp = telefoneTrimmed;
            triedWhatsappAlias = true;
            continue;
          }
          if (missingCol === 'user_id' && !triedOwnerAlias) {
            const ownerVal = payload.user_id;
            delete payload.user_id;
            payload.owner_id = ownerVal;
            currentOwnerKey = 'owner_id';
            triedOwnerAlias = true;
            continue;
          }
          if (missingCol === 'owner_id' && !triedOficinaAlias) {
            const ownerVal = payload.owner_id;
            delete payload.owner_id;
            payload.oficina_id = ownerVal;
            currentOwnerKey = 'oficina_id';
            triedOficinaAlias = true;
            continue;
          }
          if (missingCol === 'oficina_id') {
            delete payload.oficina_id;
            currentOwnerKey = null;
            continue;
          }
          if (
            missingCol &&
            [
              'tipo',
              'documento',
              'cpf_cnpj',
              'cpf',
              'email',
              'endereco',
              'observacoes',
              'obs',
              'notas',
            ].includes(missingCol)
          ) {
            delete payload[missingCol];
            continue;
          }
        }

        // 2) NOT NULL column required by older Android table
        if (code === '23502') {
          const nullMatch = msg.match(/null value in column ["']?([a-zA-Z0-9_]+)["']?/i);
          const nullCol = nullMatch?.[1];
          if (nullCol && payload[nullCol] === undefined) {
            if (nullCol === 'id') {
              payload.id =
                typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                  ? crypto.randomUUID()
                  : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
            } else if (nullCol === 'created_at' || nullCol === 'updated_at') {
              payload[nullCol] = new Date().toISOString();
            } else if (nullCol === 'ativo') {
              payload[nullCol] = true;
            } else if (nullCol === 'tipo') {
              payload[nullCol] = 'PF';
            } else {
              payload[nullCol] = '';
            }
            continue;
          }
        }

        // 3) Check constraint on tipo
        if (code === '23514' && msg.toLowerCase().includes('tipo') && tipoCheckStep < 3) {
          tipoCheckStep += 1;
          if (tipoCheckStep === 1) {
            payload.tipo = tipo.toLowerCase();
          } else if (tipoCheckStep === 2) {
            payload.tipo = tipo === 'PJ' ? 'JURIDICA' : 'FISICA';
          } else {
            delete payload.tipo;
          }
          continue;
        }

        // 4) RLS policy checking auth.uid() directly when staff saves with ownerId
        if (
          code === '42501' &&
          !msg.toLowerCase().includes('bloqueada') &&
          !triedAuthUidRls &&
          currentOwnerKey
        ) {
          if (!authUserId) {
            const {data: userData} = await supabase.auth.getUser();
            authUserId = userData.user?.id || '';
          }
          triedAuthUidRls = true;
          if (authUserId && authUserId !== payload[currentOwnerKey]) {
            payload[currentOwnerKey] = authUserId;
            continue;
          }
        }

        break;
      }

      if (lastErr) {
        if (
          ['42501', 'PGRST204', '42703', '23502', '23514'].includes(lastErr.code || '') &&
          !(lastErr.message || '').toLowerCase().includes('bloqueada')
        ) {
          setNeedsSqlFix(true);
        }
        throw lastErr;
      }

      await onRefresh();
      setModalOpen(false);
    } catch (err) {
      setError(extractErrorMessage(err));
      modalCardRef.current?.scrollTo({top: 0, behavior: 'smooth'});
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (c: Cliente) => {
    setError(null);
    try {
      const {error: delErr} = await supabase.from('clientes').delete().eq('id', c.id);
      if (delErr) throw delErr;
      if (historyClient?.id === c.id) setHistoryClient(null);
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const historyData = useMemo(() => {
    if (!historyClient) {
      return {
        osList: [] as OrdemServico[],
        vendasList: [] as Venda[],
        totalOsValor: 0,
        totalFinalizadasValor: 0,
        finalizadasCount: 0,
        totalVendasValor: 0,
        totalGeral: 0,
      };
    }

    const cNameLower = (historyClient.nome || '').trim().toLowerCase();
    const osList = ordens
      .filter(
        (o) =>
          o.cliente_id === historyClient.id ||
          (cNameLower !== '' && (o.cliente_nome || '').trim().toLowerCase() === cNameLower),
      )
      .sort((a, b) => new Date(b.data_entrada).getTime() - new Date(a.data_entrada).getTime());

    const vendasList = vendas
      .filter(
        (v) =>
          v.status !== 'CANCELADA' &&
          (v.cliente_id === historyClient.id ||
            (cNameLower !== '' && (v.cliente_nome || '').trim().toLowerCase() === cNameLower)),
      )
      .sort((a, b) => new Date(b.data_venda).getTime() - new Date(a.data_venda).getTime());

    const totalOsValor = osList.reduce((sum, o) => sum + Number(o.valor_total || 0), 0);
    const finalizedOs = osList.filter((o) => o.status === 'FINALIZADO' || o.status === 'ENTREGUE');
    const totalFinalizadasValor = finalizedOs.reduce((sum, o) => sum + Number(o.valor_total || 0), 0);
    const totalVendasValor = vendasList.reduce((sum, v) => sum + Number(v.valor_total || 0), 0);

    return {
      osList,
      vendasList,
      totalOsValor,
      totalFinalizadasValor,
      finalizadasCount: finalizedOs.length,
      totalVendasValor,
      totalGeral: totalOsValor + totalVendasValor,
    };
  }, [historyClient, ordens, vendas]);

  const displayedOrders = useMemo(() => {
    if (historyTab === 'PDV') return [];
    if (historyTab === 'FINALIZADAS') {
      return historyData.osList.filter((o) => o.status === 'FINALIZADO' || o.status === 'ENTREGUE');
    }
    return historyData.osList;
  }, [historyData.osList, historyTab]);

  const displayedVendas = useMemo(() => {
    if (historyTab === 'OS' || historyTab === 'FINALIZADAS') return [];
    return historyData.vendasList;
  }, [historyData.vendasList, historyTab]);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-blue-600 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome, telefone ou CPF/CNPJ..."
              className="w-full pl-9 pr-3.5 py-2 rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-blue-50 dark:bg-zinc-800 border border-blue-100 dark:border-zinc-700">
            {(['TODOS', 'PF', 'PJ'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTipoFilter(t)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  tipoFilter === t
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-blue-900/70 dark:text-zinc-400 hover:text-blue-700'
                }`}
              >
                {t === 'TODOS' ? 'Todos' : t}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={openCreate}
          disabled={isBlocked}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Novo Cliente</span>
        </button>
      </div>

      {(clientesLoadError || (error && !modalOpen)) && (
        <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-3 text-xs text-red-700 dark:text-red-300">
          {clientesLoadError || error}
        </div>
      )}

      {/* Clients Table */}
      <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Nenhum cliente encontrado para os filtros aplicados.
            </p>
            <button
              type="button"
              onClick={openCreate}
              disabled={isBlocked}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Cadastrar Primeiro Cliente</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-blue-100 dark:border-zinc-800 bg-blue-50/80 dark:bg-blue-950/30 text-xs font-semibold text-blue-950 dark:text-blue-100">
                  <th className="py-3 px-4">Cliente</th>
                  <th className="py-3 px-4">Telefone</th>
                  <th className="py-3 px-4 hidden sm:table-cell">Documento</th>
                  <th className="py-3 px-4 hidden md:table-cell text-right">Total em Serviços</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-50 dark:divide-zinc-800 text-sm">
                {filtered.map((c) => {
                  const stats = clientStatsMap.get(c.id) || {osCount: 0, vendasCount: 0, totalGasto: 0};
                  const displayTipo = String(c.tipo || 'PF').toUpperCase() === 'PJ' ? 'PJ' : 'PF';
                  const displayTelefone = readClientField(c, 'telefone', 'celular', 'whatsapp') || '—';
                  const displayDoc = readClientField(c, 'documento', 'cpf_cnpj', 'cpf', 'cnpj') || '—';
                  return (
                    <tr
                      key={c.id}
                      onClick={() => openHistory(c)}
                      className="cursor-pointer transition-colors hover:bg-blue-50/40 dark:hover:bg-zinc-800/50"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          {displayTipo === 'PJ' ? (
                            <Building2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                          ) : (
                            <User className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className="font-medium text-zinc-900 dark:text-white truncate">{c.nome || 'Sem nome'}</p>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                              {displayTipo}
                              {c.email ? ` · ${c.email}` : ''}
                              {` · ${stats.osCount} OS`}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                        {displayTelefone}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-zinc-500 dark:text-zinc-400 hidden sm:table-cell">
                        {displayDoc}
                      </td>
                      <td className="py-3 px-4 hidden md:table-cell text-right font-mono tabular-nums text-xs font-semibold text-blue-700 dark:text-blue-400 whitespace-nowrap">
                        {formatCurrency(stats.totalGasto)}
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openHistory(c)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/80 dark:bg-blue-950/50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-600 hover:text-white hover:border-blue-600 transition-colors cursor-pointer"
                            title="Ver histórico de serviços e valores"
                          >
                            <History className="w-3.5 h-3.5" />
                            <span>Histórico</span>
                            <span className="font-mono tabular-nums">({stats.osCount + stats.vendasCount})</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(c)}
                            disabled={isBlocked}
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-blue-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                            title="Editar cliente"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(c)}
                            disabled={isBlocked}
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                            title="Excluir cliente"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Full Client Service & Values History Modal */}
      {historyClient && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/65 backdrop-blur-sm p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="client-history-title"
        >
          <div className="w-full max-w-4xl rounded-2xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl my-6 max-h-[90vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="bg-gradient-to-r from-blue-700 to-blue-800 text-white px-6 py-4 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-blue-100">
                  <History className="w-4 h-4 shrink-0" />
                  <span>Histórico Completo de Serviços e Valores</span>
                </div>
                <h3 id="client-history-title" className="text-lg font-display font-bold text-white mt-0.5 truncate">
                  {historyClient.nome}
                </h3>
                <p className="text-xs text-blue-100/90 mt-0.5">
                  {historyClient.tipo} · {historyClient.telefone}
                  {historyClient.documento ? ` · ${historyClient.documento}` : ''}
                  {historyClient.email ? ` · ${historyClient.email}` : ''}
                </p>
                {historyClient.endereco && (
                  <p className="text-xs text-blue-100/80 mt-0.5 truncate">{historyClient.endereco}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setHistoryClient(null)}
                className="p-2 rounded-lg text-white/90 hover:bg-white/15 cursor-pointer shrink-0"
                aria-label="Fechar histórico"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
              {/* Summary KPIs */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-blue-50/50 dark:bg-zinc-950 p-3.5">
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">Ordens de Serviço</p>
                  <p className="text-lg font-display font-bold font-mono tabular-nums text-zinc-950 dark:text-white mt-1">
                    {historyData.osList.length} OS
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-blue-700 dark:text-blue-400 mt-0.5">
                    {formatCurrency(historyData.totalOsValor)}
                  </p>
                </div>

                <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/30 p-3.5">
                  <p className="text-xs text-emerald-900 dark:text-emerald-200">Finalizadas / Pagas</p>
                  <p className="text-lg font-display font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-300 mt-1">
                    {historyData.finalizadasCount} OS
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {formatCurrency(historyData.totalFinalizadasValor)}
                  </p>
                </div>

                <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3.5">
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">Compras no PDV</p>
                  <p className="text-lg font-display font-bold font-mono tabular-nums text-zinc-950 dark:text-white mt-1">
                    {historyData.vendasList.length} venda(s)
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-blue-700 dark:text-blue-400 mt-0.5">
                    {formatCurrency(historyData.totalVendasValor)}
                  </p>
                </div>

                <div className="rounded-xl bg-zinc-950 dark:bg-blue-700 text-white p-3.5">
                  <p className="text-xs text-blue-200">Total Geral do Cliente</p>
                  <p className="text-lg font-display font-bold font-mono tabular-nums text-white mt-1">
                    {formatCurrency(historyData.totalGeral)}
                  </p>
                  <p className="text-[11px] text-zinc-300 dark:text-blue-100 mt-0.5">
                    OS + Vendas PDV
                  </p>
                </div>
              </div>

              {/* Filter Tabs */}
              <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-blue-50 dark:bg-zinc-800 border border-blue-100 dark:border-zinc-700 w-fit">
                {(
                  [
                    {id: 'TODOS', label: `Todos (${historyData.osList.length + historyData.vendasList.length})`},
                    {id: 'OS', label: `Ordens de Serviço (${historyData.osList.length})`},
                    {id: 'FINALIZADAS', label: `Finalizadas / Pagas (${historyData.finalizadasCount})`},
                    {id: 'PDV', label: `Vendas PDV (${historyData.vendasList.length})`},
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setHistoryTab(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      historyTab === tab.id
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-blue-950/75 dark:text-zinc-300 hover:text-blue-700'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* History List */}
              {displayedOrders.length === 0 && displayedVendas.length === 0 ? (
                <div className="rounded-xl border border-dashed border-blue-200 dark:border-zinc-800 p-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
                  Nenhum registro encontrado nesta categoria para este cliente.
                </div>
              ) : (
                <div className="space-y-4">
                  {/* OS Entries */}
                  {displayedOrders.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-white">
                        <ClipboardList className="w-4 h-4 text-blue-600" />
                        <span>Ordens de Serviço ({displayedOrders.length})</span>
                      </div>

                      {displayedOrders.map((os) => {
                        const statusMeta = OS_STATUS_META[os.status];
                        return (
                          <div
                            key={os.id}
                            className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 p-4 space-y-3"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono font-bold text-sm text-blue-700 dark:text-blue-400">
                                    OS #{os.numero_os}
                                  </span>
                                  <span
                                    className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                                      statusMeta?.colorClass || ''
                                    }`}
                                  >
                                    {statusMeta?.label || os.status}
                                  </span>
                                </div>
                                <p className="text-sm font-semibold text-zinc-950 dark:text-white">
                                  {os.equipamento}
                                  {os.marca_modelo ? ` · ${os.marca_modelo}` : ''}
                                  {os.numero_serie ? ` · S/N: ${os.numero_serie}` : ''}
                                </p>
                                <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                                  Entrada: {formatDate(os.data_entrada)}
                                  {os.data_saida ? ` · Saída/Retirada: ${formatDate(os.data_saida)}` : ''}
                                  {os.tecnico_nome ? ` · Técnico: ${os.tecnico_nome}` : ''}
                                </p>
                              </div>

                              <div className="text-right shrink-0 space-y-1">
                                <p className="text-base font-display font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
                                  {formatCurrency(os.valor_total)}
                                </p>
                                <button
                                  type="button"
                                  onClick={() => onPrintOs(os)}
                                  className="inline-flex items-center gap-1 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-600 hover:text-white transition-colors cursor-pointer"
                                >
                                  <Printer className="w-3 h-3" />
                                  <span>Comprovante</span>
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-zinc-700 dark:text-zinc-300 bg-blue-50/40 dark:bg-zinc-900/80 rounded-lg p-3">
                              <div>
                                <span className="font-semibold text-zinc-900 dark:text-white">Defeito Relatado: </span>
                                <span>{os.defeito_relatado || '—'}</span>
                              </div>
                              <div>
                                <span className="font-semibold text-zinc-900 dark:text-white">Laudo / Diagnóstico: </span>
                                <span>{os.diagnostico_tecnico || '—'}</span>
                              </div>
                              {os.pecas_utilizadas && (
                                <div className="sm:col-span-2">
                                  <span className="font-semibold text-zinc-900 dark:text-white">Peças Utilizadas: </span>
                                  <span>{os.pecas_utilizadas}</span>
                                </div>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-blue-100/80 dark:border-zinc-800 text-xs font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                              <span>Mão de obra: {formatCurrency(os.valor_mao_obra)}</span>
                              <span>Peças: {formatCurrency(os.valor_pecas)}</span>
                              <span>Desconto: {formatCurrency(os.desconto)}</span>
                              <span className="font-semibold text-zinc-950 dark:text-white">
                                Total: {formatCurrency(os.valor_total)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* PDV Vendas Entries */}
                  {displayedVendas.length > 0 && (
                    <div className="space-y-3 pt-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-white">
                        <ShoppingBag className="w-4 h-4 text-blue-600" />
                        <span>Compras no PDV / Catálogo ({displayedVendas.length})</span>
                      </div>

                      {displayedVendas.map((v) => (
                        <div
                          key={v.id}
                          className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 p-4 space-y-2"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <p className="font-mono font-bold text-sm text-blue-700 dark:text-blue-400">
                                Venda #{v.numero_venda} · {v.forma_pagamento}
                              </p>
                              <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                                Data: {formatDate(v.data_venda)} · Status: {v.status}
                                {v.vendedor_nome ? ` · Vendedor: ${v.vendedor_nome}` : ''}
                              </p>
                            </div>
                            <div className="text-right space-y-1">
                              <p className="text-base font-display font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
                                {formatCurrency(v.valor_total)}
                              </p>
                              <button
                                type="button"
                                onClick={() => onPrintVenda(v)}
                                className="inline-flex items-center gap-1 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-600 hover:text-white transition-colors cursor-pointer"
                              >
                                <Printer className="w-3 h-3" />
                                <span>Cupom</span>
                              </button>
                            </div>
                          </div>

                          {Array.isArray(v.itens) && v.itens.length > 0 && (
                            <div className="text-xs text-zinc-600 dark:text-zinc-300 bg-blue-50/40 dark:bg-zinc-900/80 rounded-lg p-2.5 space-y-1">
                              {v.itens.map((item, idx) => (
                                <div key={idx} className="flex items-center justify-between gap-2 font-mono tabular-nums">
                                  <span className="truncate font-sans">
                                    {item.quantidade}x {item.nome}
                                  </span>
                                  <span>{formatCurrency(item.subtotal)}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-blue-100 dark:border-zinc-800 bg-blue-50/40 dark:bg-zinc-950 flex justify-end">
              <button
                type="button"
                onClick={() => setHistoryClient(null)}
                className="px-5 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-blue-600 dark:hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer"
              >
                Fechar Histórico
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create/Edit Client Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div
            ref={modalCardRef}
            className="w-full max-w-lg rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-xl my-auto max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-white">
                {editing ? 'Editar Cliente' : 'Novo Cliente'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <div className="mt-4 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 p-3 text-xs text-red-700 dark:text-red-300 space-y-2">
                <p className="break-words">{error}</p>
                {needsSqlFix && (
                  <div className="space-y-2 rounded bg-white/80 dark:bg-zinc-900 p-2.5 border border-red-200 dark:border-red-800">
                    <p className="text-[11px] font-semibold text-zinc-900 dark:text-white">
                      Caso a tabela <code className="font-mono">clientes</code> do banco Android esteja sem alguma coluna ou política RLS, execute no SQL Editor do Supabase:
                    </p>
                    <pre className="text-[10px] font-mono whitespace-pre-wrap break-all text-zinc-800 dark:text-zinc-200 max-h-32 overflow-y-auto">
                      {CLIENTES_SQL_FIX}
                    </pre>
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard?.writeText(CLIENTES_SQL_FIX);
                        setCopiedSql(true);
                        setTimeout(() => setCopiedSql(false), 2000);
                      }}
                      className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>{copiedSql ? 'SQL Copiado!' : 'Copiar SQL de Correção'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <form onSubmit={handleSave} noValidate className="mt-4 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Nome / Razão Social *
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
                    Tipo
                  </label>
                  <select
                    value={tipo}
                    onChange={(e) => setTipo(e.target.value as 'PF' | 'PJ')}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  >
                    <option value="PF">Pessoa Física (PF)</option>
                    <option value="PJ">Pessoa Jurídica (PJ)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Telefone / WhatsApp *
                  </label>
                  <input
                    type="text"
                    required
                    value={telefone}
                    onChange={(e) => setTelefone(e.target.value)}
                    placeholder="(11) 99999-9999"
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    CPF / CNPJ
                  </label>
                  <input
                    type="text"
                    value={documento}
                    onChange={(e) => setDocumento(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  E-mail
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Endereço
                </label>
                <input
                  type="text"
                  value={endereco}
                  onChange={(e) => setEndereco(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Observações
                </label>
                <textarea
                  rows={2}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                >
                  {saving ? 'Salvando...' : 'Salvar Cliente'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
