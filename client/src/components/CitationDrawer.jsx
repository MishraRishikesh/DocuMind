import { FileText, X } from 'lucide-react';

export default function CitationDrawer({ citation, onClose }) {
  if (!citation) return null;

  return (
    <aside className="w-full lg:w-80 xl:w-96 shrink-0 border-t lg:border-t-0 lg:border-l border-slate-800 bg-slate-900/90 p-4 flex flex-col gap-3 max-h-[45vh] lg:max-h-full overflow-y-auto">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-wider text-indigo-400 font-medium">
            Source Excerpt
          </p>
          <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-slate-100">
            <FileText className="w-4 h-4 text-slate-400 shrink-0" />
            <span className="truncate" title={citation.fileName}>
              {citation.fileName}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Close citation details"
          className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-wrap gap-2 text-xs">
        <span className="rounded-md bg-slate-800 px-2 py-1 text-slate-200">
          Page {citation.pageNumber}
        </span>
        {typeof citation.score === 'number' && (
          <span className="rounded-md bg-slate-800 px-2 py-1 text-slate-300">
            Similarity: {(citation.score * 100).toFixed(1)}%
          </span>
        )}
        <span className="rounded-md bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-400 truncate max-w-full">
          {citation.chunkId}
        </span>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-xs leading-relaxed text-slate-200 whitespace-pre-wrap">
        {citation.excerpt}
      </div>
    </aside>
  );
}
