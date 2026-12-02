import { AlertCircle, CheckCircle2, FileText, Loader2, Trash2 } from 'lucide-react';
import FileUploader from './FileUploader.jsx';

export default function DocumentSidebar({
  documents,
  selectedIds,
  onToggleSelect,
  onClearSelection,
  onUpload,
  onDelete,
  isUploading,
  deletingId,
  uploadNotice,
  isLoading,
}) {
  const readyCount = documents.filter((d) => d.status === 'ready').length;

  return (
    <aside className="flex flex-col h-full bg-slate-900/80 border-r border-slate-800 p-4 gap-4">
      <FileUploader onUpload={onUpload} isUploading={isUploading} />

      {uploadNotice && (
        <div
          className={`rounded-lg border p-2.5 text-xs flex items-start gap-2 ${
            uploadNotice.type === 'error'
              ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
              : uploadNotice.type === 'warning'
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          {uploadNotice.type === 'error' || uploadNotice.type === 'warning' ? (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{uploadNotice.message}</span>
        </div>
      )}

      <div className="flex items-center justify-between text-xs text-slate-400">
        <span>
          Library ({readyCount} ready{documents.length !== readyCount ? ` / ${documents.length}` : ''})
        </span>
        {selectedIds.length > 0 && (
          <button
            type="button"
            onClick={onClearSelection}
            className="text-indigo-400 hover:text-indigo-300 cursor-pointer"
          >
            Search all ({readyCount})
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto space-y-2 pr-1">
        {isLoading ? (
          <div className="flex items-center justify-center py-8 text-slate-400 text-sm gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading documents...
          </div>
        ) : documents.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-8">
            No PDFs indexed yet. Upload a document above to start asking questions.
          </p>
        ) : (
          documents.map((doc) => {
            const isSelected = selectedIds.includes(doc.id);
            const isReady = doc.status === 'ready';
            const isDeleting = deletingId === doc.id;

            return (
              <div
                key={doc.id}
                className={`rounded-lg border p-3 transition-colors ${
                  isSelected
                    ? 'border-indigo-500/60 bg-indigo-500/10'
                    : 'border-slate-800 bg-slate-950/50 hover:border-slate-700'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    disabled={!isReady}
                    checked={isSelected}
                    onChange={() => onToggleSelect(doc.id)}
                    title={isReady ? 'Include in search scope' : 'Document not ready'}
                    className="mt-1 accent-indigo-500 cursor-pointer disabled:opacity-40"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <p className="text-sm font-medium text-slate-100 truncate" title={doc.fileName}>
                        {doc.fileName}
                      </p>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                      <span>{doc.pageCount} {doc.pageCount === 1 ? 'page' : 'pages'}</span>
                      <span>•</span>
                      <span>{doc.chunkCount} chunks</span>
                      {doc.status !== 'ready' && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                          {doc.status}
                        </span>
                      )}
                    </div>
                    {doc.errorMessage && (
                      <p className="mt-1 text-[11px] text-rose-400">{doc.errorMessage}</p>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => onDelete(doc.id)}
                    title="Delete document"
                    className="p-1 text-slate-500 hover:text-rose-400 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isDeleting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
