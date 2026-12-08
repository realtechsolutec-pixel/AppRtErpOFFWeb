export const ESTOQUE_FINANCEIRO_OS_SQL_SCRIPT = `-- ============================================================================
-- RTerp — ATUALIZAÇÃO DE ESTRUTURA (ESTOQUE, PAGAMENTO MISTO E SEQUÊNCIA DE OS)
-- Seguro para produção: NÃO apaga nenhum dado existente.
-- Execute este script no SQL Editor do Supabase.
-- ============================================================================

-- 1. ESTOQUE: Referência, Número da Gaveta e Número da Ampola
ALTER TABLE public.pecas_estoque
  ADD COLUMN IF NOT EXISTS referencia TEXT NULL,
  ADD COLUMN IF NOT EXISTS numero_gaveta TEXT NULL,
  ADD COLUMN IF NOT EXISTS numero_ampola TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_pecas_estoque_referencia ON public.pecas_estoque(referencia);
CREATE INDEX IF NOT EXISTS idx_pecas_estoque_gaveta ON public.pecas_estoque(numero_gaveta);
CREATE INDEX IF NOT EXISTS idx_pecas_estoque_ampola ON public.pecas_estoque(numero_ampola);

-- 2. FINANCEIRO E NOTAS DE SERVIÇO: Pagamento Misto (Pix/Dinheiro/Cartão) e Observações da Nota
ALTER TABLE public.transacoes_financeiras
  ADD COLUMN IF NOT EXISTS valor_pix NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS valor_dinheiro NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS valor_cartao NUMERIC(12,2) NOT NULL DEFAULT 0;

ALTER TABLE public.ordens_servico
  ADD COLUMN IF NOT EXISTS observacoes_nota TEXT NULL,
  ADD COLUMN IF NOT EXISTS valor_pix NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS valor_dinheiro NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS valor_cartao NUMERIC(12,2) NOT NULL DEFAULT 0;

-- 3. ORDENS DE SERVIÇO: Numeração Sequencial Única no Supabase (corrige numero_os repetido)
DO $$
DECLARE
  rec RECORD;
  v_next BIGINT;
BEGIN
  SELECT COALESCE(MAX(numero_os), 1000) INTO v_next FROM public.ordens_servico;
  FOR rec IN
    SELECT id
    FROM (
      SELECT id,
             ROW_NUMBER() OVER (PARTITION BY numero_os ORDER BY created_at ASC, id ASC) AS rn
      FROM public.ordens_servico
    ) sub
    WHERE sub.rn > 1
  LOOP
    v_next := v_next + 1;
    UPDATE public.ordens_servico
       SET numero_os = v_next
     WHERE id = rec.id;
  END LOOP;
END $$;

CREATE SEQUENCE IF NOT EXISTS public.ordens_servico_numero_os_seq
  AS BIGINT
  START WITH 1001
  INCREMENT BY 1;

SELECT setval(
  'public.ordens_servico_numero_os_seq',
  GREATEST(COALESCE((SELECT MAX(numero_os) FROM public.ordens_servico), 1000), 1000),
  true
);

ALTER TABLE public.ordens_servico
  ALTER COLUMN numero_os SET DEFAULT nextval('public.ordens_servico_numero_os_seq');

ALTER SEQUENCE public.ordens_servico_numero_os_seq
  OWNED BY public.ordens_servico.numero_os;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ordens_servico_numero_os_unique'
      AND conrelid = 'public.ordens_servico'::regclass
  ) THEN
    ALTER TABLE public.ordens_servico
      ADD CONSTRAINT ordens_servico_numero_os_unique UNIQUE (numero_os);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.assign_unique_numero_os()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_candidate BIGINT;
BEGIN
  IF NEW.numero_os IS NULL
     OR NEW.numero_os <= 0
     OR EXISTS (SELECT 1 FROM public.ordens_servico WHERE numero_os = NEW.numero_os) THEN
    LOOP
      v_candidate := nextval('public.ordens_servico_numero_os_seq');
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM public.ordens_servico WHERE numero_os = v_candidate
      );
    END LOOP;
    NEW.numero_os := v_candidate;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assign_unique_numero_os ON public.ordens_servico;
CREATE TRIGGER trg_assign_unique_numero_os
  BEFORE INSERT ON public.ordens_servico
  FOR EACH ROW
  EXECUTE FUNCTION public.assign_unique_numero_os();
`;
