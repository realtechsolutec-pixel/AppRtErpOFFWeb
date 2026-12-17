export type EvolutionWebhookAction =
  | 'conectar'
  | 'status'
  | 'desconectar'
  | 'listar_grupos'
  | 'criar_grupo';

export interface EvolutionGroupItem {
  id: string;
  subject: string;
}

export interface EvolutionWebhookPayload {
  acao: EvolutionWebhookAction;
  instancia: string;
  owner_id: string;
  nome_grupo?: string;
  participante?: string;
}

export interface EvolutionWebhookResponse {
  ok?: boolean;
  success?: boolean;
  error?: string;
  message?: string;
  conectado?: boolean;
  state?: string;
  status?: string;
  base64?: string;
  qr?: string;
  pairingCode?: string;
  id?: string;
  groupJid?: string;
  grupo_id?: string;
  jid?: string;
  grupos?: unknown[];
  groups?: unknown[];
  qrcode?: string | {base64?: string; pairingCode?: string; code?: string};
  instance?: {state?: string; status?: string; instanceName?: string};
  group?: {id?: string; jid?: string; subject?: string};
  data?: Record<string, unknown> | unknown[];
  [key: string]: unknown;
}

const DEFAULT_N8N_EVOLUTION_WEBHOOK =
  'https://rescuedshark-n8n.cloudfy.live/webhook/evolution-manager';

export function getN8nEvolutionWebhookUrl(): string {
  const configured = (import.meta.env.VITE_N8N_EVOLUTION_WEBHOOK as string | undefined)?.trim();
  return configured || DEFAULT_N8N_EVOLUTION_WEBHOOK;
}

export async function callEvolutionWebhook(
  payload: EvolutionWebhookPayload,
): Promise<EvolutionWebhookResponse | EvolutionWebhookResponse[]> {
  const url = getN8nEvolutionWebhookUrl();

  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const rawText = await resp.text();
  let parsed: unknown = null;
  if (rawText.trim()) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      if (!resp.ok) {
        throw new Error(`Erro HTTP ${resp.status} ao comunicar com o webhook Evolution.`);
      }
      throw new Error('Resposta inválida recebida do servidor n8n/Evolution.');
    }
  }

  // Some n8n workflows wrap a single object inside a 1-element array
  const obj: Record<string, unknown> | null = Array.isArray(parsed)
    ? parsed.length === 1 && parsed[0] && typeof parsed[0] === 'object' && !('subject' in parsed[0])
      ? (parsed[0] as Record<string, unknown>)
      : null
    : parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : null;

  if (!resp.ok) {
    const errMsg =
      (typeof obj?.message === 'string' && obj.message.trim()) ||
      (typeof obj?.error === 'string' && obj.error.trim()) ||
      `Erro na integração WhatsApp (HTTP ${resp.status}).`;
    throw new Error(errMsg);
  }

  if (obj && (obj.success === false || obj.ok === false || (typeof obj.error === 'string' && obj.error.trim()))) {
    const errMsg =
      (typeof obj.message === 'string' && obj.message.trim()) ||
      (typeof obj.error === 'string' && obj.error.trim()) ||
      'A operação no WhatsApp retornou uma falha.';
    throw new Error(errMsg);
  }

  if (Array.isArray(parsed)) {
    return parsed as EvolutionWebhookResponse[];
  }
  return (obj || {}) as EvolutionWebhookResponse;
}

export function isWebhookConnected(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const data = raw as EvolutionWebhookResponse;
  if (data.conectado === true) return true;
  const instState =
    data.instance && typeof data.instance.state === 'string'
      ? data.instance.state.toLowerCase().trim()
      : '';
  const directState = typeof data.state === 'string' ? data.state.toLowerCase().trim() : '';
  const directStatus = typeof data.status === 'string' ? data.status.toLowerCase().trim() : '';
  return instState === 'open' || directState === 'open' || directStatus === 'open';
}

export function extractWebhookConnectionState(raw: unknown): 'open' | 'connecting' | 'close' {
  if (isWebhookConnected(raw)) return 'open';
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'close';
  const data = raw as EvolutionWebhookResponse;
  const instState =
    data.instance && typeof data.instance.state === 'string'
      ? data.instance.state.toLowerCase().trim()
      : '';
  const directState = typeof data.state === 'string' ? data.state.toLowerCase().trim() : '';
  if (instState === 'connecting' || directState === 'connecting') {
    return 'connecting';
  }
  return 'close';
}

export function extractWebhookQrCode(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const data = raw as EvolutionWebhookResponse;
  const qrcodeObj =
    data.qrcode && typeof data.qrcode === 'object' ? data.qrcode : null;

  const candidate =
    qrcodeObj?.base64 ||
    data.base64 ||
    (typeof data.qrcode === 'string' ? data.qrcode : null) ||
    data.qr ||
    null;

  if (typeof candidate === 'string' && candidate.trim().length > 20) {
    const trimmed = candidate.trim();
    return trimmed.startsWith('data:image')
      ? trimmed
      : `data:image/png;base64,${trimmed}`;
  }
  return null;
}

export function extractWebhookPairingCode(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const data = raw as EvolutionWebhookResponse;
  const qrcodeObj =
    data.qrcode && typeof data.qrcode === 'object' ? data.qrcode : null;
  const code = qrcodeObj?.pairingCode ?? data.pairingCode;
  return typeof code === 'string' && code.trim() ? code.trim() : null;
}

export function extractWebhookCreatedGroupId(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const data = raw as EvolutionWebhookResponse;
  const nestedData =
    data.data && typeof data.data === 'object' && !Array.isArray(data.data)
      ? (data.data as Record<string, unknown>)
      : null;

  const candidates = [
    data.id,
    data.groupJid,
    data.grupo_id,
    data.jid,
    data.group?.id,
    data.group?.jid,
    nestedData?.id,
    nestedData?.groupJid,
    nestedData?.grupo_id,
    nestedData?.jid,
  ];

  for (const cand of candidates) {
    if (typeof cand === 'string' && cand.trim()) {
      return cand.trim();
    }
  }
  return null;
}

export function extractWebhookGroups(raw: unknown): EvolutionGroupItem[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (raw && typeof raw === 'object') {
    const obj = raw as EvolutionWebhookResponse;
    if (Array.isArray(obj.grupos)) {
      list = obj.grupos;
    } else if (Array.isArray(obj.groups)) {
      list = obj.groups;
    } else if (Array.isArray(obj.data)) {
      list = obj.data;
    }
  }

  const seen = new Set<string>();
  const result: EvolutionGroupItem[] = [];

  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const rawId = item.id ?? item.jid ?? item.groupJid ?? item.grupo_id;
    if (typeof rawId !== 'string' || !rawId.trim()) continue;
    const id = rawId.trim();
    if (!id.includes('@g.us')) continue;
    if (seen.has(id)) continue;
    seen.add(id);

    const rawSubject = item.subject ?? item.name ?? item.nome ?? id;
    const subject =
      typeof rawSubject === 'string' && rawSubject.trim() ? rawSubject.trim() : id;

    result.push({id, subject});
  }

  return result;
}
