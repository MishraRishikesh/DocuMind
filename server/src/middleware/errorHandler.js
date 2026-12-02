import multer from 'multer';

export function errorHandler(err, _req, res, _next) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'File exceeds the 15 MB size limit.' });
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({ error: 'Maximum 5 PDF files allowed per upload batch.' });
    }
    return res.status(400).json({ error: err.message });
  }

  const statusCode = err?.statusCode && Number.isInteger(err.statusCode) ? err.statusCode : 500;
  const message = statusCode >= 500 ? err?.message || 'Internal server error' : err.message;

  if (statusCode >= 500) {
    console.error('[ServerError]', err);
  }

  return res.status(statusCode).json({ error: message });
}
