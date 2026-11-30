import React, {useState} from 'react';
import {AlertCircle, ArrowRight, Eye, EyeOff, KeyRound, ShieldCheck, UserCheck, Wrench} from 'lucide-react';
import {isSupabaseConfigured, supabase} from '../lib/supabase';
import {extractErrorMessage} from '../lib/formatters';
import type {UserRole} from '../types/database';
import {PWAInstallButton} from './PWAControls';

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

        const cleanOwnerId = ownerId.trim();
        if (
          role === 'FUNCIONARIO' &&
          cleanOwnerId &&
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanOwnerId)
        ) {
          throw new Error('O ID da Oficina (owner_id) informado não é um UUID válido.');
        }

        const userMetadata: Record<string, string> = {
          role,
          nome: nome.trim(),
          full_name: nome.trim(),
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
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col justify-between p-4 sm:p-8">
      <div className="max-w-6xl w-full mx-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-slate-900 dark:bg-blue-600 text-white flex items-center justify-center font-display font-bold text-base">
            RT
          </div>
          <span className="font-display font-bold text-xl tracking-tight text-slate-900 dark:text-white">
            RTerp
          </span>
        </div>
        <PWAInstallButton />
      </div>

      <main className="max-w-5xl w-full mx-auto my-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        <div className="lg:col-span-6 space-y-6">
          <div className="space-y-3">
            <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
              Sistema de Gestão para Assistência Técnica e Oficina
            </p>
            <h1 className="text-3xl sm:text-4xl font-display font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
              Controle completo de bancada, estoque, PDV e financeiro
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
              Gerencie ordens de serviço em lista ou Kanban, imprima recibos A4 e térmicos de 80mm, acompanhe metas diárias e libere acessos para técnicos com controle de comissão.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <ShieldCheck className="w-4 h-4 text-blue-600" />
                <span>Perfil Administrador</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Acesso total ao financeiro, metas da oficina, comissões, configurações e equipe.
              </p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Wrench className="w-4 h-4 text-blue-600" />
                <span>Perfil Funcionário</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Acesso operacional a OS, clientes, estoque, pedidos de peças, PDV e catálogo.
              </p>
            </div>
          </div>

          {!isSupabaseConfigured && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 p-4 text-xs sm:text-sm text-amber-900 dark:text-amber-200 space-y-1.5">
              <div className="flex items-center gap-2 font-semibold">
                <KeyRound className="w-4 h-4 shrink-0" />
                <span>Configuração Supabase Pendente</span>
              </div>
              <p>
                Defina as variáveis <code className="font-mono bg-amber-100 dark:bg-amber-900/60 px-1 py-0.5 rounded">VITE_SUPABASE_URL</code> e{' '}
                <code className="font-mono bg-amber-100 dark:bg-amber-900/60 px-1 py-0.5 rounded">VITE_SUPABASE_ANON_KEY</code> nos Secrets do projeto e execute o arquivo SQL no Supabase.
              </p>
            </div>
          )}
        </div>

        <div className="lg:col-span-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`flex-1 py-2 px-3 rounded-md text-sm font-medium transition-colors cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Entrar
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                }}
                className={`flex-1 py-2 px-3 rounded-md text-sm font-medium transition-colors cursor-pointer ${
                  mode === 'signup'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Criar Conta
              </button>
            </div>

            {error && (
              <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-3 text-xs sm:text-sm text-red-800 dark:text-red-200">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {infoMessage && (
              <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 p-3 text-xs sm:text-sm text-emerald-800 dark:text-emerald-200">
                <UserCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{infoMessage}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'signup' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Tipo de Acesso
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setRole('ADMIN')}
                        className={`py-2.5 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                          role === 'ADMIN'
                            ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        Administrador (Oficina)
                      </button>
                      <button
                        type="button"
                        onClick={() => setRole('FUNCIONARIO')}
                        className={`py-2.5 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                          role === 'FUNCIONARIO'
                            ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        Funcionário / Técnico
                      </button>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="auth-nome" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Nome Completo
                    </label>
                    <input
                      id="auth-nome"
                      type="text"
                      required
                      value={nome}
                      onChange={(e) => setNome(e.target.value)}
                      placeholder="Ex: Carlos Eduardo Silva"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  {role === 'FUNCIONARIO' && (
                    <div>
                      <label htmlFor="auth-owner" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        ID da Oficina (opcional se já pré-cadastrado pelo e-mail)
                      </label>
                      <input
                        id="auth-owner"
                        type="text"
                        value={ownerId}
                        onChange={(e) => setOwnerId(e.target.value)}
                        placeholder="UUID da oficina administradora"
                        className="w-full font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  )}
                </>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  E-mail
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="oficina@empresa.com.br"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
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
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 pr-10 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer"
                    aria-label="Mostrar ou ocultar senha"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 px-4 py-3 text-sm font-semibold text-white transition-colors cursor-pointer"
              >
                <span>{loading ? 'Processando...' : mode === 'login' ? 'Acessar Sistema' : 'Criar Conta'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      </main>

      <footer className="max-w-6xl w-full mx-auto text-center text-xs text-slate-500 dark:text-slate-500 py-2">
        RTerp · Sistema de Gestão para Assistência Técnica e Oficina
      </footer>
    </div>
  );
};
