'use client';

import type { RecentBinItem } from '@/hooks/useRecentBins';
import { Button } from '@/components/ui/Button';

interface BinStatusStateProps {
  status: 'not_found' | 'error';
  binId: string;
  binError: string | null;
  recentBins: RecentBinItem[];
  creatingBin: boolean;
  onCreateNewBin: () => void;
  onSelectBin: (id: string) => void;
  onRetry: () => void;
}

export function BinStatusState({
  status,
  binId,
  binError,
  recentBins,
  creatingBin,
  onCreateNewBin,
  onSelectBin,
  onRetry,
}: BinStatusStateProps) {
  if (status === 'not_found') {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-[var(--surface-canvas)] p-6">
        <div className="w-full max-w-md rounded-[12px] border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-7">
          <div className="space-y-1.5">
            <h1 className="text-[16px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
              Endpoint não encontrado
            </h1>
            <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
              O UUID{' '}
              <code className="rounded-[4px] border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-1.5 py-0.5 font-mono text-xs break-all text-[var(--text-primary)]">
                {binId}
              </code>{' '}
              é inválido ou ainda não foi criado neste banco.
            </p>
          </div>

          <div className="mt-6 flex flex-col gap-3">
            <Button
              variant="primary"
              size="md"
              onClick={onCreateNewBin}
              disabled={creatingBin}
              className="w-full"
            >
              {creatingBin ? 'Criando...' : 'Criar novo UUID'}
            </Button>

            {recentBins.length > 0 && (
              <div className="space-y-1.5 border-t border-[var(--border-hairline)] pt-4">
                <label
                  htmlFor="not-found-recent-bins"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Ou abrir endpoint recente
                </label>
                <select
                  id="not-found-recent-bins"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) {
                      onSelectBin(e.target.value);
                    }
                  }}
                  className="h-9 w-full cursor-pointer rounded-[7px] border border-[var(--border-strong)] bg-[var(--surface-canvas)] px-3 font-mono text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-accent)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface-subtle)]"
                >
                  <option value="" disabled>
                    Selecionar UUID recente...
                  </option>
                  {recentBins.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.id}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[var(--surface-canvas)] p-6">
      <div className="w-full max-w-md rounded-[12px] border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-7">
        <div className="space-y-1.5">
          <h1 className="text-[16px] font-semibold tracking-[-0.02em] text-rose-600 dark:text-rose-400">
            Erro ao carregar endpoint
          </h1>
          <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
            {binError}
          </p>
        </div>
        <div className="mt-5">
          <Button variant="primary" size="md" onClick={onRetry}>
            Tentar novamente
          </Button>
        </div>
      </div>
    </main>
  );
}
