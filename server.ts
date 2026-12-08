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

  if (!IS_PRODUCTION) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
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
