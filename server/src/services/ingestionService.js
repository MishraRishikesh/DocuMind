import crypto from 'node:crypto';
import { sanitizeFileName } from '../middleware/upload.js';
import { chunkPages } from './chunkService.js';
import { embedDocumentChunks } from './embeddingService.js';
import { extractPdfPages } from './pdfService.js';

export function computeFileHash(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/**
 * Ingests a single PDF buffer: deduplicates via SHA-256, extracts pages, chunks within
 * page boundaries, embeds with RETRIEVAL_DOCUMENT, upserts to ChromaDB, and records in SQLite.
 * Rolls back partial state if embedding or ChromaDB upsert fails.
 */
export async function ingestPdf({
  buffer,
  originalName,
  store,
  getCollection,
  config,
  extractPages = extractPdfPages,
  embedChunks = embedDocumentChunks,
}) {
  const fileName = sanitizeFileName(originalName);
  const fileHash = computeFileHash(buffer);

  const existing = store.findByHash(fileHash);
  if (existing && existing.status !== 'failed') {
    return {
      outcome: 'duplicate',
      document: existing,
    };
  }

  // If a prior attempt failed, clear the failed row before retrying.
  if (existing && existing.status === 'failed') {
    store.deleteById(existing.id);
  }

  const extracted = await extractPages(buffer, {
    minAvgCharsPerPage: config.MIN_AVG_CHARS_PER_PAGE,
  });

  const documentId = `doc_${crypto.randomBytes(6).toString('hex')}`;
  const createdAt = Date.now();

  const chunks = chunkPages(extracted.pages, {
    documentId,
    fileName,
    fileHash,
    chunkSize: config.CHUNK_SIZE,
    chunkOverlap: config.CHUNK_OVERLAP,
    minChunkChars: config.MIN_CHUNK_CHARS,
    createdAt,
  });

  if (chunks.length === 0) {
    const err = new Error('No indexable text chunks remained after extraction.');
    err.statusCode = 422;
    throw err;
  }

  store.create({
    id: documentId,
    fileName,
    fileHash,
    pageCount: extracted.pageCount,
    chunkCount: 0,
    status: 'processing',
  });

  try {
    const embeddings = await embedChunks(chunks.map((c) => c.text));
    const collection = await getCollection();

    await collection.upsert({
      ids: chunks.map((c) => c.id),
      embeddings,
      documents: chunks.map((c) => c.text),
      metadatas: chunks.map((c) => c.metadata),
    });

    const readyDoc = store.updateStatus(documentId, 'ready', {
      chunkCount: chunks.length,
    });

    return {
      outcome: 'uploaded',
      document: readyDoc,
    };
  } catch (err) {
    // Best-effort cleanup in ChromaDB and SQLite rollback so failed uploads don't pollute state.
    try {
      const collection = await getCollection();
      await collection.delete({ where: { documentId } });
    } catch {
      // Ignore cleanup errors if Chroma itself is down.
    }
    store.deleteById(documentId);
    throw err;
  }
}

/**
 * Safely deletes a document from both ChromaDB and SQLite.
 * Marks status='deleting' first and preserves a retryable 'delete_failed' record if Chroma fails.
 */
export async function deleteDocument({ id, store, getCollection }) {
  const doc = store.findById(id);
  if (!doc) {
    const err = new Error(`Document "${id}" not found.`);
    err.statusCode = 404;
    throw err;
  }

  store.updateStatus(id, 'deleting');

  try {
    const collection = await getCollection();
    await collection.delete({ where: { documentId: id } });
  } catch (cause) {
    store.updateStatus(id, 'delete_failed', {
      errorMessage: `ChromaDB vector deletion failed: ${cause.message}`,
    });
    const err = new Error(`Failed to remove vectors from ChromaDB. Retry delete for "${id}".`);
    err.statusCode = 502;
    throw err;
  }

  store.deleteById(id);
  return { deleted: true, id };
}
