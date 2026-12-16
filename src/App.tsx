import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {Session} from '@supabase/supabase-js';
import {
  BellRing,
  BookOpen,
  Bot,
  Calculator,
  CalendarClock,
  ClipboardList,
  DollarSign,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Settings,
  ShoppingCart,
  Sun,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AppSection,
  AssinaturaSaas,
  Cliente,
  ConfigAgendamento,
  ConfigIaEmpresa,
  ConfiguracoesOficina,
  CotacaoPreco,
  Funcionario,
  MetasOficina,
  OrdemServico,
  OsPrefillDraft,
  PecaEstoque,
  PedidoCatalogo,
  PedidoPeca,
  ServicoCatalogo,
  StatusOsConfig,
  TransacaoFinanceira,
  Venda,
  VisitaTecnica,
} from './types/database';
import {isSupabaseConfigured, supabase} from './lib/supabase';
import {extractErrorMessage, formatDate, todayIsoDate} from './lib/formatters';
import {getFriendlySaasPlanName, normalizeConfigIaEmpresa} from './lib/saasPlans';
import {
  getSoundAlertEnabled,
  playAppointmentAlertSound,
  setSoundAlertEnabled,
  unlockAlertAudio,
} from './lib/soundAlerts';
import {
  hasLocalTermsAccepted,
  syncTermsAcceptanceToSupabase,
  TERMS_PENDING_SYNC_KEY,
  TERMS_VERSION,
} from './lib/termsOfUse';
import {AuthScreen} from './components/AuthScreen';
import {OfflineIndicator, PWAInstallButton} from './components/PWAControls';
import {SaaSBlockedBanner} from './components/SaaSBlockedBanner';
import {TermsAcceptanceModal} from './components/TermsAcceptanceModal';
import {PrintReceiptModal} from './components/PrintReceiptModal';
import type {OsDocumentKind} from './lib/pdfShare';
import {DashboardView} from './views/DashboardView';
import {ClientesView} from './views/ClientesView';
import {OrdensServicoView} from './views/OrdensServicoView';
import {PecasEstoqueView} from './views/PecasEstoqueView';
import {PdvVendasView} from './views/PdvVendasView';
import {CatalogoView} from './views/CatalogoView';
import {PublicCatalogoView} from './views/PublicCatalogoView';
import {FinanceiroView} from './views/FinanceiroView';
import {FuncionariosView} from './views/FuncionariosView';
import {ConfiguracoesView} from './views/ConfiguracoesView';
import {ServicosPrecificacaoView} from './views/ServicosPrecificacaoView';
import {AgendamentoVisitasView} from './views/AgendamentoVisitasView';
import {AtendimentoIAView} from './views/AtendimentoIAView';

interface NavItem {
  id: AppSection;
  label: string;
  icon: React.ComponentType<{className?: string}>;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  {id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard},
  {id: 'ordens', label: 'Ordens de Serviço', icon: ClipboardList},
  {id: 'agendamentos', label: 'Visitas Técnicas', icon: CalendarClock},
  {id: 'atendimento_ia', label: 'Atendente IA (WhatsApp)', icon: Bot, adminOnly: true},
  {id: 'clientes', label: 'Clientes', icon: Users},
  {id: 'estoque', label: 'Peças e Estoque', icon: Package},
  {id: 'pdv', label: 'PDV / Vendas', icon: ShoppingCart},
  {id: 'precificacao', label: 'Serviços e Precificação', icon: Calculator},
  {id: 'catalogo', label: 'Catálogo', icon: BookOpen},
  {id: 'financeiro', label: 'Financeiro', icon: DollarSign, adminOnly: true},
  {id: 'funcionarios', label: 'Funcionários', icon: Users, adminOnly: true},
  {id: 'configuracoes', label: 'Configurações', icon: Settings, adminOnly: true},
];

function getCatalogParamFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const searchParams = new URLSearchParams(window.location.search);
  const fromSearch = searchParams.get('catalogo')?.trim();
  if (fromSearch) return fromSearch;

  const hash = window.location.hash || '';
  const qIndex = hash.indexOf('?');
  if (qIndex !== -1) {
    const hashParams = new URLSearchParams(hash.slice(qIndex));
    const fromHash = hashParams.get('catalogo')?.trim();
    if (fromHash) return fromHash;
  }
  return null;
}

