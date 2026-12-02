# DocuMind — AI-Powered Multi-Document PDF Intelligence Platform

DocuMind is a full-stack Retrieval-Augmented Generation (RAG) application for uploading multiple text-based PDFs, querying across them in natural language, and receiving grounded answers with server-verified, page-level citations.

---

## Key Capabilities

- **Multi-PDF Upload & Deduplication**: Upload up to 5 PDFs per batch (15 MB max per file) with `%PDF-` magic-byte validation, SHA-256 content-hash deduplication, and safe rollback on indexing failures.
- **Semantic Search & Document Scoping**: Search across all indexed documents by default, or restrict queries to a user-selected subset of ready documents.
- **Cross-Document Analysis**: Synthesizes evidence across multiple uploaded PDFs while distinguishing strict requirement violations from potential risks or usability observations.
- **Server-Verified Page-Level Citations**: Every citation (`documentId`, `fileName`, `pageNumber`, `excerpt`, distance, and similarity score) is hydrated strictly from server-side ChromaDB results; unretrieved or fabricated chunk IDs are stripped.
- **Evidence-Based Abstention**: Pre-LLM cosine distance gating and structured LLM grounding instructions ensure DocuMind abstains with empty citations when retrieved evidence is insufficient.
- **Safe Document Deletion**: Marks the document `deleting`, removes vectors from ChromaDB before deleting SQLite metadata, and preserves a retryable `delete_failed` state if vector deletion fails.

---

## Architecture

```mermaid
flowchart LR
    UI["React + Tailwind UI (Vite :5173)"] -->|/api proxy| API["Express API (:3001)"]
    API -->|Metadata CRUD| SQLite[("SQLite (server/data/documind.db)")]
    API -->|Vector Upsert / Query / Delete| Chroma[("ChromaDB (:8000, ./chroma_data)")]
    API -->|Embeddings & Grounded JSON| Gemini["Google Gemini API (@google/genai)"]
```

All document metadata (SQLite) and vector embeddings (ChromaDB) are stored locally on disk.

---

## Technology Stack

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Frontend** | React 19, Vite 6, Tailwind CSS v4, `lucide-react`, `react-markdown` | Document library, drag-and-drop uploader, scoped Q&A chat, and clickable citation drawer |
| **Backend** | Node.js (ESM), Express 5, `zod`, `multer`, `helmet`, `express-rate-limit` | REST API, multipart upload validation, rate limiting, and server-side citation verification |
| **PDF Parsing** | `pdfjs-dist` | Page-by-page text extraction preserving exact 1-based `pageNumber` boundaries |
| **Metadata Store** | SQLite (`better-sqlite3`, WAL mode) | Local persistence for document records, SHA-256 hashes, page/chunk counts, and status lifecycle |
| **Vector Store** | ChromaDB (`chromadb`) | Cosine-similarity vector storage (`documind_chunks`) with metadata filtering |
| **AI Models** | Google Gemini API (`@google/genai`) | `gemini-embedding-001` for embeddings and configurable Gemini Flash model for grounded JSON generation |

---

## API Endpoints

- `GET /api/health` — Returns SQLite, ChromaDB, and Gemini configuration status, document count, active models, and chunking settings.
- `GET /api/documents` — Lists all non-deleting documents from SQLite.
- `POST /api/documents/upload` — Accepts up to 5 PDFs (`files` multipart field), deduplicates by SHA-256, extracts pages, chunks, embeds, and indexes.
- `DELETE /api/documents/:id` — Deletes vectors from ChromaDB and metadata from SQLite with partial-failure protection.
- `POST /api/query` — Accepts `{ question, documentIds? }`, runs scoped retrieval and grounded generation, and returns server-verified citations.

---

## RAG Pipeline

