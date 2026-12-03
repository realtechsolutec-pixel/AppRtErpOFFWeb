import React, {useMemo, useState} from 'react';
import {
  CheckCircle2,
  Columns3,
  Copy,
  ExternalLink,
  FileText,
  ImagePlus,
  List,
  Pencil,
  Plus,
  Printer,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Cliente,
  ConfiguracoesOficina,
  Funcionario,
  OrdemServico,
  OsPrioridade,
  OsStatus,
  PecaEstoque,
  ServicoCatalogo,
  TipoAtendimento,
} from '../types/database';
import {
  extractErrorMessage,
  formatCurrency,
  formatDate,
  formatMetersNumber,
  isProductByMeter,
  OS_PRIORIDADE_META,
  OS_STATUS_META,
  todayIsoDate,
} from '../lib/formatters';
import {
  buildOsPdf,
  sharePdfViaWhatsApp,
  type OsDocumentKind,
  type WhatsAppShareResult,
} from '../lib/pdfShare';
import {supabase, uploadImageAsWebP} from '../lib/supabase';

interface Props {
  ownerId: string;
  isAdmin: boolean;
  isBlocked: boolean;
  currentUserName: string;
  config: ConfiguracoesOficina | null;
  ordens: OrdemServico[];
  clientes: Cliente[];
  funcionarios: Funcionario[];
  servicos: ServicoCatalogo[];
  pecas?: PecaEstoque[];
  onPrintOs: (os: OrdemServico, kind?: OsDocumentKind) => void;
  onRefresh: () => Promise<void>;
}

const KANBAN_COLUMNS: OsStatus[] = [
  'ABERTA',
  'EM_ANALISE',
  'AGUARDANDO_PECA',
  'APROVADA',
  'PRONTA',
  'ENTREGUE',
  'FINALIZADO',
];

const FINALIZADO_SQL_FIX = `ALTER TABLE public.ordens_servico DROP CONSTRAINT IF EXISTS ordens_servico_status_check;
ALTER TABLE public.ordens_servico ADD CONSTRAINT ordens_servico_status_check CHECK (status IN ('ABERTA', 'EM_ANALISE', 'AGUARDANDO_PECA', 'AGUARDANDO_PECA_FABRICA', 'AGUARDANDO_VALIDACAO_FABRICANTE', 'AUDITORIA_FABRICA', 'APROVADA', 'PRONTA', 'ENTREGUE', 'FINALIZADO', 'ABANDONADO'));`;

