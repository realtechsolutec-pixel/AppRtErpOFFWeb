import React, {useEffect, useState} from 'react';
import {CheckCircle2, ExternalLink, ImagePlus, ShieldCheck, Store} from 'lucide-react';
import type {AssinaturaSaas, ConfiguracoesOficina} from '../types/database';
import {extractErrorMessage, formatCurrency, formatDate} from '../lib/formatters';
import {sanitizeExternalUrl, supabase, uploadImageAsWebP} from '../lib/supabase';
import {PWAInstallButton} from '../components/PWAControls';

interface Props {
  ownerId: string;
  isAdmin: boolean;
  config: ConfiguracoesOficina | null;
  assinatura: AssinaturaSaas | null;
  onRefresh: () => Promise<void>;
}

export const ConfiguracoesView: React.FC<Props> = ({
  ownerId,
  isAdmin,
  config,
  assinatura,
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

  const safePayUrl = sanitizeExternalUrl(assinatura?.link_pagamento);

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Assinatura SaaS & PWA */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-2 shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-white">
            <ShieldCheck className="w-4 h-4 text-blue-600" />
            <span>Assinatura SaaS RTerp</span>
          </div>
          {assinatura ? (
            <div className="text-xs space-y-1 text-zinc-600 dark:text-zinc-300">
              <p>
                Plano: <strong className="text-blue-700 dark:text-blue-400">{assinatura.plano}</strong> · Status: <strong>{assinatura.status}</strong>
              </p>
              <p className="font-mono tabular-nums">
                Vencimento: {formatDate(assinatura.data_vencimento)} ·{' '}
                {formatCurrency(assinatura.valor_mensalidade)}/mês
              </p>
              {safePayUrl && (
                <a
                  href={safePayUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-medium pt-1 hover:underline"
                >
                  <span>Portal de Pagamento</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          ) : (
            <p className="text-xs text-zinc-500">Licença ativa sem restrições cadastradas.</p>
          )}
        </div>

        <div className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 flex flex-col justify-between gap-3 shadow-[0_1px_2px_rgba(37,99,235,0.05)]">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-white">
              Aplicativo Instalável (PWA)
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Instale o RTerp no Windows (Chrome/Edge) ou na Tela de Início do iPhone (Safari).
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
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 p-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>Configurações da oficina atualizadas com sucesso!</span>
        </div>
      )}

      {/* Main Settings Form */}
      <form
        onSubmit={handleSave}
        className="rounded-xl border border-blue-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-6 shadow-[0_1px_2px_rgba(37,99,235,0.05)]"
      >
        <div className="flex items-center gap-2 pb-3 border-b border-blue-100 dark:border-zinc-800">
          <Store className="w-5 h-5 text-blue-600" />
          <h2 className="text-base font-semibold text-zinc-900 dark:text-white">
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
              className="w-24 h-24 rounded-xl object-contain border border-blue-200 dark:border-zinc-700 bg-white p-1.5"
            />
          ) : (
            <div className="w-24 h-24 rounded-xl border border-dashed border-blue-300 dark:border-zinc-700 bg-blue-50/40 flex items-center justify-center text-xs text-blue-600">
              Sem Logo
            </div>
          )}
          <div className="space-y-1.5">
            <label
              className={`inline-flex items-center gap-2 rounded-lg border border-blue-200 dark:border-zinc-700 bg-blue-50/60 dark:bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-zinc-800 ${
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
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Convertida automaticamente para WebP e exibida nos recibos A4 e cupom térmico 80mm.
            </p>
          </div>
        </div>

        <fieldset disabled={!isAdmin} className="space-y-4 disabled:opacity-75">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Nome da Oficina / Loja *
              </label>
              <input
                type="text"
                required
                value={nomeLoja}
                onChange={(e) => setNomeLoja(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                CNPJ / CPF
              </label>
              <input
                type="text"
                value={cnpj}
                onChange={(e) => setCnpj(e.target.value)}
                className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Telefone / WhatsApp
              </label>
              <input
                type="text"
                value={telefone}
                onChange={(e) => setTelefone(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                E-mail Comercial
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Endereço Completo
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
                Garantia Padrão (dias)
              </label>
              <input
                type="number"
                min="0"
                value={garantiaDias}
                onChange={(e) => setGarantiaDias(e.target.value)}
                className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Termo / Rodapé da Ordem de Serviço
            </label>
            <textarea
              rows={2}
              value={rodapeOs}
              onChange={(e) => setRodapeOs(e.target.value)}
              className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
            />
          </div>

          <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-4">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-white">
              Catálogo Online & Pagamentos PIX / Cartão
            </h3>
            <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={catalogoAtivo}
                onChange={(e) => setCatalogoAtivo(e.target.checked)}
              />
              <span>Manter Catálogo Online público ativo para clientes</span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Chave PIX
                </label>
                <input
                  type="text"
                  value={chavePix}
                  onChange={(e) => setChavePix(e.target.value)}
                  className="w-full font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Nome Recebedor PIX
                </label>
                <input
                  type="text"
                  value={nomeRecebedorPix}
                  onChange={(e) => setNomeRecebedorPix(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Cidade PIX
                </label>
                <input
                  type="text"
                  value={cidadePix}
                  onChange={(e) => setCidadePix(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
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
                className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Observação no Topo do Catálogo
              </label>
              <input
                type="text"
                value={obsCatalogo}
                onChange={(e) => setObsCatalogo(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Marcas Autorizadas (separadas por vírgula)
              </label>
              <input
                type="text"
                value={marcasStr}
                onChange={(e) => setMarcasStr(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Categorias de Equipamento (separadas por vírgula)
              </label>
              <input
                type="text"
                value={categoriasStr}
                onChange={(e) => setCategoriasStr(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-white"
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
    </div>
  );
};
