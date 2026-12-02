import { useEffect, useRef, useState } from 'react';
import { Loader2, Send, Sparkles } from 'lucide-react';
import MessageBubble from './MessageBubble.jsx';

export default function ChatWindow({
  messages,
  readyCount,
  selectedCount,
  isQuerying,
  error,
  activeCitationId,
  onSelectCitation,
  onSubmitQuestion,
}) {
  const [input, setInput] = useState('');
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isQuerying]);

  function handleSubmit(e) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isQuerying || readyCount === 0) return;
    setInput('');
    onSubmitQuestion(trimmed);
  }

  return (
    <section className="flex-1 flex flex-col min-w-0 h-full">
      <div className="px-4 py-2.5 border-b border-slate-800/80 bg-slate-950/60 flex items-center justify-between text-xs text-slate-400">
        <span>
          {readyCount === 0
            ? 'Upload a PDF to enable Q&A'
            : selectedCount > 0
              ? `Searching ${selectedCount} selected document${selectedCount === 1 ? '' : 's'}`
              : `Searching all ${readyCount} ready document${readyCount === 1 ? '' : 's'}`}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-3 text-slate-400">
            <div className="w-11 h-11 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center">
              <Sparkles className="w-5 h-5 text-indigo-400" />
            </div>
            <h2 className="text-base font-semibold text-slate-200">
              Ask grounded questions across your PDFs
            </h2>
            <p className="text-xs leading-relaxed text-slate-400">
              Every answer is restricted to retrieved document excerpts and verified with exact
              page-level citations. If evidence is missing, DocuMind will tell you.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <MessageBubble
              key={msg.id}
              message={msg}
              activeCitationId={activeCitationId}
              onSelectCitation={onSelectCitation}
            />
          ))
        )}

        {isQuerying && (
          <div className="flex items-center gap-2 text-xs text-slate-400 pl-1">
            <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
            Retrieving relevant pages and verifying citations...
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="p-4 border-t border-slate-800 bg-slate-950/80 space-y-2">
        {error && (
          <p className="text-xs text-rose-400 px-1">{error}</p>
        )}
        <form onSubmit={handleSubmit} className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              readyCount === 0
                ? 'Upload a PDF document first...'
                : 'Ask a question about your uploaded documents...'
            }
            disabled={readyCount === 0 || isQuerying}
            maxLength={1000}
            className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={readyCount === 0 || isQuerying || input.trim().length < 2}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Ask</span>
          </button>
        </form>
      </div>
    </section>
  );
}
