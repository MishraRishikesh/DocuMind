import assert from 'node:assert/strict';
import test from 'node:test';
import { chunkPages } from '../src/services/chunkService.js';

test('chunkPages preserves exact pageNumber and never crosses page boundaries', () => {
  const pages = [
    { pageNumber: 1, text: 'Alpha sentence one. '.repeat(35) }, // ~700 chars
    { pageNumber: 2, text: 'Beta sentence two. '.repeat(35) },  // ~665 chars
  ];

  const chunks = chunkPages(pages, {
    documentId: 'doc_test1',
    fileName: 'sample.pdf',
    fileHash: 'hash123',
    chunkSize: 300,
    chunkOverlap: 60,
    minChunkChars: 40,
    createdAt: 1700000000000,
  });

  assert.ok(chunks.length >= 4);

  const page1Chunks = chunks.filter((c) => c.metadata.pageNumber === 1);
  const page2Chunks = chunks.filter((c) => c.metadata.pageNumber === 2);

  assert.ok(page1Chunks.length >= 2);
  assert.ok(page2Chunks.length >= 2);

  for (const c of page1Chunks) {
    assert.ok(!c.text.includes('Beta'), 'Page 1 chunk must not contain Page 2 text');
    assert.equal(c.metadata.documentId, 'doc_test1');
    assert.equal(c.metadata.fileName, 'sample.pdf');
    assert.match(c.id, /^doc_test1_p1_c\d+$/);
  }

  for (const c of page2Chunks) {
    assert.ok(!c.text.includes('Alpha'), 'Page 2 chunk must not contain Page 1 text');
    assert.match(c.id, /^doc_test1_p2_c\d+$/);
  }
});

test('chunkPages respects configurable chunkSize and drops tiny fragments', () => {
  const pages = [
    { pageNumber: 1, text: 'Short' }, // < minChunkChars (40)
    { pageNumber: 2, text: 'Word '.repeat(260) }, // 1300 chars
  ];

  const chunks = chunkPages(pages, {
    documentId: 'doc_test2',
    fileName: 'config.pdf',
    fileHash: 'hash456',
    chunkSize: 500,
    chunkOverlap: 100,
    minChunkChars: 40,
  });

  assert.equal(chunks.filter((c) => c.metadata.pageNumber === 1).length, 0);
  const page2 = chunks.filter((c) => c.metadata.pageNumber === 2);
  assert.ok(page2.length >= 3);
  for (const c of page2) {
    assert.ok(c.text.length <= 500);
    assert.ok(c.text.length >= 40);
  }
});

test('chunkPages throws if chunkOverlap >= chunkSize', () => {
  assert.throws(() => {
    chunkPages([{ pageNumber: 1, text: 'A'.repeat(200) }], {
      documentId: 'doc_bad',
      fileName: 'bad.pdf',
      fileHash: 'h',
      chunkSize: 200,
      chunkOverlap: 200,
    });
  }, /Invalid chunking config/);
});
