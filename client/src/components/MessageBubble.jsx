import { AlertTriangle, BookOpen } from 'lucide-react';
import Markdown from 'react-markdown';

export default function MessageBubble({ message, activeCitationId, onSelectCitation }) {
  const isUser = message.role === 'user';

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="max-w-2xl rounded-2xl rounded-br-sm bg-indigo-600 px-4 py-2.5 text-sm text-white shadow">
          {message.content}
        </div>
      </div>
    );
  }

  return (
    <div className="flex justify-start">
      <div className="max-w-3xl w-full rounded-2xl rounded-bl-sm border border-slate-800 bg-slate-900 p-4 space-y-3">
        {message.sufficientEvidence === false && (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300">
            <AlertTriangle className="w-3.5 h-3.5" />
            Insufficient evidence in selected documents
          </div>
        )}

        <div className="prose prose-invert prose-sm max-w-none text-slate-100 leading-relaxed">
          <Markdown>{message.content}</Markdown>
        </div>

        {Array.isArray(message.citations) && message.citations.length > 0 && (
          <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-400">
              <BookOpen className="w-3.5 h-3.5" />
              Verified Citations ({message.citations.length})
            </div>
            <div className="flex flex-wrap gap-2">
              {message.citations.map((cit, idx) => {
                const isActive = activeCitationId === cit.chunkId;
                return (
                  <button
                    key={cit.chunkId}
                    type="button"
                    onClick={() => onSelectCitation(cit)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors cursor-pointer ${
                      isActive
                        ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                        : 'border-slate-700 bg-slate-950/70 text-slate-300 hover:border-indigo-500/50 hover:text-white'
                    }`}
                  >
                    <span className="font-mono text-[10px] text-indigo-400">[{idx + 1}]</span>
                    <span className="max-w-[180px] truncate">{cit.fileName}</span>
                    <span className="text-slate-400">· p.{cit.pageNumber}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