export const OrdensServicoView: React.FC<Props> = ({
  ownerId,
  isAdmin,
  isBlocked,
  currentUserName,
  config,
  ordens,
  clientes,
  funcionarios,
  servicos,
  pecas = [],
  onPrintOs,
  onRefresh,
}) => {
  const [viewMode, setViewMode] = useState<'list' | 'kanban'>('list');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ATIVAS');
  const [tipoFilter, setTipoFilter] = useState<'TODOS' | TipoAtendimento>('TODOS');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<OrdemServico | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [shareFeedback, setShareFeedback] = useState<WhatsAppShareResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsStatusSqlUpdate, setNeedsStatusSqlUpdate] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [modoServico, setModoServico] = useState<'equipamento' | 'servico'>('equipamento');
  const [selectedMaterialId, setSelectedMaterialId] = useState('');
  const [selectedMaterialQty, setSelectedMaterialQty] = useState('1');

  // Form states
  const [clienteId, setClienteId] = useState('');
  const [clienteNome, setClienteNome] = useState('');
  const [clienteTelefone, setClienteTelefone] = useState('');
  const [tecnicoId, setTecnicoId] = useState('');
  const [tecnicoNome, setTecnicoNome] = useState('');
  const [tecnicoEmail, setTecnicoEmail] = useState('');
  const [comissaoPct, setComissaoPct] = useState('0');
  const [categoriaEquip, setCategoriaEquip] = useState(
    config?.categorias_equipamento?.[0] || 'Eletrônica Geral',
  );
  const [equipamento, setEquipamento] = useState('');
  const [marcaModelo, setMarcaModelo] = useState('');
  const [numeroSerie, setNumeroSerie] = useState('');
  const [acessorios, setAcessorios] = useState('');
  const [defeitoRelatado, setDefeitoRelatado] = useState('');
  const [diagnosticoTecnico, setDiagnosticoTecnico] = useState('');
  const [pecasUtilizadas, setPecasUtilizadas] = useState('');
  const [observacoesProduto, setObservacoesProduto] = useState('');
  const [fotosUrls, setFotosUrls] = useState<string[]>([]);
  const [status, setStatus] = useState<OsStatus>('ABERTA');
  const [prioridade, setPrioridade] = useState<OsPrioridade>('NORMAL');
  const [valorMaoObra, setValorMaoObra] = useState('0');
  const [valorPecas, setValorPecas] = useState('0');
  const [desconto, setDesconto] = useState('0');
  const [garantiaDias, setGarantiaDias] = useState(String(config?.garantia_padrao_dias ?? 90));
  const [tipoAtendimento, setTipoAtendimento] = useState<TipoAtendimento>('LOJA');
  const [marcaAutorizada, setMarcaAutorizada] = useState('');
  const [numeroNf, setNumeroNf] = useState('');
  const [dataCompraNf, setDataCompraNf] = useState('');
  const [lojaCompra, setLojaCompra] = useState('');
  const [osFabricante, setOsFabricante] = useState('');
  const [lancarFinanceiro, setLancarFinanceiro] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ordens.filter((os) => {
      if (statusFilter === 'ATIVAS' && ['ENTREGUE', 'FINALIZADO', 'ABANDONADO'].includes(os.status)) return false;
      if (statusFilter !== 'ATIVAS' && statusFilter !== 'TODAS' && os.status !== statusFilter) return false;
      if (tipoFilter !== 'TODOS' && (os.tipo_atendimento || 'LOJA') !== tipoFilter) return false;
      if (!q) return true;
      return (
        String(os.numero_os).includes(q) ||
        (os.cliente_nome || '').toLowerCase().includes(q) ||
        (os.equipamento || '').toLowerCase().includes(q) ||
        (os.marca_modelo || '').toLowerCase().includes(q) ||
        (os.tecnico_nome || '').toLowerCase().includes(q)
      );
    });
  }, [ordens, search, statusFilter, tipoFilter]);

  const computedTotal = useMemo(() => {
    const m = Number(valorMaoObra) || 0;
    const p = Number(valorPecas) || 0;
    const d = Number(desconto) || 0;
    return Math.max(0, m + p - d);
  }, [valorMaoObra, valorPecas, desconto]);

  const openCreate = () => {
    setEditing(null);
    setClienteId('');
    setClienteNome('');
    setClienteTelefone('');
    setTecnicoId('');
    setTecnicoNome('');
    setTecnicoEmail('');
    setComissaoPct('0');
    setCategoriaEquip(config?.categorias_equipamento?.[0] || 'Eletrônica Geral');
    setEquipamento('');
    setMarcaModelo('');
    setNumeroSerie('');
    setAcessorios('');
    setDefeitoRelatado('');
    setDiagnosticoTecnico('');
    setPecasUtilizadas('');
    setObservacoesProduto('');
    setFotosUrls([]);
    setStatus('ABERTA');
    setPrioridade('NORMAL');
    setValorMaoObra('0');
    setValorPecas('0');
    setDesconto('0');
    setGarantiaDias(String(config?.garantia_padrao_dias ?? 90));
    setTipoAtendimento('LOJA');
    setMarcaAutorizada(config?.marcas_autorizadas?.[0] || '');
    setNumeroNf('');
    setDataCompraNf('');
    setLojaCompra('');
    setOsFabricante('');
    setLancarFinanceiro(false);
    setModoServico('equipamento');
    setSelectedMaterialId('');
    setSelectedMaterialQty('1');
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (os: OrdemServico) => {
    setEditing(os);
    setClienteId(os.cliente_id || '');
    setClienteNome(os.cliente_nome);
    setClienteTelefone(os.cliente_telefone || '');
    setTecnicoId(os.tecnico_id || '');
    setTecnicoNome(os.tecnico_nome || '');
    setTecnicoEmail(os.tecnico_email || '');
    setComissaoPct(String(os.comissao_percentual ?? 0));
    setCategoriaEquip(os.categoria_equipamento || 'Eletrônica Geral');
    setEquipamento(os.equipamento);
    setMarcaModelo(os.marca_modelo || '');
    setNumeroSerie(os.numero_serie || '');
    setAcessorios(os.acessorios_entregues || '');
    setDefeitoRelatado(os.defeito_relatado);
    setDiagnosticoTecnico(os.diagnostico_tecnico || '');
    setPecasUtilizadas(os.pecas_utilizadas || '');
    setObservacoesProduto(os.observacoes_produto || '');
    setFotosUrls(os.fotos_urls || []);
    setStatus(os.status);
    setPrioridade(os.prioridade);
    setValorMaoObra(String(os.valor_mao_obra ?? 0));
    setValorPecas(String(os.valor_pecas ?? 0));
    setDesconto(String(os.desconto ?? 0));
    setGarantiaDias(String(os.garantia_dias ?? 90));
    setTipoAtendimento(os.tipo_atendimento || 'LOJA');
    setMarcaAutorizada(os.marca_autorizada || '');
    setNumeroNf(os.numero_nota_fiscal || '');
    setDataCompraNf(os.data_compra_nf || '');
    setLojaCompra(os.loja_revendedora || '');
    setOsFabricante(os.numero_os_fabricante || '');
    setLancarFinanceiro(false);
    setSelectedMaterialId('');
    setSelectedMaterialQty('1');
    setModoServico(
      (os.equipamento || '').toLowerCase().includes('serviço') ||
        (os.equipamento || '').toLowerCase().includes('servico') ||
        (os.equipamento || '').toLowerCase().includes('instalação') ||
        (os.equipamento || '').toLowerCase().includes('instalacao')
        ? 'servico'
        : 'equipamento',
    );
    setError(null);
    setModalOpen(true);
  };

  const handleAddMaterialToOs = () => {
    const item = pecas.find((p) => p.id === selectedMaterialId);
    if (!item) return;
    const rawQty = Number(selectedMaterialQty.replace(',', '.'));
    if (!Number.isFinite(rawQty) || rawQty <= 0) return;
    const byMeter = isProductByMeter(item);
    const qty = byMeter ? Math.round(rawQty * 100) / 100 : Math.max(1, Math.round(rawQty));
    const unitLabel = byMeter ? `${formatMetersNumber(qty)} m` : `${qty} un.`;
    const lineText = `${unitLabel} × ${item.nome}`;
    setPecasUtilizadas((prev) => (prev.trim() ? `${prev.trim()}, ${lineText}` : lineText));
    const addedValue = Math.round(Number(item.preco_venda || 0) * qty * 100) / 100;
    setValorPecas((prev) => String(Math.round(((Number(prev) || 0) + addedValue) * 100) / 100));
    setSelectedMaterialId('');
    setSelectedMaterialQty('1');
  };

  const handleSelectCatalogService = (serviceId: string) => {
    const svc = servicos.find((s) => s.id === serviceId);
    if (!svc) return;
    setModoServico('servico');
    setEquipamento(svc.nome);
    if (svc.categoria) setCategoriaEquip(svc.categoria);
    setValorMaoObra(String(svc.valor_padrao ?? 0));
    setGarantiaDias(String(svc.garantia_dias ?? 90));
    if (!defeitoRelatado.trim()) {
      setDefeitoRelatado(svc.descricao?.trim() || `Prestação de serviço: ${svc.nome}`);
    }
  };

  const handleShareOsPdf = async (os: OrdemServico, kind: OsDocumentKind = 'os') => {
    setSharingId(os.id);
    setError(null);
    setShareFeedback(null);
    try {
      const {doc, fileName, message} = await buildOsPdf(os, config, kind);
      const result = await sharePdfViaWhatsApp({
        doc,
        fileName,
        phone: os.cliente_telefone,
        message,
      });
      if (result.method !== 'cancelled') {
        setShareFeedback(result);
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSharingId(null);
    }
  };

  const handleClienteSelect = (id: string) => {
    setClienteId(id);
    const found = clientes.find((c) => c.id === id);
    if (found) {
      setClienteNome(found.nome || '');
      setClienteTelefone(found.telefone || '');
    }
  };

  const handleTecnicoSelect = (id: string) => {
    setTecnicoId(id);
    const found = funcionarios.find((f) => f.id === id);
    if (found) {
      setTecnicoNome(found.nome);
      setTecnicoEmail(found.email);
      setComissaoPct(String(found.comissao_percentual));
    } else {
      setTecnicoNome('');
      setTecnicoEmail('');
      setComissaoPct('0');
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setError(null);
    try {
      const url = await uploadImageAsWebP(file, ownerId, 'os', 1280);
      setFotosUrls((prev) => [...prev, url]);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const nextNum =
        editing?.numero_os ??
        (ordens.length > 0 ? Math.max(...ordens.map((o) => o.numero_os)) + 1 : 1001);

      const parsedGarantia = parseInt(garantiaDias, 10);
      const payload = {
        user_id: ownerId,
        numero_os: nextNum,
        cliente_id: clienteId || null,
        cliente_nome: clienteNome.trim() || 'Cliente Avulso',
        cliente_telefone: clienteTelefone.trim() || null,
        tecnico_id: tecnicoId || null,
        tecnico_nome: tecnicoNome.trim() || '',
        tecnico_email: tecnicoEmail.trim() || '',
        criado_por_nome: editing?.criado_por_nome || currentUserName || '',
        comissao_percentual: Math.min(100, Math.max(0, Number(comissaoPct) || 0)),
        categoria_equipamento: categoriaEquip || 'Eletrônica Geral',
        equipamento: equipamento.trim() || '',
        marca_modelo: marcaModelo.trim() || null,
        numero_serie: numeroSerie.trim() || null,
        acessorios_entregues: acessorios.trim() || null,
        defeito_relatado: defeitoRelatado.trim() || '',
        diagnostico_tecnico: diagnosticoTecnico.trim() || null,
        pecas_utilizadas: pecasUtilizadas.trim() || null,
        observacoes_produto: observacoesProduto.trim() || '',
        fotos_urls: Array.isArray(fotosUrls) ? fotosUrls : [],
        status: status || 'ABERTA',
        prioridade: prioridade || 'NORMAL',
        valor_mao_obra: Math.max(0, Number(valorMaoObra) || 0),
        valor_pecas: Math.max(0, Number(valorPecas) || 0),
        desconto: Math.max(0, Number(desconto) || 0),
        valor_total: computedTotal,
        garantia_dias: Number.isFinite(parsedGarantia) ? Math.max(0, parsedGarantia) : 90,
        data_entrada: editing?.data_entrada || new Date().toISOString(),
        data_saida:
          status === 'ENTREGUE' || status === 'FINALIZADO'
            ? editing?.data_saida || new Date().toISOString()
            : editing?.data_saida || null,
        tipo_atendimento: tipoAtendimento || 'LOJA',
        marca_autorizada: tipoAtendimento === 'AUTORIZADA' ? marcaAutorizada.trim() || null : null,
        numero_nota_fiscal: tipoAtendimento === 'AUTORIZADA' ? numeroNf.trim() || null : null,
        data_compra_nf: tipoAtendimento === 'AUTORIZADA' ? dataCompraNf.trim() || null : null,
        loja_revendedora: tipoAtendimento === 'AUTORIZADA' ? lojaCompra.trim() || null : null,
        numero_os_fabricante: tipoAtendimento === 'AUTORIZADA' ? osFabricante.trim() || null : null,
      };

      let savedOsId = editing?.id || '';
      if (editing) {
        const {error: upErr} = await supabase
          .from('ordens_servico')
          .update(payload)
          .eq('id', editing.id);
        if (upErr) throw upErr;
      } else {
        const {data: inserted, error: inErr} = await supabase
          .from('ordens_servico')
          .insert(payload)
          .select('id')
          .single();
        if (inErr) throw inErr;
        savedOsId = inserted.id;
      }

      const isConcludedPaid = status === 'ENTREGUE' || status === 'FINALIZADO';
      if (isAdmin && (lancarFinanceiro || status === 'FINALIZADO') && computedTotal > 0 && savedOsId) {
        const {data: existingFin} = await supabase
          .from('transacoes_financeiras')
          .select('id, status')
          .eq('os_id', savedOsId)
          .eq('tipo', 'RECEBER')
          .limit(1)
          .maybeSingle();

        if (existingFin) {
          const {error: finUpErr} = await supabase
            .from('transacoes_financeiras')
            .update({
              valor: computedTotal,
              status: isConcludedPaid ? 'PAGO' : existingFin.status,
              data_pagamento: isConcludedPaid ? todayIsoDate() : null,
            })
            .eq('id', existingFin.id);
          if (finUpErr) throw finUpErr;
        } else {
          const {error: finInErr} = await supabase.from('transacoes_financeiras').insert({
            user_id: ownerId,
            os_id: savedOsId,
            descricao: `OS #${nextNum} - ${clienteNome.trim()}`,
            categoria: 'Serviços / Reparo',
            tipo: 'RECEBER',
            escopo: 'LOJA',
            status: isConcludedPaid ? 'PAGO' : 'PENDENTE',
            valor: computedTotal,
            forma_pagamento: 'PIX',
            data_vencimento: todayIsoDate(),
            data_pagamento: isConcludedPaid ? todayIsoDate() : null,
            is_conta_fixa: false,
            observacoes:
              status === 'FINALIZADO'
                ? `OS #${nextNum} finalizada (cliente recolheu e pagou)`
                : `Lançamento vinculado à OS #${nextNum}`,
          });
          if (finInErr) throw finInErr;
        }
      }

      setNeedsStatusSqlUpdate(false);
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      const anyErr = err as {code?: string; message?: string};
      if (anyErr?.code === '23514' || anyErr?.message?.includes('ordens_servico_status_check')) {
        setNeedsStatusSqlUpdate(true);
        setError(
          'Seu banco Supabase ainda usa a restrição antiga sem o status FINALIZADO. Execute o comando SQL exibido abaixo no SQL Editor do Supabase para liberar.',
        );
      } else {
        setError(extractErrorMessage(err));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatus = async (os: OrdemServico, nextStatus: OsStatus) => {
    setError(null);
    setNeedsStatusSqlUpdate(false);
    try {
      const isConcluded = nextStatus === 'ENTREGUE' || nextStatus === 'FINALIZADO';
      const {error: upErr} = await supabase
        .from('ordens_servico')
        .update({
          status: nextStatus,
          data_saida: isConcluded ? os.data_saida || new Date().toISOString() : os.data_saida,
        })
        .eq('id', os.id);
      if (upErr) throw upErr;

      if (isAdmin && nextStatus === 'FINALIZADO' && Number(os.valor_total || 0) > 0) {
        const {data: existingFin} = await supabase
          .from('transacoes_financeiras')
          .select('id')
          .eq('os_id', os.id)
          .eq('tipo', 'RECEBER')
          .limit(1)
          .maybeSingle();

        if (existingFin) {
          const {error: finUpErr} = await supabase
            .from('transacoes_financeiras')
            .update({
              status: 'PAGO',
              data_pagamento: todayIsoDate(),
              valor: Number(os.valor_total || 0),
            })
            .eq('id', existingFin.id);
          if (finUpErr) throw finUpErr;
        } else {
          const {error: finInErr} = await supabase.from('transacoes_financeiras').insert({
            user_id: ownerId,
            os_id: os.id,
            descricao: `OS #${os.numero_os} - ${os.cliente_nome}`,
            categoria: 'Serviços / Reparo',
            tipo: 'RECEBER',
            escopo: 'LOJA',
            status: 'PAGO',
            valor: Number(os.valor_total || 0),
            forma_pagamento: 'PIX',
            data_vencimento: todayIsoDate(),
            data_pagamento: todayIsoDate(),
            is_conta_fixa: false,
            observacoes: `OS #${os.numero_os} finalizada (cliente recolheu e pagou)`,
          });
          if (finInErr) throw finInErr;
        }
      }

      await onRefresh();
    } catch (err) {
      const anyErr = err as {code?: string; message?: string};
      if (anyErr?.code === '23514' || anyErr?.message?.includes('ordens_servico_status_check')) {
        setNeedsStatusSqlUpdate(true);
        setError(
          'Seu banco Supabase ainda usa a restrição antiga sem o status FINALIZADO. Execute o comando SQL exibido abaixo no SQL Editor do Supabase para liberar.',
        );
      } else {
        setError(extractErrorMessage(err));
      }
    }
  };

  const handleDelete = async (os: OrdemServico) => {
    setError(null);
    try {
      const {error: delErr} = await supabase.from('ordens_servico').delete().eq('id', os.id);
      if (delErr) throw delErr;
      await onRefresh();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const categories = config?.categorias_equipamento?.length
    ? config.categorias_equipamento
    : ['Eletrônica Geral', 'CFTV / Câmeras & DVR', 'Alarme / Cerca Elétrica', 'Nobreak / Fonte'];

  const brands = config?.marcas_autorizadas?.length
    ? config.marcas_autorizadas
    : ['Intelbras', 'LG', 'Samsung', 'Mondial', 'Electrolux'];

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-blue-600 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar OS #, cliente, equipamento..."
              className="w-full pl-9 pr-3.5 py-2 rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200"
          >
            <option value="ATIVAS">Ativas (Em aberto)</option>
            <option value="TODAS">Todas as OS</option>
            {Object.entries(OS_STATUS_META).map(([key, val]) => (
              <option key={key} value={key}>
                {val.label}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-blue-50 dark:bg-zinc-800 border border-blue-100 dark:border-zinc-700">
            {(['TODOS', 'LOJA', 'AUTORIZADA'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTipoFilter(t)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                  tipoFilter === t
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-blue-900/70 dark:text-zinc-400 hover:text-blue-700'
                }`}
              >
                {t === 'TODOS' ? 'Todos' : t === 'LOJA' ? 'Loja' : 'Autorizada'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-blue-50 dark:bg-zinc-800 border border-blue-100 dark:border-zinc-700">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-blue-900/70 dark:text-zinc-400 hover:text-blue-700'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Lista</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                viewMode === 'kanban'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-blue-900/70 dark:text-zinc-400 hover:text-blue-700'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" />
              <span>Kanban</span>
            </button>
          </div>

          <button
            type="button"
            onClick={openCreate}
            disabled={isBlocked}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Nova OS</span>
          </button>
        </div>
      </div>

      {error && !modalOpen && (
        <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-3 text-xs text-red-700 dark:text-red-300 space-y-2">
          <p>{error}</p>
          {needsStatusSqlUpdate && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded bg-white/80 dark:bg-zinc-900 p-2 border border-red-200 dark:border-red-800">
              <code className="text-[11px] font-mono break-all text-zinc-800 dark:text-zinc-200">
                {FINALIZADO_SQL_FIX}
              </code>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard?.writeText(FINALIZADO_SQL_FIX);
                  setCopiedSql(true);
                  setTimeout(() => setCopiedSql(false), 2000);
                }}
                className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white shrink-0 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                <span>{copiedSql ? 'Copiado!' : 'Copiar SQL'}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {shareFeedback && !modalOpen && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 p-3 text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              {shareFeedback.method === 'native_share'
                ? `PDF "${shareFeedback.fileName}" compartilhado via WhatsApp!`
                : `PDF "${shareFeedback.fileName}" baixado! Anexe o PDF na conversa do WhatsApp.`}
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

      {/* List or Kanban */}
      {viewMode === 'list' ? (
        <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
          {filtered.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm text-zinc-500 dark:text-zinc-400">
                Nenhuma ordem de serviço encontrada.
              </p>
              <button
                type="button"
                onClick={openCreate}
                disabled={isBlocked}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Abrir Primeira OS</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-blue-100 dark:border-zinc-800 bg-blue-50/80 dark:bg-blue-950/30 text-xs font-semibold text-blue-950 dark:text-blue-100">
                    <th className="py-3 px-4">OS</th>
                    <th className="py-3 px-4">Cliente & Equipamento / Serviço</th>
                    <th className="py-3 px-4 hidden md:table-cell">Técnico</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Total</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-50 dark:divide-zinc-800 text-sm">
                  {filtered.map((os) => (
                    <tr key={os.id} className="hover:bg-blue-50/40 dark:hover:bg-zinc-800/40">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <p className="font-mono font-bold text-blue-700 dark:text-blue-400">
                          #{os.numero_os}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                          {formatDate(os.data_entrada)}
                        </p>
                      </td>
                      <td className="py-3 px-4 min-w-[200px]">
                        <p className="font-medium text-zinc-900 dark:text-white truncate">
                          {os.cliente_nome}
                        </p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                          {os.equipamento}
                          {os.marca_modelo ? ` · ${os.marca_modelo}` : ''}
                          {os.tipo_atendimento === 'AUTORIZADA' ? ` · Autorizada (${os.marca_autorizada || ''})` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 hidden md:table-cell text-xs text-zinc-600 dark:text-zinc-300">
                        <p>{os.tecnico_nome || 'Não atribuído'}</p>
                        <p className={OS_PRIORIDADE_META[os.prioridade]?.className}>
                          Prioridade: {OS_PRIORIDADE_META[os.prioridade]?.label}
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={os.status}
                          disabled={isBlocked}
                          onChange={(e) => handleQuickStatus(os, e.target.value as OsStatus)}
                          className={`rounded-md border px-2 py-1 text-xs font-medium cursor-pointer ${
                            OS_STATUS_META[os.status]?.colorClass || ''
                          }`}
                        >
                          {Object.entries(OS_STATUS_META).map(([k, v]) => (
                            <option key={k} value={k} className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white">
                              {v.shortLabel}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-zinc-900 dark:text-white whitespace-nowrap">
                        {formatCurrency(os.valor_total)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {os.status !== 'FINALIZADO' && os.status !== 'ABANDONADO' && (
                          <button
                            type="button"
                            onClick={() => handleQuickStatus(os, 'FINALIZADO')}
                            disabled={isBlocked}
                            className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 disabled:opacity-40 cursor-pointer mr-1"
                            title="Finalizar OS (Cliente recolheu e pagou)"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={sharingId === os.id}
                          onClick={() =>
                            handleShareOsPdf(
                              os,
                              os.status === 'FINALIZADO' || os.status === 'ENTREGUE' ? 'nota_servico' : 'os',
                            )
                          }
                          className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 disabled:opacity-40 cursor-pointer"
                          title="Enviar PDF da OS / Nota de Serviço via WhatsApp"
                        >
                          <Share2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onPrintOs(os, 'nota_servico')}
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-blue-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer ml-1"
                          title="Nota de Serviço (PDF / Impressão)"
                        >
                          <FileText className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onPrintOs(os, 'os')}
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-blue-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer ml-1"
                          title="Imprimir OS A4 ou 80mm"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(os)}
                          disabled={isBlocked}
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-blue-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer ml-1"
                          title="Editar OS"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(os)}
                          disabled={isBlocked}
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer ml-1"
                          title="Excluir OS"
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
      ) : (
        /* Kanban View */
        <div className="flex gap-4 overflow-x-auto pb-4">
          {KANBAN_COLUMNS.map((colStatus) => {
            const colItems = filtered.filter((o) => o.status === colStatus);
            return (
              <div
                key={colStatus}
                className="w-72 shrink-0 rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-blue-50/70 dark:bg-zinc-900/60 p-3 flex flex-col gap-3"
              >
                <div className="flex items-center justify-between px-1.5 py-1 rounded-lg bg-blue-600 text-white">
                  <span className="text-xs font-semibold">
                    {OS_STATUS_META[colStatus].shortLabel}
                  </span>
                  <span className="text-xs font-mono tabular-nums font-bold text-blue-100">
                    {colItems.length}
                  </span>
                </div>

                <div className="space-y-2.5 min-h-[120px]">
                  {colItems.map((os) => (
                    <div
                      key={os.id}
                      onClick={() => !isBlocked && openEdit(os)}
                      className="rounded-lg border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 space-y-2 cursor-pointer hover:border-blue-500 transition-colors shadow-xs"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-bold text-blue-700 dark:text-blue-400">
                          #{os.numero_os}
                        </span>
                        <span className={OS_PRIORIDADE_META[os.prioridade]?.className}>
                          {OS_PRIORIDADE_META[os.prioridade]?.label}
                        </span>
                      </div>
                      <div>
                        <p className="text-sm font-medium text-zinc-900 dark:text-white truncate">
                          {os.equipamento}
                        </p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                          {os.cliente_nome}
                        </p>
                      </div>
                      <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
                        <span className="text-xs font-mono tabular-nums font-semibold text-zinc-900 dark:text-white">
                          {formatCurrency(os.valor_total)}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={sharingId === os.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleShareOsPdf(
                                os,
                                os.status === 'FINALIZADO' || os.status === 'ENTREGUE' ? 'nota_servico' : 'os',
                              );
                            }}
                            className="p-1 rounded text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                            title="Enviar PDF via WhatsApp"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPrintOs(os, 'os');
                            }}
                            className="p-1 rounded text-zinc-500 hover:text-blue-600 cursor-pointer"
                            title="Imprimir OS / Nota"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* OS Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-xl my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-white">
                {editing ? `Editar OS #${editing.numero_os}` : 'Nova Ordem de Serviço'}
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
                <p>{error}</p>
                {needsStatusSqlUpdate && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded bg-white/80 dark:bg-zinc-900 p-2 border border-red-200 dark:border-red-800">
                    <code className="text-[11px] font-mono break-all text-zinc-800 dark:text-zinc-200">
                      {FINALIZADO_SQL_FIX}
                    </code>
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard?.writeText(FINALIZADO_SQL_FIX);
                        setCopiedSql(true);
                        setTimeout(() => setCopiedSql(false), 2000);
                      }}
                      className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white shrink-0 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>{copiedSql ? 'Copiado!' : 'Copiar SQL'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <form onSubmit={handleSave} className="mt-4 space-y-4">
              {/* Tipo de atendimento & Status */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Tipo de Atendimento
                  </label>
                  <select
                    value={tipoAtendimento}
                    onChange={(e) => setTipoAtendimento(e.target.value as TipoAtendimento)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  >
                    <option value="LOJA">Particular / Loja</option>
                    <option value="AUTORIZADA">Garantia Autorizada</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as OsStatus)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  >
                    {Object.entries(OS_STATUS_META).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Prioridade
                  </label>
                  <select
                    value={prioridade}
                    onChange={(e) => setPrioridade(e.target.value as OsPrioridade)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  >
                    <option value="BAIXA">Baixa</option>
                    <option value="NORMAL">Normal</option>
                    <option value="ALTA">Alta</option>
                    <option value="URGENTE">Urgente</option>
                  </select>
                </div>
              </div>

              {/* Cliente */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Selecionar Cliente Cadastrado
                  </label>
                  <select
                    value={clienteId}
                    onChange={(e) => handleClienteSelect(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  >
                    <option value="">Avulso / Digitar manualmente</option>
                    {clientes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Nome do Cliente *
                  </label>
                  <input
                    type="text"
                    required
                    value={clienteNome}
                    onChange={(e) => setClienteNome(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Telefone do Cliente
                  </label>
                  <input
                    type="text"
                    value={clienteTelefone}
                    onChange={(e) => setClienteTelefone(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Técnico & Comissão */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Técnico Responsável
                  </label>
                  <select
                    value={tecnicoId}
                    onChange={(e) => handleTecnicoSelect(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  >
                    <option value="">Sem técnico atribuído</option>
                    {funcionarios.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.nome} ({f.cargo})
                      </option>
                    ))}
                  </select>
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
                    value={comissaoPct}
                    onChange={(e) => setComissaoPct(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Equipamento / Serviço & Prestação de Serviço */}
              <div className="rounded-xl border border-blue-200/70 dark:border-zinc-800 bg-blue-50/40 dark:bg-zinc-950/50 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-white dark:bg-zinc-900 border border-blue-200/80 dark:border-zinc-700">
                    <button
                      type="button"
                      onClick={() => setModoServico('equipamento')}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        modoServico === 'equipamento'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-zinc-600 dark:text-zinc-300 hover:text-blue-700'
                      }`}
                    >
                      Equipamento / Reparo
                    </button>
                    <button
                      type="button"
                      onClick={() => setModoServico('servico')}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        modoServico === 'servico'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-zinc-600 dark:text-zinc-300 hover:text-blue-700'
                      }`}
                    >
                      Prestação de Serviço
                    </button>
                  </div>

                  {servicos.length > 0 && (
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) {
                          handleSelectCatalogService(e.target.value);
                          e.target.value = '';
                        }
                      }}
                      className="rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-700 dark:text-zinc-200"
                    >
                      <option value="">Puxar serviço do catálogo...</option>
                      {servicos.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.nome} ({formatCurrency(s.valor_padrao)})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Equipamento / Serviço *
                    </label>
                    <input
                      type="text"
                      required
                      value={equipamento}
                      onChange={(e) => setEquipamento(e.target.value)}
                      placeholder={
                        modoServico === 'servico'
                          ? 'Ex: Instalação de Câmera / Prestação de Serviço / Manutenção'
                          : 'Ex: DVR 8 Canais / Smart TV 50 / Serviço Técnico'
                      }
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Categoria
                    </label>
                    <select
                      value={categoriaEquip}
                      onChange={(e) => setCategoriaEquip(e.target.value)}
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                    >
                      {categories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Marca / Modelo (opcional em serviço)
                    </label>
                    <input
                      type="text"
                      value={marcaModelo}
                      onChange={(e) => setMarcaModelo(e.target.value)}
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Número de Série (opcional em serviço)
                    </label>
                    <input
                      type="text"
                      value={numeroSerie}
                      onChange={(e) => setNumeroSerie(e.target.value)}
                      className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                    />
                  </div>
                </div>
              </div>

              {tipoAtendimento === 'AUTORIZADA' && (
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/50 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Marca Autorizada
                    </label>
                    <select
                      value={marcaAutorizada}
                      onChange={(e) => setMarcaAutorizada(e.target.value)}
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
                    >
                      {brands.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      OS Fabricante
                    </label>
                    <input
                      type="text"
                      value={osFabricante}
                      onChange={(e) => setOsFabricante(e.target.value)}
                      className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Número NF
                    </label>
                    <input
                      type="text"
                      value={numeroNf}
                      onChange={(e) => setNumeroNf(e.target.value)}
                      className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Data Compra NF
                    </label>
                    <input
                      type="text"
                      placeholder="DD/MM/AAAA"
                      value={dataCompraNf}
                      onChange={(e) => setDataCompraNf(e.target.value)}
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Loja da Compra
                    </label>
                    <input
                      type="text"
                      value={lojaCompra}
                      onChange={(e) => setLojaCompra(e.target.value)}
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Defeito Relatado pelo Cliente / Serviço (Defeito / Serviço) *
                </label>
                <textarea
                  rows={2}
                  required
                  value={defeitoRelatado}
                  onChange={(e) => setDefeitoRelatado(e.target.value)}
                  placeholder="Descreva o defeito apresentado ou o serviço solicitado pelo cliente..."
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Diagnóstico Técnico / Laudo do Serviço
                  </label>
                  <textarea
                    rows={2}
                    value={diagnosticoTecnico}
                    onChange={(e) => setDiagnosticoTecnico(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Material Usado / Peças & Acessórios Entregues
                  </label>
                  {pecas.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 mb-2">
                      <select
                        value={selectedMaterialId}
                        onChange={(e) => setSelectedMaterialId(e.target.value)}
                        className="flex-1 min-w-[140px] rounded-lg border border-blue-200 dark:border-zinc-700 bg-blue-50/40 dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-900 dark:text-white"
                      >
                        <option value="">Puxar material / metro do estoque...</option>
                        {pecas.map((p) => {
                          const byMeter = isProductByMeter(p);
                          return (
                            <option key={p.id} value={p.id}>
                              {p.nome} ({formatCurrency(p.preco_venda)}
                              {byMeter ? '/m' : ' un'})
                            </option>
                          );
                        })}
                      </select>
                      <input
                        type="number"
                        min="0.1"
                        step="0.5"
                        value={selectedMaterialQty}
                        onChange={(e) => setSelectedMaterialQty(e.target.value)}
                        placeholder={
                          isProductByMeter(pecas.find((p) => p.id === selectedMaterialId)) ? 'Metros' : 'Qtd'
                        }
                        className="w-16 font-mono rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-1.5 text-xs text-zinc-900 dark:text-white"
                      />
                      <button
                        type="button"
                        disabled={!selectedMaterialId}
                        onClick={handleAddMaterialToOs}
                        className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                      >
                        + Adicionar
                      </button>
                    </div>
                  )}
                  <input
                    type="text"
                    placeholder="Material usado / peças aplicadas (ex: 30 m × Fio Aço Inox, conectores...)"
                    value={pecasUtilizadas}
                    onChange={(e) => setPecasUtilizadas(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white mb-2"
                  />
                  <input
                    type="text"
                    placeholder="Acessórios (fonte, cabo, controle...)"
                    value={acessorios}
                    onChange={(e) => setAcessorios(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Observações do Produto / Estado Físico
                </label>
                <input
                  type="text"
                  value={observacoesProduto}
                  onChange={(e) => setObservacoesProduto(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                />
              </div>

              {/* Fotos */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Fotos do Equipamento (WebP · bucket tecsec-midias)
                  </label>
                  <label className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer">
                    <ImagePlus className="w-3.5 h-3.5 text-blue-600" />
                    <span>{uploadingPhoto ? 'Enviando...' : 'Adicionar Foto'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      disabled={uploadingPhoto}
                      className="hidden"
                    />
                  </label>
                </div>
                {fotosUrls.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {fotosUrls.map((url, idx) => (
                      <div key={idx} className="relative w-16 h-16 rounded-lg overflow-hidden border border-zinc-200 dark:border-zinc-700">
                        <img
                          src={url}
                          alt={`Foto OS ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => setFotosUrls((prev) => prev.filter((_, i) => i !== idx))}
                          className="absolute top-0.5 right-0.5 bg-zinc-950/75 text-white rounded p-0.5 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Valores */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Mão de Obra / Serviço (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={valorMaoObra}
                    onChange={(e) => setValorMaoObra(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Material Usado / Peças (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={valorPecas}
                    onChange={(e) => setValorPecas(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Desconto (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={desconto}
                    onChange={(e) => setDesconto(e.target.value)}
                    className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
                  />
                </div>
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
                    Valor Total
                  </label>
                  <div className="px-3 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 font-mono tabular-nums text-sm font-bold text-zinc-900 dark:text-white">
                    {formatCurrency(computedTotal)}
                  </div>
                </div>
              </div>

              {isAdmin && (
                <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={lancarFinanceiro}
                    onChange={(e) => setLancarFinanceiro(e.target.checked)}
                    className="rounded border-zinc-300 text-blue-600"
                  />
                  <span>Lançar automaticamente no Financeiro (Contas a Receber da Loja) ao salvar</span>
                </label>
              )}

              <div className="pt-3 flex justify-end gap-2">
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
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                >
                  {saving ? 'Salvando...' : editing ? 'Atualizar OS' : 'Criar Ordem de Serviço'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
