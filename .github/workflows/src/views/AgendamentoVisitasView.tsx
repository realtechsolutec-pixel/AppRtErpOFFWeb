import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  BellRing,
  Bot,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  ExternalLink,
  FilePlus2,
  Flame,
  Lock,
  MapPin,
  MessageCircle,
  Navigation,
  Pencil,
  Phone,
  Plus,
  Search,
  Settings2,
  ShieldAlert,
  Smartphone,
  Trash2,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import type {
  Cliente,
  ConfigAgendamento,
  VisitaTecnica,
  VisitaTecnicaStatus,
} from '../types/database';
import {
  extractErrorMessage,
  formatDate,
  normalizeSearchText,
  todayIsoDate,
} from '../lib/formatters';
import {buildWhatsAppUrl} from '../lib/pdfShare';
import {sanitizeExternalUrl, supabase} from '../lib/supabase';
import {VISITAS_TECNICAS_SQL_SCRIPT} from '../lib/visitasSql';

interface Props {
  isBlocked: boolean;
  clientes: Cliente[];
  configAgendamento: ConfigAgendamento | null;
  visitas: VisitaTecnica[];
  visitasLoadError?: string | null;
  onGenerateOs: (visita: VisitaTecnica) => void;
  onRefresh: () => Promise<void>;
}

const DEFAULT_CONFIG: ConfigAgendamento = {
  id: 1,
  agendamento_ativo: true,
  horario_manha: '13:30 às 17:30',
  horario_tarde: '13:30 às 17:30',
  dias_disponiveis: 'Segunda a Sexta',
  mensagem_status: '',
  updated_at: new Date().toISOString(),
};

const SERVICO_OPTIONS = [
  'Câmeras/CFTV',
  'Portão Eletrônico',
  'Antena/Parabólica',
  'Cerca Elétrica',
  'Rede/Roteador',
  'Eletrodoméstico/Bancada',
  'Outros',
] as const;

const VISITA_STATUS_OPTIONS: VisitaTecnicaStatus[] = [
  'Aguardando Confirmação',
  'Confirmada',
  'A Caminho',
  'Em Atendimento',
  'Concluída',
  'Cancelada',
];

type QuickFilter =
  | 'ATIVAS'
  | 'TODAS'
  | 'AGUARDANDO'
  | 'HOJE'
  | 'ATRASADAS'
  | 'URGENTES'
  | 'CONCLUIDAS'
  | 'CANCELADAS';

const WORKDAY_START_MIN = 13 * 60 + 30; // 13:30
const WORKDAY_END_MIN = 17 * 60 + 30; // 17:30
const BLOCK_DURATION_MIN = 90; // 1h30 dynamic buffer

const AGENDA_SLOTS: string[] = [
  '13:30',
  '14:00',
  '14:30',
  '15:00',
  '15:30',
  '16:00',
  '16:30',
  '17:00',
  '17:30',
];

