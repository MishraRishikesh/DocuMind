import { useCallback, useEffect, useState } from 'react';
import { BookOpenCheck, Menu, X } from 'lucide-react';
import {
  askQuestion,
  deleteDocument,
  fetchDocuments,
  fetchHealth,
  uploadDocuments,
} from './api/documindApi.js';
import ChatWindow from './components/ChatWindow.jsx';
import CitationDrawer from './components/CitationDrawer.jsx';
import DocumentSidebar from './components/DocumentSidebar.jsx';

export default function App() {
  const [health, setHealth] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [messages, setMessages] = useState([]);
  const [activeCitation, setActiveCitation] = useState(null);

  const [isLoadingDocs, setIsLoadingDocs] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [isQuerying, setIsQuerying] = useState(false);

  const [uploadNotice, setUploadNotice] = useState(null);
  const [queryError, setQueryError] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const loadInitialData = useCallback(async () => {
    setIsLoadingDocs(true);
    try {
      const [healthData, docsData] = await Promise.all([
        fetchHealth().catch(() => null),
        fetchDocuments(),
      ]);
      setHealth(healthData);
      setDocuments(docsData.documents ?? []);
    } catch (err) {
      setUploadNotice({ type: 'error', message: err.message });
    } finally {
      setIsLoadingDocs(false);
    }
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  async function handleUpload(files) {
    setIsUploading(true);
    setUploadNotice(null);
    try {
      const res = await uploadDocuments(files);
      const docsData = await fetchDocuments();
      setDocuments(docsData.documents ?? []);

      const parts = [];
      if (res.uploaded?.length) parts.push(`Indexed ${res.uploaded.length} PDF(s).`);
      if (res.skippedDuplicates?.length) {
        parts.push(`Skipped ${res.skippedDuplicates.length} duplicate(s).`);
      }
      if (res.failed?.length) {
        parts.push(`Failed ${res.failed.length}: ${res.failed[0].error}`);
      }

      setUploadNotice({
        type: res.failed?.length ? 'warning' : 'success',
        message: parts.join(' '),
      });
    } catch (err) {
      setUploadNotice({ type: 'error', message: err.message });
    } finally {
      setIsUploading(false);
    }
  }

  async function handleDelete(id) {
    setDeletingId(id);
    setUploadNotice(null);
    try {
      await deleteDocument(id);
      setDocuments((prev) => prev.filter((d) => d.id !== id));
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      if (activeCitation?.documentId === id) {
        setActiveCitation(null);
      }
    } catch (err) {
      setUploadNotice({ type: 'error', message: err.message });
      const docsData = await fetchDocuments().catch(() => null);
      if (docsData) setDocuments(docsData.documents ?? []);
    } finally {
      setDeletingId(null);
    }
  }

  function handleToggleSelect(id) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleSubmitQuestion(question) {
    setQueryError(null);
    const userMsg = { id: `u_${Date.now()}`, role: 'user', content: question };
    setMessages((prev) => [...prev, userMsg]);
    setIsQuerying(true);

    try {
      const result = await askQuestion({
        question,
        documentIds: selectedIds,
      });

      const assistantMsg = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: result.answer,
        sufficientEvidence: result.sufficientEvidence,
        citations: result.citations ?? [],
      };
      setMessages((prev) => [...prev, assistantMsg]);

      if (assistantMsg.citations.length > 0) {
        setActiveCitation(assistantMsg.citations[0]);
      }
    } catch (err) {
      setQueryError(err.message);
    } finally {
      setIsQuerying(false);
    }
  }

  const readyCount = documents.filter((d) => d.status === 'ready').length;

  return (
    <div className="h-screen flex flex-col bg-slate-950 text-slate-100">
      <header className="h-14 shrink-0 border-b border-slate-800 px-4 flex items-center justify-between bg-slate-950">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            aria-label="Toggle document library"
          >
            {sidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <BookOpenCheck className="w-5 h-5 text-indigo-400" />
          <h1 className="text-base font-semibold tracking-tight">DocuMind</h1>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 border ${
              health?.ok && health?.geminiConfigured
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                health?.ok && health?.geminiConfigured ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
            {health?.ok && health?.geminiConfigured
              ? 'Ready'
              : health === null
                ? 'API Offline'
                : 'Check Setup'}
          </span>
        </div>
      </header>

      <div className="flex-1 flex min-h-0 relative">
        <div
          className={`${
            sidebarOpen ? 'block absolute inset-y-0 left-0 z-20 w-80' : 'hidden'
          } md:block md:static md:w-80 shrink-0 h-full`}
        >
          <DocumentSidebar
            documents={documents}
            selectedIds={selectedIds}
            onToggleSelect={handleToggleSelect}
            onClearSelection={() => setSelectedIds([])}
            onUpload={handleUpload}
            onDelete={handleDelete}
            isUploading={isUploading}
            deletingId={deletingId}
            uploadNotice={uploadNotice}
            isLoading={isLoadingDocs}
          />
        </div>

        <main className="flex-1 flex flex-col lg:flex-row min-w-0 min-h-0">
          <ChatWindow
            messages={messages}
            readyCount={readyCount}
            selectedCount={selectedIds.length}
            isQuerying={isQuerying}
            error={queryError}
            activeCitationId={activeCitation?.chunkId ?? null}
            onSelectCitation={setActiveCitation}
            onSubmitQuestion={handleSubmitQuestion}
          />

          <CitationDrawer
            citation={activeCitation}
            onClose={() => setActiveCitation(null)}
          />
        </main>
      </div>
    </div>
  );
}
