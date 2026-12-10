import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Bot,
  CheckCircle2,
  Copy,
  Database,
  Loader2,
  LogOut,
  MessageSquare,
  Phone,
  QrCode,
  RefreshCw,
  Save,
  ShieldCheck,
  Smartphone,
  Users,
  X,
} from 'lucide-react';
import type {ConfigIaEmpresa, ConfiguracoesOficina} from '../types/database';
import {extractErrorMessage, isSchemaColumnMissingError} from '../lib/formatters';
import {ATENDIMENTO_IA_SQL_SCRIPT} from '../lib/atendimentoIaSql';
import {supabase} from '../lib/supabase';

interface Props {
  userId: string;
  ownerId: string;
  isBlocked: boolean;
  config: ConfiguracoesOficina | null;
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

export const AtendimentoIAView: React.FC<Props> = ({
  userId,
  ownerId,
  isBlocked,
  config,
  configIa,
  configIaLoadError,
  onRefresh,
}) => {
  const defaultInstancia = useMemo(() => {
    const existing = configIa?.instancia?.trim();
    if (existing) return existing;
    const prefix = (userId || ownerId || 'rterp001').slice(0, 8);
    return `empresa_${prefix}`;
  }, [configIa?.instancia, userId, ownerId]);

  const [instancia, setInstancia] = useState(defaultInstancia);
  const [nomeEmpresa, setNomeEmpresa] = useState(
    configIa?.nome_empresa || config?.nome_loja || 'Loja',
  );
  const [whatsappResponsavel, setWhatsappResponsavel] = useState(
    configIa?.whatsapp_responsavel || config?.telefone || '',
  );
  const [grupoTransbordo, setGrupoTransbordo] = useState(configIa?.grupo_transbordo || '');
  const [iaAtiva, setIaAtiva] = useState<boolean>(configIa?.ia_ativa ?? true);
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

  const [saving, setSaving] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sqlModalOpen, setSqlModalOpen] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const pollingRef = useRef<number | null>(null);
  const handlingOpenRef = useRef(false);

  useEffect(() => {
    setInstancia(defaultInstancia);
    if (configIa) {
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

  const upsertConfigIa = useCallback(
    async (overrides?: Partial<ConfigIaEmpresa>) => {
      const targetOwnerId = userId || ownerId;
      const targetInstancia = (overrides?.instancia ?? instancia).trim() || defaultInstancia;
      const targetNomeEmpresa = (overrides?.nome_empresa ?? nomeEmpresa).trim() || 'Loja';
      const targetBoasVindas =
        (overrides?.mensagem_boas_vindas ?? mensagemBoasVindas).trim() || null;
      const targetPromptPers =
        (overrides?.prompt_personalizado ?? promptPersonalizado).trim() || null;

      const promptSistema = [
        `Você é a assistente virtual da ${targetNomeEmpresa}.`,
        targetBoasVindas ? `Apresentação: ${targetBoasVindas}` : '',
        targetPromptPers ? `Instruções: ${targetPromptPers}` : '',
      ]
        .filter(Boolean)
        .join(' ');

      const fullPayload: Record<string, unknown> = {
        owner_id: targetOwnerId,
        instancia: targetInstancia,
        nome_empresa: targetNomeEmpresa,
        whatsapp_responsavel: (overrides?.whatsapp_responsavel ?? whatsappResponsavel).replace(
          /\D/g,
          '',
        ),
        grupo_transbordo: (overrides?.grupo_transbordo ?? grupoTransbordo).trim() || null,
        ia_ativa: overrides?.ia_ativa ?? iaAtiva,
        prompt_personalizado: targetPromptPers,
        mensagem_boas_vindas: targetBoasVindas,
        prompt_sistema: promptSistema,
        notificar_vendas_pdv: overrides?.notificar_vendas_pdv ?? notificarVendasPdv,
        notificar_transbordo: overrides?.notificar_transbordo ?? notificarTransbordo,
        whatsapp_conectado: overrides?.whatsapp_conectado ?? connectionState === 'open',
        updated_at: new Date().toISOString(),
      };

      const {error: upErr} = await supabase
        .from('config_ia_empresas')
        .upsert(fullPayload, {onConflict: 'owner_id'});

      if (upErr) {
        if (isSchemaColumnMissingError(upErr)) {
          const minimalPayload = {
            owner_id: targetOwnerId,
            instancia: targetInstancia,
            nome_empresa: targetNomeEmpresa,
            whatsapp_responsavel: fullPayload.whatsapp_responsavel,
            grupo_transbordo: fullPayload.grupo_transbordo,
          };
          const {error: retryErr} = await supabase
            .from('config_ia_empresas')
            .upsert(minimalPayload, {onConflict: 'owner_id'});
          if (retryErr) throw retryErr;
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
        const {data, error: fnErr} = await supabase.functions.invoke('evolution-proxy', {
          body: {action: 'status', instanceName: instancia},
        });
        if (fnErr || !data) return;
        const st = extractConnectionState(data as Record<string, unknown>);
        if (st === 'open') {
          setConnectionState('open');
        } else if (st === 'connecting') {
          setConnectionState('connecting');
        } else {
          setConnectionState('close');
        }
      } catch {
        // Ignora erro silencioso de rede na verificação inicial
      } finally {
        if (!silent) setCheckingState(false);
      }
    },
    [instancia],
  );

  useEffect(() => {
    checkLiveConnectionState(true);
  }, [checkLiveConnectionState]);

  const stopPolling = useCallback(() => {
    if (pollingRef.current !== null) {
