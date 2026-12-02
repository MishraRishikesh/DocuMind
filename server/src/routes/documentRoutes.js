import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { uploadPdfMiddleware } from '../middleware/upload.js';
import { deleteDocument, ingestPdf } from '../services/ingestionService.js';

const uploadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many upload requests. Please wait a minute and try again.' },
});

export function createDocumentRouter({ store, getCollection, config }) {
  const router = Router();

  router.get('/', (_req, res) => {
    const documents = store.listVisible();
    res.json({ documents });
  });

  router.post('/upload', uploadLimiter, uploadPdfMiddleware.array('files', 5), async (req, res, next) => {
    try {
      const files = req.files ?? [];
      if (files.length === 0) {
        return res.status(400).json({ error: 'No PDF files provided under form field "files".' });
      }

      const uploaded = [];
      const skippedDuplicates = [];
      const failed = [];

      for (const file of files) {
        try {
          const result = await ingestPdf({
            buffer: file.buffer,
            originalName: file.originalname,
            store,
            getCollection,
            config,
          });
          if (result.outcome === 'duplicate') {
            skippedDuplicates.push({
              fileName: file.originalname,
              existingDocument: result.document,
            });
          } else {
            uploaded.push(result.document);
          }
        } catch (err) {
          failed.push({
            fileName: file.originalname,
            statusCode: err.statusCode || 500,
            error: err.message,
          });
        }
      }

      if (uploaded.length === 0 && skippedDuplicates.length === 0 && failed.length > 0) {
        const statusCode = failed.every((f) => f.statusCode === 422)
          ? 422
          : failed.every((f) => f.statusCode === 400)
            ? 400
            : failed[0].statusCode || 500;
        return res.status(statusCode).json({ uploaded, skippedDuplicates, failed });
      }

      const status = uploaded.length > 0 ? 201 : 200;
      return res.status(status).json({ uploaded, skippedDuplicates, failed });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      const result = await deleteDocument({
        id: req.params.id,
        store,
        getCollection,
      });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
