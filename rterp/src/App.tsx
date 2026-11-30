import React, {useCallback, useEffect, useMemo, useState} from 'react';
import type {Session} from '@supabase/supabase-js';
import {
  BookOpen,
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
  X,
} from 'lucide-react';
import type {
  AppSection,
  AssinaturaSaas,
  Cliente,
  ConfiguracoesOficina,
  CotacaoPreco,
  Funcionario,
  MetasOficina,
  OrdemServico,
  PecaEstoque,
  PedidoCatalogo,
  PedidoPeca,
  ServicoCatalogo,
  TransacaoFinanceira,
  Venda,
} from './types/database';
import {isSupabaseConfigured, supabase} from './lib/supabase';
import {extractErrorMessage, todayIsoDate} from './lib/formatters';
import {AuthScreen} from './components/AuthScreen';
import {OfflineIndicator, PWAInstallButton} from './components/PWAControls';
import {SaaSBlockedBanner} from './components/SaaSBlockedBanner';
import {PrintReceiptModal} from './components/PrintReceiptModal';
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

interface NavItem {
  id: AppSection;
  label: string;
  icon: React.ComponentType<{className?: string}>;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  {id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard},
  {id: 'ordens', label: 'Ordens de Serviço', icon: ClipboardList},
  {id: 'clientes', label: 'Clientes', icon: Users},
  {id: 'estoque', label: 'Peças e Estoque', icon: Package},
  {id: 'pdv', label: 'PDV / Vendas', icon: ShoppingCart},
  {id: 'catalogo', label: 'Catálogo', icon: BookOpen},
  {id: 'financeiro', label: 'Financeiro', icon: DollarSign, adminOnly: true},
  {id: 'funcionarios', label: 'Funcionários', icon: Users, adminOnly: true},
  {id: 'configuracoes', label: 'Configurações', icon: Settings, adminOnly: true},
];