1. **PDF Extraction**: `pdfjs-dist` extracts text page by page (`1..N`) and rejects image-only/scanned PDFs below `MIN_AVG_CHARS_PER_PAGE`.
2. **Page-Aware Chunking**: Splits text strictly within single-page boundaries (`CHUNK_SIZE=1000`, `CHUNK_OVERLAP=180` by default) so every chunk maps to one exact `pageNumber`.
3. **Document Embedding**: Batches chunks to `gemini-embedding-001` with `taskType: RETRIEVAL_DOCUMENT`.
4. **Vector & Metadata Storage**: Upserts chunks and flat metadata (`documentId`, `fileName`, `fileHash`, `pageNumber`, `chunkIndex`, `charCount`, `createdAt`) into ChromaDB and marks the document `ready` in SQLite.
5. **Query Embedding**: Embeds the user's question via `gemini-embedding-001` with `taskType: QUESTION_ANSWERING`.
6. **Scoped Retrieval**: Validates `documentIds` against `ready` SQLite records and queries ChromaDB (`RAG_TOP_K=8`, optional `$in` filter).
7. **Evidence Evaluation**: Filters out chunks above `RAG_MAX_DISTANCE`; if none pass, abstains immediately without calling the generation model.
8. **Grounded Generation**: Calls the configured Gemini generation model (`responseMimeType: application/json`) to produce `{ answer, sufficientEvidence, citedChunkIds }`.
9. **Server-Side Citation Verification**: Cross-checks every returned `chunkId` against the request's retrieved ChromaDB results, strips unknown IDs, hydrates metadata from ChromaDB only, and forces `citations: []` if `sufficientEvidence` is `false` or no valid citations remain.

---

## Prerequisites

- **Node.js** v20+ (tested on `v22.19.0`) and **npm**
- **ChromaDB** server — either:
  - **Python** (`pip install chromadb`) to run `chroma run` (verified locally), **or**
  - **Docker** (`docker compose up -d` using `docker-compose.yml` — *unverified; not tested locally*)
- A **Google Gemini API key**

---

## Local Setup (Windows PowerShell)

### 1. Install Dependencies
```powershell
cd server
npm install
cd ..\client
npm install
cd ..
```

### 2. Configure Environment Variables
Copy the example environment file and add your Gemini API key:
```powershell
Copy-Item server\.env.example server\.env
```

Edit `server\.env` (never commit `server/.env` to source control; it is gitignored):
- `PORT`: `3001` (default)
- `CLIENT_ORIGIN`: `http://localhost:5173` (default)
- `GEMINI_API_KEY`: Your Google Gemini API key (required).
- `GEMINI_GENERATION_MODEL`: `gemini-3.5-flash-lite` (default; configurable for other Gemini models available to your API project).
- `GEMINI_EMBEDDING_MODEL`: `gemini-embedding-001` (default).
- `CHROMA_URL` / `CHROMA_COLLECTION`: `http://localhost:8000` / `documind_chunks` (defaults).
- `SQLITE_PATH`: `./data/documind.db` (default, relative to `server/`).
- `CHUNK_SIZE` / `CHUNK_OVERLAP`: `1000` / `180` (configurable for retrieval evaluation).
- `MIN_CHUNK_CHARS` / `MIN_AVG_CHARS_PER_PAGE`: `40` / `40` (defaults).
- `RAG_TOP_K` / `RAG_MAX_DISTANCE`: `8` / `0.80` (configurable cosine distance threshold).

---

## Running Locally

Open three PowerShell terminals from the repository root:

**Terminal 1 — Start ChromaDB (`:8000`)**
```powershell
# Using Python Chroma CLI (verified):
chroma run --path ./chroma_data --port 8000

# Or using Docker (unverified — not tested locally):
docker compose up -d
```

**Terminal 2 — Start Express Backend (`:3001`)**
```powershell
cd server
npm run dev
```

**Terminal 3 — Start React Frontend (`:5173`)**
```powershell
cd client
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend health check: `http://localhost:3001/api/health`

---

## Testing

### Automated Backend Suite
Runs 15 unit and HTTP route tests (`node --test test/*.test.js`) using in-memory SQLite (`:memory:`) and mocked ChromaDB/Gemini functions to verify chunking, PDF header validation, ingestion/deduplication/rollback, safe deletion, `documentIds` scoping, abstention, and server-side citation verification:
```powershell
cd server
npm test
```

### Frontend Production Build Check
```powershell
cd client
npm run build
```

---

## Current Limitations

- **No OCR / Scanned PDF Support**: Image-only or scanned PDFs without embedded text are rejected during upload.
- **Local Single-User MVP**: No authentication, user accounts, or multi-tenant isolation.
- **No Document Summarization Endpoint**: Summarization is deferred until after core RAG evaluation.
- **Not Production-Ready**: Designed for local execution with local SQLite and ChromaDB storage; no deployment configuration is included.

---

## Future Improvements

- Add optional OCR preprocessing for scanned PDFs.
- Add cached document summarization (`POST /api/documents/:id/summary`).
- Add evaluation scripts to benchmark `CHUNK_SIZE`, `CHUNK_OVERLAP`, and `RAG_MAX_DISTANCE` across multi-document datasets.
- Add user authentication and cloud-hosted vector/database deployment options.
