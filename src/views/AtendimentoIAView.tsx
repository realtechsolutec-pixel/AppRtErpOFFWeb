import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Bot,
  CheckCircle2,
  Copy,
  Database,
  Eraser,
  ExternalLink,
  Loader2,
  Lock,
  LogOut,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Phone,
  QrCode,
  RefreshCw,
  Save,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import type {AssinaturaSaas, ConfigIaEmpresa, ConfiguracoesOficina} from '../types/database';
import {extractErrorMessage, isSchemaColumnMissingError} from '../lib/formatters';
import {ATENDIMENTO_IA_SQL_SCRIPT} from '../lib/atendimentoIaSql';
import {
  buildSupportWhatsAppUrl,
  createMercadoPagoCheckout,
  getFriendlySaasPlanName,
  hasAtendenteIaAccess,
  openExternalCheckoutLink,
  verifyMercadoPagoPayment,
} from '../lib/saasPlans';
import {supabase} from '../lib/supabase';

interface Props {
  userId: string;
  ownerId: string;
  isBlocked: boolean;
  config: ConfiguracoesOficina | null;
  assinatura: AssinaturaSaas | null;
  configIa: ConfigIaEmpresa | null;
  configIaLoadError?: string | null;
  onRefresh: () => Promise<void>;
}

function extractQrBase64(payload: Record<string, unknown> | null | undefined): string | null {
  if (!payload) return null;
  const qrcodeObj =
    payload.qrcode && typeof payload.qrcode === 'object'
      ? (payload.qrcode as Record<string, unknown>)
      : null;

  const candidates = [
    qrcodeObj?.base64,
    payload.base64,
    typeof payload.qrcode === 'string' ? payload.qrcode : null,
    payload.qr,
  ];

  for (const cand of candidates) {
    if (typeof cand === 'string' && cand.trim().length > 20) {
      const trimmed = cand.trim();
      return trimmed.startsWith('data:image')
        ? trimmed
        : `data:image/png;base64,${trimmed}`;
    }
  }
  return null;
}

function extractPairingCode(payload: Record<string, unknown> | null | undefined): string | null {
  if (!payload) return null;
  const qrcodeObj =
    payload.qrcode && typeof payload.qrcode === 'object'
      ? (payload.qrcode as Record<string, unknown>)
      : null;
  const code = qrcodeObj?.pairingCode ?? payload.pairingCode;
  return typeof code === 'string' && code.trim() ? code.trim() : null;
}

function extractConnectionState(payload: Record<string, unknown> | null | undefined): string {
  if (!payload) return 'close';
  const inst =
    payload.instance && typeof payload.instance === 'object'
      ? (payload.instance as Record<string, unknown>)
      : null;
  const state = inst?.state ?? payload.state ?? payload.status;
  return typeof state === 'string' ? state.toLowerCase().trim() : 'close';
}

function extractGroupJid(payload: Record<string, unknown> | null | undefined): string | null {
  if (!payload) return null;
  const groupObj =
    payload.group && typeof payload.group === 'object'
      ? (payload.group as Record<string, unknown>)
      : null;
  const dataObj =
    payload.data && typeof payload.data === 'object'
      ? (payload.data as Record<string, unknown>)
      : null;

  const candidates = [
    payload.id,
    payload.groupJid,
    payload.jid,
    groupObj?.id,
    groupObj?.jid,
    dataObj?.id,
    dataObj?.jid,
  ];

  for (const cand of candidates) {
    if (typeof cand === 'string' && cand.includes('@g.us')) {
      return cand.trim();
    }
  }
  return null;
}

