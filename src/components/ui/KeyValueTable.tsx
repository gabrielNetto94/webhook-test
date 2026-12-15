'use client';

import { Check, Copy } from 'lucide-react';
import { useClipboardFeedback } from '@/hooks/useClipboardFeedback';
import { cn } from '@/lib/cn';

interface KeyValueRowProps {
  entryKey: string;
  entryValue: string;
}

function KeyValueRow({ entryKey, entryValue }: KeyValueRowProps) {
  const { copied, copy } = useClipboardFeedback(1400);

  return (
    <tr className="group transition-colors duration-100 hover:bg-[var(--surface-subtle)]">
      <td className="w-[34%] min-w-[140px] max-w-[280px] py-2 pr-3 pl-3 align-top font-mono text-xs font-medium break-words text-[var(--text-primary)]">
        {entryKey}
      </td>
      <td className="py-2 pr-2 pl-2 align-top font-mono text-xs break-all text-[var(--text-secondary)]">
        {entryValue}
      </td>
      <td className="w-10 py-1.5 pr-2 pl-1 text-right align-top">
        <button
          type="button"
          onClick={() => void copy(entryValue)}
          aria-label={`Copiar valor de ${entryKey}`}
          title="Copiar valor"
          className={cn(
            'inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[5px] text-[var(--text-muted)] opacity-100 transition-[opacity,background-color,color] duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-accent)] sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100',
            copied && 'sm:opacity-100'
          )}
        >
          {copied ? (
            <Check
              className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
              strokeWidth={2}
            />
          ) : (
            <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
          )}
        </button>
      </td>
    </tr>
  );
}

interface KeyValueTableProps {
  entries: ReadonlyArray<readonly [string, string]>;
  keyLabel: string;
  valueLabel: string;
  emptyMessage: string;
}

export function KeyValueTable({
  entries,
  keyLabel,
  valueLabel,
  emptyMessage,
}: KeyValueTableProps) {
  if (entries.length === 0) {
    return (
      <p className="py-6 text-xs text-[var(--text-muted)]">{emptyMessage}</p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-[8px] border border-[var(--border-hairline)] bg-[var(--surface-canvas)]">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
            <th className="py-2 pr-3 pl-3 text-xs font-medium text-[var(--text-muted)]">
              {keyLabel}
            </th>
            <th className="py-2 pr-2 pl-2 text-xs font-medium text-[var(--text-muted)]">
              {valueLabel}
            </th>
            <th className="w-10 py-2 pr-2 pl-1">
              <span className="sr-only">Ações</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border-hairline)]">
          {entries.map(([k, v], idx) => (
            <KeyValueRow key={`${k}-${idx}`} entryKey={k} entryValue={v} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
