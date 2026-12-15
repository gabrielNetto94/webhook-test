'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Webhook } from 'lucide-react';
import { Button } from '@/components/ui/Button';

const LAST_BIN_KEY = 'webhook_last_bin';

function readSavedBinId(): string | null {
  try {
    return localStorage.getItem(LAST_BIN_KEY);
  } catch {
    return null;
  }
}

function saveBinId(id: string): void {
  try {
    localStorage.setItem(LAST_BIN_KEY, id);
  } catch {
    // ignore storage quota / private mode errors
  }
}

export default function HomePage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function initEndpoint() {
      try {
        const savedId = readSavedBinId();
        if (savedId) {
          const checkRes = await fetch(
            `/api/bins/${encodeURIComponent(savedId)}`,
            {
              cache: 'no-store',
              signal: controller.signal,
            }
          );
          if (checkRes.ok) {
            router.replace(`/view/${savedId}`);
            return;
          }
        }

        const createRes = await fetch('/api/bins', {
          method: 'POST',
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!createRes.ok) {
          const data = (await createRes.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(data.error || 'Falha ao criar endpoint de webhook');
        }
        const bin = (await createRes.json()) as { id: string };
        saveBinId(bin.id);
        router.replace(`/view/${bin.id}`);
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(
          err instanceof Error ? err.message : 'Erro ao inicializar endpoint'
        );
      }
    }

    void initEndpoint();
    return () => {
      controller.abort();
    };
  }, [router]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[var(--surface-canvas)] p-6">
      <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-7 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-[8px] border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]">
          <Webhook className="h-4 w-4" strokeWidth={1.75} />
        </div>
        <div className="space-y-1">
          <h1 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
            Webhook Inspector
          </h1>
          {error ? (
            <p className="text-xs leading-relaxed text-rose-600 dark:text-rose-400">
              {error}
            </p>
          ) : (
            <div className="flex items-center justify-center gap-2 text-xs text-[var(--text-secondary)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-text)]" />
              <span>Preparando seu endpoint de captura...</span>
            </div>
          )}
        </div>
        {error && (
          <Button
            variant="primary"
            size="md"
            onClick={() => window.location.reload()}
          >
            Tentar novamente
          </Button>
        )}
      </div>
    </main>
  );
}
