import { useRef, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';

export default function FileUploader({ onUpload, isUploading }) {
  const inputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);

  function handleFiles(fileList) {
    const files = Array.from(fileList || []).filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    );
    if (files.length > 0) {
      onUpload(files.slice(0, 5));
    }
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        if (!isUploading) handleFiles(e.dataTransfer.files);
      }}
      className={`rounded-xl border border-dashed p-4 text-center transition-colors ${
        isDragging
          ? 'border-indigo-400 bg-indigo-500/10'
          : 'border-slate-700 bg-slate-900/60 hover:border-slate-600'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <button
        type="button"
        disabled={isUploading}
        onClick={() => inputRef.current?.click()}
        className="w-full flex flex-col items-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
      >
        {isUploading ? (
          <Loader2 className="w-6 h-6 text-indigo-400 animate-spin" />
        ) : (
          <Upload className="w-6 h-6 text-indigo-400" />
        )}
        <span className="text-sm font-medium text-slate-200">
          {isUploading ? 'Extracting & indexing PDFs...' : 'Upload PDF documents'}
        </span>
        <span className="text-xs text-slate-400">
          Drop up to 5 PDFs (max 15 MB each) or click to browse
        </span>
      </button>
    </div>
  );
}
