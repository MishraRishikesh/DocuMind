import { ChromaClient } from 'chromadb';
import { env } from './env.js';

let client = null;
let collectionPromise = null;

function getChromaClient() {
  if (!client) {
    const url = new URL(env.CHROMA_URL);
    client = new ChromaClient({
      host: url.hostname,
      port: url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80,
      ssl: url.protocol === 'https:',
    });
  }
  return client;
}

/**
 * Returns the shared ChromaDB collection configured with cosine distance.
 * Re-creates the promise if initialization previously failed so transient outages recover.
 */
export async function getChromaCollection() {
  if (!collectionPromise) {
    collectionPromise = getChromaClient()
      .getOrCreateCollection({
        name: env.CHROMA_COLLECTION,
        metadata: { 'hnsw:space': 'cosine' },
      })
      .catch((err) => {
        collectionPromise = null;
        throw err;
      });
  }
  return collectionPromise;
}

export async function checkChromaHealth() {
  try {
    await getChromaClient().heartbeat();
    return { connected: true };
  } catch (err) {
    return { connected: false, error: err.message };
  }
}
