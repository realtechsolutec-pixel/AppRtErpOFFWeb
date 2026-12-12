import React, {useEffect, useMemo, useState} from 'react';
import {
  Bot,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  ImagePlus,
  ListChecks,
  Loader2,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AssinaturaSaas,
  ConfigIaEmpresa,
  ConfiguracoesOficina,
  SaasPlanCode,
  StatusOsCategoria,
  StatusOsConfig,
} from '../types/database';
import {
  buildStatusCodeFromName,
  DEFAULT_OS_STATUS_LIST,
  extractErrorMessage,
  formatCurrency,
  formatDate,
  getStatusColorClass,
} from '../lib/formatters';
import {
  buildSupportWhatsAppUrl,
  createMercadoPagoCheckout,
  getFriendlySaasPlanName,
  openExternalCheckoutLink,
  verifyMercadoPagoPayment,
} from '../lib/saasPlans';
import {STATUS_OS_SQL_SCRIPT} from '../lib/statusOsSql';
import {supabase, uploadImageAsWebP} from '../lib/supabase';
import {PWAInstallButton} from '../components/PWAControls';

interface Props {
  ownerId: string;
  isAdmin: boolean;
  config: ConfiguracoesOficina | null;
  assinatura: AssinaturaSaas | null;
  configIa?: ConfigIaEmpresa | null;
  customStatuses?: StatusOsConfig[];
  statusLoadError?: string | null;
  onRefresh: () => Promise<void>;
}

const COR_OPTIONS: Array<{value: 'blue' | 'black' | 'light_blue' | 'outline_blue'; label: string}> = [
  {value: 'blue', label: 'Azul Vibrante'},
  {value: 'black', label: 'Preto / Contraste'},
  {value: 'light_blue', label: 'Azul Claro'},
  {value: 'outline_blue', label: 'Branco com Borda Azul'},
];