function minutesToTimeStr(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function parseExactTimeMinutes(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  // Ignore legacy full-shift descriptors that don't denote a specific appointment time
  if (
    /^manh[aã]\s*\(/i.test(trimmed) ||
    /^tarde\s*\(13:30\s*[àa]s\s*17:30\)/i.test(trimmed)
  ) {
    return null;
  }
  const match = trimmed.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

interface DayBooking {
  visit: VisitaTecnica;
  minutes: number;
  timeLabel: string;
}

function getActiveDayBookings(
  visitas: VisitaTecnica[],
  dateIso: string,
  excludeVisitId?: string | null,
): DayBooking[] {
  const result: DayBooking[] = [];
  for (const v of visitas) {
    if (excludeVisitId && v.id === excludeVisitId) continue;
    if (v.data_visita !== dateIso) continue;
    if (v.status === 'Cancelada') continue;
    const mins = parseExactTimeMinutes(v.turno_horario);
    if (mins === null) continue;
    result.push({
      visit: v,
      minutes: mins,
      timeLabel: minutesToTimeStr(mins),
    });
  }
  return result.sort((a, b) => a.minutes - b.minutes);
}

interface SlotAvailability {
  available: boolean;
  isExactBooked: boolean;
  reason?: string;
  shortStatus: string;
  blockingVisit?: VisitaTecnica;
}

function evaluateTimeAvailability(
  candidateMin: number | null,
  dayBookings: DayBooking[],
): SlotAvailability {
  if (candidateMin === null) {
    return {
      available: false,
      isExactBooked: false,
      reason: 'Selecione ou informe um horário válido no formato HH:MM (entre 13:30 e 17:30).',
      shortStatus: 'Inválido',
    };
  }
  if (candidateMin < WORKDAY_START_MIN || candidateMin > WORKDAY_END_MIN) {
    return {
      available: false,
      isExactBooked: false,
      reason: 'Horário fora do expediente de atendimento (13:30 às 17:30).',
      shortStatus: 'Fora do expediente',
    };
  }

  for (const b of dayBookings) {
    if (candidateMin === b.minutes) {
      return {
        available: false,
        isExactBooked: true,
        blockingVisit: b.visit,
        reason: `Horário ocupado por ${b.visit.cliente_nome} (${b.timeLabel}).`,
        shortStatus: `Ocupado · ${b.visit.cliente_nome}`,
      };
    }
    if (candidateMin > b.minutes && candidateMin < b.minutes + BLOCK_DURATION_MIN) {
      const nextFree = minutesToTimeStr(b.minutes + BLOCK_DURATION_MIN);
      return {
        available: false,
        isExactBooked: false,
        blockingVisit: b.visit,
        reason: `Bloqueado pela regra de 1h30 após a visita das ${b.timeLabel} (${b.visit.cliente_nome}). Próximo horário livre após este atendimento: ${nextFree}.`,
        shortStatus: `Bloqueado até ${nextFree}`,
      };
    }
    if (candidateMin < b.minutes && b.minutes - candidateMin < BLOCK_DURATION_MIN) {
      return {
        available: false,
        isExactBooked: false,
        blockingVisit: b.visit,
        reason: `Necessário intervalo mínimo de 1h30 antes da visita marcada às ${b.timeLabel} (${b.visit.cliente_nome}).`,
        shortStatus: `Antecedência < 1h30 (${b.timeLabel})`,
      };
    }
  }

  return {
    available: true,
    isExactBooked: false,
    shortStatus: 'Livre',
  };
}

function findFirstAvailableSlot(dayBookings: DayBooking[]): string {
  for (const slot of AGENDA_SLOTS) {
    const mins = parseExactTimeMinutes(slot);
    if (evaluateTimeAvailability(mins, dayBookings).available) {
      return slot;
    }
  }
  return AGENDA_SLOTS[0];
}

function getWeekendWarning(isoDate: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const d = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  const day = d.getDay();
  if (day === 0) return 'Atenção: a data selecionada cai em um Domingo.';
  if (day === 6) return 'Atenção: a data selecionada cai em um Sábado (verifique os dias disponíveis).';
  return null;
}

function isVisitOverdue(v: VisitaTecnica, todayStr: string): boolean {
  if (!v.data_visita) return false;
  if (v.status === 'Concluída' || v.status === 'Cancelada') return false;
  return v.data_visita < todayStr;
}

function getStatusTextClass(status: VisitaTecnicaStatus): string {
  switch (status) {
    case 'Aguardando Confirmação':
      return 'border-blue-300 bg-blue-50 text-[#0F172A]';
    case 'Confirmada':
      return 'border-blue-600 bg-white text-blue-700';
    case 'A Caminho':
    case 'Em Atendimento':
      return 'border-blue-600 bg-blue-600 text-white';
    case 'Concluída':
      return 'border-[#0F172A] bg-[#0F172A] text-white';
    case 'Cancelada':
      return 'border-[#0F172A] bg-white text-[#0F172A]';
    default:
      return 'border-blue-200 bg-white text-[#0F172A]';
  }
}

function buildConfirmationWhatsAppUrl(v: VisitaTecnica): string {
  const msg = `Olá ${v.cliente_nome}, aqui é o suporte da Realtech! Sua visita técnica para o dia ${formatDate(v.data_visita)} às ${v.turno_horario} está CONFIRMADA! Qualquer dúvida é só chamar.`;
  return buildWhatsAppUrl(v.cliente_telefone, msg);
}

function buildOnTheWayWhatsAppUrl(v: VisitaTecnica): string {
  const msg = `Olá ${v.cliente_nome}, aqui é o técnico da Realtech / TS Segurança Eletrônica! Estou a caminho do endereço ${v.endereco} para realizar sua visita técnica (${v.tipo_servico}).`;
  return buildWhatsAppUrl(v.cliente_telefone, msg);
}

function buildMapsUrl(v: VisitaTecnica): string {
  const safeCustom = sanitizeExternalUrl(v.link_maps);
  if (safeCustom) return safeCustom;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.endereco)}`;
}

export const AgendamentoVisitasView: React.FC<Props> = ({
  isBlocked,
  clientes,
  configAgendamento,
  visitas,
  visitasLoadError,
  onGenerateOs,
  onRefresh,
}) => {
  const effectiveConfig = configAgendamento || DEFAULT_CONFIG;
  const todayStr = todayIsoDate();

  // Visual Agenda Date on Main Screen
  const [agendaDate, setAgendaDate] = useState(todayIsoDate());

  // Availability editing states
  const [editingAvail, setEditingAvail] = useState(false);
  const [availTarde, setAvailTarde] = useState(effectiveConfig.horario_tarde || '13:30 às 17:30');
  const [availDias, setAvailDias] = useState(effectiveConfig.dias_disponiveis);
  const [availMsg, setAvailMsg] = useState(effectiveConfig.mensagem_status || '');
  const [savingAvail, setSavingAvail] = useState(false);
  const [availFeedback, setAvailFeedback] = useState<string | null>(null);
  const [availError, setAvailError] = useState<string | null>(null);

  // Filters
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('ATIVAS');
  const [origemFilter, setOrigemFilter] = useState<'TODAS' | 'WhatsApp IA' | 'Aplicativo'>('TODAS');
  const [search, setSearch] = useState('');

  // Realtime toast & confirmation WhatsApp prompt
  const [realtimeToast, setRealtimeToast] = useState<VisitaTecnica | null>(null);
  const [confirmedPromptVisit, setConfirmedPromptVisit] = useState<VisitaTecnica | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyVisitId, setBusyVisitId] = useState<string | null>(null);

  // SQL helper drawer
  const [showSqlModal, setShowSqlModal] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  // Create / Edit Visit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<VisitaTecnica | null>(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const modalCardRef = useRef<HTMLDivElement>(null);

  const [clienteId, setClienteId] = useState('');
  const [clienteNome, setClienteNome] = useState('');
  const [clienteTelefone, setClienteTelefone] = useState('');
  const [clientSuggestionsOpen, setClientSuggestionsOpen] = useState(false);
  const [origem, setOrigem] = useState<'Aplicativo' | 'WhatsApp IA'>('Aplicativo');
  const [dataVisita, setDataVisita] = useState(todayIsoDate());
  const [horarioEscolhido, setHorarioEscolhido] = useState('13:30');
  const [tipoServico, setTipoServico] = useState<string>('Câmeras/CFTV');
  const [endereco, setEndereco] = useState('');
  const [pontoReferencia, setPontoReferencia] = useState('');
  const [linkMaps, setLinkMaps] = useState('');
  const [recadoCliente, setRecadoCliente] = useState('');
  const [checklistMateriais, setChecklistMateriais] = useState('');
  const [prioridade, setPrioridade] = useState<'Normal' | 'Urgente'>('Normal');
  const [status, setStatus] = useState<VisitaTecnicaStatus>('Aguardando Confirmação');

  // Reschedule / Reject Modal
  const [rescheduleVisit, setRescheduleVisit] = useState<VisitaTecnica | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState(todayIsoDate());
  const [rescheduleHorario, setRescheduleHorario] = useState('13:30');
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);
  const [savingReschedule, setSavingReschedule] = useState(false);

  useEffect(() => {
    if (!editingAvail) {
      setAvailTarde(effectiveConfig.horario_tarde || '13:30 às 17:30');
      setAvailDias(effectiveConfig.dias_disponiveis);
      setAvailMsg(effectiveConfig.mensagem_status || '');
    }
  }, [effectiveConfig, editingAvail]);

  // Dedicated Realtime listener for instant WhatsApp IA toast notifications
  useEffect(() => {
    const channel = supabase
      .channel('visitas-tecnicas-alerts')
      .on(
        'postgres_changes',
        {event: 'INSERT', schema: 'public', table: 'visitas_tecnicas'},
        (payload) => {
          const novo = payload.new as VisitaTecnica;
          if (novo && novo.id) {
            setRealtimeToast(novo);
          }
          onRefresh();
        },
      )
      .on(
        'postgres_changes',
        {event: 'UPDATE', schema: 'public', table: 'visitas_tecnicas'},
        () => {
          onRefresh();
        },
      )
      .on(
        'postgres_changes',
        {event: '*', schema: 'public', table: 'config_agendamento'},
        () => {
          onRefresh();
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [onRefresh]);

  const metrics = useMemo(() => {
    const aguardando = visitas.filter((v) => v.status === 'Aguardando Confirmação').length;
    const confirmadasHojeList = visitas.filter(
      (v) =>
        v.data_visita === todayStr &&
        v.status !== 'Concluída' &&
        v.status !== 'Cancelada',
    );
    const proximasList = visitas
      .filter(
        (v) =>
          v.data_visita > todayStr &&
          v.status !== 'Concluída' &&
          v.status !== 'Cancelada',
      )
      .sort((a, b) => a.data_visita.localeCompare(b.data_visita));
    const atrasadas = visitas.filter((v) => isVisitOverdue(v, todayStr)).length;
    const urgentes = visitas.filter(
      (v) =>
        v.prioridade === 'Urgente' &&
        v.status !== 'Concluída' &&
        v.status !== 'Cancelada',
    ).length;
    const concluidas = visitas.filter((v) => v.status === 'Concluída').length;
    return {
      aguardando,
      confirmadasHoje: confirmadasHojeList.length,
      hojeList: confirmadasHojeList,
      proximasList,
      atrasadas,
      urgentes,
      concluidas,
    };
  }, [visitas, todayStr]);

  const agendaDayBookings = useMemo(
    () => getActiveDayBookings(visitas, agendaDate),
    [visitas, agendaDate],
  );

  const modalDayBookings = useMemo(
    () => getActiveDayBookings(visitas, dataVisita, editing?.id),
    [visitas, dataVisita, editing?.id],
  );

  const modalSelectedEval = useMemo(
    () => evaluateTimeAvailability(parseExactTimeMinutes(horarioEscolhido), modalDayBookings),
    [horarioEscolhido, modalDayBookings],
  );

  const rescheduleDayBookings = useMemo(
    () => getActiveDayBookings(visitas, rescheduleDate, rescheduleVisit?.id),
    [visitas, rescheduleDate, rescheduleVisit?.id],
  );

  const rescheduleSelectedEval = useMemo(
    () => evaluateTimeAvailability(parseExactTimeMinutes(rescheduleHorario), rescheduleDayBookings),
    [rescheduleHorario, rescheduleDayBookings],
  );

  const filteredVisitas = useMemo(() => {
    const q = normalizeSearchText(search);
    return visitas.filter((v) => {
      if (origemFilter !== 'TODAS' && v.origem !== origemFilter) return false;

      if (quickFilter === 'ATIVAS') {
        if (v.status === 'Concluída' || v.status === 'Cancelada') return false;
      } else if (quickFilter === 'AGUARDANDO') {
        if (v.status !== 'Aguardando Confirmação') return false;
      } else if (quickFilter === 'HOJE') {
        if (
          v.data_visita !== todayStr ||
          v.status === 'Concluída' ||
          v.status === 'Cancelada'
        ) {
          return false;
        }
      } else if (quickFilter === 'ATRASADAS') {
        if (!isVisitOverdue(v, todayStr)) return false;
      } else if (quickFilter === 'URGENTES') {
        if (v.prioridade !== 'Urgente' || v.status === 'Concluída' || v.status === 'Cancelada') {
          return false;
        }
      } else if (quickFilter === 'CONCLUIDAS') {
        if (v.status !== 'Concluída') return false;
      } else if (quickFilter === 'CANCELADAS') {
        if (v.status !== 'Cancelada') return false;
      }

      if (!q) return true;
      return (
        normalizeSearchText(v.cliente_nome).includes(q) ||
        normalizeSearchText(v.cliente_telefone).includes(q) ||
        normalizeSearchText(v.endereco).includes(q) ||
        normalizeSearchText(v.tipo_servico).includes(q) ||
        normalizeSearchText(v.recado_cliente).includes(q) ||
        normalizeSearchText(v.turno_horario).includes(q)
      );
    });
  }, [visitas, origemFilter, quickFilter, search, todayStr]);

  const autocompleteClientes = useMemo(() => {
    const q = normalizeSearchText(clienteNome);
    const digits = clienteNome.replace(/\D/g, '');
    if (!q && !digits) return clientes.slice(0, 8);
    return clientes
      .filter((c) => {
        const nameMatch = q && normalizeSearchText(c.nome).includes(q);
        const phoneMatch =
          digits.length >= 3 && (c.telefone || '').replace(/\D/g, '').includes(digits);
        return Boolean(nameMatch || phoneMatch);
      })
      .slice(0, 8);
  }, [clientes, clienteNome]);

  const handleToggleAgendamentoAtivo = async () => {
    setSavingAvail(true);
    setAvailError(null);
    setAvailFeedback(null);
    try {
      const nextActive = !effectiveConfig.agendamento_ativo;
      const payload = {
        id: 1,
        agendamento_ativo: nextActive,
        horario_manha: '13:30 às 17:30',
        horario_tarde: effectiveConfig.horario_tarde || '13:30 às 17:30',
        dias_disponiveis: effectiveConfig.dias_disponiveis || 'Segunda a Sexta',
        mensagem_status: effectiveConfig.mensagem_status || '',
        updated_at: new Date().toISOString(),
      };
      const {error: upErr} = await supabase
        .from('config_agendamento')
        .upsert(payload, {onConflict: 'id'});
      if (upErr) throw upErr;
      setAvailFeedback(
        nextActive
          ? 'Agendamento liberado para o aplicativo e WhatsApp IA!'
          : 'Atendimento de visitas pausado em tempo real!',
      );
      await onRefresh();
    } catch (err) {
      setAvailError(extractErrorMessage(err));
    } finally {
      setSavingAvail(false);
    }
  };

  const handleSaveAvailability = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAvail(true);
    setAvailError(null);
    setAvailFeedback(null);
    try {
      const payload = {
        id: 1,
        agendamento_ativo: effectiveConfig.agendamento_ativo,
        horario_manha: availTarde.trim() || '13:30 às 17:30',
        horario_tarde: availTarde.trim() || '13:30 às 17:30',
        dias_disponiveis: availDias.trim() || 'Segunda a Sexta',
        mensagem_status: availMsg.trim(),
        updated_at: new Date().toISOString(),
      };
      const {error: upErr} = await supabase
        .from('config_agendamento')
        .upsert(payload, {onConflict: 'id'});
      if (upErr) throw upErr;
      setEditingAvail(false);
      setAvailFeedback('Disponibilidade atualizada!');
      await onRefresh();
    } catch (err) {
      setAvailError(extractErrorMessage(err));
    } finally {
      setSavingAvail(false);
    }
  };

  const openCreateModal = (presetDate?: string, presetTime?: string) => {
    if (!effectiveConfig.agendamento_ativo) {
      setActionError(
        'O agendamento está pausado no momento. Ative a chave "Agendamento Liberado" no painel acima para registrar novas visitas.',
      );
      return;
    }
    const targetDate = presetDate || agendaDate || todayIsoDate();
    const bookings = getActiveDayBookings(visitas, targetDate);
    const initialSlot = presetTime || findFirstAvailableSlot(bookings);

    setEditing(null);
    setClienteId('');
    setClienteNome('');
    setClienteTelefone('');
    setClientSuggestionsOpen(false);
    setOrigem('Aplicativo');
    setDataVisita(targetDate);
    setHorarioEscolhido(initialSlot);
    setTipoServico('Câmeras/CFTV');
    setEndereco('');
    setPontoReferencia('');
    setLinkMaps('');
    setRecadoCliente('');
    setChecklistMateriais('');
    setPrioridade('Normal');
    setStatus('Aguardando Confirmação');
    setModalError(null);
    setModalOpen(true);
  };

  const openEditModal = (v: VisitaTecnica) => {
    const parsedMin = parseExactTimeMinutes(v.turno_horario);
    setEditing(v);
    setClienteId(v.cliente_id || '');
    setClienteNome(v.cliente_nome);
    setClienteTelefone(v.cliente_telefone);
    setClientSuggestionsOpen(false);
    setOrigem(v.origem === 'WhatsApp IA' ? 'WhatsApp IA' : 'Aplicativo');
    setDataVisita(v.data_visita);
    setHorarioEscolhido(parsedMin !== null ? minutesToTimeStr(parsedMin) : '13:30');
    setTipoServico(v.tipo_servico || 'Outros');
    setEndereco(v.endereco);
    setPontoReferencia(v.ponto_referencia || '');
    setLinkMaps(v.link_maps || '');
    setRecadoCliente(v.recado_cliente || '');
    setChecklistMateriais(v.checklist_materiais || '');
    setPrioridade(v.prioridade === 'Urgente' ? 'Urgente' : 'Normal');
    setStatus(v.status);
    setModalError(null);
    setModalOpen(true);
  };

  const handleSelectCliente = (c: Cliente) => {
    setClienteId(c.id);
    setClienteNome(c.nome || '');
    setClienteTelefone(c.telefone || '');
    if (c.endereco) setEndereco(c.endereco);
    setClientSuggestionsOpen(false);
  };

  const handleClienteNomeInput = (val: string) => {
    setClienteNome(val);
    const norm = normalizeSearchText(val);
    if (!norm) {
      setClienteId('');
      setClientSuggestionsOpen(false);
      return;
    }
    setClientSuggestionsOpen(true);
    const exact = clientes.find((c) => normalizeSearchText(c.nome) === norm);
    if (exact) {
      setClienteId(exact.id);
      setClienteTelefone(exact.telefone || '');
      if (exact.endereco && !endereco.trim()) setEndereco(exact.endereco);
    } else if (clienteId) {
      const sel = clientes.find((c) => c.id === clienteId);
      if (!sel || normalizeSearchText(sel.nome) !== norm) {
        setClienteId('');
      }
    }
  };

  const handleSaveVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clienteNome.trim() || !clienteTelefone.trim() || !dataVisita || !endereco.trim()) {
      setModalError('Preencha nome, telefone, data da visita e endereço.');
      modalCardRef.current?.scrollTo({top: 0, behavior: 'smooth'});
      return;
    }

    const chosenMinutes = parseExactTimeMinutes(horarioEscolhido);
    const slotEval = evaluateTimeAvailability(chosenMinutes, modalDayBookings);
    if (!slotEval.available) {
      setModalError(
        slotEval.reason ||
          'Horário indisponível. Escolha um horário livre entre 13:30 e 17:30 respeitando o intervalo de 1h30.',
      );
      modalCardRef.current?.scrollTo({top: 0, behavior: 'smooth'});
      return;
    }

    const formattedHorario = minutesToTimeStr(chosenMinutes!);

    setSaving(true);
    setModalError(null);
    try {
      const payload = {
        cliente_id: clienteId || null,
        cliente_nome: clienteNome.trim(),
        cliente_telefone: clienteTelefone.trim(),
        origem,
        data_visita: dataVisita,
        turno_horario: formattedHorario,
        tipo_servico: tipoServico.trim() || 'Outros',
        endereco: endereco.trim(),
        ponto_referencia: pontoReferencia.trim() || null,
        link_maps: linkMaps.trim() || null,
        recado_cliente: recadoCliente.trim() || null,
        checklist_materiais: checklistMateriais.trim() || null,
        prioridade,
        status: editing ? status : 'Aguardando Confirmação',
      };

      if (editing) {
        const {error: upErr} = await supabase
          .from('visitas_tecnicas')
          .update(payload)
          .eq('id', editing.id);
        if (upErr) throw upErr;
      } else {
        const {error: inErr} = await supabase.from('visitas_tecnicas').insert(payload);
        if (inErr) throw inErr;
      }

      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setModalError(extractErrorMessage(err));
      modalCardRef.current?.scrollTo({top: 0, behavior: 'smooth'});
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateStatus = async (v: VisitaTecnica, nextStatus: VisitaTecnicaStatus) => {
    setBusyVisitId(v.id);
    setActionError(null);
    try {
      const {error: upErr} = await supabase
        .from('visitas_tecnicas')
        .update({status: nextStatus})
        .eq('id', v.id);
      if (upErr) throw upErr;

      if (nextStatus === 'Confirmada') {
        setConfirmedPromptVisit({...v, status: 'Confirmada'});
      }
      await onRefresh();
    } catch (err) {
      setActionError(extractErrorMessage(err));
    } finally {
      setBusyVisitId(null);
    }
  };

  const handleDeleteVisit = async (v: VisitaTecnica) => {
    setBusyVisitId(v.id);
    setActionError(null);
    try {
      const {error: delErr} = await supabase.from('visitas_tecnicas').delete().eq('id', v.id);
      if (delErr) throw delErr;
      await onRefresh();
    } catch (err) {
      setActionError(extractErrorMessage(err));
    } finally {
      setBusyVisitId(null);
    }
  };

  const openReschedule = (v: VisitaTecnica) => {
    const parsedMin = parseExactTimeMinutes(v.turno_horario);
    const targetDate = v.data_visita || todayIsoDate();
    const dayB = getActiveDayBookings(visitas, targetDate, v.id);
    setRescheduleVisit(v);
    setRescheduleDate(targetDate);
    setRescheduleHorario(
      parsedMin !== null ? minutesToTimeStr(parsedMin) : findFirstAvailableSlot(dayB),
    );
    setRescheduleError(null);
  };

  const handleSaveReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleVisit) return;
    const chosenMin = parseExactTimeMinutes(rescheduleHorario);
    const slotEval = evaluateTimeAvailability(chosenMin, rescheduleDayBookings);
    if (!slotEval.available) {
      setRescheduleError(
        slotEval.reason || 'Selecione um horário livre dentro de 13:30 às 17:30 (intervalo 1h30).',
      );
      return;
    }

    const formattedHorario = minutesToTimeStr(chosenMin!);
    setSavingReschedule(true);
    setRescheduleError(null);
    setActionError(null);
    try {
      const {error: upErr} = await supabase
        .from('visitas_tecnicas')
        .update({
          data_visita: rescheduleDate,
          turno_horario: formattedHorario,
          status: 'Confirmada',
        })
        .eq('id', rescheduleVisit.id);
      if (upErr) throw upErr;
      setConfirmedPromptVisit({
        ...rescheduleVisit,
        data_visita: rescheduleDate,
        turno_horario: formattedHorario,
        status: 'Confirmada',
      });
      setRescheduleVisit(null);
      await onRefresh();
    } catch (err) {
      setRescheduleError(extractErrorMessage(err));
    } finally {
      setSavingReschedule(false);
    }
  };

  const handleRejectVisit = async () => {
    if (!rescheduleVisit) return;
    setSavingReschedule(true);
    setActionError(null);
    try {
      const {error: upErr} = await supabase
        .from('visitas_tecnicas')
        .update({status: 'Cancelada'})
        .eq('id', rescheduleVisit.id);
      if (upErr) throw upErr;
      setRescheduleVisit(null);
      await onRefresh();
    } catch (err) {
      setActionError(extractErrorMessage(err));
    } finally {
      setSavingReschedule(false);
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard?.writeText(VISITAS_TECNICAS_SQL_SCRIPT);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 2200);
    } catch {
      // ignore clipboard restriction
    }
  };

  const dateWeekendWarning = getWeekendWarning(dataVisita);

  return (
    <div className="space-y-5">
      {/* Realtime Toast when WhatsApp IA or App registers a new visit */}
      {realtimeToast && (
        <div className="fixed bottom-20 lg:bottom-6 right-4 z-50 max-w-sm rounded-2xl border-2 border-blue-600 bg-white p-4 shadow-xl space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-blue-700 font-semibold text-xs">
              <BellRing className="w-4 h-4 shrink-0" />
              <span>Nova Solicitação de Visita ({realtimeToast.origem})</span>
            </div>
            <button
              type="button"
              onClick={() => setRealtimeToast(null)}
              className="p-1 rounded-md text-[#0F172A] hover:bg-blue-50 cursor-pointer"
              aria-label="Fechar notificação"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-sm font-semibold text-[#0F172A]">{realtimeToast.cliente_nome}</p>
          <p className="text-xs text-zinc-700">
            {realtimeToast.tipo_servico} · {formatDate(realtimeToast.data_visita)} às{' '}
            {realtimeToast.turno_horario}
          </p>
          <button
            type="button"
            onClick={() => {
              setQuickFilter('AGUARDANDO');
              setRealtimeToast(null);
            }}
            className="w-full min-h-[40px] rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer"
          >
            Ver Pendentes de Confirmação
          </button>
        </div>
      )}

      {/* Table not created yet helper */}
      {visitasLoadError && (
        <div className="rounded-xl border-2 border-[#0F172A] bg-white p-4 text-xs text-[#0F172A] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Database className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-[#0F172A]">
                Banco de dados de Visitas Técnicas aguardando configuração no Supabase
              </p>
              <p className="mt-0.5 text-zinc-700">{visitasLoadError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowSqlModal(true)}
            className="min-h-[40px] px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Abrir Script SQL Supabase
          </button>
        </div>
      )}

      {/* BANNER ATIVO DE DESTAQUE — COMPROMISSOS DO DIA E EXPEDIENTE 13:30 ÀS 17:30 */}
      <div className="rounded-2xl bg-[#0F172A] border border-blue-600 text-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
        <div className="flex items-start sm:items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
            <BellRing className="w-5 h-5" />
          </div>
          <div className="space-y-0.5">
            <p className="text-sm font-display font-bold text-white">
              Compromissos do Dia ({metrics.hojeList.length}) e Próximos Horários ({metrics.proximasList.length})
            </p>
            <p className="text-xs text-blue-100">
              {metrics.hojeList.length > 0
                ? `Hoje (${formatDate(todayStr)}): ${metrics.hojeList
                    .slice(0, 2)
                    .map((v) => `${v.cliente_nome} · ${v.turno_horario}`)
                    .join(' | ')}`
                : metrics.proximasList.length > 0
                  ? `Próxima visita: ${formatDate(metrics.proximasList[0].data_visita)} às ${metrics.proximasList[0].turno_horario} — ${metrics.proximasList[0].cliente_nome}`
                  : `Expediente de visitas: 13:30 às 17:30 · Bloqueio automático de 1h30 por visita`}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setQuickFilter('HOJE')}
          className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          Ver Compromissos de Hoje
        </button>
      </div>

      {/* 1. PAINEL DE DISPONIBILIDADE EDITÁVEL & STATUS DE ATENDIMENTO */}
      <section className="rounded-2xl border border-blue-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                effectiveConfig.agendamento_ativo
                  ? 'bg-blue-600 text-white'
                  : 'bg-[#0F172A] text-white'
              }`}
            >
              <CalendarClock className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-display font-bold text-[#0F172A]">
                  Painel de Disponibilidade de Visitas
                </h2>
                <span className="text-xs text-blue-600" aria-hidden="true">
                  ·
                </span>
                <span
                  className={`text-xs font-bold ${
                    effectiveConfig.agendamento_ativo ? 'text-blue-600' : 'text-[#0F172A]'
                  }`}
                >
                  {effectiveConfig.agendamento_ativo
                    ? 'Agendamento Liberado'
                    : 'Agendamento Desativado'}
                </span>
              </div>
              <p className="text-xs text-zinc-700 mt-0.5">
                Expediente: <strong className="text-[#0F172A]">13:30 às 17:30</strong>
                {' · '}
                Intervalo dinâmico: <strong className="text-[#0F172A]">1h30 por atendimento</strong>
                {' · '}
                Dias: <strong className="text-[#0F172A]">{effectiveConfig.dias_disponiveis}</strong>
              </p>
            </div>
          </div>

          {/* Switch Principal + Editar Horários + SQL */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={savingAvail || isBlocked}
              onClick={handleToggleAgendamentoAtivo}
              aria-pressed={effectiveConfig.agendamento_ativo}
              className={`min-h-[44px] inline-flex items-center gap-2.5 rounded-xl px-4 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                effectiveConfig.agendamento_ativo
                  ? 'bg-blue-600 hover:bg-blue-700 text-white'
                  : 'bg-[#0F172A] hover:bg-black text-white'
              }`}
            >
              <span
                className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors ${
                  effectiveConfig.agendamento_ativo
                    ? 'bg-[#0F172A]/60 justify-end'
                    : 'bg-blue-950 justify-start'
                }`}
              >
                <span className="w-3 h-3 rounded-full bg-white" />
              </span>
              <span>
                {effectiveConfig.agendamento_ativo
                  ? 'Agendamento Liberado'
                  : 'Agendamento Desativado'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingAvail((prev) => !prev);
                setAvailFeedback(null);
              }}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-white hover:bg-blue-50 px-3.5 py-2 text-xs font-semibold text-[#0F172A] cursor-pointer whitespace-nowrap"
            >
              <Settings2 className="w-4 h-4 text-blue-600" />
              <span>{editingAvail ? 'Fechar Edição' : 'Editar Horários / Status'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSqlModal(true)}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 px-3 py-2 text-xs font-semibold text-blue-700 cursor-pointer whitespace-nowrap"
              title="Visualizar e copiar script SQL para o Supabase"
            >
              <Database className="w-4 h-4" />
              <span>SQL</span>
            </button>
          </div>
        </div>

        {/* Inline Editable Availability Form */}
        {editingAvail && (
          <form
            onSubmit={handleSaveAvailability}
            className="pt-4 border-t border-blue-100 grid grid-cols-1 sm:grid-cols-3 gap-3"
          >
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                Janela de Expediente
              </label>
              <input
                type="text"
                required
                value={availTarde}
                onChange={(e) => setAvailTarde(e.target.value)}
                placeholder="13:30 às 17:30"
                className="w-full min-h-[42px] rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm text-[#0F172A]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                Dias Disponíveis
              </label>
              <input
                type="text"
                required
                value={availDias}
                onChange={(e) => setAvailDias(e.target.value)}
                placeholder="Segunda a Sexta"
                className="w-full min-h-[42px] rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm text-[#0F172A]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                Mensagem de Status / Aviso
              </label>
              <input
                type="text"
                value={availMsg}
                onChange={(e) => setAvailMsg(e.target.value)}
                placeholder="Ex: Agenda cheia hoje, retornamos amanhã."
                className="w-full min-h-[42px] rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm text-[#0F172A]"
              />
            </div>
            <div className="sm:col-span-3 flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingAvail(false)}
                className="min-h-[42px] px-4 py-2 rounded-lg border border-blue-200 text-xs font-semibold text-[#0F172A] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingAvail || isBlocked}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>{savingAvail ? 'Salvando...' : 'Salvar Alterações'}</span>
              </button>
            </div>
          </form>
        )}

        {availFeedback && (
          <div className="rounded-xl border border-blue-600 bg-blue-50 px-3.5 py-2.5 text-xs font-semibold text-[#0F172A] flex items-center justify-between">
            <span>{availFeedback}</span>
            <button
              type="button"
              onClick={() => setAvailFeedback(null)}
              className="text-blue-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {availError && (
          <div className="rounded-xl border-2 border-[#0F172A] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#0F172A]">
            {availError}
          </div>
        )}

        {/* Alerta Dinâmico de Status de Atendimento */}
        {effectiveConfig.agendamento_ativo ? (
          <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-2.5 text-xs text-[#0F172A] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
            <span>
              <strong>Agendamentos Liberados</strong> | Expediente:{' '}
              <strong>13:30 às 17:30</strong> ({effectiveConfig.dias_disponiveis}) · Bloqueio automático de <strong>1h30</strong> entre visitas
              {effectiveConfig.mensagem_status ? ` · ${effectiveConfig.mensagem_status}` : ''}
            </span>
          </div>
        ) : (
          <div className="rounded-xl border-2 border-[#0F172A] bg-[#0F172A] px-4 py-3 text-xs sm:text-sm text-white flex items-start gap-2.5">
            <ShieldAlert className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">
                ATENDIMENTO DE VISITAS PAUSADO: Novos agendamentos estão desativados no momento.
              </p>
              <p className="text-xs text-blue-100 mt-0.5">
                {effectiveConfig.mensagem_status ? `${effectiveConfig.mensagem_status} — ` : ''}
                O suporte e o agente de IA no WhatsApp estão recusando novos horários temporariamente.
              </p>
            </div>
          </div>
        )}
      </section>

      {/* GRADE VISUAL DE DISPONIBILIDADE DINÂMICA (13:30 ÀS 17:30 · BLOQUEIO 1H30) */}
      <section className="rounded-2xl border border-blue-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-blue-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-display font-bold text-[#0F172A]">
                Horários Livres e Ocupados ({formatDate(agendaDate)})
              </h3>
              <p className="text-xs text-zinc-700">
                Expediente 13:30 às 17:30 · Ao marcar um horário, os 90 minutos seguintes e a janela de 1h30 anterior são bloqueados automaticamente.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <input
              type="date"
              value={agendaDate}
              onChange={(e) => setAgendaDate(e.target.value || todayIsoDate())}
              aria-label="Selecionar data da agenda visual"
              className="min-h-[40px] font-mono rounded-xl border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A]"
            />
            {agendaDate !== todayStr && (
              <button
                type="button"
                onClick={() => setAgendaDate(todayStr)}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-700 cursor-pointer"
              >
                Hoje
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {AGENDA_SLOTS.map((slot) => {
            const slotMin = parseExactTimeMinutes(slot);
            const ev = evaluateTimeAvailability(slotMin, agendaDayBookings);
            return (
              <button
                key={slot}
                type="button"
                disabled={!ev.available || isBlocked || !effectiveConfig.agendamento_ativo}
                onClick={() => openCreateModal(agendaDate, slot)}
                title={ev.available ? `Clique para agendar às ${slot}` : ev.reason}
                className={`text-left rounded-xl border p-3 transition-colors ${
                  ev.available
                    ? 'border-blue-600 bg-white hover:bg-blue-50 cursor-pointer'
                    : 'border-[#0F172A] bg-[#0F172A] text-white cursor-not-allowed opacity-95'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-sm font-mono font-bold tabular-nums ${
                      ev.available ? 'text-[#0F172A]' : 'text-white'
                    }`}
                  >
                    {slot}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                      ev.available
                        ? 'bg-blue-600 text-white'
                        : 'bg-white/15 text-blue-200 border border-white/20'
                    }`}
                  >
                    {ev.available ? 'Livre' : ev.isExactBooked ? 'Ocupado' : 'Bloqueado 1h30'}
                  </span>
                </div>
                <p
                  className={`mt-1.5 text-[11px] truncate ${
                    ev.available ? 'text-blue-700 font-medium' : 'text-blue-100'
                  }`}
                >
                  {ev.available ? 'Toque para agendar' : ev.shortStatus}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. CENTRAL DE ALERTAS: PENDÊNCIAS DE CONFIRMAÇÃO & VISITAS ATRASADAS (Branco/Preto/Azul) */}
      {metrics.aguardando > 0 && (
        <div className="rounded-xl border border-blue-600 bg-blue-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-[#0F172A]">
          <div className="flex items-center gap-2.5 font-semibold">
            <BellRing className="w-4 h-4 text-blue-600 shrink-0" />
            <span>
              Você tem <span className="font-mono tabular-nums">{metrics.aguardando}</span>{' '}
              solicitação(ões) de visita aguardando confirmação do suporte!
            </span>
          </div>
          <button
            type="button"
            onClick={() => setQuickFilter('AGUARDANDO')}
            className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer whitespace-nowrap shrink-0"
          >
            Filtrar Pendentes
          </button>
        </div>
      )}

      {metrics.atrasadas > 0 && (
        <div className="rounded-xl border-2 border-[#0F172A] bg-[#0F172A] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-white">
          <div className="flex items-center gap-2.5 font-semibold">
            <AlertTriangle className="w-4 h-4 text-blue-400 shrink-0" />
            <span>
              Alerta: <span className="font-mono tabular-nums">{metrics.atrasadas}</span> visita(s)
              técnica(s) com data vencida (atrasada) e ainda não concluída!
            </span>
          </div>
          <button
            type="button"
            onClick={() => setQuickFilter('ATRASADAS')}
            className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer whitespace-nowrap shrink-0"
          >
            Ver Visitas Atrasadas
          </button>
        </div>
      )}

      {/* WhatsApp confirmation action prompt after confirming a visit */}
      {confirmedPromptVisit && (
        <div className="rounded-xl border-2 border-blue-600 bg-white px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#0F172A]">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
            <span>
              Visita de <strong>{confirmedPromptVisit.cliente_nome}</strong> ({formatDate(confirmedPromptVisit.data_visita)} às {confirmedPromptVisit.turno_horario}) <strong>CONFIRMADA</strong>! Deseja enviar a confirmação no WhatsApp do cliente?
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={buildConfirmationWhatsAppUrl(confirmedPromptVisit)}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Enviar Confirmação WhatsApp</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <button
              type="button"
              onClick={() => setConfirmedPromptVisit(null)}
              className="min-h-[40px] px-2.5 rounded-lg border border-[#0F172A] text-xs font-semibold text-[#0F172A] cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      {actionError && (
        <div className="rounded-xl border-2 border-[#0F172A] bg-white px-4 py-3 text-xs font-medium text-[#0F172A] flex items-center justify-between gap-2">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} className="cursor-pointer">
            <X className="w-4 h-4 text-[#0F172A]" />
          </button>
        </div>
      )}

      {/* 3. CARDS DE RESUMO (5 KPIs — Estritamente Branco, Preto e Azul) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => setQuickFilter('AGUARDANDO')}
          className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
            quickFilter === 'AGUARDANDO'
              ? 'border-blue-600 bg-blue-600 text-white'
              : 'border-blue-200 bg-white hover:border-blue-600'
          }`}
        >
          <p className={`text-xs font-semibold ${quickFilter === 'AGUARDANDO' ? 'text-blue-100' : 'text-blue-700'}`}>
            Aguardando Confirmação
          </p>
          <p className={`mt-1 text-2xl font-display font-bold font-mono tabular-nums ${quickFilter === 'AGUARDANDO' ? 'text-white' : 'text-[#0F172A]'}`}>
            {metrics.aguardando}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setQuickFilter('HOJE')}
          className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
            quickFilter === 'HOJE'
              ? 'border-blue-600 bg-blue-600 text-white'
              : 'border-blue-200 bg-white hover:border-blue-600'
          }`}
        >
          <p className={`text-xs font-semibold ${quickFilter === 'HOJE' ? 'text-blue-100' : 'text-blue-700'}`}>
            Compromissos Hoje
          </p>
          <p className={`mt-1 text-2xl font-display font-bold font-mono tabular-nums ${quickFilter === 'HOJE' ? 'text-white' : 'text-[#0F172A]'}`}>
            {metrics.confirmadasHoje}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setQuickFilter('ATRASADAS')}
          className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
            quickFilter === 'ATRASADAS'
              ? 'border-[#0F172A] bg-[#0F172A] text-white'
              : 'border-blue-200 bg-white hover:border-[#0F172A]'
          }`}
        >
          <p className={`text-xs font-semibold ${quickFilter === 'ATRASADAS' ? 'text-blue-300' : 'text-[#0F172A]'}`}>
            Atrasadas
          </p>
          <p className={`mt-1 text-2xl font-display font-bold font-mono tabular-nums ${quickFilter === 'ATRASADAS' ? 'text-white' : 'text-[#0F172A]'}`}>
            {metrics.atrasadas}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setQuickFilter('URGENTES')}
          className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
            quickFilter === 'URGENTES'
              ? 'border-[#0F172A] bg-[#0F172A] text-white'
              : 'border-blue-200 bg-white hover:border-blue-600'
          }`}
        >
          <p className={`text-xs font-semibold ${quickFilter === 'URGENTES' ? 'text-blue-300' : 'text-[#0F172A]'}`}>
            Urgentes
          </p>
          <p className={`mt-1 text-2xl font-display font-bold font-mono tabular-nums ${quickFilter === 'URGENTES' ? 'text-white' : 'text-[#0F172A]'}`}>
            {metrics.urgentes}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setQuickFilter('CONCLUIDAS')}
          className={`col-span-2 sm:col-span-1 text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
            quickFilter === 'CONCLUIDAS'
              ? 'border-[#0F172A] bg-[#0F172A] text-white'
              : 'border-blue-200 bg-white hover:border-blue-600'
          }`}
        >
          <p className={`text-xs font-semibold ${quickFilter === 'CONCLUIDAS' ? 'text-blue-300' : 'text-blue-700'}`}>
            Concluídas
          </p>
          <p className={`mt-1 text-2xl font-display font-bold font-mono tabular-nums ${quickFilter === 'CONCLUIDAS' ? 'text-white' : 'text-[#0F172A]'}`}>
            {metrics.concluidas}
          </p>
        </button>
      </div>

      {/* 4. TOOLBAR DE FILTROS & BOTÃO NOVO AGENDAMENTO */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-blue-600 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar cliente, endereço, horário, serviço..."
              className="w-full min-h-[44px] pl-9 pr-3.5 py-2 rounded-xl border border-blue-200 bg-white text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <select
            value={quickFilter}
            onChange={(e) => setQuickFilter(e.target.value as QuickFilter)}
            className="min-h-[44px] rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A]"
          >
            <option value="ATIVAS">Ativas (Em aberto)</option>
            <option value="AGUARDANDO">Aguardando Confirmação</option>
            <option value="HOJE">Compromissos Hoje</option>
            <option value="ATRASADAS">Atrasadas</option>
            <option value="URGENTES">Urgentes</option>
            <option value="CONCLUIDAS">Concluídas</option>
            <option value="CANCELADAS">Canceladas</option>
            <option value="TODAS">Todas as Visitas</option>
          </select>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-white border border-blue-200">
            {(['TODAS', 'WhatsApp IA', 'Aplicativo'] as const).map((orig) => (
              <button
                key={orig}
                type="button"
                onClick={() => setOrigemFilter(orig)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  origemFilter === orig
                    ? 'bg-blue-600 text-white'
                    : 'text-[#0F172A] hover:bg-blue-50'
                }`}
              >
                {orig === 'TODAS' ? 'Todas Origens' : orig}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => openCreateModal()}
          disabled={isBlocked || !effectiveConfig.agendamento_ativo}
          title={
            !effectiveConfig.agendamento_ativo
              ? 'Agendamentos pausados no painel de disponibilidade'
              : 'Registrar novo agendamento de visita técnica'
          }
          className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-45 disabled:cursor-not-allowed px-4 py-2.5 text-xs font-semibold text-white cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>
            {effectiveConfig.agendamento_ativo ? 'Novo Agendamento' : 'Agendamento Pausado'}
          </span>
        </button>
      </div>

      {/* 5. LISTA / CARDS DE VISITAS TÉCNICAS */}
      {filteredVisitas.length === 0 ? (
        <div className="rounded-2xl border border-blue-200 bg-white p-10 text-center space-y-3">
          <Calendar className="w-8 h-8 text-blue-600 mx-auto" />
          <div>
            <p className="text-sm font-semibold text-[#0F172A]">
              Nenhuma visita técnica encontrada para este filtro.
            </p>
            <p className="text-xs text-zinc-700 mt-1">
              Novos agendamentos feitos pelo aplicativo ou pelo WhatsApp IA aparecerão aqui em tempo real.
            </p>
          </div>
          {effectiveConfig.agendamento_ativo && (
            <button
              type="button"
              onClick={() => openCreateModal()}
              disabled={isBlocked}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Agendar Primeira Visita</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredVisitas.map((v) => {
            const overdue = isVisitOverdue(v, todayStr);
            const isBusy = busyVisitId === v.id;
            const mapsUrl = buildMapsUrl(v);
            const onTheWayUrl = buildOnTheWayWhatsAppUrl(v);

            return (
              <article
                key={v.id}
                className={`rounded-2xl border bg-white p-4 sm:p-5 flex flex-col justify-between gap-4 ${
                  overdue
                    ? 'border-2 border-[#0F172A]'
                    : v.status === 'Aguardando Confirmação'
                      ? 'border-2 border-blue-600'
                      : 'border-blue-200'
                }`}
              >
                {/* Header & Clean Metadata */}
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-base font-display font-bold text-[#0F172A] truncate">
                        {v.cliente_nome}
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-700">
                        <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                          {v.origem === 'WhatsApp IA' ? (
                            <Bot className="w-3.5 h-3.5" />
                          ) : (
                            <Smartphone className="w-3.5 h-3.5" />
                          )}
                          <span>{v.origem}</span>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <Phone className="w-3 h-3 text-blue-600" />
                          <span>{v.cliente_telefone}</span>
                        </span>
                        {v.prioridade === 'Urgente' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 font-bold text-[#0F172A] bg-blue-50 border border-blue-600 px-1.5 py-0.5 rounded">
                              <Flame className="w-3 h-3 text-blue-600" />
                              <span>URGENTE</span>
                            </span>
                          </>
                        )}
                        {overdue && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 font-bold text-white bg-[#0F172A] px-1.5 py-0.5 rounded">
                              <AlertTriangle className="w-3 h-3 text-blue-400" />
                              <span>ATRASADA</span>
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={isBlocked || isBusy}
                        onClick={() => openEditModal(v)}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#0F172A] hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                        title="Editar visita"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={isBlocked || isBusy}
                        onClick={() => handleDeleteVisit(v)}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#0F172A] hover:bg-blue-50 cursor-pointer"
                        title="Excluir visita"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Date, Time, Service */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-[#0F172A] pt-1 border-t border-blue-100">
                    <span className="inline-flex items-center gap-1.5 font-mono tabular-nums font-bold">
                      <Calendar className="w-3.5 h-3.5 text-blue-600" />
                      <span>{formatDate(v.data_visita)}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono font-bold text-blue-700">
                      <Clock className="w-3.5 h-3.5 text-blue-600" />
                      <span>{v.turno_horario}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-[#0F172A]">
                      <Wrench className="w-3.5 h-3.5 text-blue-600" />
                      <span>{v.tipo_servico}</span>
                    </span>
                  </div>

                  {/* Address, Reference, Client Note, Materials */}
                  <div className="space-y-1.5 text-xs text-zinc-700">
                    <p className="flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                      <span>
                        <strong className="text-[#0F172A]">{v.endereco}</strong>
                        {v.ponto_referencia ? ` (Ref: ${v.ponto_referencia})` : ''}
                      </span>
                    </p>
                    {v.recado_cliente && (
                      <p className="rounded-lg bg-blue-50 border border-blue-200 px-3 py-2 text-xs text-[#0F172A]">
                        <strong>Recado do cliente:</strong> {v.recado_cliente}
                      </p>
                    )}
                    {v.checklist_materiais && (
                      <p className="text-xs text-zinc-700">
                        <strong className="text-[#0F172A]">Materiais:</strong> {v.checklist_materiais}
                      </p>
                    )}
                  </div>
                </div>

                {/* Support Confirmation Flow for Pending Visits */}
                <div className="space-y-2.5 pt-2 border-t border-blue-100">
                  {v.status === 'Aguardando Confirmação' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={isBlocked || isBusy}
                        onClick={() => handleUpdateStatus(v, 'Confirmada')}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Confirmar Agendamento</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBlocked || isBusy}
                        onClick={() => openReschedule(v)}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#0F172A] bg-[#0F172A] hover:bg-black px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                      >
                        <XCircle className="w-4 h-4 text-blue-400" />
                        <span>Reagendar / Recusar</span>
                      </button>
                    </div>
                  )}

                  {/* Quick Actions Row */}
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={v.status}
                      disabled={isBlocked || isBusy}
                      onChange={(e) =>
                        handleUpdateStatus(v, e.target.value as VisitaTecnicaStatus)
                      }
                      aria-label="Status da visita técnica"
                      className={`min-h-[44px] flex-1 min-w-[165px] rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${getStatusTextClass(v.status)}`}
                    >
                      {VISITA_STATUS_OPTIONS.map((opt) => (
                        <option key={opt} value={opt} className="bg-white text-[#0F172A]">
                          {opt}
                        </option>
                      ))}
                    </select>

                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 px-3 py-2 text-xs font-semibold text-blue-700 whitespace-nowrap"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      <span>GPS / Rota</span>
                    </a>

                    <a
                      href={onTheWayUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-white hover:bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 whitespace-nowrap"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Avisar Saída</span>
                    </a>

                    <button
                      type="button"
                      disabled={isBlocked}
                      onClick={() => onGenerateOs(v)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-black disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                    >
                      <FilePlus2 className="w-3.5 h-3.5 text-blue-400" />
                      <span>Gerar O.S.</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* MODAL: NOVO / EDITAR AGENDAMENTO (COM SELEÇÃO DE HORÁRIO 13:30-17:30 + BLOQUEIO 1H30) */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto">
          <div
            ref={modalCardRef}
            className="w-full max-w-2xl rounded-2xl border-2 border-[#0F172A] bg-white p-5 sm:p-6 shadow-2xl my-auto max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-3 border-b border-blue-100">
              <h3 className="text-base font-display font-bold text-[#0F172A]">
                {editing ? 'Editar Visita Técnica' : 'Novo Agendamento de Visita Técnica'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#0F172A] hover:bg-blue-50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalError && (
              <div className="mt-4 rounded-xl border-2 border-[#0F172A] bg-white p-3 text-xs font-semibold text-[#0F172A]">
                {modalError}
              </div>
            )}

            <form onSubmit={handleSaveVisit} noValidate className="mt-4 space-y-4">
              {/* Busca Rápida de Cliente + Telefone */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="relative">
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Cliente (Busca Rápida) *
                  </label>
                  <input
                    type="text"
                    required
                    value={clienteNome}
                    onFocus={() => {
                      if (autocompleteClientes.length > 0) setClientSuggestionsOpen(true);
                    }}
                    onBlur={() => {
                      window.setTimeout(() => setClientSuggestionsOpen(false), 180);
                    }}
                    onChange={(e) => handleClienteNomeInput(e.target.value)}
                    placeholder="Digite para buscar cliente cadastrado..."
                    className="w-full min-h-[44px] rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm text-[#0F172A]"
                  />
                  {clientSuggestionsOpen && autocompleteClientes.length > 0 && (
                    <div className="absolute z-30 left-0 right-0 mt-1 max-h-48 overflow-y-auto rounded-xl border border-blue-600 bg-white shadow-lg divide-y divide-blue-100">
                      {autocompleteClientes.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onMouseDown={(ev) => {
                            ev.preventDefault();
                            handleSelectCliente(c);
                          }}
                          className="w-full text-left px-3 py-2.5 hover:bg-blue-50 cursor-pointer"
                        >
                          <p className="text-xs font-semibold text-[#0F172A] truncate">{c.nome}</p>
                          <p className="text-[11px] text-zinc-700 truncate">
                            {c.telefone}
                            {c.endereco ? ` · ${c.endereco}` : ''}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Telefone / WhatsApp *
                  </label>
                  <input
                    type="text"
                    required
                    value={clienteTelefone}
                    onChange={(e) => setClienteTelefone(e.target.value)}
                    placeholder="(11) 99999-9999"
                    className="w-full min-h-[44px] rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm text-[#0F172A]"
                  />
                </div>
              </div>

              {/* Data + Horário Específico (13:30 às 17:30) com Bloqueio Dinâmico de 1h30 */}
              <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3.5 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                      Data da Visita *
                    </label>
                    <input
                      type="date"
                      required
                      value={dataVisita}
                      onChange={(e) => {
                        const nextDate = e.target.value;
                        setDataVisita(nextDate);
                        const dayB = getActiveDayBookings(visitas, nextDate, editing?.id);
                        const curEval = evaluateTimeAvailability(
                          parseExactTimeMinutes(horarioEscolhido),
                          dayB,
                        );
                        if (!curEval.available) {
                          setHorarioEscolhido(findFirstAvailableSlot(dayB));
                        }
                      }}
                      className="w-full min-h-[44px] font-mono rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm text-[#0F172A]"
                    />
                    {dateWeekendWarning && (
                      <p className="mt-1 text-[11px] font-semibold text-[#0F172A] flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span>{dateWeekendWarning}</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                      Horário Específico (13:30 às 17:30) *
                    </label>
                    <input
                      type="time"
                      min="13:30"
                      max="17:30"
                      required
                      value={horarioEscolhido}
                      onChange={(e) => setHorarioEscolhido(e.target.value)}
                      className="w-full min-h-[44px] font-mono rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm font-bold text-[#0F172A]"
                    />
                    <p className="mt-1 text-[11px] text-zinc-700">
                      Cada visita bloqueia automaticamente 1h30 após o início e exige 1h30 antes da próxima.
                    </p>
                  </div>
                </div>

                {/* Grade Visual de Horários Livres e Ocupados */}
                <div>
                  <p className="text-xs font-semibold text-[#0F172A] mb-2">
                    Disponibilidade em {formatDate(dataVisita)} (Toque em um horário livre):
                  </p>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {AGENDA_SLOTS.map((slot) => {
                      const ev = evaluateTimeAvailability(
                        parseExactTimeMinutes(slot),
                        modalDayBookings,
                      );
                      const isSelected = horarioEscolhido === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          disabled={!ev.available}
                          onClick={() => setHorarioEscolhido(slot)}
                          title={ev.available ? `Selecionar ${slot}` : ev.reason}
                          className={`rounded-xl border px-2.5 py-2 text-left transition-colors ${
                            !ev.available
                              ? 'border-[#0F172A] bg-[#0F172A] text-white cursor-not-allowed opacity-90'
                              : isSelected
                                ? 'border-blue-600 bg-blue-600 text-white cursor-pointer'
                                : 'border-blue-200 bg-white text-[#0F172A] hover:border-blue-600 cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono text-xs font-bold">{slot}</span>
                            {!ev.available && <Lock className="w-3 h-3 text-blue-300 shrink-0" />}
                          </div>
                          <span
                            className={`block text-[10px] truncate mt-0.5 ${
                              !ev.available
                                ? 'text-blue-200'
                                : isSelected
                                  ? 'text-blue-100 font-semibold'
                                  : 'text-blue-700 font-semibold'
                            }`}
                          >
                            {ev.available ? 'Livre' : ev.isExactBooked ? 'Ocupado' : 'Bloq. 1h30'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {!modalSelectedEval.available && modalSelectedEval.reason && (
                  <div className="rounded-lg border-2 border-[#0F172A] bg-white px-3 py-2 text-xs font-semibold text-[#0F172A]">
                    {modalSelectedEval.reason}
                  </div>
                )}
              </div>

              {/* Tipo de Serviço (Tags clicáveis) */}
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
                  Tipo de Serviço *
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {SERVICO_OPTIONS.map((srv) => (
                    <button
                      key={srv}
                      type="button"
                      onClick={() => setTipoServico(srv)}
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                        tipoServico === srv
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-blue-200 bg-white text-[#0F172A] hover:border-blue-600'
                      }`}
                    >
                      {srv}
                    </button>
                  ))}
                </div>
              </div>

              {/* Endereço, Ponto de Referência, Link Maps */}
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                  Endereço Completo da Visita *
                </label>
                <input
                  type="text"
                  required
                  value={endereco}
                  onChange={(e) => setEndereco(e.target.value)}
                  placeholder="Rua, número, bairro, cidade"
                  className="w-full min-h-[44px] rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm text-[#0F172A]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Ponto de Referência
                  </label>
                  <input
                    type="text"
                    value={pontoReferencia}
                    onChange={(e) => setPontoReferencia(e.target.value)}
                    placeholder="Ex: Próximo à padaria central"
                    className="w-full min-h-[44px] rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Link do Google Maps (opcional)
                  </label>
                  <input
                    type="url"
                    value={linkMaps}
                    onChange={(e) => setLinkMaps(e.target.value)}
                    placeholder="https://maps.google.com/..."
                    className="w-full min-h-[44px] rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm text-[#0F172A]"
                  />
                </div>
              </div>

              {/* Recado do Cliente & Checklist Materiais */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Recado / Instrução do Cliente
                  </label>
                  <textarea
                    rows={2}
                    value={recadoCliente}
                    onChange={(e) => setRecadoCliente(e.target.value)}
                    placeholder="Ex: campainha não funciona, portão encostado, casa da frente..."
                    className="w-full rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Checklist de Materiais / Ferramentas
                  </label>
                  <textarea
                    rows={2}
                    value={checklistMateriais}
                    onChange={(e) => setChecklistMateriais(e.target.value)}
                    placeholder="Ex: Escada, cabo coaxial 30m, conectores BNC, fonte 12V..."
                    className="w-full rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm text-[#0F172A]"
                  />
                </div>
              </div>

              {/* Origem + Urgência + Status (em edição) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Origem
                  </label>
                  <select
                    value={origem}
                    onChange={(e) => setOrigem(e.target.value as 'Aplicativo' | 'WhatsApp IA')}
                    className="w-full min-h-[44px] rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm text-[#0F172A]"
                  >
                    <option value="Aplicativo">Aplicativo</option>
                    <option value="WhatsApp IA">WhatsApp IA</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Prioridade
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setPrioridade((prev) => (prev === 'Urgente' ? 'Normal' : 'Urgente'))
                    }
                    className={`w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
                      prioridade === 'Urgente'
                        ? 'border-[#0F172A] bg-[#0F172A] text-white'
                        : 'border-blue-200 bg-white text-[#0F172A]'
                    }`}
                  >
                    <Flame className="w-4 h-4 text-blue-600" />
                    <span>
                      {prioridade === 'Urgente' ? 'Urgente (Ativado)' : 'Normal (Toque p/ Urgente)'}
                    </span>
                  </button>
                </div>

                {editing ? (
                  <div>
                    <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                      Status
                    </label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as VisitaTecnicaStatus)}
                      className="w-full min-h-[44px] rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm text-[#0F172A]"
                    >
                      {VISITA_STATUS_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="text-xs text-[#0F172A] bg-blue-50 border border-blue-200 rounded-xl px-3 py-2.5">
                    Entra como <strong>Aguardando Confirmação</strong>
                  </div>
                )}
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-[#0F172A] text-xs font-semibold text-[#0F172A] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || !modalSelectedEval.available}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                >
                  {saving ? 'Salvando...' : editing ? 'Atualizar Visita' : 'Salvar Agendamento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: REAGENDAR OU RECUSAR VISITA */}
      {rescheduleVisit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-2xl border-2 border-[#0F172A] bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-blue-100">
              <h3 className="text-base font-display font-bold text-[#0F172A]">
                Reagendar ou Recusar Visita
              </h3>
              <button
                type="button"
                onClick={() => setRescheduleVisit(null)}
                className="p-1.5 rounded-lg text-[#0F172A] hover:bg-blue-50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-zinc-700">
              Cliente: <strong className="text-[#0F172A]">{rescheduleVisit.cliente_nome}</strong> ·{' '}
              {rescheduleVisit.tipo_servico}
            </p>

            {rescheduleError && (
              <div className="rounded-xl border-2 border-[#0F172A] bg-white p-3 text-xs font-semibold text-[#0F172A]">
                {rescheduleError}
              </div>
            )}

            <form onSubmit={handleSaveReschedule} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Nova Data da Visita
                  </label>
                  <input
                    type="date"
                    required
                    value={rescheduleDate}
                    onChange={(e) => setRescheduleDate(e.target.value)}
                    className="w-full min-h-[44px] font-mono rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    Novo Horário (13:30 às 17:30)
                  </label>
                  <input
                    type="time"
                    min="13:30"
                    max="17:30"
                    required
                    value={rescheduleHorario}
                    onChange={(e) => setRescheduleHorario(e.target.value)}
                    className="w-full min-h-[44px] font-mono rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm font-bold text-[#0F172A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                {AGENDA_SLOTS.map((slot) => {
                  const ev = evaluateTimeAvailability(
                    parseExactTimeMinutes(slot),
                    rescheduleDayBookings,
                  );
                  const isSelected = rescheduleHorario === slot;
                  return (
                    <button
                      key={slot}
                      type="button"
                      disabled={!ev.available}
                      onClick={() => setRescheduleHorario(slot)}
                      className={`rounded-lg border px-2 py-1.5 text-center text-xs font-mono font-bold ${
                        !ev.available
                          ? 'border-[#0F172A] bg-[#0F172A] text-blue-200 cursor-not-allowed opacity-85'
                          : isSelected
                            ? 'border-blue-600 bg-blue-600 text-white cursor-pointer'
                            : 'border-blue-200 bg-white text-[#0F172A] hover:border-blue-600 cursor-pointer'
                      }`}
                    >
                      {slot}
                    </button>
                  );
                })}
              </div>

              {!rescheduleSelectedEval.available && rescheduleSelectedEval.reason && (
                <div className="rounded-lg border border-[#0F172A] bg-blue-50 px-3 py-2 text-xs font-semibold text-[#0F172A]">
                  {rescheduleSelectedEval.reason}
                </div>
              )}

              <div className="pt-2 flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={savingReschedule}
                  onClick={handleRejectVisit}
                  className="min-h-[44px] flex-1 rounded-xl border-2 border-[#0F172A] bg-white hover:bg-blue-50 px-3 py-2 text-xs font-semibold text-[#0F172A] cursor-pointer"
                >
                  Recusar / Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingReschedule || !rescheduleSelectedEval.available}
                  className="min-h-[44px] flex-1 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-3 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  {savingReschedule ? 'Salvando...' : 'Reagendar e Confirmar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: SCRIPT SQL SUPABASE */}
      {showSqlModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4">
          <div className="w-full max-w-3xl rounded-2xl border-2 border-[#0F172A] bg-white p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-blue-100">
              <div>
                <h3 className="text-base font-display font-bold text-[#0F172A]">
                  Script SQL Supabase — Agendamento de Visita Técnica
                </h3>
                <p className="text-xs text-zinc-700">
                  Cria <code className="font-mono">config_agendamento</code> (com id=1),{' '}
                  <code className="font-mono">visitas_tecnicas</code>, ativa o Realtime e libera políticas RLS.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSqlModal(false)}
                className="p-1.5 rounded-lg text-[#0F172A] hover:bg-blue-50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <pre className="flex-1 overflow-y-auto rounded-xl border border-blue-200 bg-[#0F172A] text-white p-4 text-[11px] font-mono whitespace-pre-wrap">
              {VISITAS_TECNICAS_SQL_SCRIPT}
            </pre>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={handleCopySql}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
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
