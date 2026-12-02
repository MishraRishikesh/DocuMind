import assert from 'node:assert/strict';
import test from 'node:test';
import { answerQuestion, verifyAndHydrateCitations } from '../src/services/ragService.js';
import { createDocumentStore } from '../src/store/documentStore.js';

const baseConfig = {
  GEMINI_GENERATION_MODEL: 'gemini-3.8-flash',
  GEMINI_EMBEDDING_MODEL: 'gemini-embedding-001',
  RAG_TOP_K: 8,
  RAG_MAX_DISTANCE: 0.8,
};

test('verifyAndHydrateCitations strips fabricated chunkIds and hydrates exclusively from retrieved chunks', () => {
  const retrieved = [
    {
      chunkId: 'doc_1_p2_c0',
      text: 'Authoritative text from page two.',
      metadata: { documentId: 'doc_1', fileName: 'report.pdf', pageNumber: 2 },
      distance: 0.21,
      score: 0.79,
    },
  ];

  const citations = verifyAndHydrateCitations(
    ['doc_fake_p99_c0', 'doc_1_p2_c0', 'doc_1_p2_c0', 'another_hallucinated_id'],
    retrieved
  );

  assert.equal(citations.length, 1);
  assert.deepEqual(citations[0], {
    chunkId: 'doc_1_p2_c0',
    documentId: 'doc_1',
    fileName: 'report.pdf',
    pageNumber: 2,
    excerpt: 'Authoritative text from page two.',
    distance: 0.21,
    score: 0.79,
  });
});

test('answerQuestion rejects invalid, deleted, or non-ready documentIds with 400', async () => {
  const store = createDocumentStore(':memory:');
  store.create({
    id: 'doc_ready',
    fileName: 'ready.pdf',
    fileHash: 'h1',
    pageCount: 1,
    chunkCount: 1,
    status: 'ready',
  });
  store.create({
    id: 'doc_processing',
    fileName: 'proc.pdf',
    fileHash: 'h2',
    pageCount: 1,
    chunkCount: 0,
    status: 'processing',
  });

  await assert.rejects(
    () =>
      answerQuestion({
        question: 'What is inside?',
        documentIds: ['doc_missing'],
        store,
        getCollection: async () => ({}),
        config: baseConfig,
      }),
    (err) => err.statusCode === 400 && /Invalid, deleted, or non-ready/.test(err.message)
  );

  await assert.rejects(
    () =>
      answerQuestion({
        question: 'What is inside?',
        documentIds: ['doc_processing'],
        store,
        getCollection: async () => ({}),
        config: baseConfig,
      }),
    (err) => err.statusCode === 400
  );

  store.close();
});

test('answerQuestion scopes retrieval to supplied documentIds and defaults to all ready documents', async () => {
  const store = createDocumentStore(':memory:');
  store.create({ id: 'doc_a', fileName: 'a.pdf', fileHash: 'ha', pageCount: 1, chunkCount: 1, status: 'ready' });
  store.create({ id: 'doc_b', fileName: 'b.pdf', fileHash: 'hb', pageCount: 1, chunkCount: 1, status: 'ready' });

  const capturedWheres = [];
  const mockCollection = {
    async query({ where }) {
      capturedWheres.push(where);
      return {
        ids: [['doc_a_p1_c0']],
        documents: [['Revenue was 42M in Q3.']],
        metadatas: [[{ documentId: 'doc_a', fileName: 'a.pdf', pageNumber: 1 }]],
        distances: [[0.18]],
      };
    },
  };

  // No documentIds -> searches both doc_a and doc_b
  const resAll = await answerQuestion({
    question: 'What was Q3 revenue?',
    store,
    getCollection: async () => mockCollection,
    config: baseConfig,
    embedQuery: async () => [0.1, 0.2],
    generateAnswer: async () => ({
      answer: 'Revenue was 42M in Q3.',
      sufficientEvidence: true,
      citedChunkIds: ['doc_a_p1_c0'],
    }),
  });

  assert.deepEqual([...capturedWheres[0].documentId.$in].sort(), ['doc_a', 'doc_b']);
  assert.equal(resAll.sufficientEvidence, true);
  assert.equal(resAll.citations[0].pageNumber, 1);

  // Explicit single documentId -> restricts where filter
  await answerQuestion({
    question: 'What was Q3 revenue?',
    documentIds: ['doc_a'],
    store,
    getCollection: async () => mockCollection,
    config: baseConfig,
    embedQuery: async () => [0.1, 0.2],
    generateAnswer: async () => ({
      answer: 'Revenue was 42M in Q3.',
      sufficientEvidence: true,
      citedChunkIds: ['doc_a_p1_c0'],
    }),
  });

  assert.deepEqual(capturedWheres[1], { documentId: 'doc_a' });
  store.close();
});

