import { z } from 'zod';
import { getGeminiClient } from '../config/gemini.js';
import { embedQuestion } from './embeddingService.js';

const llmResponseSchema = z.object({
  answer: z.string().min(1),
  sufficientEvidence: z.boolean(),
  citedChunkIds: z.array(z.string()).default([]),
});

const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    answer: { type: 'STRING' },
    sufficientEvidence: { type: 'BOOLEAN' },
    citedChunkIds: {
      type: 'ARRAY',
      items: { type: 'STRING' },
    },
  },
  required: ['answer', 'sufficientEvidence', 'citedChunkIds'],
};

const SYSTEM_INSTRUCTION = [
  'You are DocuMind, a document-grounded question-answering assistant.',
  'Answer the user question using ONLY the provided document excerpts.',
  'Do NOT use outside knowledge, assumptions, or unstated facts.',
  'Synthesize relevant findings across ALL provided excerpts and documents.',
  'When evaluating issues, compliance, or quality, clearly distinguish explicit requirement violations from potential risks, caveats, or usability observations—do not omit relevant risks or usability findings merely because they are not strict requirement violations.',
  'If the provided excerpts do not contain enough information to answer the question, set sufficientEvidence to false, set citedChunkIds to an empty array [], and clearly state what is missing.',
  'When sufficientEvidence is true, include in citedChunkIds ONLY the minimal set of exact chunkId values from the provided excerpts needed to support every claim in your answer.',
  'Avoid citing redundant or tangential excerpts when fewer chunks already fully support the answer, while preserving citations from every distinct document or page that contributes unique evidence.',
].join(' ');

const MAX_GENERATION_RETRIES = 3;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status) {
  return status === 429 || status === 503 || status === 504 || status === 500;
}

function classifyUpstreamError(err) {
  const status = err?.status ?? err?.statusCode;
  if (err?.name === 'AbortError' || /timeout|timed out/i.test(err?.message || '')) {
    const timeoutErr = new Error('Gemini generation request timed out.');
    timeoutErr.statusCode = 504;
    return timeoutErr;
  }
  if (status && !err.statusCode) {
    err.statusCode = status;
  }
  return err;
}

async function defaultGenerateAnswer({ question, chunks, config }) {
  const ai = getGeminiClient();

  const contextBlock = chunks
    .map(
      (c) =>
        `[chunkId: ${c.chunkId} | file: ${c.metadata.fileName} | page: ${c.metadata.pageNumber}]\n${c.text}`
    )
    .join('\n\n---\n\n');

  const prompt = `Context Excerpts:\n${contextBlock}\n\nQuestion: ${question}`;

  let response;
  for (let attempt = 0; attempt < MAX_GENERATION_RETRIES; attempt += 1) {
    try {
      response = await ai.models.generateContent({
        model: config.GEMINI_GENERATION_MODEL,
        contents: prompt,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema: GEMINI_RESPONSE_SCHEMA,
        },
      });
      break;
    } catch (err) {
      const status = err?.status ?? err?.statusCode;
      const isTimeout = err?.name === 'AbortError' || /timeout|timed out/i.test(err?.message || '');
      if (attempt < MAX_GENERATION_RETRIES - 1 && (isRetryableStatus(status) || isTimeout)) {
        await sleep(800 * 2 ** attempt);
        continue;
      }
      throw classifyUpstreamError(err);
    }
  }

  const rawText = response.text;
  if (!rawText) {
    const err = new Error('Gemini returned an empty response.');
    err.statusCode = 502;
    throw err;
  }

  let parsedJson;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    const err = new Error('Gemini returned invalid JSON for grounded response.');
    err.statusCode = 502;
    throw err;
  }

  return llmResponseSchema.parse(parsedJson);
}

/**
 * Resolves and validates document scope against ready documents in SQLite.
 */
function resolveTargetDocuments(store, documentIds) {
  const readyDocs = store.listVisible().filter((d) => d.status === 'ready');
  const readyById = new Map(readyDocs.map((d) => [d.id, d]));

  if (!Array.isArray(documentIds) || documentIds.length === 0) {
    return readyDocs.map((d) => d.id);
  }

  const uniqueIds = [...new Set(documentIds.map((id) => id.trim()).filter(Boolean))];
  const invalidIds = uniqueIds.filter((id) => !readyById.has(id));
  if (invalidIds.length > 0) {
    const err = new Error(
      `Invalid, deleted, or non-ready documentId(s): ${invalidIds.join(', ')}`
    );
    err.statusCode = 400;
    throw err;
  }

  return uniqueIds;
}

