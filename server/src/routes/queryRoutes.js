import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { answerQuestion } from '../services/ragService.js';

const queryLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many query requests. Please wait a minute and try again.' },
});

const queryBodySchema = z.object({
  question: z
    .string({ required_error: 'question is required.' })
    .trim()
    .min(2, 'Question must be at least 2 characters.')
    .max(1000, 'Question cannot exceed 1,000 characters.'),
  documentIds: z.array(z.string().min(1)).optional(),
});

export function createQueryRouter({ store, getCollection, config }) {
  const router = Router();

  router.post('/', queryLimiter, async (req, res, next) => {
    try {
      const parsed = queryBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Invalid query payload.',
        });
      }

      const result = await answerQuestion({
        question: parsed.data.question,
        documentIds: parsed.data.documentIds,
        store,
        getCollection,
        config,
      });

      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
