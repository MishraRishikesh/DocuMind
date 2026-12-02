import 'dotenv/config';
import { z } from 'zod';

const envSchema = z
  .object({
    PORT: z.coerce.number().int().positive().default(3001),
    CLIENT_ORIGIN: z.string().min(1).default('http://localhost:5173'),
    GEMINI_API_KEY: z.string().default(''),
    GEMINI_GENERATION_MODEL: z.string().min(1).default('gemini-3.5-flash-lite'),
    GEMINI_EMBEDDING_MODEL: z.string().min(1).default('gemini-embedding-001'),
    CHROMA_URL: z.string().url().default('http://localhost:8000'),
    CHROMA_COLLECTION: z.string().min(1).default('documind_chunks'),
    SQLITE_PATH: z.string().min(1).default('./data/documind.db'),
    CHUNK_SIZE: z.coerce.number().int().min(200).max(4000).default(1000),
    CHUNK_OVERLAP: z.coerce.number().int().min(0).max(1000).default(180),
    MIN_CHUNK_CHARS: z.coerce.number().int().min(10).max(500).default(40),
    MIN_AVG_CHARS_PER_PAGE: z.coerce.number().int().min(1).max(500).default(40),
    RAG_TOP_K: z.coerce.number().int().min(1).max(25).default(8),
    RAG_MAX_DISTANCE: z.coerce.number().min(0.05).max(2).default(0.8),
  })
  .refine((data) => data.CHUNK_OVERLAP < data.CHUNK_SIZE, {
    message: 'CHUNK_OVERLAP must be strictly less than CHUNK_SIZE',
    path: ['CHUNK_OVERLAP'],
  });

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

export function hasValidGeminiKey() {
  return Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY !== 'your_gemini_api_key_here');
}

export function assertGeminiKey() {
  if (!hasValidGeminiKey()) {
    const err = new Error('GEMINI_API_KEY is missing or still set to the placeholder value in server/.env');
    err.statusCode = 503;
    throw err;
  }
}
