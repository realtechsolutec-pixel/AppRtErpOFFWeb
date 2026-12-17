export const ATENDIMENTO_IA_SQL_SCRIPT = `-- ============================================================================
-- RTerp — MÓDULO ATENDIMENTO IA & CONEXÃO WHATSAPP (Evolution API)
-- Seguro para produção: NÃO apaga nenhum dado existente.
-- Execute este script no SQL Editor do Supabase.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS public.config_ia_empresas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  instancia TEXT NOT NULL UNIQUE,
  plano TEXT NOT NULL DEFAULT 'basico',
  ia_ativa BOOLEAN NOT NULL DEFAULT false,
  aviso_temporario TEXT NOT NULL DEFAULT '',
  nome_empresa TEXT NULL,
  nome_responsavel TEXT NULL,
  whatsapp_responsavel TEXT NULL,
  grupo_transbordo TEXT NULL,
  prompt_personalizado TEXT NULL,
  mensagem_boas_vindas TEXT NULL,
  notificar_vendas_pdv BOOLEAN NOT NULL DEFAULT true,
  notificar_transbordo BOOLEAN NOT NULL DEFAULT true,
  whatsapp_conectado BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.config_ia_empresas
  ADD COLUMN IF NOT EXISTS owner_id UUID NULL,
  ADD COLUMN IF NOT EXISTS instancia TEXT NULL,
  ADD COLUMN IF NOT EXISTS plano TEXT NOT NULL DEFAULT 'basico',
  ADD COLUMN IF NOT EXISTS ia_ativa BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS aviso_temporario TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS nome_empresa TEXT NULL,
  ADD COLUMN IF NOT EXISTS nome_responsavel TEXT NULL,
  ADD COLUMN IF NOT EXISTS whatsapp_responsavel TEXT NULL,
  ADD COLUMN IF NOT EXISTS grupo_transbordo TEXT NULL,
  ADD COLUMN IF NOT EXISTS prompt_personalizado TEXT NULL,
  ADD COLUMN IF NOT EXISTS mensagem_boas_vindas TEXT NULL,
  ADD COLUMN IF NOT EXISTS notificar_vendas_pdv BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notificar_transbordo BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS whatsapp_conectado BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'config_ia_empresas_instancia_unique'
      AND conrelid = 'public.config_ia_empresas'::regclass
  ) THEN
    ALTER TABLE public.config_ia_empresas
      ADD CONSTRAINT config_ia_empresas_instancia_unique UNIQUE (instancia);
  END IF;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_config_ia_empresas_owner ON public.config_ia_empresas(owner_id);

CREATE OR REPLACE FUNCTION public.update_config_ia_empresas_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_config_ia_empresas_updated_at ON public.config_ia_empresas;
CREATE TRIGGER trg_config_ia_empresas_updated_at
  BEFORE UPDATE ON public.config_ia_empresas
  FOR EACH ROW EXECUTE FUNCTION public.update_config_ia_empresas_updated_at();

ALTER TABLE public.config_ia_empresas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "config_ia_empresas_auth_all" ON public.config_ia_empresas;
CREATE POLICY "config_ia_empresas_auth_all"
  ON public.config_ia_empresas
  FOR ALL
  TO authenticated
  USING (
    owner_id = auth.uid()
    OR owner_id = (SELECT public.get_workshop_owner_id())
  )
  WITH CHECK (
    owner_id = auth.uid()
    OR owner_id = (SELECT public.get_workshop_owner_id())
  );

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.config_ia_empresas;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;
`;
