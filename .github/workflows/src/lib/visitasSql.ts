export const VISITAS_TECNICAS_SQL_SCRIPT = `-- ============================================================================
-- MÓDULO: AGENDAMENTO DE VISITA TÉCNICA (Realtech / TS Segurança Eletrônica)
-- Execute este script no SQL Editor do Supabase para criar as tabelas,
-- inserir o controle operacional (id = 1), ativar Realtime e configurar RLS.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Tabela de controle operacional em tempo real (registro único id = 1)
CREATE TABLE IF NOT EXISTS public.config_agendamento (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  agendamento_ativo BOOLEAN NOT NULL DEFAULT true,
  horario_manha TEXT NOT NULL DEFAULT '08:30 às 11:30',
  horario_tarde TEXT NOT NULL DEFAULT '13:30 às 17:30',
  dias_disponiveis TEXT NOT NULL DEFAULT 'Segunda a Sexta',
  mensagem_status TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Registro inicial obrigatório (id = 1)
INSERT INTO public.config_agendamento (
  id,
  agendamento_ativo,
  horario_manha,
  horario_tarde,
  dias_disponiveis,
  mensagem_status
)
VALUES (
  1,
  true,
  '08:30 às 11:30',
  '13:30 às 17:30',
  'Segunda a Sexta',
  ''
)
ON CONFLICT (id) DO NOTHING;

-- 2. Tabela de agendamentos de visitas técnicas
CREATE TABLE IF NOT EXISTS public.visitas_tecnicas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id UUID NULL REFERENCES public.clientes(id) ON DELETE SET NULL,
  cliente_nome TEXT NOT NULL,
  cliente_telefone TEXT NOT NULL,
  origem TEXT NOT NULL DEFAULT 'Aplicativo' CHECK (origem IN ('WhatsApp IA', 'Aplicativo')),
  data_visita DATE NOT NULL,
  turno_horario TEXT NOT NULL,
  tipo_servico TEXT NOT NULL,
  endereco TEXT NOT NULL,
  ponto_referencia TEXT NULL,
  link_maps TEXT NULL,
  recado_cliente TEXT NULL,
  checklist_materiais TEXT NULL,
  prioridade TEXT NOT NULL DEFAULT 'Normal' CHECK (prioridade IN ('Normal', 'Urgente')),
  status TEXT NOT NULL DEFAULT 'Aguardando Confirmação' CHECK (
    status IN (
      'Aguardando Confirmação',
      'Confirmada',
      'A Caminho',
      'Em Atendimento',
      'Concluída',
      'Cancelada'
    )
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_visitas_tecnicas_data ON public.visitas_tecnicas(data_visita ASC);
CREATE INDEX IF NOT EXISTS idx_visitas_tecnicas_status ON public.visitas_tecnicas(status);
CREATE INDEX IF NOT EXISTS idx_visitas_tecnicas_cliente ON public.visitas_tecnicas(cliente_id);

-- Trigger de updated_at para config_agendamento
CREATE OR REPLACE FUNCTION public.update_config_agendamento_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_config_agendamento_updated_at ON public.config_agendamento;
CREATE TRIGGER trg_config_agendamento_updated_at
  BEFORE UPDATE ON public.config_agendamento
  FOR EACH ROW EXECUTE FUNCTION public.update_config_agendamento_updated_at();

-- 3. Ativar Row Level Security (RLS) e Políticas
ALTER TABLE public.config_agendamento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitas_tecnicas ENABLE ROW LEVEL SECURITY;

-- Usuários autenticados do ERP (Admin e Técnicos) possuem acesso operacional completo
DROP POLICY IF EXISTS "config_agendamento_auth_all" ON public.config_agendamento;
CREATE POLICY "config_agendamento_auth_all"
  ON public.config_agendamento
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- Leitura pública controlada para integrações externas (n8n / WhatsApp IA via chave anon)
DROP POLICY IF EXISTS "config_agendamento_anon_select" ON public.config_agendamento;
CREATE POLICY "config_agendamento_anon_select"
  ON public.config_agendamento
  FOR SELECT
  TO anon
  USING (true);

DROP POLICY IF EXISTS "visitas_tecnicas_auth_all" ON public.visitas_tecnicas;
CREATE POLICY "visitas_tecnicas_auth_all"
  ON public.visitas_tecnicas
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- Permite que o agente WhatsApp IA (n8n via anon) crie novas solicitações pendentes
DROP POLICY IF EXISTS "visitas_tecnicas_whatsapp_ia_insert" ON public.visitas_tecnicas;
CREATE POLICY "visitas_tecnicas_whatsapp_ia_insert"
  ON public.visitas_tecnicas
  FOR INSERT
  TO anon
  WITH CHECK (origem = 'WhatsApp IA' AND status = 'Aguardando Confirmação');

-- 4. Ativar Supabase Realtime nas duas tabelas
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.config_agendamento;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.visitas_tecnicas;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;
`;
