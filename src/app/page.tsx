'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Webhook } from 'lucide-react';

const LAST_BIN_KEY = 'webhook_last_bin';

export default function HomePage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function initEndpoint() {
      try {
        const savedId = localStorage.getItem(LAST_BIN_KEY);
        if (savedId) {
          const checkRes = await fetch(
            `/api/bins/${encodeURIComponent(savedId)}`,
            {
              cache: 'no-store',
            }
          );
          if (checkRes.ok) {
            if (!cancelled) {
              router.replace(`/view/${savedId}`);
            }
            return;
          }
        }

        const createRes = await fetch('/api/bins', {
          method: 'POST',
          cache: 'no-store',
        });
        if (!createRes.ok) {
          const data = (await createRes.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(data.error || 'Falha ao criar endpoint de webhook');
        }
        const bin = (await createRes.json()) as { id: string };
        localStorage.setItem(LAST_BIN_KEY, bin.id);
        if (!cancelled) {
          router.replace(`/view/${bin.id}`);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Erro ao inicializar endpoint'
          );
        }
      }
    }

    initEndpoint();
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-6">
      <div className="flex max-w-md flex-col items-center gap-4 rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-500">
          <Webhook className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-semibold">Webhook Inspector</h1>
        {error ? (
          <>
            <p className="text-sm text-rose-500">{error}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
            >
              Tentar novamente
            </button>
          </>
        ) : (
          <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Preparando seu endpoint de captura...</span>
          </div>
        )}
      </div>
    </main>
  );
}