export const ConfiguracoesView: React.FC<Props> = ({
  ownerId,
  isAdmin,
  config,
  assinatura,
  configIa = null,
  customStatuses = [],
  statusLoadError = null,
  onRefresh,
}) => {
  const [nomeLoja, setNomeLoja] = useState(config?.nome_loja || 'RTerp Eletrônica & Segurança');
  const [cnpj, setCnpj] = useState(config?.cnpj || '');
  const [telefone, setTelefone] = useState(config?.telefone || '');
  const [email, setEmail] = useState(config?.email || '');
  const [endereco, setEndereco] = useState(config?.endereco || '');
  const [garantiaDias, setGarantiaDias] = useState(String(config?.garantia_padrao_dias ?? 90));
  const [rodapeOs, setRodapeOs] = useState(
    config?.rodape_os ||
      'Equipamentos não retirados em até 90 dias após aviso estarão sujeitos à taxa de estadia/descarte.',
  );
  const [logoUrl, setLogoUrl] = useState(config?.logo_url || '');
  const [catalogoAtivo, setCatalogoAtivo] = useState(config?.catalogo_ativo ?? true);
  const [chavePix, setChavePix] = useState(config?.chave_pix || '');
  const [nomeRecebedorPix, setNomeRecebedorPix] = useState(config?.nome_recebedor_pix || '');
  const [cidadePix, setCidadePix] = useState(config?.cidade_pix || '');
  const [aceitaCartaoOnline, setAceitaCartaoOnline] = useState(config?.aceita_cartao_online ?? false);
  const [linkCheckoutCartao, setLinkCheckoutCartao] = useState(config?.link_checkout_cartao || '');
  const [obsCatalogo, setObsCatalogo] = useState(config?.observacao_catalogo || '');
  const [marcasStr, setMarcasStr] = useState(
    (config?.marcas_autorizadas || ['Intelbras', 'LG', 'Samsung', 'Mondial', 'Electrolux']).join(', '),
  );
  const [categoriasStr, setCategoriasStr] = useState(
    (
      config?.categorias_equipamento || [
        'Eletrônica Geral',
        'CFTV / Câmeras & DVR',
        'Alarme / Cerca Elétrica',
        'Nobreak / Fonte',
      ]
    ).join(', '),
  );

  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedOk, setSavedOk] = useState(false);

  // Gerenciar Status de OS states
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [editingStatus, setEditingStatus] = useState<StatusOsConfig | null>(null);
  const [statusNome, setStatusNome] = useState('');
  const [statusCategoria, setStatusCategoria] = useState<StatusOsCategoria>('ANDAMENTO');
  const [statusCor, setStatusCor] = useState<'blue' | 'black' | 'light_blue' | 'outline_blue'>('blue');
  const [savingStatus, setSavingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [sqlModalOpen, setSqlModalOpen] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  // SaaS Mercado Pago Checkout states
  const [loadingPlan, setLoadingPlan] = useState<SaasPlanCode | null>(null);
  const [verifyingPlan, setVerifyingPlan] = useState(false);
  const [saasCheckoutUrl, setSaasCheckoutUrl] = useState<string | null>(null);
  const [saasStatusMsg, setSaasStatusMsg] = useState<string | null>(null);
  const [saasErrorMsg, setSaasErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!config) return;
    setNomeLoja(config.nome_loja);
    setCnpj(config.cnpj || '');
    setTelefone(config.telefone || '');
    setEmail(config.email || '');
    setEndereco(config.endereco || '');
    setGarantiaDias(String(config.garantia_padrao_dias ?? 90));
    setRodapeOs(config.rodape_os || '');
    setLogoUrl(config.logo_url || '');
    setCatalogoAtivo(config.catalogo_ativo ?? true);
    setChavePix(config.chave_pix || '');
    setNomeRecebedorPix(config.nome_recebedor_pix || '');
    setCidadePix(config.cidade_pix || '');
    setAceitaCartaoOnline(config.aceita_cartao_online ?? false);
    setLinkCheckoutCartao(config.link_checkout_cartao || '');
    setObsCatalogo(config.observacao_catalogo || '');
    setMarcasStr((config.marcas_autorizadas || []).join(', '));
    setCategoriasStr((config.categorias_equipamento || []).join(', '));
  }, [config]);

  const mergedStatuses = useMemo(() => {
    const map = new Map<
      string,
      {
        id?: string;
        codigo: string;
        nome: string;
        categoria: StatusOsCategoria;
        cor: string;
        is_padrao: boolean;
        ordem: number;
      }
    >();

    for (const def of DEFAULT_OS_STATUS_LIST) {
      map.set(def.codigo, {
        codigo: def.codigo,
        nome: def.nome,
        categoria: def.categoria,
        cor: def.cor,
        is_padrao: true,
        ordem: def.ordem,
      });
    }

    for (const s of customStatuses) {
      map.set(s.codigo, {
        id: s.id,
        codigo: s.codigo,
        nome: s.nome,
        categoria: s.categoria,
        cor: s.cor,
        is_padrao: s.is_padrao,
        ordem: s.ordem ?? 200,
      });
    }

    return Array.from(map.values()).sort((a, b) => a.ordem - b.ordem);
  }, [customStatuses]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    setError(null);
    try {
      const publicUrl = await uploadImageAsWebP(file, ownerId, 'logo', 640);
      setLogoUrl(publicUrl);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    setError(null);
    setSavedOk(false);
    try {
      const marcasArr = marcasStr
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const categoriasArr = categoriasStr
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const payload = {
        user_id: ownerId,
        nome_loja: nomeLoja.trim() || 'RTerp Eletrônica & Segurança',
        cnpj: cnpj.trim(),
        telefone: telefone.trim(),
        email: email.trim(),
        endereco: endereco.trim(),
        garantia_padrao_dias: Math.max(0, parseInt(garantiaDias, 10) || 90),
        rodape_os: rodapeOs.trim(),
        logo_url: logoUrl,
        catalogo_ativo: catalogoAtivo,
        chave_pix: chavePix.trim(),
        nome_recebedor_pix: nomeRecebedorPix.trim(),
        cidade_pix: cidadePix.trim(),
        aceita_cartao_online: aceitaCartaoOnline,
        link_checkout_cartao: linkCheckoutCartao.trim(),
        observacao_catalogo: obsCatalogo.trim(),
        marcas_autorizadas: marcasArr,
        categorias_equipamento: categoriasArr,
      };

      const {error: upErr} = await supabase
        .from('configuracoes_oficina')
        .upsert(payload, {onConflict: 'user_id'});
      if (upErr) throw upErr;

      await onRefresh();
      setSavedOk(true);
      setTimeout(() => setSavedOk(false), 3000);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const openNewStatusModal = () => {
    setEditingStatus(null);
    setStatusNome('');
    setStatusCategoria('ANDAMENTO');
    setStatusCor('blue');
    setStatusError(null);
    setStatusModalOpen(true);
  };

  const openEditStatusModal = (item: StatusOsConfig) => {
    setEditingStatus(item);
    setStatusNome(item.nome);
    setStatusCategoria(item.categoria);
    const validCor =
      item.cor === 'blue' || item.cor === 'black' || item.cor === 'light_blue' || item.cor === 'outline_blue'
        ? item.cor
        : 'blue';
    setStatusCor(validCor);
    setStatusError(null);
    setStatusModalOpen(true);
  };

  const handleSaveStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const cleanNome = statusNome.trim();
    if (!cleanNome) {
      setStatusError('Informe o nome do status.');
      return;
    }

    setSavingStatus(true);
    setStatusError(null);
    try {
      if (editingStatus) {
        const {error: upErr} = await supabase
          .from('status_os_config')
          .update({
            nome: cleanNome,
            categoria: statusCategoria,
            cor: statusCor,
          })
          .eq('id', editingStatus.id);
        if (upErr) throw upErr;
      } else {
        const codigoBase = buildStatusCodeFromName(cleanNome);
        const alreadyExists = mergedStatuses.some((s) => s.codigo === codigoBase);
        const codigo = alreadyExists ? `${codigoBase}_${Date.now().toString().slice(-4)}` : codigoBase;
        const maxOrdem = mergedStatuses.reduce((acc, s) => Math.max(acc, s.ordem || 0), 120);

        const {error: inErr} = await supabase.from('status_os_config').insert({
          user_id: ownerId,
          codigo,
          nome: cleanNome,
          categoria: statusCategoria,
          cor: statusCor,
          is_padrao: false,
          ordem: maxOrdem + 10,
          ativo: true,
        });
        if (inErr) throw inErr;
      }

      setStatusModalOpen(false);
      await onRefresh();
      setStatusFeedback('Status de OS salvo e sincronizado para Web e Android!');
      setTimeout(() => setStatusFeedback(null), 3500);
    } catch (err) {
      setStatusError(extractErrorMessage(err));
    } finally {
      setSavingStatus(false);
    }
  };

  const handleDeleteStatus = async (item: StatusOsConfig) => {
    if (!isAdmin || item.is_padrao) return;
    setStatusError(null);
    try {
      const {error: delErr} = await supabase
        .from('status_os_config')
        .delete()
        .eq('id', item.id);
      if (delErr) throw delErr;
      await onRefresh();
      setStatusFeedback(`Status "${item.nome}" removido com sucesso.`);
      setTimeout(() => setStatusFeedback(null), 3000);
    } catch (err) {
      setStatusError(extractErrorMessage(err));
    }
  };

  const handleSyncDefaultStatuses = async () => {
    if (!isAdmin) return;
    setSavingStatus(true);
    setStatusError(null);
    try {
      const {error: rpcErr} = await supabase.rpc('seed_default_os_statuses', {
        p_owner_id: ownerId,
      });
      if (rpcErr) throw rpcErr;
      await onRefresh();
      setStatusFeedback('Status padrão sincronizados no Supabase (Web e Android).');
      setTimeout(() => setStatusFeedback(null), 3500);
    } catch (err) {
      setStatusError(extractErrorMessage(err));
      setSqlModalOpen(true);
    } finally {
      setSavingStatus(false);
    }
  };

  const friendlyPlanName = getFriendlySaasPlanName(assinatura, configIa);
  const supportUrl = buildSupportWhatsAppUrl(config, assinatura);

  const handleCheckoutSaas = async (planCode: SaasPlanCode) => {
    setLoadingPlan(planCode);
    setSaasErrorMsg(null);
    setSaasStatusMsg(null);
    try {
      const res = await createMercadoPagoCheckout({
        planCode,
        ownerId,
        assinatura,
      });
      setSaasCheckoutUrl(res.checkoutUrl);
      openExternalCheckoutLink(res.checkoutUrl);
      setSaasStatusMsg(
        'Checkout Mercado Pago aberto! Após pagar, clique em "Já paguei / Verificar Liberação".',
      );
    } catch (err) {
      setSaasErrorMsg(extractErrorMessage(err));
    } finally {
      setLoadingPlan(null);
    }
  };

  const handleVerifySaas = async () => {
    setVerifyingPlan(true);
    setSaasErrorMsg(null);
    setSaasStatusMsg(null);
    try {
      const res = await verifyMercadoPagoPayment(ownerId);
      await onRefresh();
      setSaasStatusMsg(res.message);
    } catch (err) {
      setSaasErrorMsg(extractErrorMessage(err));
    } finally {
      setVerifyingPlan(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Assinatura SaaS & PWA */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-white dark:bg-zinc-950 p-5 space-y-3 shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-950 dark:text-white">
              <ShieldCheck className="w-4 h-4 text-[#2563EB]" />
              <span>Assinatura SaaS RTerp</span>
            </div>
            {assinatura && (
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#2563EB]">
                {assinatura.status}
              </span>
            )}
          </div>

          <div className="text-xs space-y-1 text-zinc-700 dark:text-zinc-300">
            <p>
              Plano Atual:{' '}
              <strong className="text-[#2563EB] dark:text-blue-400">{friendlyPlanName}</strong>
            </p>
            {assinatura ? (
              <p className="font-mono tabular-nums">
                Vencimento: {formatDate(assinatura.data_vencimento)} ·{' '}
                {formatCurrency(assinatura.valor_mensalidade)}/mês
              </p>
            ) : (
              <p className="text-zinc-600 dark:text-zinc-400">
                Escolha um plano abaixo para gerenciar ou contratar via Mercado Pago.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={loadingPlan !== null}
              onClick={() => handleCheckoutSaas('APP_BASICO')}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 px-3 py-2 text-[11px] font-bold text-white cursor-pointer"
            >
              {loadingPlan === 'APP_BASICO' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5" />
              )}
              <span>Plano 1: R$ 69,90</span>
            </button>
            <button
              type="button"
              disabled={loadingPlan !== null}
              onClick={() => handleCheckoutSaas('APP_PRO_IA')}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F172A] hover:bg-black disabled:opacity-60 border border-[#2563EB]/50 px-3 py-2 text-[11px] font-bold text-white cursor-pointer"
            >
              {loadingPlan === 'APP_PRO_IA' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Bot className="w-3.5 h-3.5 text-blue-400" />
              )}
              <span>Plano 2 (IA): R$ 149,90</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={verifyingPlan}
              onClick={handleVerifySaas}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-[#2563EB] bg-white dark:bg-zinc-950 hover:bg-blue-50 dark:hover:bg-blue-950/40 px-3 py-1.5 text-[11px] font-semibold text-[#2563EB] cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${verifyingPlan ? 'animate-spin' : ''}`} />
              <span>{verifyingPlan ? 'Verificando...' : 'Já paguei / Verificar Liberação'}</span>
            </button>

            <a
              href={supportUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-blue-800 px-3 py-1.5 text-[11px] font-semibold text-zinc-900 dark:text-white hover:bg-blue-50 dark:hover:bg-blue-950/40"
            >
              <MessageCircle className="w-3 h-3 text-[#2563EB]" />
              <span>Suporte</span>
            </a>

            {saasCheckoutUrl && (
              <a
                href={saasCheckoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#2563EB] underline"
              >
                <span>Abrir Checkout</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>

          {saasStatusMsg && (
            <p className="text-[11px] text-[#0F172A] dark:text-blue-200 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-lg px-2.5 py-1.5">
              {saasStatusMsg}
            </p>
          )}
          {saasErrorMsg && (
            <p className="text-[11px] text-[#0F172A] dark:text-white bg-white dark:bg-zinc-900 border border-[#0F172A] dark:border-blue-500 rounded-lg px-2.5 py-1.5 font-semibold">
              {saasErrorMsg}
            </p>
          )}
        </div>

        <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-white dark:bg-zinc-950 p-5 flex flex-col justify-between gap-3 shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
          <div>
            <h3 className="text-sm font-semibold text-zinc-950 dark:text-white">
              Aplicativo Instalável (PWA)
            </h3>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">
              Instale o RTerp no Windows (Chrome/Edge) ou na Tela de Início do celular.
            </p>
          </div>
          <div>
            <PWAInstallButton />
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {savedOk && (
        <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 p-3 text-xs text-blue-900 dark:text-blue-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <span>Configurações da oficina atualizadas com sucesso!</span>
        </div>
      )}

      {/* Gerenciar Status de OS (Sincronizado Web e Android) */}
      <section className="rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-white dark:bg-zinc-950 p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-blue-100 dark:border-blue-900/50">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
              <ListChecks className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-950 dark:text-white">
                Gerenciar Status de OS
              </h2>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Status padrão e personalizados sincronizados no Supabase para Web e Android.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSqlModalOpen(true)}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-zinc-950 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/60 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              <span>SQL Supabase</span>
            </button>
            {isAdmin && (
              <>
                <button
                  type="button"
                  disabled={savingStatus}
                  onClick={handleSyncDefaultStatuses}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-lg border border-blue-600 bg-zinc-950 text-white text-xs font-semibold hover:bg-zinc-900 disabled:opacity-50 cursor-pointer"
                >
                  <span>Sincronizar Padrões</span>
                </button>
                <button
                  type="button"
                  onClick={openNewStatusModal}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Novo Status</span>
                </button>
              </>
            )}
          </div>
        </div>

        {(statusLoadError || statusError) && (
          <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 p-3 text-xs text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-2">
            <span>
              {statusError ||
                'Execute o script SQL de Status de OS no Supabase para habilitar personalização em tempo real entre Web e Android.'}
            </span>
            <button
              type="button"
              onClick={() => setSqlModalOpen(true)}
              className="px-2.5 py-1 rounded bg-blue-600 text-white text-[11px] font-semibold cursor-pointer"
            >
              Abrir SQL
            </button>
          </div>
        )}

        {statusFeedback && (
          <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 p-3 text-xs text-blue-900 dark:text-blue-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
            <span>{statusFeedback}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {mergedStatuses.map((item) => {
            const dbRecord = customStatuses.find((s) => s.codigo === item.codigo);
            const canModify = isAdmin && dbRecord && !item.is_padrao;
            return (
              <div
                key={item.codigo}
                className="flex items-center justify-between gap-3 rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-white dark:bg-zinc-950 p-3.5"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-xs font-semibold ${getStatusColorClass(
                        item.cor,
                      )}`}
                    >
                      {item.nome}
                    </span>
                    <span
                      className={`text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded ${
                        item.categoria === 'FINANCEIRO'
                          ? 'bg-zinc-950 text-white dark:bg-blue-950 dark:text-blue-200 border border-blue-700/60'
                          : 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                      }`}
                    >
                      {item.categoria === 'FINANCEIRO' ? 'Financeiro' : 'Andamento'}
                    </span>
                    {item.is_padrao && (
                      <span className="text-[10px] font-medium text-blue-700 dark:text-blue-400">
                        Padrão
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
                    {item.codigo}
                  </p>
                </div>

                {canModify && dbRecord && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditStatusModal(dbRecord)}
                      className="p-2 rounded-lg border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/60 cursor-pointer"
                      title="Editar status"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteStatus(dbRecord)}
                      className="p-2 rounded-lg border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                      title="Excluir status personalizado"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Main Settings Form */}
      <form
        onSubmit={handleSave}
        className="rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-white dark:bg-zinc-950 p-6 space-y-6 shadow-[0_1px_2px_rgba(37,99,235,0.05)]"
      >
        <div className="flex items-center gap-2 pb-3 border-b border-blue-100 dark:border-blue-900/50">
          <Store className="w-5 h-5 text-blue-600" />
          <h2 className="text-base font-semibold text-zinc-950 dark:text-white">
            Dados da Oficina e Logotipo (Cabeçalho OS / Cupom)
          </h2>
        </div>

        {/* Logo Upload to tecsec-midias */}
        <div className="flex flex-wrap items-center gap-5">
          {logoUrl ? (
            <img
              src={logoUrl}
              alt="Logo da oficina"
              referrerPolicy="no-referrer"
              className="w-24 h-24 rounded-xl object-contain border border-blue-200 dark:border-blue-800 bg-white p-1.5"
            />
          ) : (
            <div className="w-24 h-24 rounded-xl border border-dashed border-blue-300 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/30 flex items-center justify-center text-xs text-blue-600">
              Sem Logo
            </div>
          )}
          <div className="space-y-1.5">
            <label
              className={`inline-flex items-center gap-2 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/60 dark:bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/60 ${
                isAdmin ? 'cursor-pointer' : 'opacity-50 pointer-events-none'
              }`}
            >
              <ImagePlus className="w-4 h-4 text-blue-600" />
              <span>{uploadingLogo ? 'Enviando WebP...' : 'Enviar Logo (bucket tecsec-midias)'}</span>
              <input
                type="file"
                accept="image/*"
                disabled={!isAdmin || uploadingLogo}
                onChange={handleLogoUpload}
                className="hidden"
              />
            </label>
            <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
              Convertida automaticamente para WebP e exibida nos recibos A4 e cupom térmico 80mm.
            </p>
          </div>
        </div>

        <fieldset disabled={!isAdmin} className="space-y-4 disabled:opacity-75">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                Nome da Oficina / Loja *
              </label>
              <input
                type="text"
                required
                value={nomeLoja}
                onChange={(e) => setNomeLoja(e.target.value)}
                className="w-full rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                CNPJ / CPF
              </label>
              <input
                type="text"
                value={cnpj}
                onChange={(e) => setCnpj(e.target.value)}
                className="w-full font-mono rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                Telefone / WhatsApp
              </label>
              <input
                type="text"
                value={telefone}
                onChange={(e) => setTelefone(e.target.value)}
                className="w-full rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                E-mail Comercial
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-950 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                Endereço Completo
              </label>
              <input
                type="text"
                value={endereco}
                onChange={(e) => setEndereco(e.target.value)}
                className="w-full rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                Garantia Padrão (dias)
              </label>
              <input
                type="number"
                min="0"
                value={garantiaDias}
                onChange={(e) => setGarantiaDias(e.target.value)}
                className="w-full font-mono rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-950 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
              Termo / Rodapé da Ordem de Serviço
            </label>
            <textarea
              rows={2}
              value={rodapeOs}
              onChange={(e) => setRodapeOs(e.target.value)}
              className="w-full rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-950 dark:text-white"
            />
          </div>

          <div className="pt-4 border-t border-blue-100 dark:border-blue-900/50 space-y-4">
            <h3 className="text-sm font-semibold text-zinc-950 dark:text-white">
              Catálogo Online & Pagamentos PIX / Cartão
            </h3>
            <label className="flex items-center gap-2 text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={catalogoAtivo}
                onChange={(e) => setCatalogoAtivo(e.target.checked)}
              />
              <span>Manter Catálogo Online público ativo para clientes</span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                  Chave PIX
                </label>
                <input
                  type="text"
                  value={chavePix}
                  onChange={(e) => setChavePix(e.target.value)}
                  className="w-full font-mono rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                  Nome Recebedor PIX
                </label>
                <input
                  type="text"
                  value={nomeRecebedorPix}
                  onChange={(e) => setNomeRecebedorPix(e.target.value)}
                  className="w-full rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                  Cidade PIX
                </label>
                <input
                  type="text"
                  value={cidadePix}
                  onChange={(e) => setCidadePix(e.target.value)}
                  className="w-full rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-950 dark:text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <label className="flex items-center gap-2 text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={aceitaCartaoOnline}
                  onChange={(e) => setAceitaCartaoOnline(e.target.checked)}
                />
                <span>Aceitar pagamento por link de cartão no Catálogo</span>
              </label>
              <input
                type="url"
                placeholder="https://link-checkout-cartao..."
                value={linkCheckoutCartao}
                onChange={(e) => setLinkCheckoutCartao(e.target.value)}
                className="w-full rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-950 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                Observação no Topo do Catálogo
              </label>
              <input
                type="text"
                value={obsCatalogo}
                onChange={(e) => setObsCatalogo(e.target.value)}
                className="w-full rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-950 dark:text-white"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-blue-100 dark:border-blue-900/50 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                Marcas Autorizadas (separadas por vírgula)
              </label>
              <input
                type="text"
                value={marcasStr}
                onChange={(e) => setMarcasStr(e.target.value)}
                className="w-full rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                Categorias de Equipamento (separadas por vírgula)
              </label>
              <input
                type="text"
                value={categoriasStr}
                onChange={(e) => setCategoriasStr(e.target.value)}
                className="w-full rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-950 dark:text-white"
              />
            </div>
          </div>

          {isAdmin && (
            <div className="pt-3 flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
              >
                {saving ? 'Salvando...' : 'Salvar Configurações'}
              </button>
            </div>
          )}
        </fieldset>
      </form>

      {/* Modal Criar / Editar Status Personalizado */}
      {statusModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-blue-200 dark:border-blue-800 bg-white dark:bg-zinc-950 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-blue-100 dark:border-blue-900/60">
              <h3 className="text-base font-semibold text-zinc-950 dark:text-white">
                {editingStatus ? 'Editar Status Personalizado' : 'Novo Status de OS'}
              </h3>
              <button
                type="button"
                onClick={() => setStatusModalOpen(false)}
                className="p-1.5 rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-blue-50 dark:hover:bg-blue-950/60 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {statusError && (
              <div className="mt-3 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 p-3 text-xs text-red-700 dark:text-red-300">
                {statusError}
              </div>
            )}

            <form onSubmit={handleSaveStatus} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                  Nome do Status *
                </label>
                <input
                  type="text"
                  required
                  value={statusNome}
                  onChange={(e) => setStatusNome(e.target.value)}
                  placeholder="Ex: Em testes na bancada, Aguardando autorização..."
                  className="w-full rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-zinc-950 px-3 py-2.5 text-sm text-zinc-950 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                  Categoria do Status *
                </label>
                <select
                  value={statusCategoria}
                  onChange={(e) => setStatusCategoria(e.target.value as StatusOsCategoria)}
                  className="w-full rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-zinc-950 px-3 py-2.5 text-sm text-zinc-950 dark:text-white"
                >
                  <option value="ANDAMENTO">Andamento (Tela de OS / Oficina)</option>
                  <option value="FINANCEIRO">Financeiro (Controlado na aba Financeiro)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                  Estilo Visual (Paleta Oficial)
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {COR_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setStatusCor(opt.value)}
                      className={`p-2 rounded-lg border text-left text-xs font-semibold cursor-pointer transition-colors ${
                        statusCor === opt.value
                          ? 'border-blue-600 ring-2 ring-blue-600/30 bg-blue-50/70 dark:bg-blue-950/60 text-blue-900 dark:text-white'
                          : 'border-blue-200 dark:border-blue-900 bg-white dark:bg-zinc-950 text-zinc-800 dark:text-zinc-200'
                      }`}
                    >
                      <span
                        className={`inline-block px-2 py-0.5 rounded border text-[11px] ${getStatusColorClass(
                          opt.value,
                        )}`}
                      >
                        {opt.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setStatusModalOpen(false)}
                  className="px-4 py-2.5 rounded-lg border border-blue-200 dark:border-blue-800 text-xs font-semibold text-zinc-800 dark:text-zinc-200 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingStatus}
                  className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                >
                  {savingStatus ? 'Salvando...' : editingStatus ? 'Atualizar Status' : 'Salvar Status'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal SQL Supabase */}
      {sqlModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-blue-600 bg-white dark:bg-zinc-950 p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-blue-100 dark:border-blue-900">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-blue-600" />
                <h3 className="text-base font-semibold text-zinc-950 dark:text-white">
                  Script SQL — Status de OS (Web & Android)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSqlModalOpen(false)}
                className="p-1.5 rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-blue-50 dark:hover:bg-blue-950/60 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-zinc-700 dark:text-zinc-300">
              Copie e execute este SQL no <strong>SQL Editor</strong> do Supabase para liberar os novos status padrão e personalizados nas versões Web e Android:
            </p>

            <pre className="max-h-72 overflow-auto rounded-xl bg-zinc-950 text-blue-100 p-4 text-[11px] font-mono border border-blue-800">
              {STATUS_OS_SQL_SCRIPT}
            </pre>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard?.writeText(STATUS_OS_SQL_SCRIPT);
                  setCopiedSql(true);
                  setTimeout(() => setCopiedSql(false), 2500);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copiedSql ? 'SQL Copiado!' : 'Copiar SQL Completo'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

