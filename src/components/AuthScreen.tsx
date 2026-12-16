import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Maximize2,
  ShieldCheck,
  UserCheck,
  Wrench,
} from 'lucide-react';
import {isSupabaseConfigured, supabase} from '../lib/supabase';
import {extractErrorMessage} from '../lib/formatters';
import {
  markLocalTermsAccepted,
  syncTermsAcceptanceToSupabase,
  TERMS_CLAUSES,
  TERMS_VERSION,
} from '../lib/termsOfUse';
import type {UserRole} from '../types/database';
import {PWAInstallButton} from './PWAControls';
import {TermsAcceptanceModal} from './TermsAcceptanceModal';

interface Props {
  onSuccess?: () => void;
}

export const AuthScreen: React.FC<Props> = ({onSuccess}) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [role, setRole] = useState<UserRole>('ADMIN');
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  // Terms of Use v1.0 gating for account creation
  const termsScrollRef = useRef<HTMLDivElement>(null);
  const [termsScrolledToEnd, setTermsScrolledToEnd] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [fullTermsModalOpen, setFullTermsModalOpen] = useState(false);

  const checkTermsScroll = useCallback(() => {
    const el = termsScrollRef.current;
    if (!el) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 14) {
      setTermsScrolledToEnd(true);
    }
  }, []);

  useEffect(() => {
    if (mode === 'signup') {
      const raf = window.requestAnimationFrame(checkTermsScroll);
      return () => window.cancelAnimationFrame(raf);
    }
    return undefined;
  }, [mode, checkTermsScroll]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    if (!isSupabaseConfigured) {
      setError('Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nos Secrets do ambiente.');
      return;
    }

    if (!email.trim() || !password) {
      setError('Preencha o e-mail e a senha.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const {error: signInError} = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInError) throw signInError;
        onSuccess?.();
      } else {
        if (!nome.trim()) {
          throw new Error('Informe seu nome completo para o cadastro.');
        }

        if (!termsAccepted) {
          throw new Error(
            'Leia os Termos de Uso e Política de Privacidade até o fim e marque a caixa de aceite para criar sua conta.',
          );
        }

        const cleanOwnerId = ownerId.trim();
        if (
          role === 'FUNCIONARIO' &&
          cleanOwnerId &&
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanOwnerId)
        ) {
          throw new Error('O ID da Oficina (owner_id) informado não é um UUID válido.');
        }

        const acceptedAtIso = new Date().toISOString();
        const userMetadata: Record<string, string> = {
          role,
          nome: nome.trim(),
          full_name: nome.trim(),
          termos_versao: TERMS_VERSION,
          termos_aceitos_em: acceptedAtIso,
        };
        if (role === 'FUNCIONARIO' && cleanOwnerId) {
          userMetadata.owner_id = cleanOwnerId;
        }

        const {data, error: signUpError} = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: userMetadata,
          },
        });
        if (signUpError) throw signUpError;

        markLocalTermsAccepted(acceptedAtIso);
        const targetOwnerId =
          role === 'FUNCIONARIO' && cleanOwnerId ? cleanOwnerId : data.user?.id || '';
        if (data.session && targetOwnerId) {
          await syncTermsAcceptanceToSupabase(targetOwnerId, null, acceptedAtIso);
        }

        if (data.session) {
          onSuccess?.();
        } else {
          setInfoMessage(
            'Cadastro realizado! Verifique seu e-mail para confirmar a conta ou faça login caso a confirmação automática esteja desativada.',
          );
          setMode('login');
        }
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#EEF4FF] dark:bg-[#050914] flex flex-col justify-between p-4 sm:p-8">
      <header className="max-w-6xl w-full mx-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-blue-700 text-white flex items-center justify-center font-display font-extrabold text-lg tracking-tight border border-blue-800 shadow-sm">
            RT
          </div>
          <span className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight text-zinc-950 dark:text-white whitespace-nowrap">
            RTerp
          </span>
        </div>
        <PWAInstallButton />
      </header>

      <main className="max-w-5xl w-full mx-auto my-8 grid grid-cols-1 lg:grid-cols-12 rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-zinc-950 overflow-hidden shadow-sm">
        {/* Left Blue Showcase Panel with White Text and Black Accents */}
        <div className="lg:col-span-6 bg-gradient-to-br from-blue-700 via-blue-800 to-zinc-950 text-white p-7 sm:p-10 flex flex-col justify-between relative overflow-hidden">
          <div className="absolute inset-0 bg-tech-grid opacity-30 pointer-events-none" />
          <div className="absolute -top-24 -right-24 w-64 h-64 rounded-full bg-blue-400/20 blur-3xl pointer-events-none" />

          <div className="relative space-y-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-100">
              Sistema de Gestão para Assistência Técnica e Oficina
            </p>
            <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-white [text-wrap:balance]">
              Controle completo de bancada, estoque, PDV e financeiro
            </h1>
            <p className="text-sm text-blue-100/90 leading-relaxed">
              Gerencie ordens de serviço em lista ou Kanban, imprima recibos A4 e térmicos de 80mm, acompanhe metas diárias e controle comissões por técnico.
            </p>
          </div>

          <div className="relative mt-8 pt-6 border-t border-white/15 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 rounded-xl bg-zinc-950/35 border border-white/15 p-3.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <span className="p-1.5 rounded-md bg-blue-600 text-white">
                  <ShieldCheck className="w-4 h-4" />
                </span>
                <span>Administrador</span>
              </div>
              <p className="text-xs text-blue-100/85 leading-relaxed">
                Acesso total ao financeiro, metas da oficina, comissões, configurações e equipe.
              </p>
            </div>
            <div className="space-y-1.5 rounded-xl bg-zinc-950/35 border border-white/15 p-3.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <span className="p-1.5 rounded-md bg-blue-600 text-white">
                  <Wrench className="w-4 h-4" />
                </span>
                <span>Funcionário</span>
              </div>
              <p className="text-xs text-blue-100/85 leading-relaxed">
                Acesso operacional a OS, clientes, estoque, pedidos de peças, PDV e catálogo.
              </p>
            </div>
          </div>
        </div>

        {/* Right Pure White Auth Form */}
        <div className="lg:col-span-6 p-7 sm:p-10 bg-white dark:bg-zinc-950 flex flex-col justify-center">
          {!isSupabaseConfigured && (
            <div className="mb-5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 p-3.5 text-xs text-amber-900 dark:text-amber-200 space-y-1">
              <div className="flex items-center gap-2 font-semibold">
                <KeyRound className="w-4 h-4 shrink-0" />
                <span>Configuração Supabase Pendente</span>
              </div>
              <p>
                Defina <code className="font-mono">VITE_SUPABASE_URL</code> e{' '}
                <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> nas variáveis de ambiente.
              </p>
            </div>
          )}

          <div className="flex items-center gap-1 p-1 rounded-lg bg-blue-50 dark:bg-zinc-900 border border-blue-100 dark:border-zinc-800 mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-blue-900/70 dark:text-zinc-400 hover:text-blue-700 dark:hover:text-white'
              }`}
            >
              Entrar no Sistema
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError(null);
              }}
              className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'signup'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-blue-900/70 dark:text-zinc-400 hover:text-blue-700 dark:hover:text-white'
              }`}
            >
              Criar Conta
            </button>
          </div>

          {error && (
            <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-3 text-xs text-red-800 dark:text-red-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {infoMessage && (
            <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 p-3 text-xs text-blue-900 dark:text-blue-200">
              <UserCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{infoMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Tipo de Acesso
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setRole('ADMIN')}
                      className={`py-2.5 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                        role === 'ADMIN'
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                          : 'border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                      }`}
                    >
                      Administrador
                    </button>
                    <button
                      type="button"
                      onClick={() => setRole('FUNCIONARIO')}
                      className={`py-2.5 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                        role === 'FUNCIONARIO'
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                          : 'border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                      }`}
                    >
                      Funcionário
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="auth-nome" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Nome Completo
                  </label>
                  <input
                    id="auth-nome"
                    type="text"
                    required
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    placeholder="Ex: Carlos Eduardo Silva"
                    className="w-full rounded-lg border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                {role === 'FUNCIONARIO' && (
                  <div>
                    <label htmlFor="auth-owner" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                      ID da Oficina (opcional se pré-cadastrado pelo e-mail)
                    </label>
                    <input
                      id="auth-owner"
                      type="text"
                      value={ownerId}
                      onChange={(e) => setOwnerId(e.target.value)}
                      placeholder="UUID da oficina administradora"
                      className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 py-2.5 text-xs text-zinc-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                )}
              </>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                E-mail
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="oficina@empresa.com.br"
                className="w-full rounded-lg border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Senha
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 py-2.5 pr-10 text-sm text-zinc-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                  aria-label="Mostrar ou ocultar senha"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {mode === 'signup' && (
              <div className="rounded-xl border border-blue-200 dark:border-blue-900/70 bg-blue-50/40 dark:bg-zinc-900/70 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A] dark:text-white">
                    <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span>Termos de Uso e Política de Privacidade (v{TERMS_VERSION})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFullTermsModalOpen(true)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
                  >
                    <Maximize2 className="w-3 h-3" />
                    <span>Ampliar</span>
                  </button>
                </div>

                <div
                  ref={termsScrollRef}
                  onScroll={checkTermsScroll}
                  className="h-40 overflow-y-auto rounded-lg border border-blue-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3 space-y-2.5 text-[11px] text-zinc-700 dark:text-zinc-300 leading-relaxed"
                >
                  {TERMS_CLAUSES.map((clause) => (
                    <div key={clause.number} className="space-y-1">
                      <p className="font-bold text-[#0F172A] dark:text-white">
                        {clause.number}. {clause.title}
                      </p>
                      {clause.paragraphs.map((p, idx) => (
                        <p key={idx}>{p}</p>
                      ))}
                    </div>
                  ))}
                </div>

                <p className="text-[11px] font-medium text-blue-700 dark:text-blue-300 flex items-center gap-1">
                  {termsScrolledToEnd ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Leitura concluída — marque a caixa abaixo para liberar o cadastro.</span>
                    </>
                  ) : (
                    <span>Role o texto acima até o fim para habilitar o aceite obrigatório.</span>
                  )}
                </p>

                <label
                  className={`flex items-start gap-2 rounded-lg border p-2.5 transition-colors ${
                    termsScrolledToEnd
                      ? 'border-blue-300 dark:border-blue-800 bg-white dark:bg-zinc-950 cursor-pointer'
                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-100/80 dark:bg-zinc-900 opacity-75 cursor-not-allowed'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={!termsScrolledToEnd}
                    checked={termsAccepted}
                    onChange={(e) => setTermsAccepted(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-blue-400 text-blue-600 focus:ring-blue-600 cursor-pointer disabled:cursor-not-allowed"
                  />
                  <span className="text-xs font-semibold text-[#0F172A] dark:text-white select-none">
                    Li e concordo com os Termos de Uso e Política de Privacidade
                  </span>
                </label>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || (mode === 'signup' && !termsAccepted)}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-zinc-300 disabled:text-zinc-600 disabled:cursor-not-allowed px-4 py-3 text-sm font-semibold text-white transition-colors cursor-pointer shadow-sm"
            >
              <span>{loading ? 'Processando...' : mode === 'login' ? 'Acessar Sistema' : 'Criar Conta'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </main>

      {fullTermsModalOpen && (
        <TermsAcceptanceModal
          actionLabel="Confirmar Leitura e Aceite"
          onAccept={() => {
            setTermsScrolledToEnd(true);
            setTermsAccepted(true);
            setFullTermsModalOpen(false);
          }}
        />
      )}

      <footer className="max-w-6xl w-full mx-auto text-center text-xs text-zinc-600 dark:text-zinc-400 py-2">
        RTerp · Sistema de Gestão para Assistência Técnica e Oficina ·{' '}
        <span className="font-semibold text-blue-700 dark:text-blue-400">
          Desenvolvido por Realtech Soluções
        </span>
      </footer>
    </div>
  );
};
