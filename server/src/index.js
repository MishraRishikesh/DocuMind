import { env } from './config/env.js';
import { createApp } from './app.js';
import { createDocumentStore } from './store/documentStore.js';

const store = createDocumentStore(env.SQLITE_PATH);
const app = createApp({ store });

const server = app.listen(env.PORT, () => {
  console.log(`DocuMind API listening on http://localhost:${env.PORT}`);
});

function shutdown() {
  server.close(() => {
    store.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
