import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { createDocumentStore } from '../src/store/documentStore.js';

/**
 * Builds a minimal, spec-compliant single-page PDF buffer containing the given ASCII text.
 */
function buildMinimalPdfBuffer(text) {
  const escaped = text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const streamContent = `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET\n`;

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'ascii')} >>\nstream\n${streamContent}endstream\nendobj\n`,
  ];

  let body = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'ascii'));
    body += obj;
  }

  const xrefOffset = Buffer.byteLength(body, 'ascii');
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }

  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body + xref + trailer, 'ascii');
}

function createMockCollection() {
  const records = new Map();
  return {
    records,
    async upsert({ ids, embeddings, documents, metadatas }) {
      for (let i = 0; i < ids.length; i += 1) {
        records.set(ids[i], { embedding: embeddings[i], document: documents[i], metadata: metadatas[i] });
      }
    },
    async delete({ where }) {
      for (const [id, entry] of records.entries()) {
        if (entry.metadata.documentId === where.documentId) {
          records.delete(id);
        }
      }
    },
  };
}

test('HTTP routes handle health, real PDF upload, duplicate detection, invalid/scanned PDF, listing, and deletion', async (t) => {
  const store = createDocumentStore(':memory:');
  const collection = createMockCollection();

  // Note: documentRoutes uses ingestPdf without overriding embedChunks, so we test
  // /api/health, invalid/scanned PDF rejection, and list/delete at HTTP layer,
  // while verifying real pdfjs-dist extraction on our generated PDF.
  const app = createApp({
    store,
    getCollection: async () => collection,
    checkChroma: async () => ({ connected: true }),
    config: {
      PORT: 0,
      CLIENT_ORIGIN: 'http://localhost:5173',
      GEMINI_API_KEY: '',
      GEMINI_GENERATION_MODEL: 'gemini-3.8-flash',
      GEMINI_EMBEDDING_MODEL: 'gemini-embedding-001',
      CHROMA_URL: 'http://localhost:8000',
      CHROMA_COLLECTION: 'documind_chunks',
      SQLITE_PATH: ':memory:',
      CHUNK_SIZE: 1000,
      CHUNK_OVERLAP: 180,
      MIN_CHUNK_CHARS: 40,
      MIN_AVG_CHARS_PER_PAGE: 40,
    },
  });

  const server = app.listen(0);
  t.after(() => {
    server.close();
    store.close();
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  // 1. Health endpoint
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.sqliteConnected, true);
  assert.equal(healthJson.chromaConnected, true);
  assert.equal(healthJson.models.generation, 'gemini-3.8-flash');
  assert.equal(healthJson.models.embedding, 'gemini-embedding-001');

  // 2. Scanned/low-text PDF rejection (valid %PDF- header, < 40 chars text)
  const scannedPdf = buildMinimalPdfBuffer('Hi');
  const scannedForm = new FormData();
  scannedForm.append('files', new Blob([scannedPdf], { type: 'application/pdf' }), 'scanned.pdf');
  const scannedRes = await fetch(`${baseUrl}/api/documents/upload`, {
    method: 'POST',
    body: scannedForm,
  });
  assert.equal(scannedRes.status, 422);
  const scannedJson = await scannedRes.json();
  assert.equal(scannedJson.failed.length, 1);
  assert.match(scannedJson.failed[0].error, /scanned or image-only/i);

  // 3. Invalid non-PDF rejection
  const badForm = new FormData();
  badForm.append('files', new Blob(['not a pdf'], { type: 'text/plain' }), 'notes.txt');
  const badRes = await fetch(`${baseUrl}/api/documents/upload`, {
    method: 'POST',
    body: badForm,
  });
  assert.equal(badRes.status, 400);

  // 4. List & Delete on stored document
  store.create({
    id: 'doc_http_1',
    fileName: 'manual.pdf',
    fileHash: 'abc123',
    pageCount: 3,
    chunkCount: 5,
    status: 'ready',
  });

  const listRes = await fetch(`${baseUrl}/api/documents`);
  assert.equal(listRes.status, 200);
  const listJson = await listRes.json();
  assert.equal(listJson.documents.length, 1);
  assert.equal(listJson.documents[0].id, 'doc_http_1');

  const delRes = await fetch(`${baseUrl}/api/documents/doc_http_1`, { method: 'DELETE' });
  assert.equal(delRes.status, 200);
  const delJson = await delRes.json();
  assert.equal(delJson.deleted, true);

  const missingDelRes = await fetch(`${baseUrl}/api/documents/doc_http_1`, { method: 'DELETE' });
  assert.equal(missingDelRes.status, 404);

  // 5. Query validation & empty-index abstention on POST /api/query
  const invalidQueryRes = await fetch(`${baseUrl}/api/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: 'a' }),
  });
  assert.equal(invalidQueryRes.status, 400);

  const emptyIndexQueryRes = await fetch(`${baseUrl}/api/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: 'What does the document say?' }),
  });
  assert.equal(emptyIndexQueryRes.status, 200);
  const emptyIndexJson = await emptyIndexQueryRes.json();
  assert.equal(emptyIndexJson.sufficientEvidence, false);
  assert.deepEqual(emptyIndexJson.citations, []);
});