export default function App() {
  const [urlCatalogOwner, setUrlCatalogOwner] = useState<string | null>(() =>
    getCatalogParamFromUrl(),
  );
  const [previewCatalogOpen, setPreviewCatalogOpen] = useState(false);

  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('rterp_theme') === 'dark';
  });

  const [section, setSection] = useState<AppSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [ownerId, setOwnerId] = useState<string>('');
  const [isAdmin, setIsAdmin] = useState<boolean>(true);
  const [dataLoading, setDataLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [clientesLoadError, setClientesLoadError] = useState<string | null>(null);

  const [config, setConfig] = useState<ConfiguracoesOficina | null>(null);
  const [assinatura, setAssinatura] = useState<AssinaturaSaas | null>(null);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [pecas, setPecas] = useState<PecaEstoque[]>([]);
  const [ordens, setOrdens] = useState<OrdemServico[]>([]);
  const [transacoes, setTransacoes] = useState<TransacaoFinanceira[]>([]);
  const [metas, setMetas] = useState<MetasOficina | null>(null);
  const [cotacoes, setCotacoes] = useState<CotacaoPreco[]>([]);
  const [pedidosPecas, setPedidosPecas] = useState<PedidoPeca[]>([]);
  const [vendas, setVendas] = useState<Venda[]>([]);
  const [servicos, setServicos] = useState<ServicoCatalogo[]>([]);
  const [pedidosCatalogo, setPedidosCatalogo] = useState<PedidoCatalogo[]>([]);
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([]);
  const [configAgendamento, setConfigAgendamento] = useState<ConfigAgendamento | null>(null);
  const [visitas, setVisitas] = useState<VisitaTecnica[]>([]);
  const [visitasLoadError, setVisitasLoadError] = useState<string | null>(null);
  const [configIa, setConfigIa] = useState<ConfigIaEmpresa | null>(null);
  const [configIaLoadError, setConfigIaLoadError] = useState<string | null>(null);
  const [customStatuses, setCustomStatuses] = useState<StatusOsConfig[]>([]);
  const [statusLoadError, setStatusLoadError] = useState<string | null>(null);
  const [osPrefillDraft, setOsPrefillDraft] = useState<OsPrefillDraft | null>(null);

  const [printOs, setPrintOs] = useState<OrdemServico | null>(null);
  const [printOsKind, setPrintOsKind] = useState<OsDocumentKind>('os');
  const [printVenda, setPrintVenda] = useState<Venda | null>(null);
  const [printTransacao, setPrintTransacao] = useState<TransacaoFinanceira | null>(null);

  // Terms of Use v1.0 & Appointment Sound Alerts
  const [localTermsAccepted, setLocalTermsAccepted] = useState<boolean>(() => hasLocalTermsAccepted());
  const [termsSubmitting, setTermsSubmitting] = useState(false);
  const [termsError, setTermsError] = useState<string | null>(null);
  const [termsSessionOverride, setTermsSessionOverride] = useState(false);

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => getSoundAlertEnabled());
  const [visitAlertBanner, setVisitAlertBanner] = useState<{
    kind: 'novo' | 'proximo';
    visit: VisitaTecnica;
    subtitle: string;
  } | null>(null);
  const alertedVisitKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('rterp_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('rterp_theme', 'light');
    }
  }, [darkMode]);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthLoading(false);
      return;
    }

    supabase.auth.getSession().then(({data}) => {
      setSession(data.session);
      setAuthLoading(false);
    });

    const {data: sub} = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthLoading(false);
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const syncCatalogUrl = () => setUrlCatalogOwner(getCatalogParamFromUrl());
    window.addEventListener('popstate', syncCatalogUrl);
    window.addEventListener('hashchange', syncCatalogUrl);
    return () => {
      window.removeEventListener('popstate', syncCatalogUrl);
      window.removeEventListener('hashchange', syncCatalogUrl);
    };
  }, []);

  const loadWorkshopData = useCallback(
    async (silent = false) => {
      if (!session?.user || !isSupabaseConfigured) return;

      if (!silent) {
        setDataLoading(true);
        setLoadError(null);
      }
      try {
        const user = session.user;
        const metaRole = String(user.user_metadata?.role || 'ADMIN').toUpperCase();
        const metaOwnerId = String(user.user_metadata?.owner_id || '').trim();
        const userEmail = (user.email || '').toLowerCase();

        if (!silent && (metaRole === 'FUNCIONARIO' || userEmail)) {
          const {data: pendingFunc} = await supabase
            .from('funcionarios')
            .select('*')
            .ilike('email', userEmail)
            .maybeSingle();

          if (pendingFunc && !pendingFunc.funcionario_user_id) {
            await supabase
              .from('funcionarios')
              .update({funcionario_user_id: user.id})
              .eq('id', pendingFunc.id);
          } else if (!pendingFunc && metaRole === 'FUNCIONARIO' && metaOwnerId) {
            await supabase.from('funcionarios').insert({
              owner_id: metaOwnerId,
              funcionario_user_id: user.id,
              nome: String(user.user_metadata?.nome || user.user_metadata?.full_name || userEmail),
              email: userEmail,
              cargo: 'Técnico Operacional',
              comissao_percentual: 50,
              ativo: true,
            });
          }
        }

        const [{data: resolvedOwner}, {data: resolvedAdmin}] = await Promise.all([
          supabase.rpc('get_workshop_owner_id'),
          supabase.rpc('is_workshop_admin'),
        ]);

        const effectiveOwner = (resolvedOwner as string) || user.id;
        const effectiveAdmin =
          typeof resolvedAdmin === 'boolean' ? resolvedAdmin : metaRole !== 'FUNCIONARIO';

        setOwnerId(effectiveOwner);
        setIsAdmin(effectiveAdmin);

        const [
          cfgRes,
          subRes,
          cliRes,
          pecasRes,
          osRes,
          cotRes,
          pedPecasRes,
          vendasRes,
          servRes,
          pedCatRes,
          funcRes,
          cfgAgRes,
          visitasRes,
          statusOsRes,
          cfgIaRes,
        ] = await Promise.all([
          supabase.from('configuracoes_oficina').select('*').eq('user_id', effectiveOwner).maybeSingle(),
          supabase.from('assinaturas_saas').select('*').eq('owner_user_id', effectiveOwner).maybeSingle(),
          supabase
            .from('clientes')
            .select('*')
            .eq('user_id', effectiveOwner)
            .order('nome', {ascending: true}),
          supabase
            .from('pecas_estoque')
            .select('*')
            .eq('user_id', effectiveOwner)
            .order('nome', {ascending: true}),
          supabase
            .from('ordens_servico')
            .select('*')
            .eq('user_id', effectiveOwner)
            .order('numero_os', {ascending: false}),
          supabase
            .from('cotacoes_precos')
            .select('*')
            .eq('user_id', effectiveOwner)
            .order('created_at', {ascending: false}),
          supabase
            .from('pedidos_pecas')
            .select('*')
            .eq('user_id', effectiveOwner)
            .order('created_at', {ascending: false}),
          supabase
            .from('vendas')
            .select('*')
            .eq('user_id', effectiveOwner)
            .order('data_venda', {ascending: false}),
          supabase
            .from('servicos_catalogo')
            .select('*')
            .eq('user_id', effectiveOwner)
            .order('nome', {ascending: true}),
          supabase
            .from('pedidos_catalogo')
            .select('*')
            .eq('user_id', effectiveOwner)
            .order('created_at', {ascending: false}),
          supabase
            .from('funcionarios')
            .select('*')
            .eq('owner_id', effectiveOwner)
            .order('nome', {ascending: true}),
          supabase
            .from('config_agendamento')
            .select('*')
            .eq('user_id', effectiveOwner)
            .limit(1)
            .maybeSingle(),
          supabase
            .from('visitas_tecnicas')
            .select('*')
            .eq('user_id', effectiveOwner)
            .order('data_visita', {ascending: true})
            .order('created_at', {ascending: false}),
          supabase
            .from('status_os_config')
            .select('*')
            .eq('user_id', effectiveOwner)
            .order('ordem', {ascending: true}),
          supabase
            .from('config_ia_empresas')
            .select('*')
            .eq('owner_id', effectiveOwner)
            .limit(1)
            .maybeSingle(),
        ]);

        let finalSub = (subRes.data as AssinaturaSaas) || null;
        if (!finalSub) {
          const {data: fallbackSub} = await supabase
            .from('assinaturas_saas')
            .select('*')
            .eq('user_id', effectiveOwner)
            .maybeSingle();
          finalSub = (fallbackSub as AssinaturaSaas) || null;
        }

        // If user just signed up and confirmed email on first login, finish syncing pending Terms v1.0 acceptance
        if (
          finalSub &&
          finalSub.termos_aceitos !== true &&
          hasLocalTermsAccepted() &&
          window.localStorage.getItem(TERMS_PENDING_SYNC_KEY)
        ) {
          const pendingTs = window.localStorage.getItem(TERMS_PENDING_SYNC_KEY) || undefined;
          const syncRes = await syncTermsAcceptanceToSupabase(effectiveOwner, finalSub, pendingTs);
          if (syncRes.synced) {
            finalSub = {
              ...finalSub,
              termos_aceitos: true,
              termos_aceitos_em: syncRes.acceptedAt,
              termos_versao: TERMS_VERSION,
            };
          }
        }

        let finalCliData = (cliRes.data as Cliente[]) || [];
        if (cliRes.error) {
          const retryCli = await supabase
            .from('clientes')
            .select('*')
            .eq('user_id', effectiveOwner);
          if (retryCli.error) {
            setClientesLoadError(extractErrorMessage(retryCli.error));
          } else {
            setClientesLoadError(null);
            finalCliData = (retryCli.data as Cliente[]) || [];
          }
        } else {
          setClientesLoadError(null);
        }

        setConfig((cfgRes.data as ConfiguracoesOficina) || null);
        setAssinatura(finalSub);
        setClientes(finalCliData);
        setPecas((pecasRes.data as PecaEstoque[]) || []);
        setOrdens((osRes.data as OrdemServico[]) || []);
        setCotacoes((cotRes.data as CotacaoPreco[]) || []);
        setPedidosPecas((pedPecasRes.data as PedidoPeca[]) || []);
        setVendas((vendasRes.data as Venda[]) || []);
        setServicos((servRes.data as ServicoCatalogo[]) || []);
        setPedidosCatalogo((pedCatRes.data as PedidoCatalogo[]) || []);
        setFuncionarios((funcRes.data as Funcionario[]) || []);

        if (visitasRes.error || cfgAgRes.error) {
          setVisitasLoadError(
            extractErrorMessage(visitasRes.error || cfgAgRes.error),
          );
          setConfigAgendamento((cfgAgRes.data as ConfigAgendamento) || null);
          setVisitas((visitasRes.data as VisitaTecnica[]) || []);
        } else {
          setVisitasLoadError(null);
          setConfigAgendamento((cfgAgRes.data as ConfigAgendamento) || null);
          setVisitas((visitasRes.data as VisitaTecnica[]) || []);
        }

        if (statusOsRes.error) {
          setStatusLoadError(extractErrorMessage(statusOsRes.error));
          setCustomStatuses([]);
        } else {
          setStatusLoadError(null);
          let statusList = (statusOsRes.data as StatusOsConfig[]) || [];
          if (statusList.length === 0 && !silent) {
            const {error: seedErr} = await supabase.rpc('seed_default_os_statuses', {
              p_owner_id: effectiveOwner,
            });
            if (!seedErr) {
              const {data: seededData} = await supabase
                .from('status_os_config')
                .select('*')
                .eq('user_id', effectiveOwner)
                .order('ordem', {ascending: true});
              statusList = (seededData as StatusOsConfig[]) || [];
            }
          }
          setCustomStatuses(statusList);
        }

        if (cfgIaRes.error) {
          setConfigIaLoadError(extractErrorMessage(cfgIaRes.error));
          setConfigIa(null);
        } else {
          setConfigIaLoadError(null);
          setConfigIa(normalizeConfigIaEmpresa((cfgIaRes.data as ConfigIaEmpresa) || null));
        }

        if (effectiveAdmin) {
          const [finRes, metasRes] = await Promise.all([
            supabase
              .from('transacoes_financeiras')
              .select('*')
              .eq('user_id', effectiveOwner)
              .order('data_vencimento', {ascending: false}),
            supabase.from('metas_oficina').select('*').eq('user_id', effectiveOwner).maybeSingle(),
          ]);
          setTransacoes((finRes.data as TransacaoFinanceira[]) || []);
          setMetas((metasRes.data as MetasOficina) || null);
        } else {
          setTransacoes([]);
          setMetas(null);
        }
      } catch (err) {
        if (!silent) {
          setLoadError(extractErrorMessage(err));
        }
      } finally {
        if (!silent) {
          setDataLoading(false);
        }
      }
    },
    [session],
  );

  useEffect(() => {
    if (session?.user) {
      loadWorkshopData(false);
    }
  }, [session, loadWorkshopData]);

  // Unlock Web Audio API on first user gesture so background Realtime alerts work smoothly
  useEffect(() => {
    const unlock = () => {
      void unlockAlertAudio();
    };
    window.addEventListener('pointerdown', unlock, {once: true, passive: true});
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  const handleToggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      setSoundAlertEnabled(next);
      if (next) {
        void unlockAlertAudio().then(() => playAppointmentAlertSound());
      }
      return next;
    });
  }, []);

  // Multi-tenant Realtime sync + instant Web Audio chime on new visitas_tecnicas
  useEffect(() => {
    if (!session?.user || !isSupabaseConfigured) return;
    const tenantId = ownerId || session.user.id;
    if (!tenantId) return;

    let refreshTimer: number | null = null;
    const scheduleSilentRefresh = () => {
      if (refreshTimer !== null) {
        window.clearTimeout(refreshTimer);
      }
      refreshTimer = window.setTimeout(() => {
        loadWorkshopData(true);
      }, 250);
    };

    const userIdTables = [
      'clientes',
      'ordens_servico',
      'pecas_estoque',
      'pedidos_pecas',
      'cotacoes_precos',
      'vendas',
      'servicos_catalogo',
      'pedidos_catalogo',
      'transacoes_financeiras',
      'configuracoes_oficina',
      'metas_oficina',
      'config_agendamento',
      'status_os_config',
    ];

    let channel = supabase.channel(`rterp-sync-${session.user.id}-${tenantId}`);
    for (const table of userIdTables) {
      channel = channel.on(
        'postgres_changes',
        {event: '*', schema: 'public', table, filter: `user_id=eq.${tenantId}`},
        scheduleSilentRefresh,
      );
    }

    channel = channel
      .on(
        'postgres_changes',
        {event: '*', schema: 'public', table: 'funcionarios', filter: `owner_id=eq.${tenantId}`},
        scheduleSilentRefresh,
      )
      .on(
        'postgres_changes',
        {event: '*', schema: 'public', table: 'config_ia_empresas', filter: `owner_id=eq.${tenantId}`},
        scheduleSilentRefresh,
      )
      .on(
        'postgres_changes',
        {event: '*', schema: 'public', table: 'assinaturas_saas', filter: `owner_user_id=eq.${tenantId}`},
        scheduleSilentRefresh,
      )
      .on(
        'postgres_changes',
        {event: 'INSERT', schema: 'public', table: 'visitas_tecnicas', filter: `user_id=eq.${tenantId}`},
        (payload) => {
          const novo = payload.new as VisitaTecnica | undefined;
          if (novo && novo.id && novo.user_id === tenantId) {
            const key = `novo:${novo.id}`;
            if (!alertedVisitKeysRef.current.has(key)) {
              alertedVisitKeysRef.current.add(key);
              void playAppointmentAlertSound();
              setVisitAlertBanner({
                kind: 'novo',
                visit: novo,
                subtitle: `Nova visita (${novo.origem}) · ${formatDate(novo.data_visita)} às ${novo.turno_horario}`,
              });
            }
          }
          scheduleSilentRefresh();
        },
      )
      .on(
        'postgres_changes',
        {event: 'UPDATE', schema: 'public', table: 'visitas_tecnicas', filter: `user_id=eq.${tenantId}`},
        scheduleSilentRefresh,
      )
      .on(
        'postgres_changes',
        {event: 'DELETE', schema: 'public', table: 'visitas_tecnicas', filter: `user_id=eq.${tenantId}`},
        scheduleSilentRefresh,
      );

    channel.subscribe();

    return () => {
      if (refreshTimer !== null) {
        window.clearTimeout(refreshTimer);
      }
      supabase.removeChannel(channel);
    };
  }, [session, ownerId, loadWorkshopData]);

  // Monitor approaching appointments (within 30 min of scheduled time today) and chime once
  useEffect(() => {
    if (!session?.user || visitas.length === 0) return;

    const checkApproachingVisits = () => {
      const todayStr = todayIsoDate();
      const now = new Date();
      const nowMinutes = now.getHours() * 60 + now.getMinutes();

      for (const v of visitas) {
        if (v.data_visita !== todayStr) continue;
        if (v.status === 'Concluída' || v.status === 'Cancelada') continue;
        const match = (v.turno_horario || '').match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
        if (!match) continue;
        const visitMinutes = Number(match[1]) * 60 + Number(match[2]);
        const diff = visitMinutes - nowMinutes;

        if (diff >= -5 && diff <= 30) {
          const key = `proximo:${v.id}:${v.data_visita}:${v.turno_horario}`;
          if (!alertedVisitKeysRef.current.has(key)) {
            alertedVisitKeysRef.current.add(key);
            void playAppointmentAlertSound();
            setVisitAlertBanner({
              kind: 'proximo',
              visit: v,
              subtitle:
                diff <= 0
                  ? `Horário da visita técnica agora (${v.turno_horario})`
                  : `Visita técnica em ${diff} min (${v.turno_horario})`,
            });
            break;
          }
        }
      }
    };

    checkApproachingVisits();
    const intervalId = window.setInterval(checkApproachingVisits, 60000);
    return () => window.clearInterval(intervalId);
  }, [session, visitas]);

  // Strict SaaS Subscription validation directly from Supabase assinaturas_saas
  const {isBlocked, daysRemaining} = useMemo(() => {
    if (!assinatura) return {isBlocked: false, daysRemaining: null};
    const todayStr = todayIsoDate();
    const normalizedStatus = (assinatura.status || '').trim().toUpperCase();
    const expired = Boolean(assinatura.data_vencimento && assinatura.data_vencimento < todayStr);
    const blocked = normalizedStatus !== 'ATIVO' || expired;
    const msDiff =
      new Date(`${assinatura.data_vencimento}T12:00:00`).getTime() -
      new Date(`${todayStr}T12:00:00`).getTime();
    const days = Math.ceil(msDiff / (1000 * 60 * 60 * 24));
    return {isBlocked: blocked, daysRemaining: days};
  }, [assinatura]);

  const requiresTermsAcceptance = useMemo(() => {
    if (!session?.user || dataLoading || termsSessionOverride) return false;
    if (!localTermsAccepted) return true;
    if (assinatura && assinatura.termos_aceitos !== true) return true;
    return false;
  }, [session, dataLoading, termsSessionOverride, localTermsAccepted, assinatura]);

  const handleAcceptTermsInSession = async () => {
    if (!session?.user) return;
    setTermsSubmitting(true);
    setTermsError(null);
    try {
      const targetOwner = ownerId || session.user.id;
      const result = await syncTermsAcceptanceToSupabase(targetOwner, assinatura);
      setLocalTermsAccepted(true);
      setTermsSessionOverride(true);
      if (assinatura && result.synced) {
        setAssinatura({
          ...assinatura,
          termos_aceitos: true,
          termos_aceitos_em: result.acceptedAt,
          termos_versao: TERMS_VERSION,
        });
      }
    } catch (err) {
      setTermsError(extractErrorMessage(err));
    } finally {
      setTermsSubmitting(false);
    }
  };

  // Direct Public Catalog Route (?catalogo=<owner_id>) — loads immediately without login/admin UI
  if (urlCatalogOwner) {
    return (
      <>
        <PublicCatalogoView ownerId={urlCatalogOwner} />
        <OfflineIndicator />
      </>
    );
  }

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#EEF4FF] dark:bg-[#050914] text-sm font-medium text-blue-800 dark:text-blue-300">
        Carregando RTerp...
      </div>
    );
  }

  if (!session) {
    return (
      <>
        <AuthScreen
          onSuccess={() => {
            setLocalTermsAccepted(hasLocalTermsAccepted());
          }}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (requiresTermsAcceptance) {
    return (
      <>
        <TermsAcceptanceModal
          userEmail={session.user.email}
          submitting={termsSubmitting}
          errorMessage={termsError}
          actionLabel="Acessar Sistema"
          onAccept={handleAcceptTermsInSession}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (previewCatalogOpen && ownerId) {
    return (
      <>
        <PublicCatalogoView
          ownerId={ownerId}
          onExitPublic={() => setPreviewCatalogOpen(false)}
        />
        <OfflineIndicator />
      </>
    );
  }

  const visibleNav = NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin);
  const currentUserName =
    (session.user.user_metadata?.nome as string) ||
    (session.user.user_metadata?.full_name as string) ||
    session.user.email ||
    'Usuário';

  const currentTitle = NAV_ITEMS.find((n) => n.id === section)?.label || 'Dashboard';

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setSession(null);
  };

  return (
    <div className="min-h-screen bg-[#EEF4FF] dark:bg-[#050914] text-zinc-950 dark:text-white flex">
      {/* Desktop Blue Sidebar with White Typography */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 border-r border-blue-800 bg-gradient-to-b from-blue-700 via-blue-700 to-blue-800 dark:from-blue-900 dark:to-zinc-950 text-white shadow-sm">
        <div className="px-4 py-4 flex items-center gap-3.5 border-b border-blue-600/70 dark:border-blue-800/80">
          {config?.logo_url ? (
            <img
              src={config.logo_url}
              alt="Logo"
              referrerPolicy="no-referrer"
              className="w-14 h-14 rounded-xl object-contain border border-white/25 bg-white p-1 shadow-sm shrink-0"
            />
          ) : (
            <div className="w-14 h-14 rounded-xl bg-zinc-950 text-white border border-blue-400/40 shadow-sm flex items-center justify-center font-display font-extrabold text-lg shrink-0">
              RT
            </div>
          )}
          <div className="min-w-0">
            <p className="font-display font-extrabold text-lg leading-tight tracking-tight text-white line-clamp-2">
              {config?.nome_loja || 'RTerp'}
            </p>
            <p className="text-xs text-blue-100/90 mt-0.5 truncate">
              {isAdmin ? 'Administrador' : 'Técnico / Operacional'}
            </p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1.5 overflow-y-auto">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`group relative overflow-hidden w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 active:scale-[0.985] before:pointer-events-none before:absolute before:inset-0 before:-translate-x-full before:bg-gradient-to-r before:from-transparent before:via-white/12 before:to-transparent before:transition-transform before:duration-500 hover:before:translate-x-full ${
                  active
                    ? 'bg-gradient-to-r from-zinc-950 via-zinc-900 to-zinc-950 text-white font-semibold shadow-[0_8px_20px_-6px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.16)] ring-1 ring-white/25'
                    : 'text-white/90 font-medium hover:text-white hover:bg-white/12 hover:ring-1 hover:ring-white/20 hover:translate-x-0.5'
                }`}
              >
                <span
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                    active
                      ? 'bg-blue-600 text-white shadow-[0_2px_10px_rgba(37,99,235,0.45)] ring-1 ring-blue-400/50'
                      : 'bg-white/12 text-white ring-1 ring-white/15 group-hover:bg-white/20'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </span>
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-blue-600/70 dark:border-blue-800/80 space-y-2">
          <div className="px-3 py-2.5 rounded-xl bg-blue-900/50 dark:bg-blue-950/70 ring-1 ring-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]">
            <p className="text-xs font-semibold text-white truncate">{currentUserName}</p>
            <p className="text-[11px] text-blue-100 truncate">{session.user.email}</p>
            <p className="text-[11px] text-blue-200/90 truncate mt-0.5">
              {getFriendlySaasPlanName(assinatura, configIa)}
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-white/95 hover:text-white hover:bg-white/12 hover:ring-1 hover:ring-white/20 active:scale-[0.985] transition-all duration-200 cursor-pointer"
          >
            <span className="w-7 h-7 rounded-lg bg-white/12 ring-1 ring-white/15 flex items-center justify-center shrink-0">
              <LogOut className="w-3.5 h-3.5 text-white" />
            </span>
            <span>Sair do Sistema</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer Navigation (Blue with White Text) */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-gradient-to-b from-blue-700 to-blue-800 dark:from-blue-900 dark:to-zinc-950 text-white h-full flex flex-col border-r border-blue-800 z-10">
            <div className="px-4 py-3.5 flex items-center justify-between gap-3 border-b border-blue-600/70">
              <div className="flex items-center gap-3 min-w-0">
                {config?.logo_url ? (
                  <img
                    src={config.logo_url}
                    alt="Logo"
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 rounded-xl object-contain border border-white/25 bg-white p-1 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-xl bg-zinc-950 text-white border border-blue-400/40 flex items-center justify-center font-display font-extrabold text-base shrink-0">
                    RT
                  </div>
                )}
                <span className="font-display font-extrabold text-lg leading-tight text-white truncate">
                  {config?.nome_loja || 'RTerp'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg text-white hover:bg-blue-600/80 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1.5 overflow-y-auto">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`group relative overflow-hidden w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] cursor-pointer active:scale-[0.985] ${
                      active
                        ? 'bg-gradient-to-r from-zinc-950 via-zinc-900 to-zinc-950 text-white font-semibold shadow-[0_8px_20px_-6px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.16)] ring-1 ring-white/25'
                        : 'text-white/95 font-medium hover:bg-white/12 hover:ring-1 hover:ring-white/20'
                    }`}
                  >
                    <span
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                        active
                          ? 'bg-blue-600 text-white shadow-[0_2px_10px_rgba(37,99,235,0.45)] ring-1 ring-blue-400/50'
                          : 'bg-white/12 text-white ring-1 ring-white/15'
                      }`}
                    >
                      <Icon className="w-4 h-4 text-white" />
                    </span>
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-blue-600/70">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-white hover:bg-white/12 hover:ring-1 hover:ring-white/20 active:scale-[0.985] transition-all duration-200 cursor-pointer"
              >
                <span className="w-8 h-8 rounded-lg bg-white/12 ring-1 ring-white/15 flex items-center justify-center shrink-0">
                  <LogOut className="w-4 h-4 text-white" />
                </span>
                <span>Sair</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0 pb-20 lg:pb-8">
        {/* Top White Header with Blue Accents */}
        <header className="no-print sticky top-0 z-30 h-14 sm:h-16 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md border-b border-blue-200/80 dark:border-blue-900/60 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 cursor-pointer"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden sm:block w-1 h-5 rounded-full bg-blue-600 shrink-0" />
            <h1 className="text-base sm:text-lg font-display font-bold text-zinc-950 dark:text-white truncate">
              {currentTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={handleToggleSound}
              aria-pressed={soundEnabled}
              title={
                soundEnabled
                  ? 'Som de alertas de agendamento ativo (clique para silenciar)'
                  : 'Som de alertas de agendamento silenciado (clique para ativar)'
              }
              aria-label={soundEnabled ? 'Silenciar alertas sonoros' : 'Ativar alertas sonoros'}
              className={`p-2 rounded-xl border transition-all duration-200 shadow-xs cursor-pointer ${
                soundEnabled
                  ? 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
                  : 'border-blue-200 dark:border-blue-900/70 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-200 hover:bg-blue-50 dark:hover:bg-zinc-800'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setSection('configuracoes')}
                className={`p-2 rounded-xl border transition-all duration-200 shadow-xs cursor-pointer ${
                  section === 'configuracoes'
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'border-blue-200 dark:border-blue-900/70 bg-blue-50/70 dark:bg-zinc-900 text-blue-700 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-zinc-800'
                }`}
                title="Configurações e Status de OS"
                aria-label="Configurações"
              >
                <Settings className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              className="p-2 rounded-xl border border-blue-200 dark:border-blue-900/70 bg-blue-50/70 dark:bg-zinc-900 text-blue-700 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-zinc-800 hover:-translate-y-0.5 active:scale-95 transition-all duration-200 shadow-xs cursor-pointer"
              title={darkMode ? 'Tema Claro' : 'Tema Escuro'}
              aria-label="Alternar tema"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Workspace Container */}
        <main className="no-print flex-1 max-w-[1440px] w-full mx-auto p-4 sm:p-6">
          <SaaSBlockedBanner
            assinatura={assinatura}
            configIa={configIa}
            config={config}
            ownerId={ownerId || session.user.id}
            isBlocked={isBlocked}
            daysRemaining={daysRemaining}
            onRefresh={() => loadWorkshopData(false)}
          />

          {loadError && (
            <div className="mb-4 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-3 text-xs text-red-700 dark:text-red-300">
              {loadError}
            </div>
          )}

          {dataLoading && !config && ordens.length === 0 ? (
            <div className="py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Sincronizando dados da oficina...
            </div>
          ) : (
            <>
              {section === 'dashboard' && (
                <DashboardView
                  isAdmin={isAdmin}
                  ownerId={ownerId}
                  isBlocked={isBlocked}
                  ordens={ordens}
                  pecas={pecas}
                  transacoes={transacoes}
                  vendas={vendas}
                  metas={metas}
                  visitas={visitas}
                  configAgendamento={configAgendamento}
                  customStatuses={customStatuses}
                  onNavigate={setSection}
                  onRefresh={loadWorkshopData}
                />
              )}

              {section === 'clientes' && (
                <ClientesView
                  ownerId={ownerId}
                  isBlocked={isBlocked}
                  clientesLoadError={clientesLoadError}
                  config={config}
                  clientes={clientes}
                  ordens={ordens}
                  vendas={vendas}
                  pecas={pecas}
                  onPrintOs={(os, kind = 'os') => {
                    setPrintOsKind(kind);
                    setPrintOs(os);
                  }}
                  onPrintVenda={(v) => setPrintVenda(v)}
                  onRefresh={loadWorkshopData}
                />
              )}

              {section === 'ordens' && (
                <OrdensServicoView
                  ownerId={ownerId}
                  isAdmin={isAdmin}
                  isBlocked={isBlocked}
                  currentUserName={currentUserName}
                  config={config}
                  ordens={ordens}
                  clientes={clientes}
                  funcionarios={funcionarios}
                  servicos={servicos}
                  pecas={pecas}
                  transacoes={transacoes}
                  customStatuses={customStatuses}
                  prefillDraft={osPrefillDraft}
                  onConsumePrefill={() => setOsPrefillDraft(null)}
                  onPrintOs={(os, kind = 'os') => {
                    setPrintOsKind(kind);
                    setPrintOs(os);
                  }}
                  onRefresh={loadWorkshopData}
                />
              )}

              {section === 'agendamentos' && (
                <AgendamentoVisitasView
                  ownerId={ownerId || session.user.id}
                  isBlocked={isBlocked}
                  soundEnabled={soundEnabled}
                  onToggleSound={handleToggleSound}
                  clientes={clientes}
                  configAgendamento={configAgendamento}
                  visitas={visitas}
                  visitasLoadError={visitasLoadError}
                  onGenerateOs={(visita) => {
                    setOsPrefillDraft({
                      nonce: Date.now(),
                      cliente_id: visita.cliente_id,
                      cliente_nome: visita.cliente_nome,
                      cliente_telefone: visita.cliente_telefone,
                      endereco: visita.endereco,
                      equipamento: visita.tipo_servico,
                      defeito_relatado: [
                        `Visita Técnica (${visita.origem})`,
                        visita.recado_cliente ? `Recado: ${visita.recado_cliente}` : '',
                        visita.ponto_referencia ? `Ref: ${visita.ponto_referencia}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · '),
                      pecas_utilizadas: visita.checklist_materiais || '',
                      prioridade: visita.prioridade === 'Urgente' ? 'URGENTE' : 'NORMAL',
                    });
                    setSection('ordens');
                  }}
                  onRefresh={loadWorkshopData}
                />
              )}

              {section === 'atendimento_ia' && isAdmin && (
                <AtendimentoIAView
                  userId={session.user.id}
                  ownerId={ownerId}
                  isBlocked={isBlocked}
                  config={config}
                  assinatura={assinatura}
                  configIa={configIa}
                  configIaLoadError={configIaLoadError}
                  onRefresh={loadWorkshopData}
                />
              )}

              {section === 'estoque' && (
                <PecasEstoqueView
                  ownerId={ownerId}
                  isBlocked={isBlocked}
                  currentUserName={currentUserName}
                  pecas={pecas}
                  pedidosPecas={pedidosPecas}
                  cotacoes={cotacoes}
                  ordens={ordens}
                  onRefresh={loadWorkshopData}
                />
              )}

              {section === 'pdv' && (
                <PdvVendasView
                  isBlocked={isBlocked}
                  currentUserName={currentUserName}
                  config={config}
                  pecas={pecas}
                  clientes={clientes}
                  funcionarios={funcionarios}
                  vendas={vendas}
                  onPrintVenda={(v) => setPrintVenda(v)}
                  onRefresh={loadWorkshopData}
                />
              )}

              {section === 'precificacao' && (
                <ServicosPrecificacaoView
                  ownerId={ownerId}
                  isBlocked={isBlocked}
                  config={config}
                  servicos={servicos}
                  onRefresh={loadWorkshopData}
                />
              )}

              {section === 'catalogo' && (
                <CatalogoView
                  ownerId={ownerId}
                  isBlocked={isBlocked}
                  config={config}
                  servicos={servicos}
                  pedidosCatalogo={pedidosCatalogo}
                  onRefresh={loadWorkshopData}
                  onOpenPublicPreview={() => setPreviewCatalogOpen(true)}
                />
              )}

              {section === 'financeiro' && isAdmin && (
                <FinanceiroView
                  ownerId={ownerId}
                  isBlocked={isBlocked}
                  config={config}
                  transacoes={transacoes}
                  ordens={ordens}
                  pecas={pecas}
                  customStatuses={customStatuses}
                  onPrintTransacao={(t) => setPrintTransacao(t)}
                  onPrintOs={(os, kind = 'os') => {
                    setPrintOsKind(kind);
                    setPrintOs(os);
                  }}
                  onRefresh={loadWorkshopData}
                />
              )}

              {section === 'funcionarios' && isAdmin && (
                <FuncionariosView
                  ownerId={ownerId}
                  isBlocked={isBlocked}
                  funcionarios={funcionarios}
                  ordens={ordens}
                  onRefresh={loadWorkshopData}
                />
              )}

              {section === 'configuracoes' && isAdmin && (
                <ConfiguracoesView
                  ownerId={ownerId}
                  isAdmin={isAdmin}
                  config={config}
                  assinatura={assinatura}
                  configIa={configIa}
                  customStatuses={customStatuses}
                  statusLoadError={statusLoadError}
                  onRefresh={loadWorkshopData}
                />
              )}
            </>
          )}
        </main>

        <footer className="no-print max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-2 pb-4 text-center text-xs text-zinc-600 dark:text-zinc-400">
          Desenvolvido por{' '}
          <span className="font-semibold text-blue-700 dark:text-blue-400">Realtech Soluções</span>
        </footer>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar (Blue with White Text) */}
      <nav className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-gradient-to-t from-blue-800 to-blue-700 dark:from-zinc-950 dark:to-blue-950 text-white border-t border-blue-600/60 shadow-[0_-6px_24px_rgba(15,23,42,0.2)] grid grid-cols-5 h-16 pb-safe px-1.5 py-1.5 gap-1">
        {[
          {id: 'dashboard' as AppSection, label: 'Início', icon: LayoutDashboard},
          {id: 'ordens' as AppSection, label: 'Ordens', icon: ClipboardList},
          {id: 'agendamentos' as AppSection, label: 'Visitas', icon: CalendarClock},
          {id: 'pdv' as AppSection, label: 'PDV', icon: ShoppingCart},
          {id: 'estoque' as AppSection, label: 'Estoque', icon: Package},
        ].map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium cursor-pointer transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-95 ${
                active
                  ? 'bg-gradient-to-b from-zinc-900 to-zinc-950 text-white font-semibold shadow-[0_4px_14px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.16)] ring-1 ring-white/25 -translate-y-0.5'
                  : 'text-white/85 hover:bg-white/12 hover:text-white'
              }`}
            >
              <span
                className={`px-2 py-0.5 rounded-lg transition-colors ${
                  active ? 'bg-blue-600/90 text-white' : ''
                }`}
              >
                <Icon className="w-4 h-4 text-white" />
              </span>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {(printOs || printVenda || printTransacao) && (
        <PrintReceiptModal
          config={config}
          os={printOs}
          venda={printVenda}
          transacao={printTransacao}
          transacoes={transacoes}
          pecas={pecas}
          clientes={clientes}
          linkedOs={
            printTransacao?.os_id
              ? ordens.find((o) => o.id === printTransacao.os_id) || null
              : null
          }
          initialOsKind={printOsKind}
          onClose={() => {
            setPrintOs(null);
            setPrintVenda(null);
            setPrintTransacao(null);
            setPrintOsKind('os');
          }}
        />
      )}

      {/* Global Floating Alert Toast for New or Upcoming Appointments */}
      {visitAlertBanner && (
        <div className="no-print fixed bottom-20 lg:bottom-6 right-4 z-50 max-w-sm rounded-2xl border-2 border-blue-600 bg-white dark:bg-zinc-950 p-4 shadow-xl space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-blue-700 dark:text-blue-400 font-semibold text-xs">
              <BellRing className="w-4 h-4 shrink-0" />
              <span>
                {visitAlertBanner.kind === 'novo'
                  ? 'Novo Agendamento Recebido'
                  : 'Lembrete de Visita Próxima'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setVisitAlertBanner(null)}
              className="p-1 rounded-md text-[#0F172A] dark:text-white hover:bg-blue-50 dark:hover:bg-zinc-800 cursor-pointer"
              aria-label="Fechar notificação"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
            {visitAlertBanner.visit.cliente_nome}
          </p>
          <p className="text-xs text-zinc-700 dark:text-zinc-300">
            {visitAlertBanner.visit.tipo_servico} · {visitAlertBanner.subtitle}
          </p>
          <button
            type="button"
            onClick={() => {
              setSection('agendamentos');
              setVisitAlertBanner(null);
            }}
            className="w-full min-h-[40px] rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer"
          >
            Abrir Agenda de Visitas
          </button>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
