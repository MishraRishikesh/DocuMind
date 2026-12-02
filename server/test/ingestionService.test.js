import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteDocument, ingestPdf } from '../src/services/ingestionService.js';
import { createDocumentStore } from '../src/store/documentStore.js';

function createMockCollection() {
  const records = new Map();
  return {
    records,
    failUpsert: false,
    failDelete: false,
    async upsert({ ids, embeddings, documents, metadatas }) {
      if (this.failUpsert) throw new Error('Chroma upsert unavailable');
      for (let i = 0; i < ids.length; i += 1) {
        records.set(ids[i], { embedding: embeddings[i], document: documents[i], metadata: metadatas[i] });
      }
    },
    async delete({ where }) {
      if (this.failDelete) throw new Error('Chroma delete unavailable');
      for (const [id, entry] of records.entries()) {
        if (entry.metadata.documentId === where.documentId) {
          records.delete(id);
        }
      }
    },
  };
}

const testConfig = {
  CHUNK_SIZE: 1000,
  CHUNK_OVERLAP: 180,
  MIN_CHUNK_CHARS: 40,
  MIN_AVG_CHARS_PER_PAGE: 40,
};

test('ingestPdf indexes chunks, deduplicates identical PDFs, and deletes safely', async () => {
  const store = createDocumentStore(':memory:');
  const collection = createMockCollection();
  let embedCalls = 0;

  const extractPages = async () => ({
    pageCount: 2,
    totalChars: 240,
    pages: [
      { pageNumber: 1, text: 'Page one content with enough length to be indexed properly in ChromaDB.' },
      { pageNumber: 2, text: 'Page two content with enough length to be indexed properly in ChromaDB.' },
    ],
  });

  const embedChunks = async (texts) => {
    embedCalls += 1;
    return texts.map(() => [0.1, 0.2, 0.3]);
  };

  const buffer = Buffer.from('%PDF-1.4 fake-content-1');

  const first = await ingestPdf({
    buffer,
    originalName: '../unsafe/Report 2026.pdf',
    store,
    getCollection: async () => collection,
    config: testConfig,
    extractPages,
    embedChunks,
  });

  assert.equal(first.outcome, 'uploaded');
  assert.equal(first.document.status, 'ready');
  assert.equal(first.document.fileName, 'Report 2026.pdf');
  assert.equal(first.document.chunkCount, 2);
  assert.equal(collection.records.size, 2);
  assert.equal(embedCalls, 1);

  // Duplicate upload should not re-embed or add more vectors
  const dup = await ingestPdf({
    buffer,
    originalName: 'Report 2026 Copy.pdf',
    store,
    getCollection: async () => collection,
    config: testConfig,
    extractPages,
    embedChunks,
  });

  assert.equal(dup.outcome, 'duplicate');
  assert.equal(dup.document.id, first.document.id);
  assert.equal(embedCalls, 1);
  assert.equal(collection.records.size, 2);

  // Delete removes both Chroma vectors and SQLite record
  const del = await deleteDocument({
    id: first.document.id,
    store,
    getCollection: async () => collection,
  });
  assert.equal(del.deleted, true);
  assert.equal(collection.records.size, 0);
  assert.equal(store.findById(first.document.id), null);

  store.close();
});

test('ingestPdf rolls back SQLite record if ChromaDB upsert fails', async () => {
  const store = createDocumentStore(':memory:');
  const collection = createMockCollection();
  collection.failUpsert = true;

  await assert.rejects(
    () =>
      ingestPdf({
        buffer: Buffer.from('%PDF-1.4 rollback-test'),
        originalName: 'rollback.pdf',
        store,
        getCollection: async () => collection,
        config: testConfig,
        extractPages: async () => ({
          pageCount: 1,
          totalChars: 100,
          pages: [{ pageNumber: 1, text: 'Enough text for a single valid chunk in the test.' }],
        }),
        embedChunks: async (texts) => texts.map(() => [0.5, 0.5]),
      }),
    /Chroma upsert unavailable/
  );

  assert.equal(store.listVisible().length, 0);
  store.close();
});

test('deleteDocument marks delete_failed on ChromaDB failure and succeeds on retry', async () => {
  const store = createDocumentStore(':memory:');
  const collection = createMockCollection();

  const res = await ingestPdf({
    buffer: Buffer.from('%PDF-1.4 partial-delete'),
    originalName: 'partial.pdf',
    store,
    getCollection: async () => collection,
    config: testConfig,
    extractPages: async () => ({
      pageCount: 1,
      totalChars: 100,
      pages: [{ pageNumber: 1, text: 'Enough text for a single valid chunk in the test.' }],
    }),
    embedChunks: async (texts) => texts.map(() => [0.5, 0.5]),
  });

  collection.failDelete = true;
  await assert.rejects(
    () => deleteDocument({ id: res.document.id, store, getCollection: async () => collection }),
    (err) => err.statusCode === 502
  );

  const failedDoc = store.findById(res.document.id);
  assert.equal(failedDoc.status, 'delete_failed');
  assert.equal(collection.records.size, 1);

  // Retry succeeds when Chroma recovers
  collection.failDelete = false;
  const retry = await deleteDocument({ id: res.document.id, store, getCollection: async () => collection });
  assert.equal(retry.deleted, true);
  assert.equal(store.findById(res.document.id), null);
  assert.equal(collection.records.size, 0);

  store.close();
});
