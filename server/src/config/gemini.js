import { GoogleGenAI } from '@google/genai';
import { assertGeminiKey, env } from './env.js';

let client = null;

/**
 * Returns a lazily initialized GoogleGenAI client.
 * Fails fast if GEMINI_API_KEY is missing or unconfigured.
 */
export function getGeminiClient() {
  assertGeminiKey();
  if (!client) {
    client = new GoogleGenAI({
      apiKey: env.GEMINI_API_KEY,
      httpOptions: { timeout: 30000 },
    });
  }
  return client;
}