export default function App() {
  const [publicCatalogOwner, setPublicCatalogOwner] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('catalogo');
  });

  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('rterp_theme') === 'dark';
  });

  const [section, setSection] = useState<AppSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Workshop Context & Data
  const [ownerId, setOwnerId] = useState<string>('');
  const [isAdmin, setIsAdmin] = useState<boolean>(true);
  const [dataLoading, setDataLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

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

  // Print Modal
  const [printOs, setPrintOs] = useState<OrdemServico | null>(null);
  const [printVenda, setPrintVenda] = useState<Venda | null>(null);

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

  const loadWorkshopData = useCallback(async () => {
    if (!session?.user || !isSupabaseConfigured) return;

    setDataLoading(true);
    setLoadError(null);
    try {
      const user = session.user;
      const metaRole = String(user.user_metadata?.role || 'ADMIN').toUpperCase();
      const metaOwnerId = String(user.user_metadata?.owner_id || '').trim();
      const userEmail = (user.email || '').toLowerCase();

      // Claim pending funcionario invite if email matches
      if (metaRole === 'FUNCIONARIO' || userEmail) {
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

      // Resolve workshop owner_id & admin flag via SQL functions
      const [{data: resolvedOwner}, {data: resolvedAdmin}] = await Promise.all([
        supabase.rpc('get_workshop_owner_id'),
        supabase.rpc('is_workshop_admin'),
      ]);

      const effectiveOwner = (resolvedOwner as string) || user.id;
      const effectiveAdmin =
        typeof resolvedAdmin === 'boolean' ? resolvedAdmin : metaRole !== 'FUNCIONARIO';

      setOwnerId(effectiveOwner);
      setIsAdmin(effectiveAdmin);

      // Fetch operational tables in parallel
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
      ] = await Promise.all([
        supabase.from('configuracoes_oficina').select('*').eq('user_id', effectiveOwner).maybeSingle(),
        supabase.from('assinaturas_saas').select('*').eq('owner_user_id', effectiveOwner).maybeSingle(),
        supabase.from('clientes').select('*').order('nome', {ascending: true}),
        supabase.from('pecas_estoque').select('*').order('nome', {ascending: true}),
        supabase.from('ordens_servico').select('*').order('numero_os', {ascending: false}),
        supabase.from('cotacoes_precos').select('*').order('created_at', {ascending: false}),
        supabase.from('pedidos_pecas').select('*').order('created_at', {ascending: false}),
        supabase.from('vendas').select('*').order('data_venda', {ascending: false}),
        supabase.from('servicos_catalogo').select('*').order('nome', {ascending: true}),
        supabase.from('pedidos_catalogo').select('*').order('created_at', {ascending: false}),
        supabase.from('funcionarios').select('*').order('nome', {ascending: true}),
      ]);

      setConfig((cfgRes.data as ConfiguracoesOficina) || null);
      setAssinatura((subRes.data as AssinaturaSaas) || null);
      setClientes((cliRes.data as Cliente[]) || []);
      setPecas((pecasRes.data as PecaEstoque[]) || []);
      setOrdens((osRes.data as OrdemServico[]) || []);
      setCotacoes((cotRes.data as CotacaoPreco[]) || []);
      setPedidosPecas((pedPecasRes.data as PedidoPeca[]) || []);
      setVendas((vendasRes.data as Venda[]) || []);
      setServicos((servRes.data as ServicoCatalogo[]) || []);
      setPedidosCatalogo((pedCatRes.data as PedidoCatalogo[]) || []);
      setFuncionarios((funcRes.data as Funcionario[]) || []);

      // Fetch admin-only tables
      if (effectiveAdmin) {
        const [finRes, metasRes] = await Promise.all([
          supabase.from('transacoes_financeiras').select('*').order('data_vencimento', {ascending: false}),
          supabase.from('metas_oficina').select('*').eq('user_id', effectiveOwner).maybeSingle(),
        ]);
        setTransacoes((finRes.data as TransacaoFinanceira[]) || []);
        setMetas((metasRes.data as MetasOficina) || null);
      } else {
        setTransacoes([]);
        setMetas(null);
      }
    } catch (err) {
      setLoadError(extractErrorMessage(err));
    } finally {
      setDataLoading(false);
    }
  }, [session]);

  useEffect(() => {
    if (session?.user) {
      loadWorkshopData();
    }
  }, [session, loadWorkshopData]);

  // SaaS subscription check
  const {isBlocked, daysRemaining} = useMemo(() => {
    if (!assinatura) return {isBlocked: false, daysRemaining: null};
    const todayStr = todayIsoDate();
    const expired = assinatura.data_vencimento < todayStr;
    const blocked = (assinatura.status || '').toUpperCase() !== 'ATIVO' || expired;
    const msDiff =
      new Date(`${assinatura.data_vencimento}T12:00:00`).getTime() -
      new Date(`${todayStr}T12:00:00`).getTime();
    const days = Math.ceil(msDiff / (1000 * 60 * 60 * 24));
    return {isBlocked: blocked, daysRemaining: days};
  }, [assinatura]);

  // Public Storefront Mode (?catalogo=<owner_id>)
  if (publicCatalogOwner) {
    return (
      <>
        <PublicCatalogoView
          ownerId={publicCatalogOwner}
          onExitPublic={
            session
              ? () => {
                  const url = new URL(window.location.href);
                  url.searchParams.delete('catalogo');
                  window.history.replaceState({}, '', url.toString());
                  setPublicCatalogOwner(null);
                }
              : undefined
          }
        />
        <OfflineIndicator />
      </>
    );
  }

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-600 dark:text-slate-400">
        Carregando RTerp...
      </div>
    );
  }

  if (!session) {
    return (
      <>
        <AuthScreen />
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
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-200 dark:border-slate-800">
          {config?.logo_url ? (
            <img
              src={config.logo_url}
              alt="Logo"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-contain border border-slate-200 dark:border-slate-700 bg-white"
            />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-slate-900 dark:bg-blue-600 text-white flex items-center justify-center font-display font-bold text-sm">
              RT
            </div>
          )}
          <div className="min-w-0">
            <p className="font-display font-bold text-sm text-slate-900 dark:text-white truncate">
              {config?.nome_loja || 'RTerp'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {isAdmin ? 'Administrador' : 'Técnico / Operacional'}
            </p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="px-3 py-1.5">
            <p className="text-xs font-medium text-slate-900 dark:text-white truncate">{currentUserName}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{session.user.email}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sair do Sistema</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer Navigation */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full flex flex-col border-r border-slate-200 dark:border-slate-800 z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="font-display font-bold text-base text-slate-900 dark:text-white">
                {config?.nome_loja || 'RTerp'}
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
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
                    className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-lg text-sm font-medium cursor-pointer ${
                      active
                        ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-2.5 px-3.5 py-3 rounded-lg text-sm font-medium text-red-600 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Sair</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0 pb-20 lg:pb-8">
        {/* Top Header */}
        <header className="no-print sticky top-0 z-30 h-14 sm:h-16 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base sm:text-lg font-display font-bold text-slate-900 dark:text-white truncate">
              {currentTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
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
            isBlocked={isBlocked}
            daysRemaining={daysRemaining}
          />

          {loadError && (
            <div className="mb-4 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-3 text-xs text-red-700 dark:text-red-300">
              {loadError}
            </div>
          )}

          {dataLoading && !config && ordens.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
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
                  onNavigate={setSection}
                  onRefresh={loadWorkshopData}
                />
              )}

              {section === 'clientes' && (
                <ClientesView
                  ownerId={ownerId}
                  isBlocked={isBlocked}
                  clientes={clientes}
                  ordens={ordens}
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
                  onPrintOs={(os) => setPrintOs(os)}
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
                  pecas={pecas}
                  clientes={clientes}
                  funcionarios={funcionarios}
                  vendas={vendas}
                  onPrintVenda={(v) => setPrintVenda(v)}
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
                  onOpenPublicPreview={() => setPublicCatalogOwner(ownerId)}
                />
              )}

              {section === 'financeiro' && isAdmin && (
                <FinanceiroView
                  ownerId={ownerId}
                  isBlocked={isBlocked}
                  transacoes={transacoes}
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
                  onRefresh={loadWorkshopData}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar (Thumb Zone, <= 15% viewport height) */}
      <nav className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-4 h-16 pb-safe">
        {[
          {id: 'dashboard' as AppSection, label: 'Início', icon: LayoutDashboard},
          {id: 'ordens' as AppSection, label: 'Ordens', icon: ClipboardList},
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
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Print Receipt Modal (A4 / 80mm) */}
      {(printOs || printVenda) && (
        <PrintReceiptModal
          config={config}
          os={printOs}
          venda={printVenda}
          onClose={() => {
            setPrintOs(null);
            setPrintVenda(null);
          }}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
