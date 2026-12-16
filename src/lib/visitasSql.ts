export const VISITAS_TECNICAS_SQL_SCRIPT = `-- ============================================================================
-- MÓDULO: AGENDAMENTO DE VISITA TÉCNICA MULTI-TENANT (Realtech / RTerp)
-- Execute este script no SQL Editor do Supabase para criar/migrar as tabelas
-- com isolamento estrito por empresa (user_id), ativar Realtime e RLS.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Tabela de controle operacional por empresa (isolada por user_id)
CREATE TABLE IF NOT EXISTS public.config_agendamento (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agendamento_ativo BOOLEAN NOT NULL DEFAULT true,
  horario_manha TEXT NOT NULL DEFAULT '13:30 às 17:30',
  horario_tarde TEXT NOT NULL DEFAULT '13:30 às 17:30',
  dias_disponiveis TEXT NOT NULL DEFAULT 'Segunda a Sexta',
  mensagem_status TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Caso a tabela já exista com modelo legado (id = 1), migra com segurança para multi-tenant:
ALTER TABLE public.config_agendamento DROP CONSTRAINT IF EXISTS config_agendamento_id_check;
ALTER TABLE public.config_agendamento ADD COLUMN IF NOT EXISTS user_id UUID NULL REFERENCES auth.users(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS uq_config_agendamento_user_id ON public.config_agendamento(user_id) WHERE user_id IS NOT NULL;

-- 2. Tabela de agendamentos de visitas técnicas (isolada por user_id)
CREATE TABLE IF NOT EXISTS public.visitas_tecnicas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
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

ALTER TABLE public.visitas_tecnicas ADD COLUMN IF NOT EXISTS user_id UUID NULL REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_visitas_tecnicas_user ON public.visitas_tecnicas(user_id);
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

-- 3. Ativar Row Level Security (RLS) com isolamento Multi-Tenant por empresa
ALTER TABLE public.config_agendamento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitas_tecnicas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "config_agendamento_auth_all" ON public.config_agendamento;
DROP POLICY IF EXISTS "config_agendamento_anon_select" ON public.config_agendamento;
DROP POLICY IF EXISTS "config_agendamento_tenant_all" ON public.config_agendamento;
CREATE POLICY "config_agendamento_tenant_all"
  ON public.config_agendamento
  FOR ALL
  TO authenticated
  USING (user_id = (SELECT public.get_workshop_owner_id()))
  WITH CHECK (user_id = (SELECT public.get_workshop_owner_id()));

DROP POLICY IF EXISTS "visitas_tecnicas_auth_all" ON public.visitas_tecnicas;
DROP POLICY IF EXISTS "visitas_tecnicas_whatsapp_ia_insert" ON public.visitas_tecnicas;
DROP POLICY IF EXISTS "visitas_tecnicas_tenant_all" ON public.visitas_tecnicas;
CREATE POLICY "visitas_tecnicas_tenant_all"
  ON public.visitas_tecnicas
  FOR ALL
  TO authenticated
  USING (user_id = (SELECT public.get_workshop_owner_id()))
  WITH CHECK (user_id = (SELECT public.get_workshop_owner_id()));

-- Permite inserção via agente WhatsApp IA somente vinculada a um user_id existente
CREATE POLICY "visitas_tecnicas_whatsapp_ia_insert"
  ON public.visitas_tecnicas
  FOR INSERT
  TO anon
  WITH CHECK (
    user_id IS NOT NULL
    AND origem = 'WhatsApp IA'
    AND status = 'Aguardando Confirmação'
  );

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

-- 5. Colunas de Termos de Uso na tabela assinaturas_saas
ALTER TABLE public.assinaturas_saas
  ADD COLUMN IF NOT EXISTS termos_aceitos BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS termos_aceitos_em TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS termos_versao TEXT NOT NULL DEFAULT '1.0';
`;
