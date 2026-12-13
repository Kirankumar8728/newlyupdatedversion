'use client';

import React, { useEffect } from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Global application error:', error);
    if (
      typeof window !== 'undefined' &&
      error?.message &&
      (error.message.includes('Loading chunk') || error.message.includes('ChunkLoadError'))
    ) {
      try {
        const reloaded = sessionStorage.getItem('global_chunk_reloaded');
        if (!reloaded) {
          sessionStorage.setItem('global_chunk_reloaded', '1');
          window.location.reload();
        }
      } catch {}
    }
  }, [error]);

  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4 font-sans">
        <div className="max-w-md w-full text-center space-y-5 bg-slate-900 border border-slate-800 p-8 rounded-2xl shadow-2xl">
          <h1 className="text-xl font-bold text-white">Something went wrong</h1>
          <p className="text-sm text-slate-400 leading-relaxed">
            A temporary error occurred while rendering this page. Refreshing usually resolves it immediately.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => reset()}
              className="w-full sm:w-auto px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-sm font-semibold transition-colors cursor-pointer"
            >
              Try Again
            </button>
            <a
              href="/"
              className="w-full sm:w-auto px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-sm font-semibold border border-slate-700 transition-colors"
            >
              Return Home
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
