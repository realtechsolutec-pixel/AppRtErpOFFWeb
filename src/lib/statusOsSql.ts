export const STATUS_OS_SQL_SCRIPT = `-- ============================================================================
-- RTerp — STATUS PADRÃO E PERSONALIZADOS DE OS + SINCRONIZAÇÃO WEB & ANDROID
-- Execute este script no SQL Editor do Supabase.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Liberar a tabela ordens_servico para aceitar os novos status padrão e personalizados
ALTER TABLE public.ordens_servico
  DROP CONSTRAINT IF EXISTS ordens_servico_status_check;

-- 2. Tabela de configuração de Status de OS (Padrão + Personalizados)
CREATE TABLE IF NOT EXISTS public.status_os_config (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  codigo TEXT NOT NULL,
  nome TEXT NOT NULL,
  categoria TEXT NOT NULL DEFAULT 'ANDAMENTO' CHECK (categoria IN ('ANDAMENTO', 'FINANCEIRO')),
  cor TEXT NOT NULL DEFAULT 'blue',
  is_padrao BOOLEAN NOT NULL DEFAULT false,
  ordem INTEGER NOT NULL DEFAULT 100,
  ativo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, codigo)
);

CREATE INDEX IF NOT EXISTS idx_status_os_config_user ON public.status_os_config(user_id, ordem ASC);

CREATE OR REPLACE FUNCTION public.update_status_os_config_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_status_os_config_updated_at ON public.status_os_config;
CREATE TRIGGER trg_status_os_config_updated_at
  BEFORE UPDATE ON public.status_os_config
  FOR EACH ROW EXECUTE FUNCTION public.update_status_os_config_updated_at();

ALTER TABLE public.status_os_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "status_os_config_select_own" ON public.status_os_config;
CREATE POLICY "status_os_config_select_own" ON public.status_os_config
  FOR SELECT USING (user_id = (SELECT public.get_workshop_owner_id()));

DROP POLICY IF EXISTS "status_os_config_insert_own" ON public.status_os_config;
CREATE POLICY "status_os_config_insert_own" ON public.status_os_config
  FOR INSERT WITH CHECK (
    user_id = (SELECT public.get_workshop_owner_id())
    AND (SELECT public.is_workshop_admin())
  );

DROP POLICY IF EXISTS "status_os_config_update_own" ON public.status_os_config;
CREATE POLICY "status_os_config_update_own" ON public.status_os_config
  FOR UPDATE USING (
    user_id = (SELECT public.get_workshop_owner_id())
    AND (SELECT public.is_workshop_admin())
  )
  WITH CHECK (
    user_id = (SELECT public.get_workshop_owner_id())
    AND (SELECT public.is_workshop_admin())
  );

DROP POLICY IF EXISTS "status_os_config_delete_own" ON public.status_os_config;
CREATE POLICY "status_os_config_delete_own" ON public.status_os_config
  FOR DELETE USING (
    user_id = (SELECT public.get_workshop_owner_id())
    AND (SELECT public.is_workshop_admin())
    AND is_padrao = false
  );

-- 3. Função para popular e sincronizar os status padrão (incluindo os 4 novos status financeiros)
CREATE OR REPLACE FUNCTION public.seed_default_os_statuses(p_owner_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_owner_id IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO public.status_os_config (user_id, codigo, nome, categoria, cor, is_padrao, ordem, ativo)
  VALUES
    (p_owner_id, 'ABERTA', 'Aberta', 'ANDAMENTO', 'outline_blue', true, 10, true),
    (p_owner_id, 'EM_ANALISE', 'Em Análise', 'ANDAMENTO', 'light_blue', true, 20, true),
    (p_owner_id, 'AGUARDANDO_PECA', 'Aguardando Peça', 'ANDAMENTO', 'light_blue', true, 30, true),
    (p_owner_id, 'APROVADA', 'Aprovada', 'ANDAMENTO', 'blue', true, 40, true),
    (p_owner_id, 'PRONTA', 'Pronta para Retirada', 'ANDAMENTO', 'black', true, 50, true),
    (p_owner_id, 'AGUARDANDO_PAGAMENTO', 'Aguardando pagamento', 'FINANCEIRO', 'light_blue', true, 60, true),
    (p_owner_id, 'FINALIZADO_AGUARDANDO_PAGAMENTO', 'Finalizado, aguardando pagamento', 'FINANCEIRO', 'black', true, 70, true),
    (p_owner_id, 'PAGO_RETIRADA_PENDENTE', 'Pago, retirada pendente', 'FINANCEIRO', 'blue', true, 80, true),
    (p_owner_id, 'FINALIZADO_PAGO_ENTREGUE', 'Finalizado, pago, entregue', 'FINANCEIRO', 'black', true, 90, true),
    (p_owner_id, 'ENTREGUE', 'Entregue', 'FINANCEIRO', 'light_blue', true, 95, true),
    (p_owner_id, 'FINALIZADO', 'Finalizado (Retirado e Pago)', 'FINANCEIRO', 'blue', true, 96, true),
    (p_owner_id, 'ABANDONADO', 'Abandonado', 'ANDAMENTO', 'outline_blue', true, 110, true)
  ON CONFLICT (user_id, codigo) DO UPDATE SET
    nome = EXCLUDED.nome,
    categoria = EXCLUDED.categoria,
    is_padrao = true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.seed_default_os_statuses(UUID) TO authenticated;

-- Popular automaticamente para todas as oficinas existentes
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT DISTINCT user_id FROM public.configuracoes_oficina
  LOOP
    PERFORM public.seed_default_os_statuses(r.user_id);
  END LOOP;
END $$;

-- 4. Ativar Realtime na tabela status_os_config
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.status_os_config;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;
`;
