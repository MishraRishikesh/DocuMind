import assert from 'node:assert/strict';
import test from 'node:test';
import { extractPdfPages, isPdfBuffer } from '../src/services/pdfService.js';

test('isPdfBuffer checks %PDF- magic header', () => {
  assert.equal(isPdfBuffer(Buffer.from('%PDF-1.7\n...')), true);
  assert.equal(isPdfBuffer(Buffer.from('not a pdf')), false);
  assert.equal(isPdfBuffer(Buffer.from('')), false);
});

test('extractPdfPages rejects non-PDF buffer with 400', async () => {
  await assert.rejects(
    () => extractPdfPages(Buffer.from('plain text masquerading as pdf')),
    (err) => err.statusCode === 400 && /Invalid PDF file/.test(err.message)
  );
});
