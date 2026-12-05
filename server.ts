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
