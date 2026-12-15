'use client';

import { Button } from './ui/Button';
import { CopyButton } from './ui/CopyButton';
import { Kbd } from './ui/Kbd';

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
  const curlSnippet = `curl -X POST '${hookUrl}' \\
  -H 'Content-Type: application/json' \\
  -d '{"evento":"pagamento.aprovado","valor":149.90}'`;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-5 py-10 lg:px-6 lg:py-14">
      <div className="space-y-4">
        <div className="space-y-1.5">
          <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            Aguardando requisições neste endpoint
          </h2>
          <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
            Envie qualquer requisição HTTP (GET, POST, PUT, PATCH, DELETE, HEAD,
            OPTIONS ou QUERY) para a URL abaixo. Subcaminhos como{' '}
            <code className="rounded-[4px] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-xs text-[var(--accent-text)]">
              /eventos/stripe
            </code>{' '}
            também são capturados automaticamente.
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-[10px] border border-[var(--accent-border)] bg-[var(--surface-subtle)] p-1 pl-3.5">
            <span
              title={hookUrl}
              className="min-w-0 flex-1 truncate font-mono text-xs font-medium text-[var(--text-primary)]"
            >
              {hookUrl}
            </span>
            <CopyButton
              text={hookUrl}
              label="Copiar URL"
              copiedLabel="URL copiada"
              variant="primary"
              showIcon
              className="h-8 rounded-[6px] px-3"
            />
          </div>

          <Button
            variant="secondary"
            size="md"
            onClick={() => void onSendTest()}
            disabled={sendingTest}
            className="h-[42px]"
          >
            {sendingTest ? 'Enviando...' : 'Enviar requisição de teste'}
          </Button>
        </div>
      </div>

      <div className="overflow-hidden rounded-[10px] border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3.5 py-2">
          <span className="font-mono text-xs font-medium text-[var(--text-secondary)]">
            cURL
          </span>
          <CopyButton
            text={curlSnippet}
            label="Copiar exemplo"
            copiedLabel="Copiado"
            variant="ghost"
          />
        </div>
        <pre className="workbench-scroll overflow-x-auto p-4 font-mono text-xs leading-relaxed text-[var(--text-primary)]">
          {curlSnippet}
        </pre>
      </div>

      <div className="hidden flex-wrap items-center gap-x-5 gap-y-2 border-t border-[var(--border-hairline)] pt-4 text-xs text-[var(--text-muted)] sm:flex">
        <span className="inline-flex items-center gap-1.5">
          <Kbd>/</Kbd> Buscar requisições
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> Navegar lista
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Kbd>C</Kbd> Copiar cURL
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Kbd>P</Kbd> Pausar / Retomar
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Kbd>R</Kbd> Atualizar
        </span>
      </div>
    </div>
  );
}