/**
 * Validates model-returned chunk IDs against the exact retrieved set and hydrates
 * all citation metadata exclusively from server-side ChromaDB results.
 */
export function verifyAndHydrateCitations(citedChunkIds, retrievedChunks) {
  const retrievedById = new Map(retrievedChunks.map((c) => [c.chunkId, c]));
  const seen = new Set();
  const hydrated = [];

  for (const rawId of citedChunkIds ?? []) {
    const chunkId = typeof rawId === 'string' ? rawId.trim() : '';
    if (!chunkId || seen.has(chunkId)) continue;

    const match = retrievedById.get(chunkId);
    if (!match) continue;

    seen.add(chunkId);
    hydrated.push({
      chunkId: match.chunkId,
      documentId: match.metadata.documentId,
      fileName: match.metadata.fileName,
      pageNumber: match.metadata.pageNumber,
      excerpt: match.text,
      distance: match.distance,
      score: match.score,
    });
  }

  return hydrated;
}

/**
 * Executes the full RAG pipeline: scope validation -> QUESTION_ANSWERING embedding ->
 * ChromaDB retrieval -> distance gating -> grounded Gemini generation -> server-side citation verification.
 */
export async function answerQuestion({
  question,
  documentIds,
  store,
  getCollection,
  config,
  embedQuery = embedQuestion,
  generateAnswer = defaultGenerateAnswer,
}) {
  const targetDocIds = resolveTargetDocuments(store, documentIds);
  if (targetDocIds.length === 0) {
    return {
      answer: 'No ready documents are indexed yet. Upload at least one PDF before asking questions.',
      sufficientEvidence: false,
      citations: [],
      retrievedCount: 0,
    };
  }

  const queryEmbedding = await embedQuery(question);
  const collection = await getCollection();

  const where =
    targetDocIds.length === 1
      ? { documentId: targetDocIds[0] }
      : { documentId: { $in: targetDocIds } };

  const topK = config.RAG_TOP_K ?? 8;
  const maxDistance = config.RAG_MAX_DISTANCE ?? 0.8;

  const queryResult = await collection.query({
    queryEmbeddings: [queryEmbedding],
    nResults: topK,
    where,
    include: ['documents', 'metadatas', 'distances'],
  });

  const ids = queryResult.ids?.[0] ?? [];
  const docs = queryResult.documents?.[0] ?? [];
  const metas = queryResult.metadatas?.[0] ?? [];
  const distances = queryResult.distances?.[0] ?? [];

  const candidates = ids.map((chunkId, idx) => {
    const distance = typeof distances[idx] === 'number' ? distances[idx] : 1;
    return {
      chunkId,
      text: docs[idx] ?? '',
      metadata: metas[idx] ?? {},
      distance: Number(distance.toFixed(4)),
      score: Number((1 - distance).toFixed(4)),
    };
  });

  if (candidates.length > 0) {
    console.log(
      '[RAG] retrieved distances:',
      candidates.map((c) => ({
        chunkId: c.chunkId,
        page: c.metadata?.pageNumber,
        distance: c.distance,
      }))
    );
  }

  const filtered = candidates.filter((c) => c.distance <= maxDistance && c.text.trim().length > 0);
  if (filtered.length === 0) {
    return {
      answer:
        'I could not find sufficiently relevant evidence in the selected documents to answer this question.',
      sufficientEvidence: false,
      citations: [],
      retrievedCount: 0,
    };
  }

  const llmOutput = await generateAnswer({
    question,
    chunks: filtered,
    config,
  });

  if (!llmOutput.sufficientEvidence) {
    return {
      answer: llmOutput.answer,
      sufficientEvidence: false,
      citations: [],
      retrievedCount: filtered.length,
    };
  }

  const verifiedCitations = verifyAndHydrateCitations(llmOutput.citedChunkIds, filtered);
  if (verifiedCitations.length === 0) {
    return {
      answer:
        'I could not verify supporting citations from the retrieved document excerpts for this question.',
      sufficientEvidence: false,
      citations: [],
      retrievedCount: filtered.length,
    };
  }

  return {
    answer: llmOutput.answer,
    sufficientEvidence: true,
    citations: verifiedCitations,
    retrievedCount: filtered.length,
  };
}
