import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {GoogleGenAI} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

function createAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({limit: '1mb'}));

  app.post('/api/precificacao/pesquisar', async (req, res) => {
    try {
      const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      if (!rawQuery) {
        return res.status(400).json({error: 'Informe o serviço ou produto para pesquisar.'});
      }
      if (rawQuery.length > 400) {
        return res.status(400).json({error: 'A busca deve ter no máximo 400 caracteres.'});
      }

      const googleAiSearchUrl = `https://www.google.com/search?udm=50&q=${encodeURIComponent(rawQuery)}`;
      const ai = createAiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Chave GEMINI_API_KEY não configurada no servidor. Configure em Settings > Secrets.',
          googleAiSearchUrl,
        });
      }

      const prompt = [
        `Pesquise preços médios de mercado no Brasil (em Reais - R$) e orientações práticas para precificação do seguinte serviço ou produto técnico:`,
        `"${rawQuery}"`,
        ``,
        `Organize a resposta de forma clara e objetiva em português (Brasil) com:`,
        `1. **Faixa de Preço Praticada**: valor mínimo, valor médio sugerido e valor máximo em R$ (sem focar em uma região específica, considerando referência nacional Brasil).`,
        `2. **Composição do Orçamento**: o que normalmente está incluso na mão de obra vs. materiais/peças cobrados à parte.`,
        `3. **Tempo Médio e Garantia Recomendada**.`,
        `4. **Dicas para Fechar o Serviço** e evitar prejuízo na precificação.`,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'Você é um consultor especialista em precificação de serviços técnicos, eletrônica, segurança eletrônica (CFTV, cerca elétrica, portão automático), refrigeração e manutenção em geral no Brasil. Responda sempre em português brasileiro claro, direto e bem estruturado com base nas buscas atualizadas do Google.',
          tools: [{googleSearch: {}}],
        },
      });

      const answer = (response.text || '').trim();
      const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const sources: Array<{title: string; url: string}> = [];
      const seen = new Set<string>();

      for (const chunk of rawChunks) {
        const uri = chunk?.web?.uri;
        const title = chunk?.web?.title;
        if (uri && !seen.has(uri)) {
          seen.add(uri);
          sources.push({
            title: title || uri,
            url: uri,
          });
        }
      }

      if (!answer) {
        return res.status(502).json({
          error: 'Não foi possível obter resposta da pesquisa no momento. Tente reformular a busca.',
          googleAiSearchUrl,
        });
      }

      return res.json({
        query: rawQuery,
        answer,
        sources,
        googleAiSearchUrl,
      });
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      const status = typeof e?.status === 'number' && e.status >= 400 ? e.status : 500;
      const msg = e?.message || 'Erro ao realizar pesquisa de serviço e precificação.';
      return res.status(status).json({error: msg});
    }
  });

  const isSafePublicHttpsUrl = (raw: string): boolean => {
    try {
      const u = new URL(raw);
      if (u.protocol !== 'https:') return false;
      const host = u.hostname.toLowerCase();
      if (
        !host ||
        host === 'localhost' ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        host === '::1' ||
        host.startsWith('127.') ||
        host.startsWith('10.') ||
        host.startsWith('192.168.') ||
        host.startsWith('169.254.') ||
        host.startsWith('0.') ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
        /^(fc|fd|fe80)/i.test(host)
      ) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  };

  const extractOgImagesFromPage = async (pageUrl: string): Promise<string[]> => {
    if (!isSafePublicHttpsUrl(pageUrl)) return [];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2400);
    try {
      const resp = await fetch(pageUrl, {
        signal: controller.signal,
        redirect: 'follow',
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; RTerpCatalogBot/1.0)',
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      if (!resp.ok) return [];
      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('text/html')) return [];
      const html = (await resp.text()).slice(0, 140000);
      const found: string[] = [];
      const metaRegex =
        /<meta[^>]+(?:property|name)=["'](?:og:image|og:image:secure_url|twitter:image)["'][^>]+content=["']([^"']+)["'][^>]*>/gi;
      const metaRegexAlt =
        /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|og:image:secure_url|twitter:image)["'][^>]*>/gi;

      for (const rx of [metaRegex, metaRegexAlt]) {
        let m: RegExpExecArray | null;
        while ((m = rx.exec(html)) !== null) {
          const candidate = m[1]?.trim();
          if (candidate && isSafePublicHttpsUrl(candidate) && !found.includes(candidate)) {
            found.push(candidate);
          }
          if (found.length >= 2) break;
        }
      }
      return found;
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  };

  app.post('/api/estoque/pesquisar-peca', async (req, res) => {
    try {
      const nome = typeof req.body?.nome === 'string' ? req.body.nome.trim() : '';
      const referencia = typeof req.body?.referencia === 'string' ? req.body.referencia.trim() : '';
      const codigoSku = typeof req.body?.codigo_sku === 'string' ? req.body.codigo_sku.trim() : '';
      const rawQuery = [nome, referencia, codigoSku].filter(Boolean).join(' ').trim();

      if (!rawQuery) {
        return res.status(400).json({error: 'Informe o nome ou referência da peça para pesquisar.'});
      }
      if (rawQuery.length > 300) {
        return res.status(400).json({error: 'Termo de busca muito longo.'});
      }

      const googleImagesUrl = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(rawQuery)}`;
      const googleShoppingUrl = `https://www.google.com/search?tbm=shop&q=${encodeURIComponent(rawQuery)}`;

      const ai = createAiClient();
      if (!ai) {
        return res.json({
          query: rawQuery,
          precoMedioCompra: null,
          precoMedioVenda: null,
          faixaPrecoTexto: '',
          resumo:
            'Pesquisa automática de preços indisponível sem GEMINI_API_KEY. Use o botão Google Imagens / Shopping para consultar manualmente.',
          imagens: [],
          sources: [],
          googleImagesUrl,
          googleShoppingUrl,
        });
      }

      const prompt = [
        `Pesquise preços médios de mercado no Brasil (em Reais BRL) para a seguinte peça ou produto: "${rawQuery}".`,
        `Responda EXCLUSIVAMENTE em JSON válido (sem markdown) no formato:`,
        `{`,
        `  "preco_medio_compra": numero_ou_null,`,
        `  "preco_medio_venda": numero_ou_null,`,
        `  "faixa_preco": "Ex: R$ 45,00 a R$ 89,90",`,
        `  "resumo": "Breve resumo em português dos preços encontrados e dicas para revenda"`,
        `}`,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'Você é um especialista em peças eletrônicas, CFTV, segurança eletrônica, eletrodomésticos e reposição no mercado brasileiro. Use a busca do Google para encontrar preços reais atuais no Brasil e retorne apenas JSON válido.',
          tools: [{googleSearch: {}}],
        },
      });

      const rawText = (response.text || '').trim();
      let parsed: {
        preco_medio_compra?: number | null;
        preco_medio_venda?: number | null;
        faixa_preco?: string;
        resumo?: string;
      } = {};

      try {
        const cleaned = rawText
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/```$/i, '')
          .trim();
        const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
        parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned);
      } catch {
        parsed = {resumo: rawText};
      }

      const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const sources: Array<{title: string; url: string}> = [];
      const seen = new Set<string>();
      for (const chunk of rawChunks) {
        const uri = chunk?.web?.uri;
        const title = chunk?.web?.title;
        if (uri && isSafePublicHttpsUrl(uri) && !seen.has(uri)) {
          seen.add(uri);
          sources.push({title: title || uri, url: uri});
        }
      }

      const imgArrays = await Promise.all(sources.slice(0, 4).map((s) => extractOgImagesFromPage(s.url)));
      const imagens = Array.from(new Set(imgArrays.flat())).slice(0, 6);

      const compraNum =
        typeof parsed.preco_medio_compra === 'number' && Number.isFinite(parsed.preco_medio_compra)
          ? Math.round(parsed.preco_medio_compra * 100) / 100
          : null;
      const vendaNum =
        typeof parsed.preco_medio_venda === 'number' && Number.isFinite(parsed.preco_medio_venda)
          ? Math.round(parsed.preco_medio_venda * 100) / 100
          : null;

      return res.json({
        query: rawQuery,
        precoMedioCompra: compraNum,
        precoMedioVenda: vendaNum,
        faixaPrecoTexto: typeof parsed.faixa_preco === 'string' ? parsed.faixa_preco : '',
        resumo: typeof parsed.resumo === 'string' ? parsed.resumo : rawText,
        imagens,
        sources: sources.slice(0, 5),
        googleImagesUrl,
        googleShoppingUrl,
      });
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      const status = typeof e?.status === 'number' && e.status >= 400 ? e.status : 500;
      return res.status(status).json({
        error: e?.message || 'Erro ao pesquisar imagem e média de preço da peça.',
      });
    }
  });

  // ==================== SAAS MERCADO PAGO CHECKOUT & WEBHOOK ====================
  const isValidUuid = (raw: unknown): raw is string =>
    typeof raw === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw.trim());

  const getSupabaseEnv = () => ({
    url: (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim().replace(/\/+$/, ''),
    anonKey: (process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '').trim(),
    serviceRoleKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
  });

  const verifySupabaseSessionUser = async (
    req: express.Request,
    res: express.Response,
  ): Promise<{ok: boolean; user?: {id: string; email?: string}}> => {
    const {url: supabaseUrl, anonKey: supabaseAnonKey} = getSupabaseEnv();
    if (!supabaseUrl || !supabaseAnonKey) {
      return {ok: true};
    }

    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({error: 'Sessão não autenticada. Faça login novamente.'});
      return {ok: false};
    }

    try {
      const userResp = await fetch(`${supabaseUrl}/auth/v1/user`, {
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: supabaseAnonKey,
        },
      });
      if (!userResp.ok) {
        res.status(401).json({error: 'Token de sessão inválido ou expirado.'});
        return {ok: false};
      }
      const userJson = (await userResp.json().catch(() => ({}))) as {id?: string; email?: string};
      return {
        ok: true,
        user: userJson.id ? {id: userJson.id, email: userJson.email} : undefined,
      };
    } catch {
      res.status(502).json({error: 'Não foi possível validar sua sessão no Supabase.'});
      return {ok: false};
    }
  };

  type ServerSaasPlanCode = 'APP_BASICO' | 'APP_PRO_IA';

  const SAAS_PLAN_CATALOG: Record<
    ServerSaasPlanCode,
    {
      code: ServerSaasPlanCode;
      iaPlanKey: 'basico' | 'pro_ia';
      title: string;
      unitPrice: number;
      iaAtiva: boolean;
    }
  > = {
    APP_BASICO: {
      code: 'APP_BASICO',
      iaPlanKey: 'basico',
      title: 'RTerp — Plano 1: Gestão Essencial (Só o App)',
      unitPrice: 69.9,
      iaAtiva: false,
    },
    APP_PRO_IA: {
      code: 'APP_PRO_IA',
      iaPlanKey: 'pro_ia',
      title: 'RTerp — Plano 2: Gestão + Atendimento IA (Completo)',
      unitPrice: 149.9,
      iaAtiva: true,
    },
  };

  const addDaysIsoDate = (baseIsoDate: string, days: number): string => {
    const dt = new Date(`${baseIsoDate}T12:00:00Z`);
    if (Number.isNaN(dt.getTime())) {
      const fallback = new Date();
      fallback.setUTCDate(fallback.getUTCDate() + days);
      return fallback.toISOString().slice(0, 10);
    }
    dt.setUTCDate(dt.getUTCDate() + days);
    return dt.toISOString().slice(0, 10);
  };

  const activateSaasPlanInSupabase = async (
    targetOwnerId: string,
    planCode: ServerSaasPlanCode,
  ): Promise<{updated: boolean; reason?: string}> => {
    const {url: supabaseUrl, serviceRoleKey} = getSupabaseEnv();
    if (!supabaseUrl || !serviceRoleKey) {
      return {updated: false, reason: 'missing_service_role_key'};
    }

    const plan = SAAS_PLAN_CATALOG[planCode];
    const todayIso = new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();

    const headers = {
      'Content-Type': 'application/json',
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      Prefer: 'return=representation',
    };

    // 1. Buscar assinatura existente por owner_user_id para estender a partir de hoje ou do vencimento futuro
    let existingSub: {id?: string; data_vencimento?: string} | null = null;
    try {
      const subGet = await fetch(
        `${supabaseUrl}/rest/v1/assinaturas_saas?owner_user_id=eq.${encodeURIComponent(targetOwnerId)}&select=id,data_vencimento&limit=1`,
        {headers},
      );
      if (subGet.ok) {
        const rows = (await subGet.json()) as Array<{id?: string; data_vencimento?: string}>;
        existingSub = rows[0] || null;
      }
    } catch {
      existingSub = null;
    }

    const baseDate =
      existingSub?.data_vencimento && existingSub.data_vencimento > todayIso
        ? existingSub.data_vencimento
        : todayIso;
    const newDueDate = addDaysIsoDate(baseDate, 30);

    const subPayload = {
      plano: plan.code,
      status: 'ATIVO',
      data_vencimento: newDueDate,
      valor_mensalidade: plan.unitPrice,
      updated_at: nowIso,
    };

    if (existingSub?.id) {
      const subPatch = await fetch(
        `${supabaseUrl}/rest/v1/assinaturas_saas?id=eq.${encodeURIComponent(existingSub.id)}`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify(subPayload),
        },
      );
      if (!subPatch.ok) {
        return {updated: false, reason: `assinaturas_patch_${subPatch.status}`};
      }
    } else {
      const subInsert = await fetch(`${supabaseUrl}/rest/v1/assinaturas_saas`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          owner_user_id: targetOwnerId,
          ...subPayload,
        }),
      });
      if (!subInsert.ok) {
        return {updated: false, reason: `assinaturas_insert_${subInsert.status}`};
      }
    }

    // 2. Sincronizar config_ia_empresas (plano + ia_ativa)
    try {
      const iaGet = await fetch(
        `${supabaseUrl}/rest/v1/config_ia_empresas?owner_id=eq.${encodeURIComponent(targetOwnerId)}&select=id&limit=1`,
        {headers},
      );
      const iaRows = iaGet.ok ? ((await iaGet.json()) as Array<{id?: string}>) : [];
      if (iaRows.length > 0 && iaRows[0]?.id) {
        await fetch(
          `${supabaseUrl}/rest/v1/config_ia_empresas?id=eq.${encodeURIComponent(iaRows[0].id)}`,
          {
            method: 'PATCH',
            headers,
            body: JSON.stringify({
              plano: plan.iaPlanKey,
              ia_ativa: plan.iaAtiva,
              updated_at: nowIso,
            }),
          },
        );
      } else {
        await fetch(`${supabaseUrl}/rest/v1/config_ia_empresas`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            owner_id: targetOwnerId,
            instancia: `empresa_${targetOwnerId.slice(0, 8)}`,
            plano: plan.iaPlanKey,
            ia_ativa: plan.iaAtiva,
            aviso_temporario: '',
            nome_empresa: 'Loja',
            whatsapp_responsavel: '',
            updated_at: nowIso,
          }),
        });
      }
    } catch {
      // Ignore if config_ia_empresas hasn't been created yet
    }

    return {updated: true};
  };

  app.post('/api/saas/checkout', async (req, res) => {
    const auth = await verifySupabaseSessionUser(req, res);
    if (!auth.ok) return;

    const rawPlanCode: string =
      typeof req.body?.planCode === 'string' ? req.body.planCode.trim().toUpperCase() : '';
    if (rawPlanCode !== 'APP_BASICO' && rawPlanCode !== 'APP_PRO_IA') {
      return res.status(400).json({error: 'Plano inválido. Selecione APP_BASICO ou APP_PRO_IA.'});
    }
    const plan = SAAS_PLAN_CATALOG[rawPlanCode as ServerSaasPlanCode];

    const requestedOwner = typeof req.body?.ownerId === 'string' ? req.body.ownerId.trim() : '';
    const targetOwnerId = isValidUuid(requestedOwner)
      ? requestedOwner
      : isValidUuid(auth.user?.id)
        ? auth.user.id
        : '';

    if (!targetOwnerId) {
      return res.status(400).json({error: 'Identificador da oficina inválido para checkout.'});
    }

    const mpToken = (process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim();
    if (!mpToken) {
      return res.status(503).json({
        error:
          'Token MERCADOPAGO_ACCESS_TOKEN não configurado no servidor. Adicione MERCADOPAGO_ACCESS_TOKEN em Settings > Secrets.',
      });
    }

    const rawAppUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    const appOriginHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim().replace(/\/+$/, '') : '';
    const publicAppUrl = isSafePublicHttpsUrl(rawAppUrl)
      ? rawAppUrl
      : isSafePublicHttpsUrl(appOriginHeader)
        ? appOriginHeader
        : '';

    const preferencePayload: Record<string, unknown> = {
      items: [
        {
          id: plan.code,
          title: plan.title,
          description: `Assinatura mensal ${plan.title}`,
          quantity: 1,
          currency_id: 'BRL',
          unit_price: plan.unitPrice,
        },
      ],
      external_reference: `${targetOwnerId}:${plan.code}`,
      metadata: {
        owner_id: targetOwnerId,
        plan_code: plan.code,
        ia_plano: plan.iaPlanKey,
      },
      statement_descriptor: 'RTERP SAAS',
    };

    if (auth.user?.email) {
      preferencePayload.payer = {email: auth.user.email};
    }

    if (publicAppUrl) {
      preferencePayload.back_urls = {
        success: `${publicAppUrl}/?pagamento=sucesso&plano=${plan.code}`,
        pending: `${publicAppUrl}/?pagamento=pendente&plano=${plan.code}`,
        failure: `${publicAppUrl}/?pagamento=falha&plano=${plan.code}`,
      };
      preferencePayload.auto_return = 'approved';
      preferencePayload.notification_url = `${publicAppUrl}/api/mercadopago/webhook`;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const mpResp = await fetch('https://api.mercadopago.com/checkout/preferences', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${mpToken}`,
        },
        body: JSON.stringify(preferencePayload),
      }).finally(() => clearTimeout(timer));

      const mpData = (await mpResp.json().catch(() => ({}))) as {
        id?: string;
        init_point?: string;
        sandbox_init_point?: string;
        message?: string;
      };

      if (!mpResp.ok || (!mpData.init_point && !mpData.sandbox_init_point)) {
        return res.status(mpResp.status >= 400 ? mpResp.status : 502).json({
          error: mpData.message || 'Erro ao gerar link de pagamento no Mercado Pago.',
        });
      }

      return res.json({
        checkoutUrl: mpData.init_point || mpData.sandbox_init_point,
        preferenceId: mpData.id || '',
        planCode: plan.code,
      });
    } catch (err: unknown) {
      const e = err as {message?: string};
      return res.status(502).json({
        error: e?.message || 'Falha ao comunicar com a API do Mercado Pago.',
      });
    }
  });

  app.post('/api/saas/verify-payment', async (req, res) => {
    const auth = await verifySupabaseSessionUser(req, res);
    if (!auth.ok) return;

    const requestedOwner = typeof req.body?.ownerId === 'string' ? req.body.ownerId.trim() : '';
    const targetOwnerId = isValidUuid(requestedOwner)
      ? requestedOwner
      : isValidUuid(auth.user?.id)
        ? auth.user.id
        : '';

    if (!targetOwnerId) {
      return res.status(400).json({error: 'Identificador da oficina inválido.'});
    }

    const mpToken = (process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim();
    if (!mpToken) {
      return res.json({
        verified: false,
        activated: false,
        message: 'Status da assinatura atualizado a partir do Supabase.',
      });
    }

    try {
      const searchPlanPayment = async (planCode: ServerSaasPlanCode) => {
        const ref = encodeURIComponent(`${targetOwnerId}:${planCode}`);
        const resp = await fetch(
          `https://api.mercadopago.com/v1/payments/search?sort=date_created&criteria=desc&limit=5&status=approved&external_reference=${ref}`,
          {
            headers: {
              Authorization: `Bearer ${mpToken}`,
            },
          },
        );
        if (!resp.ok) return null;
        const json = (await resp.json().catch(() => ({}))) as {
          results?: Array<{
            id?: number;
            status?: string;
            date_approved?: string;
            date_created?: string;
            external_reference?: string;
          }>;
        };
        return json.results?.[0] || null;
      };

      const [proPayment, basicPayment] = await Promise.all([
        searchPlanPayment('APP_PRO_IA'),
        searchPlanPayment('APP_BASICO'),
      ]);

      const candidates: Array<{
        planCode: ServerSaasPlanCode;
        payment: NonNullable<Awaited<ReturnType<typeof searchPlanPayment>>>;
      }> = [];
      if (proPayment) candidates.push({planCode: 'APP_PRO_IA', payment: proPayment});
      if (basicPayment) candidates.push({planCode: 'APP_BASICO', payment: basicPayment});

      candidates.sort((a, b) => {
        const tsA = Date.parse(a.payment.date_approved || a.payment.date_created || '') || 0;
        const tsB = Date.parse(b.payment.date_approved || b.payment.date_created || '') || 0;
        return tsB - tsA;
      });

      const latest = candidates[0];
      if (!latest) {
        return res.json({
          verified: false,
          activated: false,
          message:
            'Nenhum pagamento aprovado recente encontrado no Mercado Pago. Se você acabou de pagar, aguarde alguns segundos e clique novamente.',
        });
      }

      const paidAt = Date.parse(latest.payment.date_approved || latest.payment.date_created || '');
      const ageDays = Number.isFinite(paidAt) ? (Date.now() - paidAt) / (1000 * 60 * 60 * 24) : 0;
      if (ageDays > 31) {
        return res.json({
          verified: false,
          activated: false,
          message: 'O último pagamento aprovado já passou de 31 dias. Gere uma nova cobrança para renovar.',
        });
      }

      const activation = await activateSaasPlanInSupabase(targetOwnerId, latest.planCode);
      return res.json({
        verified: true,
        activated: activation.updated,
        planCode: latest.planCode,
        message: activation.updated
          ? `Pagamento confirmado! Plano ${latest.planCode === 'APP_PRO_IA' ? 'Plano 2: Gestão + Atendimento IA' : 'Plano 1: Gestão Essencial'} liberado por 30 dias.`
          : 'Pagamento aprovado localizado no Mercado Pago. Sincronizando liberação com o Supabase (configure SUPABASE_SERVICE_ROLE_KEY para liberação automática instantânea).',
      });
    } catch (err: unknown) {
      const e = err as {message?: string};
      return res.status(502).json({
        error: e?.message || 'Erro ao consultar pagamento no Mercado Pago.',
      });
    }
  });

  app.post('/api/mercadopago/webhook', async (req, res) => {
    try {
      const mpToken = (process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim();
      if (!mpToken) {
        return res.status(200).json({received: true, skipped: 'missing_token'});
      }

      const rawId =
        req.body?.data?.id ??
        (typeof req.query?.['data.id'] === 'string' ? req.query['data.id'] : undefined) ??
        (typeof req.query?.id === 'string' ? req.query.id : undefined);

      const paymentId = rawId !== undefined && rawId !== null ? String(rawId).trim() : '';
      if (!/^\d{5,30}$/.test(paymentId)) {
        return res.status(200).json({received: true, skipped: 'non_payment_event'});
      }

      const mpResp = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
        headers: {
          Authorization: `Bearer ${mpToken}`,
        },
      });
      if (!mpResp.ok) {
        return res.status(200).json({received: true, verified: false});
      }

      const payment = (await mpResp.json().catch(() => ({}))) as {
        status?: string;
        external_reference?: string;
      };

      if (payment.status !== 'approved' || typeof payment.external_reference !== 'string') {
        return res.status(200).json({received: true, status: payment.status || 'unknown'});
      }

      const [refOwnerId, refPlanCode] = payment.external_reference.split(':');
      if (
        !isValidUuid(refOwnerId) ||
        (refPlanCode !== 'APP_BASICO' && refPlanCode !== 'APP_PRO_IA')
      ) {
        return res.status(200).json({received: true, skipped: 'invalid_external_reference'});
      }

      const activation = await activateSaasPlanInSupabase(refOwnerId, refPlanCode);
      return res.status(200).json({
        received: true,
        processed: activation.updated,
        planCode: refPlanCode,
      });
    } catch {
      return res.status(200).json({received: true});
    }
  });

  // ==================== EVOLUTION API (WHATSAPP / ATENDIMENTO IA) PROXY ====================
  const validateEvolutionInstanceName = (raw: unknown): string | null => {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!/^[a-zA-Z0-9_-]{3,64}$/.test(trimmed)) return null;
    return trimmed;
  };

  const requireEvolutionEnvAndAuth = async (
    req: express.Request,
    res: express.Response,
  ): Promise<{baseUrl: string; apiKey: string; webhookUrl: string} | null> => {
    const auth = await verifySupabaseSessionUser(req, res);
    if (!auth.ok) {
      return null;
    }

    const apiKey = (process.env.EVOLUTION_API_KEY || '').trim();
    const rawBaseUrl = (process.env.EVOLUTION_API_URL || 'https://cloudfy.live').trim().replace(/\/+$/, '');
    const rawWebhookUrl = (process.env.EVOLUTION_WEBHOOK_URL || 'https://cloudfy.live').trim();

    if (!apiKey) {
      res.status(503).json({
        error:
          'Chave EVOLUTION_API_KEY não configurada no servidor. Adicione EVOLUTION_API_KEY em Settings > Secrets.',
      });
      return null;
    }

    if (!isSafePublicHttpsUrl(rawBaseUrl)) {
      res.status(500).json({error: 'EVOLUTION_API_URL inválida no servidor.'});
      return null;
    }

    return {
      baseUrl: rawBaseUrl,
      apiKey,
      webhookUrl: isSafePublicHttpsUrl(rawWebhookUrl) ? rawWebhookUrl : 'https://cloudfy.live',
    };
  };

  const fetchEvolutionJson = async (
    url: string,
    apiKey: string,
    init: RequestInit = {},
  ): Promise<{status: number; ok: boolean; data: Record<string, unknown>}> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const resp = await fetch(url, {
        ...init,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          apikey: apiKey,
          ...(init.headers || {}),
        },
      });
      const text = await resp.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        parsed = {raw: text};
      }
      return {status: resp.status, ok: resp.ok, data: parsed};
    } finally {
      clearTimeout(timer);
    }
  };

  app.post('/api/evolution/instance/create', async (req, res) => {
    const cfg = await requireEvolutionEnvAndAuth(req, res);
    if (!cfg) return;

    const instanceName = validateEvolutionInstanceName(req.body?.instanceName);
    if (!instanceName) {
      return res.status(400).json({error: 'Nome de instância inválido.'});
    }

    try {
      const createPayload = {
        instanceName,
        qrcode: true,
        integration: 'WHATSAPP-BAILEYS',
        webhook: {
          url: cfg.webhookUrl,
          byEvents: false,
          base64: true,
          events: ['MESSAGES_UPSERT'],
        },
      };

      const created = await fetchEvolutionJson(`${cfg.baseUrl}/instance/create`, cfg.apiKey, {
        method: 'POST',
        body: JSON.stringify(createPayload),
      });

      if (created.ok) {
        return res.json(created.data);
      }

      // If instance already exists (403/409/400), automatically connect to fetch QR Code
      const connected = await fetchEvolutionJson(
        `${cfg.baseUrl}/instance/connect/${encodeURIComponent(instanceName)}`,
        cfg.apiKey,
        {method: 'GET'},
      );
      if (connected.ok) {
        return res.json(connected.data);
      }

      return res.status(created.status >= 400 ? created.status : 502).json({
        error:
          (created.data?.message as string) ||
          (connected.data?.message as string) ||
          'Erro ao criar ou conectar instância na Evolution API.',
        details: created.data,
      });
    } catch (err: unknown) {
      const e = err as {message?: string};
      return res.status(502).json({
        error: e?.message || 'Falha ao comunicar com a Evolution API.',
      });
    }
  });

  app.get('/api/evolution/instance/connect/:instancia', async (req, res) => {
    const cfg = await requireEvolutionEnvAndAuth(req, res);
    if (!cfg) return;

    const instancia = validateEvolutionInstanceName(req.params.instancia);
    if (!instancia) {
      return res.status(400).json({error: 'Nome de instância inválido.'});
    }

    try {
      const result = await fetchEvolutionJson(
        `${cfg.baseUrl}/instance/connect/${encodeURIComponent(instancia)}`,
        cfg.apiKey,
        {method: 'GET'},
      );
      return res.status(result.ok ? 200 : result.status).json(result.data);
    } catch (err: unknown) {
      const e = err as {message?: string};
      return res.status(502).json({error: e?.message || 'Erro ao buscar QR Code na Evolution API.'});
    }
  });

  app.get('/api/evolution/instance/connectionState/:instancia', async (req, res) => {
    const cfg = await requireEvolutionEnvAndAuth(req, res);
    if (!cfg) return;

    const instancia = validateEvolutionInstanceName(req.params.instancia);
    if (!instancia) {
      return res.status(400).json({error: 'Nome de instância inválido.'});
    }

    try {
      const result = await fetchEvolutionJson(
        `${cfg.baseUrl}/instance/connectionState/${encodeURIComponent(instancia)}`,
        cfg.apiKey,
        {method: 'GET'},
      );
      return res.status(result.ok ? 200 : result.status).json(result.data);
    } catch (err: unknown) {
      const e = err as {message?: string};
      return res.status(502).json({error: e?.message || 'Erro ao consultar estado da conexão.'});
    }
  });

  app.post('/api/evolution/group/create/:instancia', async (req, res) => {
    const cfg = await requireEvolutionEnvAndAuth(req, res);
    if (!cfg) return;

    const instancia = validateEvolutionInstanceName(req.params.instancia);
    if (!instancia) {
      return res.status(400).json({error: 'Nome de instância inválido.'});
    }

    const subject =
      typeof req.body?.subject === 'string' && req.body.subject.trim()
        ? req.body.subject.trim().slice(0, 100)
        : 'Notificações IA - Loja';
    const description =
      typeof req.body?.description === 'string' && req.body.description.trim()
        ? req.body.description.trim().slice(0, 250)
        : 'Grupo automático de alertas de vendas PDV e transbordo.';
    const rawParticipants = Array.isArray(req.body?.participants) ? req.body.participants : [];
    const participants = rawParticipants
      .map((p: unknown) => String(p || '').replace(/\D/g, ''))
      .filter((p: string) => p.length >= 10 && p.length <= 15);

    if (participants.length === 0) {
      return res.status(400).json({error: 'Informe ao menos um participante válido com DDD.'});
    }

    try {
      const result = await fetchEvolutionJson(
        `${cfg.baseUrl}/group/create/${encodeURIComponent(instancia)}`,
        cfg.apiKey,
        {
          method: 'POST',
          body: JSON.stringify({
            subject,
            description,
            participants,
          }),
        },
      );
      return res.status(result.ok ? 200 : result.status).json(result.data);
    } catch (err: unknown) {
      const e = err as {message?: string};
      return res.status(502).json({error: e?.message || 'Erro ao criar grupo no WhatsApp.'});
    }
  });

  app.delete('/api/evolution/instance/logout/:instancia', async (req, res) => {
    const cfg = await requireEvolutionEnvAndAuth(req, res);
    if (!cfg) return;

    const instancia = validateEvolutionInstanceName(req.params.instancia);
    if (!instancia) {
      return res.status(400).json({error: 'Nome de instância inválido.'});
    }

    try {
      const result = await fetchEvolutionJson(
        `${cfg.baseUrl}/instance/logout/${encodeURIComponent(instancia)}`,
        cfg.apiKey,
        {method: 'DELETE'},
      );
      return res.status(result.ok ? 200 : result.status).json(result.data);
    } catch (err: unknown) {
      const e = err as {message?: string};
      return res.status(502).json({error: e?.message || 'Erro ao desconectar WhatsApp.'});
    }
  });

  if (!IS_PRODUCTION) {
    // Serve a WebSocket-free /@vite/client shim when HMR is disabled so the browser
    // never opens a doomed ws://localhost:24678 or wss://...:24678 connection in AI Studio / Cloud Run.
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== 'undefined') {
  document.querySelectorAll('style[data-vite-dev-id]').forEach((el) => {
    sheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (typeof document === 'undefined' || linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (typeof document === 'undefined') return;
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
const { HTMLElement = class {} } = globalThis;
export class ErrorOverlay extends HTMLElement {
  constructor() { super(); }
  close() {}
}
`);
    });

    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true, hmr: false, ws: false},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RTerp server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
