import { useState } from 'react';
import { Check, Copy, FileCode2 } from 'lucide-react';
import { PROJECT_FILES } from '../data/projectFiles';

export function ProjectExplorer() {
  const [selectedPath, setSelectedPath] = useState<string>(PROJECT_FILES[0].path);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const activeFile =
    PROJECT_FILES.find((entry) => entry.path === selectedPath) ?? PROJECT_FILES[0];

  async function handleCopy(content: string, path: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedPath(path);
      setTimeout(() => setCopiedPath((prev) => (prev === path ? null : prev)), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  }

  return (
    <section id="files" className="scroll-mt-20">
      <div className="mb-6">
        <p className="text-xs font-medium text-slate-500 mb-1">
          Complete Project Structure · Node.js ESM &amp; Vercel Serverless
        </p>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">
          Production Source Files
        </h2>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Sidebar file list */}
        <aside className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-50/70 p-3">
          <div className="px-2.5 py-2 text-xs font-semibold text-slate-500">
            Repository Files ({PROJECT_FILES.length})
          </div>
          <nav className="space-y-1" aria-label="Project source files">
            {PROJECT_FILES.map((file) => {
              const isSelected = file.path === activeFile.path;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors flex items-start gap-2.5 cursor-pointer ${
                    isSelected
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-200/60'
                  }`}
                >
                  <FileCode2
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      isSelected ? 'text-indigo-300' : 'text-slate-400'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-mono font-medium truncate">{file.path}</div>
                    <div
                      className={`text-[11px] mt-0.5 line-clamp-1 ${
                        isSelected ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {file.summary}
                    </div>
                  </div>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Code Viewer */}
        <div className="lg:col-span-8 flex flex-col min-w-0">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-sm font-mono font-semibold text-slate-900 truncate">
                {activeFile.path}
              </div>
              <div className="text-xs text-slate-500 truncate mt-0.5">{activeFile.summary}</div>
            </div>

            <button
              type="button"
              onClick={() => handleCopy(activeFile.content, activeFile.path)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedPath === activeFile.path ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy File
                </>
              )}
            </button>
          </div>

          <div className="bg-slate-950 text-slate-100 p-5 overflow-x-auto max-h-[540px] overflow-y-auto">
            <pre className="text-xs font-mono leading-relaxed whitespace-pre">
              <code>{activeFile.content}</code>
            </pre>
          </div>
        </div>
      </div>
    </section>
  );
}