export const AtendimentoIAView: React.FC<Props> = ({
  userId,
  ownerId,
  isBlocked,
  config,
  assinatura,
  configIa,
  configIaLoadError,
  onRefresh,
}) => {
  const temAtendenteIa = useMemo(
    () =>
      hasAtendenteIaAccess({
        isBlocked,
        configIa,
        assinatura,
      }),
    [isBlocked, configIa, assinatura],
  );

  const defaultInstancia = useMemo(() => {
    const existing = configIa?.instancia?.trim();
    if (existing) return existing;
    const prefix = (userId || ownerId || 'rterp001').slice(0, 8);
    return `empresa_${prefix}`;
  }, [configIa?.instancia, userId, ownerId]);

  const [instancia, setInstancia] = useState(defaultInstancia);
  const [planoIa, setPlanoIa] = useState<'basico' | 'pro_ia' | string>(
    configIa?.plano || 'basico',
  );
  const [avisoTemporario, setAvisoTemporario] = useState(configIa?.aviso_temporario || '');
  const [nomeEmpresa, setNomeEmpresa] = useState(
    configIa?.nome_empresa || config?.nome_loja || 'Loja',
  );
  const [whatsappResponsavel, setWhatsappResponsavel] = useState(
    configIa?.whatsapp_responsavel || config?.telefone || '',
  );
  const [grupoTransbordo, setGrupoTransbordo] = useState(configIa?.grupo_transbordo || '');
  const [iaAtiva, setIaAtiva] = useState<boolean>(configIa?.ia_ativa ?? false);
  const [mensagemBoasVindas, setMensagemBoasVindas] = useState(
    configIa?.mensagem_boas_vindas ||
      'Olá! Sou a assistente virtual da oficina. Como posso ajudar com seu orçamento, visita técnica ou ordem de serviço?',
  );
  const [promptPersonalizado, setPromptPersonalizado] = useState(
    configIa?.prompt_personalizado ||
      'Atenda os clientes com cordialidade, consulte horários livres de visitas técnicas (13:30 às 17:30) e encaminhe casos urgentes ao grupo de transbordo.',
  );
  const [notificarVendasPdv, setNotificarVendasPdv] = useState<boolean>(
    configIa?.notificar_vendas_pdv ?? true,
  );
  const [notificarTransbordo, setNotificarTransbordo] = useState<boolean>(
    configIa?.notificar_transbordo ?? true,
  );

  const [connectionState, setConnectionState] = useState<'open' | 'connecting' | 'close'>(
    configIa?.whatsapp_conectado ? 'open' : 'close',
  );
  const [checkingState, setCheckingState] = useState(false);

  // QR Code Modal states
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrCodeBase64, setQrCodeBase64] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [qrStatusText, setQrStatusText] = useState('Aguardando leitura do QR Code...');

  // Upgrade & Mural de Avisos states
  const [upgradeLoading, setUpgradeLoading] = useState(false);
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const [upgradeCheckoutUrl, setUpgradeCheckoutUrl] = useState<string | null>(null);
  const [savingAviso, setSavingAviso] = useState(false);

  const [saving, setSaving] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sqlModalOpen, setSqlModalOpen] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const pollingRef = useRef<number | null>(null);
  const handlingOpenRef = useRef(false);

  useEffect(() => {
    setInstancia(defaultInstancia);
    if (configIa) {
      setPlanoIa(configIa.plano || 'basico');
      setAvisoTemporario(configIa.aviso_temporario || '');
      if (configIa.nome_empresa) setNomeEmpresa(configIa.nome_empresa);
      if (configIa.whatsapp_responsavel !== undefined && configIa.whatsapp_responsavel !== null) {
        setWhatsappResponsavel(configIa.whatsapp_responsavel);
      }
      if (configIa.grupo_transbordo !== undefined && configIa.grupo_transbordo !== null) {
        setGrupoTransbordo(configIa.grupo_transbordo);
      }
      if (typeof configIa.ia_ativa === 'boolean') setIaAtiva(configIa.ia_ativa);
      if (configIa.mensagem_boas_vindas) setMensagemBoasVindas(configIa.mensagem_boas_vindas);
      if (configIa.prompt_personalizado) setPromptPersonalizado(configIa.prompt_personalizado);
      if (typeof configIa.notificar_vendas_pdv === 'boolean') {
        setNotificarVendasPdv(configIa.notificar_vendas_pdv);
      }
      if (typeof configIa.notificar_transbordo === 'boolean') {
        setNotificarTransbordo(configIa.notificar_transbordo);
      }
      if (configIa.whatsapp_conectado) {
        setConnectionState('open');
      }
    }
  }, [configIa, defaultInstancia]);

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const {data} = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return {
      'Content-Type': 'application/json',
      ...(token ? {Authorization: `Bearer ${token}`} : {}),
    };
  }, []);

  const upsertConfigIa = useCallback(
    async (overrides?: Partial<ConfigIaEmpresa>) => {
      const targetOwnerId = ownerId || userId;
      const targetInstancia = (overrides?.instancia ?? instancia).trim() || defaultInstancia;
      const resolvedPlano = overrides?.plano ?? (planoIa === 'pro_ia' ? 'pro_ia' : 'basico');
      const resolvedAviso =
        overrides?.aviso_temporario !== undefined ? overrides.aviso_temporario : avisoTemporario;

      const fullPayload: Record<string, unknown> = {
        owner_id: targetOwnerId,
        instancia: targetInstancia,
        plano: resolvedPlano,
        ia_ativa: overrides?.ia_ativa ?? iaAtiva,
        aviso_temporario: (resolvedAviso || '').trim(),
        nome_empresa: (overrides?.nome_empresa ?? nomeEmpresa).trim() || 'Loja',
        whatsapp_responsavel: (overrides?.whatsapp_responsavel ?? whatsappResponsavel).replace(
          /\D/g,
          '',
        ),
        grupo_transbordo: (overrides?.grupo_transbordo ?? grupoTransbordo).trim() || null,
        prompt_personalizado:
          (overrides?.prompt_personalizado ?? promptPersonalizado).trim() || null,
        mensagem_boas_vindas:
          (overrides?.mensagem_boas_vindas ?? mensagemBoasVindas).trim() || null,
        notificar_vendas_pdv: overrides?.notificar_vendas_pdv ?? notificarVendasPdv,
        notificar_transbordo: overrides?.notificar_transbordo ?? notificarTransbordo,
        whatsapp_conectado: overrides?.whatsapp_conectado ?? connectionState === 'open',
        updated_at: new Date().toISOString(),
      };

      const {error: upErr} = await supabase
        .from('config_ia_empresas')
        .upsert(fullPayload, {onConflict: 'instancia'});

      if (upErr) {
        if (isSchemaColumnMissingError(upErr)) {
          const minimalPayload = {
            owner_id: targetOwnerId,
            instancia: targetInstancia,
            nome_empresa: fullPayload.nome_empresa,
            whatsapp_responsavel: fullPayload.whatsapp_responsavel,
            grupo_transbordo: fullPayload.grupo_transbordo,
          };
          const {error: retryErr} = await supabase
            .from('config_ia_empresas')
            .upsert(minimalPayload, {onConflict: 'instancia'});
          if (retryErr) {
            if (isSchemaColumnMissingError(retryErr)) {
              const corePayload = {
                owner_id: targetOwnerId,
                instancia: targetInstancia,
                grupo_transbordo: fullPayload.grupo_transbordo,
              };
              const {error: coreErr} = await supabase
                .from('config_ia_empresas')
                .upsert(corePayload, {onConflict: 'instancia'});
              if (coreErr) throw coreErr;
            } else {
              throw retryErr;
            }
          }
        } else {
          throw upErr;
        }
      }
    },
    [
      userId,
      ownerId,
      instancia,
      defaultInstancia,
      planoIa,
      avisoTemporario,
      nomeEmpresa,
      whatsappResponsavel,
      grupoTransbordo,
      iaAtiva,
      promptPersonalizado,
      mensagemBoasVindas,
      notificarVendasPdv,
      notificarTransbordo,
      connectionState,
    ],
  );

  const checkLiveConnectionState = useCallback(
    async (silent = false) => {
      if (!instancia) return;
      if (!silent) setCheckingState(true);
      try {
        const headers = await getAuthHeaders();
        const resp = await fetch(
          `/api/evolution/instance/connectionState/${encodeURIComponent(instancia)}`,
          {headers},
        );
        if (!resp.ok) return;
        const json = (await resp.json()) as Record<string, unknown>;
        const st = extractConnectionState(json);
        if (st === 'open') {
          setConnectionState('open');
        } else if (st === 'connecting') {
          setConnectionState('connecting');
        } else {
          setConnectionState('close');
        }
      } catch {
        // Ignore network check error during silent mount check
      } finally {
        if (!silent) setCheckingState(false);
      }
    },
    [instancia, getAuthHeaders],
  );

  useEffect(() => {
    if (temAtendenteIa) {
      checkLiveConnectionState(true);
    }
  }, [temAtendenteIa, checkLiveConnectionState]);

  const stopPolling = useCallback(() => {
    if (pollingRef.current !== null) {
      window.clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopPolling();
    };
  }, [stopPolling]);

  const createNotificationGroupIfNeeded = useCallback(
    async (currentGrupo: string, currentPhone: string): Promise<string> => {
      const hasGroup = currentGrupo.trim().includes('@g.us');
      const numeroResponsavelLimpo = currentPhone.replace(/\D/g, '');
      if (hasGroup || !numeroResponsavelLimpo) {
        return currentGrupo;
      }

      setCreatingGroup(true);
      try {
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
        const headers = await getAuthHeaders();
        const resp = await fetch(
          `/api/evolution/group/create/${encodeURIComponent(instancia)}`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              subject: `Notificações IA - ${nomeEmpresa.trim() || 'Loja'}`,
              description: 'Grupo automático de alertas de vendas PDV e transbordo.',
              participants: [numeroResponsavelLimpo],
            }),
          },
        );
        const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
        if (!resp.ok) {
          throw new Error(
            (data.error as string) ||
              (data.message as string) ||
              'Não foi possível criar o grupo automático de notificações.',
          );
        }
        const jid = extractGroupJid(data);
        if (jid) {
          setGrupoTransbordo(jid);
          return jid;
        }
        return currentGrupo;
      } finally {
        setCreatingGroup(false);
      }
    },
    [instancia, nomeEmpresa, getAuthHeaders],
  );

  const handleConnectionOpened = useCallback(async () => {
    if (handlingOpenRef.current) return;
    handlingOpenRef.current = true;
    stopPolling();
    setQrModalOpen(false);
    setConnectionState('open');
    setError(null);

    try {
      let nextGrupo = grupoTransbordo;
      const numeroLimpo = whatsappResponsavel.replace(/\D/g, '');

      if (!nextGrupo.includes('@g.us') && numeroLimpo) {
        setFeedback('WhatsApp conectado! Criando grupo automático de notificações...');
        try {
          nextGrupo = await createNotificationGroupIfNeeded(nextGrupo, numeroLimpo);
        } catch (groupErr) {
          setError(
            `WhatsApp conectado, mas houve um aviso ao criar o grupo automático: ${extractErrorMessage(
              groupErr,
            )}`,
          );
        }
      }

      await upsertConfigIa({
        instancia,
        grupo_transbordo: nextGrupo,
        whatsapp_responsavel: numeroLimpo,
        whatsapp_conectado: true,
      });
      await onRefresh();
      setFeedback(
        nextGrupo.includes('@g.us')
          ? 'WhatsApp conectado e Grupo de Notificações vinculado com sucesso!'
          : 'WhatsApp conectado e configurações salvas!',
      );
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      handlingOpenRef.current = false;
    }
  }, [
    stopPolling,
    grupoTransbordo,
    whatsappResponsavel,
    createNotificationGroupIfNeeded,
    upsertConfigIa,
    instancia,
    onRefresh,
  ]);

  const startConnectionPolling = useCallback(() => {
    stopPolling();
    pollingRef.current = window.setInterval(async () => {
      try {
        const headers = await getAuthHeaders();
        const resp = await fetch(
          `/api/evolution/instance/connectionState/${encodeURIComponent(instancia)}`,
          {headers},
        );
        if (!resp.ok) return;
        const json = (await resp.json()) as Record<string, unknown>;
        const state = extractConnectionState(json);
        if (state === 'open') {
          await handleConnectionOpened();
        } else if (state === 'connecting') {
          setQrStatusText('Conectando sessão ao WhatsApp...');
        }
      } catch {
        // Keep polling on transient failures
      }
    }, 3000);
  }, [stopPolling, getAuthHeaders, instancia, handleConnectionOpened]);

  const handleOpenQrConnectModal = async () => {
    setError(null);
    setFeedback(null);
    setQrError(null);
    setQrCodeBase64(null);
    setPairingCode(null);
    setQrStatusText('Gerando instância e QR Code na Evolution API...');
    setQrModalOpen(true);
    setQrLoading(true);
    handlingOpenRef.current = false;

    try {
      // Save current settings before/alongside connecting so owner_id + instancia exist
      await upsertConfigIa().catch(() => undefined);

      const headers = await getAuthHeaders();
      const resp = await fetch('/api/evolution/instance/create', {
        method: 'POST',
        headers,
        body: JSON.stringify({instanceName: instancia}),
      });
      const json = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      if (!resp.ok) {
        throw new Error(
          (json.error as string) ||
            (json.message as string) ||
            'Não foi possível iniciar a conexão com a Evolution API.',
        );
      }

      const initialState = extractConnectionState(json);
      if (initialState === 'open') {
        await handleConnectionOpened();
        return;
      }

      let qr = extractQrBase64(json);
      let pairing = extractPairingCode(json);

      if (!qr) {
        const connectResp = await fetch(
          `/api/evolution/instance/connect/${encodeURIComponent(instancia)}`,
          {headers},
        );
        const connectJson = (await connectResp.json().catch(() => ({}))) as Record<string, unknown>;
        if (extractConnectionState(connectJson) === 'open') {
          await handleConnectionOpened();
          return;
        }
        qr = extractQrBase64(connectJson);
        pairing = pairing || extractPairingCode(connectJson);
      }

      if (qr) {
        setQrCodeBase64(qr);
        setPairingCode(pairing);
        setQrStatusText('Escaneie o QR Code no WhatsApp do aparelho (verificando a cada 3s)...');
      } else {
        setQrStatusText('Instância iniciada. Aguardando leitura ou clique em Atualizar QR Code.');
      }

      startConnectionPolling();
    } catch (err) {
      setQrError(extractErrorMessage(err));
    } finally {
      setQrLoading(false);
    }
  };

  const handleRefreshQrCode = async () => {
    setQrLoading(true);
    setQrError(null);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(
        `/api/evolution/instance/connect/${encodeURIComponent(instancia)}`,
        {headers},
      );
      const json = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      if (!resp.ok) {
        throw new Error((json.error as string) || 'Erro ao atualizar QR Code.');
      }
      if (extractConnectionState(json) === 'open') {
        await handleConnectionOpened();
        return;
      }
      const qr = extractQrBase64(json);
      if (qr) {
        setQrCodeBase64(qr);
        setPairingCode(extractPairingCode(json));
      }
    } catch (err) {
      setQrError(extractErrorMessage(err));
    } finally {
      setQrLoading(false);
    }
  };

  const handleDisconnectWhatsApp = async () => {
    setDisconnecting(true);
    setError(null);
    setFeedback(null);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(
        `/api/evolution/instance/logout/${encodeURIComponent(instancia)}`,
        {
          method: 'DELETE',
          headers,
        },
      );
      const json = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      if (!resp.ok) {
        throw new Error((json.error as string) || 'Não foi possível desconectar a instância.');
      }
      setConnectionState('close');
      await upsertConfigIa({whatsapp_conectado: false});
      await onRefresh();
      setFeedback('WhatsApp desconectado com sucesso.');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setDisconnecting(false);
    }
  };

  const handleManualCreateGroup = async () => {
    const cleanPhone = whatsappResponsavel.replace(/\D/g, '');
    if (!cleanPhone) {
      setError('Preencha o campo WhatsApp do Responsável / Loja (com DDD) para criar o grupo.');
      return;
    }
    setError(null);
    setFeedback(null);
    try {
      const nextGrupo = await createNotificationGroupIfNeeded(grupoTransbordo, cleanPhone);
      await upsertConfigIa({
        grupo_transbordo: nextGrupo,
        whatsapp_responsavel: cleanPhone,
        whatsapp_conectado: connectionState === 'open',
      });
      await onRefresh();
      setFeedback('Grupo de Notificações vinculado com sucesso!');
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBlocked) return;
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      await upsertConfigIa();
      await onRefresh();
      setFeedback('Configurações do Atendimento IA salvas no Supabase!');
      window.setTimeout(() => setFeedback(null), 3500);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleUpgradeToProIa = async () => {
    setUpgradeLoading(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await createMercadoPagoCheckout({
        planCode: 'APP_PRO_IA',
        ownerId: ownerId || userId,
        assinatura,
      });
      setUpgradeCheckoutUrl(res.checkoutUrl);
      openExternalCheckoutLink(res.checkoutUrl);
      setFeedback(
        'Checkout do Plano 2 (Gestão + Atendimento IA) aberto! Após o pagamento, clique em "Já paguei / Verificar Liberação".',
      );
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setUpgradeLoading(false);
    }
  };

  const handleVerifyUpgradePayment = async () => {
    setVerifyingPayment(true);
    setError(null);
    setFeedback(null);
    try {
      const result = await verifyMercadoPagoPayment(ownerId || userId);
      await onRefresh();
      setFeedback(result.message);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setVerifyingPayment(false);
    }
  };

  const handleSaveAvisoTemporario = async () => {
    if (isBlocked) return;
    setSavingAviso(true);
    setError(null);
    setFeedback(null);
    try {
      await upsertConfigIa({aviso_temporario: avisoTemporario});
      await onRefresh();
      setFeedback('Mural de Avisos do Dia atualizado! A IA já considera este recado no WhatsApp.');
      window.setTimeout(() => setFeedback(null), 3500);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSavingAviso(false);
    }
  };

  const handleClearAvisoTemporario = async () => {
    if (isBlocked) return;
    setSavingAviso(true);
    setError(null);
    setFeedback(null);
    try {
      setAvisoTemporario('');
      await upsertConfigIa({aviso_temporario: ''});
      await onRefresh();
      setFeedback('Mural de Avisos do Dia limpo com sucesso.');
      window.setTimeout(() => setFeedback(null), 3500);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSavingAviso(false);
    }
  };

  const isConnected = connectionState === 'open';
  const hasGroupLinked = grupoTransbordo.trim().includes('@g.us');
  const friendlyPlanName = getFriendlySaasPlanName(assinatura, configIa);
  const supportUrl = buildSupportWhatsAppUrl(config, assinatura);

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Banner SQL se tabela config_ia_empresas ainda não existir */}
      {configIaLoadError && (
        <div className="rounded-2xl border-2 border-[#0F172A] bg-white p-4 text-xs text-[#0F172A] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Database className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-[#0F172A]">
                Tabela config_ia_empresas aguardando criação/atualização no Supabase
              </p>
              <p className="mt-0.5 text-zinc-700">{configIaLoadError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSqlModalOpen(true)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Abrir Script SQL
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border-2 border-[#0F172A] bg-white px-4 py-3 text-xs text-[#0F172A] flex items-center justify-between gap-2">
          <span className="font-medium">{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer p-1">
            <X className="w-4 h-4 text-[#0F172A]" />
          </button>
        </div>
      )}

      {feedback && (
        <div className="rounded-xl border border-[#2563EB] bg-blue-50 px-4 py-3 text-xs font-semibold text-[#0F172A] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#2563EB] shrink-0" />
            <span>{feedback}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer p-1">
            <X className="w-4 h-4 text-[#2563EB]" />
          </button>
        </div>
      )}

      {/* TELA DE BLOQUEIO / UPGRADE (PLANO 1 OU ASSINATURA BLOQUEADA) */}
      {!temAtendenteIa ? (
        <section className="rounded-2xl border-2 border-[#0F172A] bg-white overflow-hidden shadow-sm">
          <div className="bg-[#0F172A] text-white p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="flex items-start gap-4">
              <div className="w-14 h-14 rounded-2xl bg-[#2563EB] text-white flex items-center justify-center shrink-0">
                <Lock className="w-7 h-7" />
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-blue-400">
                  Plano Atual: {friendlyPlanName}
                </p>
                <h2 className="text-xl sm:text-2xl font-display font-bold text-white mt-1">
                  Ative sua Atendente Virtual IA 24h no WhatsApp
                </h2>
                <p className="text-xs sm:text-sm text-blue-100 mt-1.5 max-w-2xl">
                  {isBlocked
                    ? 'Sua assinatura está vencida ou bloqueada no momento. Regularize para o Plano 2 (Gestão + Atendimento IA) para liberar o WhatsApp Automático e todas as funções do sistema.'
                    : 'Você está no Plano 1 (Gestão Essencial). Faça o upgrade para o Plano 2: Gestão + Atendimento IA (Completo) e automatize seu WhatsApp 24 horas por dia.'}
                </p>
              </div>
            </div>
            <div className="rounded-xl border border-blue-500/40 bg-white/10 px-4 py-3 text-left md:text-right shrink-0">
              <p className="text-[11px] text-blue-200 uppercase font-semibold">Plano 2 Completo</p>
              <p className="text-xl font-display font-extrabold text-white tabular-nums">
                R$ 149,90<span className="text-xs font-normal text-blue-200">/mês</span>
              </p>
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                {
                  title: 'Consulta Automática de OS',
                  desc: 'Seus clientes consultam o andamento e o valor das Ordens de Serviço direto pelo WhatsApp sem ocupar sua equipe.',
                },
                {
                  title: 'Consulta de Peças e Estoque',
                  desc: 'A IA verifica peças disponíveis em estoque e informa valores e disponibilidade em segundos.',
                },
                {
                  title: 'Agendamento Automático de Visitas',
                  desc: 'Agenda visitas técnicas automaticamente respeitando a janela de 13:30 às 17:30 e o intervalo de 1h30.',
                },
                {
                  title: 'Mural de Avisos do Dia + Grupo PDV',
                  desc: 'Publique recados urgentes do dia para a IA avisar os clientes e receba alertas de vendas e transbordo no grupo.',
                },
              ].map((benefit) => (
                <div
                  key={benefit.title}
                  className="rounded-xl border border-blue-200 bg-white p-4 flex items-start gap-3"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shrink-0 mt-0.5">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#0F172A]">{benefit.title}</h3>
                    <p className="text-xs text-zinc-700 mt-1">{benefit.desc}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 pt-2 border-t border-blue-100">
              <button
                type="button"
                disabled={upgradeLoading}
                onClick={handleUpgradeToProIa}
                className="min-h-[48px] inline-flex items-center justify-center gap-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 px-6 py-3 text-xs sm:text-sm font-bold text-white cursor-pointer shadow-xs"
              >
                {upgradeLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Bot className="w-4 h-4" />
                )}
                <span>Ativar Atendente IA no WhatsApp — R$ 149,90/mês</span>
                <ExternalLink className="w-4 h-4" />
              </button>

              {upgradeCheckoutUrl && (
                <a
                  href={upgradeCheckoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] hover:bg-black px-5 py-3 text-xs font-bold text-white"
                >
                  <span>Abrir Link Mercado Pago</span>
                  <ExternalLink className="w-3.5 h-3.5 text-blue-400" />
                </a>
              )}

              <button
                type="button"
                disabled={verifyingPayment}
                onClick={handleVerifyUpgradePayment}
                className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border-2 border-[#2563EB] bg-white hover:bg-blue-50 disabled:opacity-60 px-4 py-2.5 text-xs font-bold text-[#2563EB] cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${verifyingPayment ? 'animate-spin' : ''}`} />
                <span>{verifyingPayment ? 'Verificando...' : 'Já paguei / Verificar Liberação'}</span>
              </button>

              <a
                href={supportUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-white hover:bg-blue-50 px-4 py-2.5 text-xs font-semibold text-[#0F172A]"
              >
                <MessageCircle className="w-4 h-4 text-[#2563EB]" />
                <span>Suporte via WhatsApp</span>
              </a>

              <button
                type="button"
                onClick={() => setSqlModalOpen(true)}
                className="min-h-[48px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-white hover:bg-blue-50 px-4 py-2.5 text-xs font-semibold text-[#2563EB] cursor-pointer sm:ml-auto"
              >
                <Database className="w-4 h-4" />
                <span>SQL Supabase</span>
              </button>
            </div>
          </div>
        </section>
      ) : (
        <>
          {/* Cabeçalho Principal (Branco / Preto / Azul) */}
          <div className="rounded-2xl border border-blue-200 bg-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
            <div className="flex items-start sm:items-center gap-3.5">
              <div className="w-12 h-12 rounded-xl bg-[#2563EB] text-white flex items-center justify-center shrink-0">
                <Bot className="w-6 h-6" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-display font-bold text-[#0F172A]">
                    Atendente IA (WhatsApp)
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold border ${
                      iaAtiva
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-[#0F172A] text-white border-[#0F172A]'
                    }`}
                  >
                    {iaAtiva ? 'IA Ativa' : 'IA Pausada'}
                  </span>
                </div>
                <p className="text-xs text-zinc-700 mt-0.5">
                  {friendlyPlanName} · Conecte seu WhatsApp via QR Code, gerencie o Mural de Avisos do Dia e configure a IA.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIaAtiva((prev) => !prev)}
                className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer border transition-colors ${
                  iaAtiva
                    ? 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white border-[#2563EB]'
                    : 'bg-[#0F172A] hover:bg-black text-white border-[#0F172A]'
                }`}
              >
                {iaAtiva ? 'Atendimento IA: Ligado' : 'Atendimento IA: Pausado'}
              </button>
              <button
                type="button"
                onClick={() => setSqlModalOpen(true)}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-blue-200 bg-white hover:bg-blue-50 text-xs font-semibold text-[#2563EB] cursor-pointer"
              >
                <Database className="w-4 h-4 text-[#2563EB]" />
                <span>SQL Supabase</span>
              </button>
            </div>
          </div>

          {/* CARD TOPO: MURAL DE AVISOS DO DIA (aviso_temporario) */}
          <section className="rounded-2xl border-2 border-[#0F172A] bg-white p-5 sm:p-6 space-y-4 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#0F172A] text-white flex items-center justify-center shrink-0">
                  <Megaphone className="w-5 h-5 text-blue-400" />
                </div>
                <div>
                  <h3 className="text-base font-display font-bold text-[#0F172A]">
                    Mural de Avisos do Dia
                  </h3>
                  <p className="text-xs text-zinc-700">
                    Recado urgente temporário enviado automaticamente pela Atendente IA aos clientes no WhatsApp.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={savingAviso || isBlocked}
                  onClick={handleClearAvisoTemporario}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#0F172A] bg-white hover:bg-blue-50 disabled:opacity-50 text-xs font-semibold text-[#0F172A] cursor-pointer"
                >
                  <Eraser className="w-3.5 h-3.5 text-[#2563EB]" />
                  <span>Limpar</span>
                </button>
                <button
                  type="button"
                  disabled={savingAviso || isBlocked}
                  onClick={handleSaveAvisoTemporario}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingAviso ? 'Salvando...' : 'Salvar'}</span>
                </button>
              </div>
            </div>

            <textarea
              rows={2}
              value={avisoTemporario}
              onChange={(e) => setAvisoTemporario(e.target.value)}
              placeholder="Ex: Hoje estamos em atendimento externo até 15h. Deixe seu número que retornaremos assim que o técnico chegar."
              className="w-full rounded-xl border border-blue-200 bg-white px-3.5 py-2.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </section>

      {/* CARD: CONEXÃO COM WHATSAPP */}
      <section className="rounded-2xl border-2 border-blue-600 bg-white p-5 sm:p-6 space-y-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-blue-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#0F172A] text-white flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5 text-blue-400" />
            </div>
            <div>
              <h3 className="text-base font-display font-bold text-[#0F172A]">
                Conexão com WhatsApp
              </h3>
              <p className="text-xs text-zinc-700">
                Instância automática:{' '}
                <code className="font-mono font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">
                  {instancia}
                </code>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border ${
                isConnected
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-[#0F172A] text-white border-[#0F172A]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{isConnected ? 'WhatsApp Conectado' : 'Aguardando Conexão'}</span>
            </span>

            {hasGroupLinked && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border border-blue-600 bg-blue-50 text-blue-700">
                <Users className="w-3.5 h-3.5 text-blue-600" />
                <span>Grupo de Notificações Vinculado</span>
              </span>
            )}

            <button
              type="button"
              disabled={checkingState}
              onClick={() => checkLiveConnectionState(false)}
              className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-xs font-semibold text-blue-700 cursor-pointer"
              title="Verificar status da conexão"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingState ? 'animate-spin' : ''}`} />
              <span>Status</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
          <div>
            <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
              WhatsApp do Responsável / Loja (com DDD)
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-blue-600 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={whatsappResponsavel}
                onChange={(e) => setWhatsappResponsavel(e.target.value)}
                placeholder="5574999999999"
                className="w-full min-h-[44px] font-mono pl-9 pr-3.5 py-2 rounded-xl border border-blue-200 bg-white text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <p className="mt-1 text-[11px] text-zinc-600">
              Inclua DDI + DDD (ex: 5574999999999) para criar automaticamente o grupo de notificações ao conectar.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
              Grupo de Transbordo / Alertas (@g.us)
            </label>
            <input
              type="text"
              value={grupoTransbordo}
              onChange={(e) => setGrupoTransbordo(e.target.value)}
              placeholder="Gerado automaticamente após conectar (ex: 120363...@g.us)"
              className="w-full min-h-[44px] font-mono px-3.5 py-2 rounded-xl border border-blue-200 bg-white text-xs text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <p className="mt-1 text-[11px] text-zinc-600">
              {hasGroupLinked
                ? 'Grupo de Notificações Vinculado e salvo no banco de dados.'
                : 'Será preenchido automaticamente 2 segundos após o QR Code conectar.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          {!isConnected ? (
            <button
              type="button"
              disabled={isBlocked}
              onClick={handleOpenQrConnectModal}
              className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white cursor-pointer shadow-xs"
            >
              <QrCode className="w-4 h-4" />
              <span>Gerar QR Code / Conectar WhatsApp</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={isBlocked || disconnecting}
                onClick={handleDisconnectWhatsApp}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] hover:bg-black disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <LogOut className="w-4 h-4 text-blue-400" />
                <span>{disconnecting ? 'Desconectando...' : 'Desconectar'}</span>
              </button>

              {!hasGroupLinked && (
                <button
                  type="button"
                  disabled={isBlocked || creatingGroup}
                  onClick={handleManualCreateGroup}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <Users className="w-4 h-4" />
                  <span>{creatingGroup ? 'Criando Grupo...' : 'Criar Grupo de Notificações'}</span>
                </button>
              )}

              <button
                type="button"
                disabled={isBlocked}
                onClick={handleOpenQrConnectModal}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-white hover:bg-blue-50 px-4 py-2 text-xs font-semibold text-blue-700 cursor-pointer"
              >
                <QrCode className="w-4 h-4 text-blue-600" />
                <span>Reconectar / Ver QR Code</span>
              </button>
            </>
          )}
        </div>
      </section>

      {/* FORMULÁRIO DE CONFIGURAÇÃO DO ATENDENTE IA */}
      <form
        onSubmit={handleSaveConfig}
        className="rounded-2xl border border-blue-200 bg-white p-5 sm:p-6 space-y-5 shadow-xs"
      >
        <div className="flex items-center gap-2.5 pb-3 border-b border-blue-100">
          <MessageSquare className="w-5 h-5 text-blue-600" />
          <h3 className="text-base font-display font-bold text-[#0F172A]">
            Configurações do Assistente &amp; Notificações
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#0F172A] mb-1">
              Nome da Empresa (usado no Grupo e Saudação)
            </label>
            <input
              type="text"
              value={nomeEmpresa}
              onChange={(e) => setNomeEmpresa(e.target.value)}
              placeholder="Ex: Realtech / TS Segurança Eletrônica"
              className="w-full min-h-[44px] rounded-xl border border-blue-200 bg-white px-3.5 py-2 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0F172A] mb-1">
              Identificador da Instância (Único)
            </label>
            <input
              type="text"
              readOnly
              value={instancia}
              className="w-full min-h-[44px] font-mono rounded-xl border border-blue-200 bg-blue-50/50 px-3.5 py-2 text-sm text-[#0F172A]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#0F172A] mb-1">
            Mensagem de Boas-Vindas Automática
          </label>
          <textarea
            rows={2}
            value={mensagemBoasVindas}
            onChange={(e) => setMensagemBoasVindas(e.target.value)}
            className="w-full rounded-xl border border-blue-200 bg-white px-3.5 py-2.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#0F172A] mb-1">
            Instruções / Prompt da IA (Regras de Atendimento e Agendamento 13:30–17:30)
          </label>
          <textarea
            rows={4}
            value={promptPersonalizado}
            onChange={(e) => setPromptPersonalizado(e.target.value)}
            className="w-full rounded-xl border border-blue-200 bg-white px-3.5 py-2.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <label className="flex items-center gap-2.5 rounded-xl border border-blue-200 bg-white p-3.5 text-xs font-semibold text-[#0F172A] cursor-pointer">
            <input
              type="checkbox"
              checked={notificarVendasPdv}
              onChange={(e) => setNotificarVendasPdv(e.target.checked)}
              className="w-4 h-4 accent-blue-600"
            />
            <span>Enviar alertas de vendas PDV no Grupo de Notificações</span>
          </label>
          <label className="flex items-center gap-2.5 rounded-xl border border-blue-200 bg-white p-3.5 text-xs font-semibold text-[#0F172A] cursor-pointer">
            <input
              type="checkbox"
              checked={notificarTransbordo}
              onChange={(e) => setNotificarTransbordo(e.target.checked)}
              className="w-4 h-4 accent-blue-600"
            />
            <span>Notificar transbordo humano e novos agendamentos no Grupo</span>
          </label>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={saving || isBlocked}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-6 py-2.5 text-xs sm:text-sm font-semibold text-white cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Salvando...' : 'Salvar Configurações da IA'}</span>
          </button>
        </div>
      </form>
        </>
      )}

      {/* MODAL FLUTUANTE CENTRALIZADO — QR CODE WHATSAPP */}
      {qrModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl border-2 border-[#0F172A] ring-2 ring-blue-600/30 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-blue-100">
              <div className="flex items-center gap-2">
                <QrCode className="w-5 h-5 text-blue-600" />
                <h3 className="text-base font-display font-bold text-[#0F172A]">
                  Conectar WhatsApp — QR Code
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopPolling();
                  setQrModalOpen(false);
                }}
                className="p-1.5 rounded-lg text-[#0F172A] hover:bg-blue-50 cursor-pointer"
                aria-label="Fechar modal QR Code"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-[#0F172A] space-y-1">
              <p>
                Instância:{' '}
                <strong className="font-mono text-blue-700">{instancia}</strong>
              </p>
              <p className="text-zinc-700">{qrStatusText}</p>
            </div>

            {qrError && (
              <div className="rounded-xl border-2 border-[#0F172A] bg-white p-3 text-xs font-medium text-[#0F172A]">
                {qrError}
              </div>
            )}

            <div className="flex flex-col items-center justify-center rounded-2xl border border-blue-200 bg-white p-5 min-h-[260px]">
              {qrLoading ? (
                <div className="flex flex-col items-center gap-3 text-xs font-semibold text-[#0F172A]">
                  <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
                  <span>Gerando QR Code...</span>
                </div>
              ) : qrCodeBase64 ? (
                <div className="flex flex-col items-center gap-3">
                  <img
                    src={qrCodeBase64}
                    alt="QR Code WhatsApp Evolution API"
                    className="w-56 h-56 object-contain rounded-xl border border-blue-200 bg-white p-2"
                  />
                  {pairingCode && (
                    <p className="text-xs font-mono font-bold text-[#0F172A] bg-blue-50 border border-blue-200 px-3 py-1 rounded-lg">
                      Código de pareamento: {pairingCode}
                    </p>
                  )}
                </div>
              ) : (
                <div className="text-center space-y-2 text-xs text-zinc-700">
                  <QrCode className="w-10 h-10 text-blue-600 mx-auto" />
                  <p>QR Code ainda não disponível. Clique em Atualizar QR Code abaixo.</p>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={qrLoading}
                onClick={handleRefreshQrCode}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-blue-600 bg-white hover:bg-blue-50 text-xs font-semibold text-blue-700 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${qrLoading ? 'animate-spin' : ''}`} />
                <span>Atualizar QR Code</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  stopPolling();
                  setQrModalOpen(false);
                }}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-black text-xs font-semibold text-white cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL SQL SUPABASE */}
      {sqlModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4">
          <div className="w-full max-w-3xl rounded-2xl border-2 border-[#0F172A] bg-white p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-blue-100">
              <div>
                <h3 className="text-base font-display font-bold text-[#0F172A]">
                  Script SQL Supabase — Atendimento IA (config_ia_empresas)
                </h3>
                <p className="text-xs text-zinc-700">
                  Seguro para produção: cria ou atualiza <code className="font-mono">config_ia_empresas</code> sem apagar dados.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSqlModalOpen(false)}
                className="p-1.5 rounded-lg text-[#0F172A] hover:bg-blue-50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <pre className="flex-1 overflow-y-auto rounded-xl border border-blue-200 bg-[#0F172A] text-white p-4 text-[11px] font-mono whitespace-pre-wrap">
              {ATENDIMENTO_IA_SQL_SCRIPT}
            </pre>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard?.writeText(ATENDIMENTO_IA_SQL_SCRIPT);
                  setCopiedSql(true);
                  window.setTimeout(() => setCopiedSql(false), 2200);
                }}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <Copy className="w-4 h-4" />
                <span>{copiedSql ? 'SQL Copiado!' : 'Copiar Script SQL'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
