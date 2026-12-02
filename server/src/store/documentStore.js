import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

/**
 * Creates a SQLite-backed document metadata store.
 * Accepts an explicit path (including ':memory:') to support isolated unit tests.
 */
export function createDocumentStore(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');

  db.exec(`
    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      file_name TEXT NOT NULL,
      file_hash TEXT NOT NULL UNIQUE,
      page_count INTEGER NOT NULL,
      chunk_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      error_message TEXT,
      summary TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_documents_status ON documents(status);
    CREATE INDEX IF NOT EXISTS idx_documents_created_at ON documents(created_at DESC);
  `);

  const stmts = {
    findByHash: db.prepare('SELECT * FROM documents WHERE file_hash = ?'),
    findById: db.prepare('SELECT * FROM documents WHERE id = ?'),
    listVisible: db.prepare(
      `SELECT id, file_name, file_hash, page_count, chunk_count, status, error_message, created_at, updated_at
       FROM documents
       WHERE status != 'deleting'
       ORDER BY created_at DESC`
    ),
    insert: db.prepare(
      `INSERT INTO documents (id, file_name, file_hash, page_count, chunk_count, status, error_message, created_at, updated_at)
       VALUES (@id, @fileName, @fileHash, @pageCount, @chunkCount, @status, @errorMessage, @createdAt, @updatedAt)`
    ),
    updateStatus: db.prepare(
      `UPDATE documents
       SET status = @status,
           chunk_count = COALESCE(@chunkCount, chunk_count),
           error_message = @errorMessage,
           updated_at = @updatedAt
       WHERE id = @id`
    ),
    deleteById: db.prepare('DELETE FROM documents WHERE id = ?'),
    countReady: db.prepare(`SELECT COUNT(*) AS count FROM documents WHERE status = 'ready'`),
    ping: db.prepare('SELECT 1 AS ok'),
  };

  function mapRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      fileName: row.file_name,
      fileHash: row.file_hash,
      pageCount: row.page_count,
      chunkCount: row.chunk_count,
      status: row.status,
      errorMessage: row.error_message,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  return {
    findByHash(fileHash) {
      return mapRow(stmts.findByHash.get(fileHash));
    },

    findById(id) {
      return mapRow(stmts.findById.get(id));
    },

    listVisible() {
      return stmts.listVisible.all().map(mapRow);
    },

    create({ id, fileName, fileHash, pageCount, chunkCount = 0, status = 'processing', errorMessage = null }) {
      const now = Date.now();
      stmts.insert.run({
        id,
        fileName,
        fileHash,
        pageCount,
        chunkCount,
        status,
        errorMessage,
        createdAt: now,
        updatedAt: now,
      });
      return this.findById(id);
    },

    updateStatus(id, status, { chunkCount = null, errorMessage = null } = {}) {
      stmts.updateStatus.run({
        id,
        status,
        chunkCount,
        errorMessage,
        updatedAt: Date.now(),
      });
      return this.findById(id);
    },

    deleteById(id) {
      const info = stmts.deleteById.run(id);
      return info.changes > 0;
    },

    countReady() {
      return stmts.countReady.get().count;
    },

    checkHealth() {
      try {
        stmts.ping.get();
        return { connected: true };
      } catch (err) {
        return { connected: false, error: err.message };
      }
    },

    close() {
      db.close();
    },
  };
}
