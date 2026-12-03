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
