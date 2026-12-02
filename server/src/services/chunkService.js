const BOUNDARY_MARKERS = ['\n\n', '\n', '. ', ' '];

/**
 * Finds a natural split index near the end of [start, maxEnd] to avoid mid-word cuts.
 */
function findSplitIndex(text, start, maxEnd) {
  if (maxEnd >= text.length) return text.length;

  const minPreferred = start + Math.floor((maxEnd - start) * 0.7);
  for (const marker of BOUNDARY_MARKERS) {
    const idx = text.lastIndexOf(marker, maxEnd);
    if (idx >= minPreferred) {
      return idx + marker.length;
    }
  }
  return maxEnd;
}

/**
 * Splits page-extracted text into overlapping chunks strictly within each page boundary
 * so every chunk maps unambiguously to a single pageNumber.
 */
export function chunkPages(
  pages,
  {
    documentId,
    fileName,
    fileHash,
    chunkSize = 1000,
    chunkOverlap = 180,
    minChunkChars = 40,
    createdAt = Date.now(),
  }
) {
  if (chunkOverlap < 0 || chunkOverlap >= chunkSize) {
    throw new Error(`Invalid chunking config: chunkOverlap (${chunkOverlap}) must be in [0, ${chunkSize})`);
  }

  const chunks = [];

  for (const page of pages) {
    const normalized = (page.text ?? '').replace(/\r\n/g, '\n').trim();
    if (normalized.length < minChunkChars) {
      continue;
    }

    let start = 0;
    let chunkIndex = 0;

    while (start < normalized.length) {
      const maxEnd = Math.min(start + chunkSize, normalized.length);
      const end = findSplitIndex(normalized, start, maxEnd);
      const slice = normalized.slice(start, end).trim();

      if (slice.length >= minChunkChars) {
        chunks.push({
          id: `${documentId}_p${page.pageNumber}_c${chunkIndex}`,
          text: slice,
          metadata: {
            documentId,
            fileName,
            fileHash,
            pageNumber: page.pageNumber,
            chunkIndex,
            charCount: slice.length,
            createdAt,
          },
        });
        chunkIndex += 1;
      }

      if (end >= normalized.length) {
        break;
      }

      const nextStart = Math.max(end - chunkOverlap, start + 1);
      start = nextStart;
    }
  }

  return chunks;
}
