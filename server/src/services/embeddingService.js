import { env } from '../config/env.js';
import { getGeminiClient } from '../config/gemini.js';

const DEFAULT_BATCH_SIZE = 50;
const MAX_RETRIES = 3;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableError(err) {
  const status = err?.status ?? err?.statusCode ?? err?.code;
  return status === 429 || status === 503 || status === 500;
}

async function embedBatchWithRetry(texts, taskType) {
  const ai = getGeminiClient();

  for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
    try {
      const response = await ai.models.embedContent({
        model: env.GEMINI_EMBEDDING_MODEL,
        contents: texts,
        config: { taskType },
      });

      const vectors = (response.embeddings ?? []).map((item) => item.values);
      if (vectors.length !== texts.length || vectors.some((v) => !Array.isArray(v) || v.length === 0)) {
        throw new Error(`Embedding count mismatch: expected ${texts.length}, got ${vectors.length}`);
      }
      return vectors;
    } catch (err) {
      if (attempt < MAX_RETRIES - 1 && isRetryableError(err)) {
        await sleep(500 * 2 ** attempt);
        continue;
      }
      throw err;
    }
  }
}

/**
 * Generates embeddings for document chunks using RETRIEVAL_DOCUMENT.
 */
export async function embedDocumentChunks(texts, { batchSize = DEFAULT_BATCH_SIZE } = {}) {
  if (!Array.isArray(texts) || texts.length === 0) return [];

  const allEmbeddings = [];
  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const vectors = await embedBatchWithRetry(batch, 'RETRIEVAL_DOCUMENT');
    allEmbeddings.push(...vectors);
  }
  return allEmbeddings;
}

/**
 * Generates an embedding for a user's question using QUESTION_ANSWERING.
 */
export async function embedQuestion(question) {
  const [vector] = await embedBatchWithRetry([question], 'QUESTION_ANSWERING');
  return vector;
}