test('answerQuestion abstains pre-LLM when all chunks exceed RAG_MAX_DISTANCE', async () => {
  const store = createDocumentStore(':memory:');
  store.create({ id: 'doc_a', fileName: 'a.pdf', fileHash: 'ha', pageCount: 1, chunkCount: 1, status: 'ready' });

  let llmCalled = false;
  const res = await answerQuestion({
    question: 'Unrelated question?',
    store,
    getCollection: async () => ({
      async query() {
        return {
          ids: [['doc_a_p1_c0']],
          documents: [['Some unrelated content.']],
          metadatas: [[{ documentId: 'doc_a', fileName: 'a.pdf', pageNumber: 1 }]],
          distances: [[0.95]],
        };
      },
    }),
    config: { ...baseConfig, RAG_MAX_DISTANCE: 0.7 },
    embedQuery: async () => [0.1, 0.2],
    generateAnswer: async () => {
      llmCalled = true;
      return { answer: 'Should not run', sufficientEvidence: true, citedChunkIds: [] };
    },
  });

  assert.equal(llmCalled, false);
  assert.equal(res.sufficientEvidence, false);
  assert.deepEqual(res.citations, []);
  store.close();
});

test('answerQuestion forces empty citations on LLM abstention or all-fabricated chunkIds', async () => {
  const store = createDocumentStore(':memory:');
  store.create({ id: 'doc_a', fileName: 'a.pdf', fileHash: 'ha', pageCount: 1, chunkCount: 1, status: 'ready' });

  const mockCollection = {
    async query() {
      return {
        ids: [['doc_a_p1_c0']],
        documents: [['Only page 1 text.']],
        metadatas: [[{ documentId: 'doc_a', fileName: 'a.pdf', pageNumber: 1 }]],
        distances: [[0.2]],
      };
    },
  };

  // Case A: LLM says sufficientEvidence: false but mistakenly passes a chunkId
  const abstained = await answerQuestion({
    question: 'Missing info?',
    store,
    getCollection: async () => mockCollection,
    config: baseConfig,
    embedQuery: async () => [0.1, 0.2],
    generateAnswer: async () => ({
      answer: 'The document does not mention this.',
      sufficientEvidence: false,
      citedChunkIds: ['doc_a_p1_c0'],
    }),
  });
  assert.equal(abstained.sufficientEvidence, false);
  assert.deepEqual(abstained.citations, []);

  // Case B: LLM says sufficientEvidence: true but only cites fabricated chunkId
  const fabricated = await answerQuestion({
    question: 'Fabricated?',
    store,
    getCollection: async () => mockCollection,
    config: baseConfig,
    embedQuery: async () => [0.1, 0.2],
    generateAnswer: async () => ({
      answer: 'Claimed answer.',
      sufficientEvidence: true,
      citedChunkIds: ['doc_fake_p99_c0'],
    }),
  });
  assert.equal(fabricated.sufficientEvidence, false);
  assert.deepEqual(fabricated.citations, []);

  store.close();
});

test('answerQuestion preserves cross-document citations while excluding uncited redundant chunks', async () => {
  const store = createDocumentStore(':memory:');
  store.create({ id: 'doc_spec', fileName: 'spec.pdf', fileHash: 'hs', pageCount: 3, chunkCount: 2, status: 'ready' });
  store.create({ id: 'doc_audit', fileName: 'audit.pdf', fileHash: 'ha', pageCount: 2, chunkCount: 1, status: 'ready' });

  const mockCollection = {
    async query() {
      return {
        ids: [['doc_spec_p1_c0', 'doc_spec_p1_c1', 'doc_audit_p2_c0']],
        documents: [
          [
            'Requirement violation: Password reset tokens must expire within 15 minutes (currently 24 hours).',
            'Overlapping redundant background paragraph about login UI layout.',
            'Usability observation: Error banner disappears after 2 seconds before screen readers finish.',
          ],
        ],
        metadatas: [
          [
            { documentId: 'doc_spec', fileName: 'spec.pdf', pageNumber: 1 },
            { documentId: 'doc_spec', fileName: 'spec.pdf', pageNumber: 1 },
            { documentId: 'doc_audit', fileName: 'audit.pdf', pageNumber: 2 },
          ],
        ],
        distances: [[0.19, 0.31, 0.24]],
      };
    },
  };

  const res = await answerQuestion({
    question: 'What requirement violations or usability risks were found?',
    store,
    getCollection: async () => mockCollection,
    config: baseConfig,
    embedQuery: async () => [0.1, 0.2],
    generateAnswer: async () => ({
      answer:
        'Requirement violation: reset tokens expire in 24h instead of 15m. Usability observation: error banner disappears after 2 seconds.',
      sufficientEvidence: true,
      citedChunkIds: ['doc_spec_p1_c0', 'doc_audit_p2_c0', 'doc_hallucinated_p9_c0'],
    }),
  });

  assert.equal(res.sufficientEvidence, true);
  assert.equal(res.retrievedCount, 3);
  assert.equal(res.citations.length, 2);
  assert.deepEqual(
    res.citations.map((c) => ({ documentId: c.documentId, fileName: c.fileName, pageNumber: c.pageNumber })),
    [
      { documentId: 'doc_spec', fileName: 'spec.pdf', pageNumber: 1 },
      { documentId: 'doc_audit', fileName: 'audit.pdf', pageNumber: 2 },
    ]
  );

  store.close();
});
