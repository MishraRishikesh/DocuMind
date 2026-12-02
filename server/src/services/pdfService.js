import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

/**
 * Reconstructs readable text from pdfjs-dist text items while preserving line breaks.
 */
function itemsToText(items) {
  if (!Array.isArray(items) || items.length === 0) return '';

  const lines = [];
  let currentLine = '';
  let lastY = null;

  for (const item of items) {
    if (typeof item.str !== 'string') continue;
    const text = item.str;
    const y = Array.isArray(item.transform) ? item.transform[5] : null;

    if (lastY !== null && y !== null && Math.abs(y - lastY) > 2) {
      if (currentLine.trim()) {
        lines.push(currentLine.trim());
      }
      currentLine = text;
    } else {
      if (currentLine && text && !currentLine.endsWith(' ') && !text.startsWith(' ')) {
        currentLine += ' ';
      }
      currentLine += text;
    }

    if (item.hasEOL) {
      if (currentLine.trim()) {
        lines.push(currentLine.trim());
      }
      currentLine = '';
      lastY = null;
    } else if (y !== null) {
      lastY = y;
    }
  }

  if (currentLine.trim()) {
    lines.push(currentLine.trim());
  }

  return lines
    .join('\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function isPdfBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 5) return false;
  return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
}

/**
 * Extracts text page-by-page from a PDF buffer, preserving exact 1-based page numbers.
 * Rejects scanned/image-only PDFs whose average extractable text falls below threshold.
 */
export async function extractPdfPages(buffer, { minAvgCharsPerPage = 40 } = {}) {
  if (!isPdfBuffer(buffer)) {
    const err = new Error('Invalid PDF file: missing %PDF- header.');
    err.statusCode = 400;
    throw err;
  }

  let pdf;
  try {
    const loadingTask = getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
      verbosity: 0,
    });
    pdf = await loadingTask.promise;
  } catch (cause) {
    const err = new Error(`Failed to parse PDF: ${cause.message}`);
    err.statusCode = 400;
    throw err;
  }

  try {
    const pageCount = pdf.numPages;
    if (pageCount === 0) {
      const err = new Error('PDF contains zero pages.');
      err.statusCode = 422;
      throw err;
    }

    const pages = [];
    let totalChars = 0;

    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = itemsToText(content.items);
      totalChars += text.length;
      pages.push({ pageNumber, text });
    }

    const avgChars = totalChars / pageCount;
    if (avgChars < minAvgCharsPerPage) {
      const err = new Error(
        `PDF appears to be scanned or image-only (avg ${Math.round(avgChars)} chars/page). OCR is not supported in this MVP.`
      );
      err.statusCode = 422;
      throw err;
    }

    return { pageCount, totalChars, pages };
  } finally {
    await pdf.destroy();
  }
}
