'use client';

import { useState } from 'react';
import { Check, Copy, Send, Terminal, Webhook } from 'lucide-react';

interface EmptyStateProps {
  hookUrl: string;
  onSendTest: () => Promise<void>;
  sendingTest: boolean;
}

export function EmptyState({
  hookUrl,
  onSendTest,
  sendingTest,
}: EmptyStateProps) {
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [copiedFetch, setCopiedFetch] = useState(false);

  const curlSnippet = `curl -X POST '${hookUrl}' \\
  -H 'Content-Type: application/json' \\
  -d '{"evento":"pagamento.aprovado","valor":149.90}'`;

  const fetchSnippet = `await fetch('${hookUrl}', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ evento: 'pagamento.aprovado', valor: 149.90 }),
});`;

  async function copyText(text: string, type: 'curl' | 'fetch') {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'curl') {
        setCopiedCurl(true);
        setTimeout(() => setCopiedCurl(false), 1800);
      } else {
        setCopiedFetch(true);
        setTimeout(() => setCopiedFetch(false), 1800);
      }
    } catch {
      // ignore
    }
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 py-8">
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-500">
              <Webhook className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Aguardando requisições neste endpoint
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Envie qualquer requisição HTTP (GET, POST, PUT, PATCH, DELETE,
                HEAD, OPTIONS) para a URL abaixo. Subcaminhos como{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs dark:bg-slate-800">
                  /eventos/stripe
                </code>{' '}
                também são capturados.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onSendTest}
            disabled={sendingTest}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-indigo-500 disabled:opacity-60"
          >
            <Send className="h-4 w-4" />
            {sendingTest ? 'Enviando...' : 'Enviar requisição de teste'}
          </button>
        </div>

        <div className="mt-5 rounded-lg border border-indigo-500/30 bg-indigo-500/5 p-3 font-mono text-xs break-all text-indigo-700 dark:text-indigo-300">
          {hookUrl}
        </div>
      </div>

      <div className="grid gap-4">
        <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
              <Terminal className="h-3.5 w-3.5 text-indigo-500" />
              Exemplo com cURL
            </span>
            <button
              type="button"
              onClick={() => copyText(curlSnippet, 'curl')}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {copiedCurl ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                  Copiado
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copiar
                </>
              )}
            </button>
          </div>
          <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200">
            {curlSnippet}
          </pre>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
              <Terminal className="h-3.5 w-3.5 text-emerald-500" />
              Exemplo com JavaScript fetch
            </span>
            <button
              type="button"
              onClick={() => copyText(fetchSnippet, 'fetch')}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {copiedFetch ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                  Copiado
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copiar
                </>
              )}
            </button>
          </div>
          <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200">
            {fetchSnippet}
          </pre>
        </div>
      </div>
    </div>
  );
}
