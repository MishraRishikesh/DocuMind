import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { checkChromaHealth, getChromaCollection } from './config/chroma.js';
import { env, hasValidGeminiKey } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createDocumentRouter } from './routes/documentRoutes.js';
import { createQueryRouter } from './routes/queryRoutes.js';

export function createApp({
  store,
  getCollection = getChromaCollection,
  checkChroma = checkChromaHealth,
  config = env,
}) {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: config.CLIENT_ORIGIN,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', async (_req, res) => {
    const sqlite = store.checkHealth();
    const chroma = await checkChroma();
    const geminiConfigured = hasValidGeminiKey();

    const ok = sqlite.connected && chroma.connected;
    res.status(ok ? 200 : 503).json({
      ok,
      sqliteConnected: sqlite.connected,
      chromaConnected: chroma.connected,
      chromaError: chroma.error ?? null,
      geminiConfigured,
      documentCount: sqlite.connected ? store.countReady() : 0,
      models: {
        generation: config.GEMINI_GENERATION_MODEL,
        embedding: config.GEMINI_EMBEDDING_MODEL,
      },
      chunking: {
        chunkSize: config.CHUNK_SIZE,
        chunkOverlap: config.CHUNK_OVERLAP,
      },
    });
  });

  app.use('/api/documents', createDocumentRouter({ store, getCollection, config }));
  app.use('/api/query', createQueryRouter({ store, getCollection, config }));

  app.use((_req, res) => {
    res.status(404).json({ error: 'Route not found' });
  });

  app.use(errorHandler);

  return app;
}
