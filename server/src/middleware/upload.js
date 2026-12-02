import path from 'node:path';
import multer from 'multer';

const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_FILES_PER_BATCH = 5;

export function sanitizeFileName(rawName) {
  const base = path.basename(rawName || 'document.pdf');
  const cleaned = base.replace(/[^\w.\- ()]/g, '_').trim();
  return cleaned || 'document.pdf';
}

export const uploadPdfMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: MAX_FILES_PER_BATCH,
  },
  fileFilter(_req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (file.mimetype === 'application/pdf' || ext === '.pdf') {
      cb(null, true);
      return;
    }
    const err = new Error(`Unsupported file type for "${file.originalname}". Only PDF files are allowed.`);
    err.statusCode = 400;
    cb(err);
  },
});
