'use client';

import type { RefObject } from 'react';
import { Search, X } from 'lucide-react';
import type { BinStatus } from '@/hooks/useBinRequests';
import { cn } from '@/lib/cn';
import { formatBytes, formatShortTime } from '@/lib/format';
import type { CapturedRequest } from '@/lib/types';
import { HTTP_METHODS } from '@/lib/validation';
import { Button } from '@/components/ui/Button';
import { Kbd } from '@/components/ui/Kbd';
import { MethodBadge } from '@/components/ui/MethodBadge';

interface RequestSidebarProps {
  binStatus: BinStatus;
  requests: CapturedRequest[];
  filteredRequests: CapturedRequest[];
  selectedRequestId: string | null;
  searchQuery: string;
  methodFilter: string;
  confirmClear: boolean;
  clearingAll: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onSearchChange: (value: string) => void;
  onMethodFilterChange: (method: string) => void;
  onSelectRequest: (id: string) => void;
  onConfirmClearChange: (open: boolean) => void;
  onClearAll: () => void;
  className?: string;
}

export function RequestSidebar({
  binStatus,
  requests,
  filteredRequests,
  selectedRequestId,
  searchQuery,
  methodFilter,
  confirmClear,
  clearingAll,
  searchInputRef,
  onSearchChange,
  onMethodFilterChange,
  onSelectRequest,
  onConfirmClearChange,
  onClearAll,
  className,
}: RequestSidebarProps) {
  const countLabel =
    filteredRequests.length === requests.length
      ? `${requests.length} ${requests.length === 1 ? 'requisição' : 'requisições'}`
      : `${filteredRequests.length} de ${requests.length}`;

  return (
    <aside
      className={cn(
        'flex w-full shrink-0 flex-col border-[var(--border-hairline)] bg-[var(--surface-subtle)] lg:h-full lg:w-[336px] lg:border-r xl:w-[368px]',
        className
      )}
    >
      {/* Controls */}
      <div className="space-y-2.5 border-b border-[var(--border-hairline)] p-3">
        <div className="flex min-h-7 items-center justify-between gap-2">
          <span className="font-mono text-xs font-medium tabular-nums text-[var(--text-secondary)]">
            {countLabel}
          </span>

          {requests.length > 0 &&
            (confirmClear ? (
              <div className="flex items-center gap-1.5">
                <Button
                  variant="danger"
                  size="sm"
                  onClick={onClearAll}
                  disabled={clearingAll}
                  className="h-7 px-2 text-[11px]"
                >
                  {clearingAll ? 'Limpando...' : 'Confirmar'}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onConfirmClearChange(false)}
                  className="h-7 px-2 text-[11px]"
                >
                  Cancelar
                </Button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onConfirmClearChange(true)}
                className="inline-flex h-7 cursor-pointer items-center rounded-[6px] px-2 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-rose-500/10 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-accent)] dark:hover:text-rose-400"
              >
                Limpar histórico
              </button>
            ))}
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
            strokeWidth={1.75}
          />
          <input
            ref={searchInputRef}
            type="text"
            aria-label="Buscar requisições"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Buscar path, body, header ou query..."
            className="h-8 w-full rounded-[7px] border border-[var(--border-strong)] bg-[var(--surface-canvas)] pr-8 pl-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-accent)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface-subtle)]"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Limpar busca"
              className="absolute top-1/2 right-1.5 inline-flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[5px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-accent)]"
            >
              <X className="h-3 w-3" strokeWidth={2} />
            </button>
          ) : (
            <div className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2">
              <Kbd>/</Kbd>
            </div>
          )}
        </div>

        {/* Method Filter Row */}
        <div
          role="group"
          aria-label="Filtrar por método HTTP"
          className="flex flex-wrap gap-1"
        >
          {(['ALL', ...HTTP_METHODS] as const).map((method) => {
            const active = methodFilter === method;
            return (
              <button
                key={method}
                type="button"
                aria-pressed={active}
                onClick={() => onMethodFilterChange(method)}
                className={cn(
                  'inline-flex h-7 cursor-pointer items-center rounded-[6px] px-2 font-mono text-[11px] font-medium transition-colors duration-150 select-none',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-accent)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface-subtle)]',
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)]'
                    : 'bg-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
                )}
              >
                {method === 'ALL' ? 'Todos' : method}
              </button>
            );
          })}
        </div>
      </div>

      {/* Request Stream */}
      <div className="workbench-scroll flex-1 divide-y divide-[var(--border-hairline)] overflow-y-auto">
        {binStatus === 'loading' ? (
          <div className="space-y-3 p-3.5" aria-busy="true">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="space-y-2 rounded-[6px] border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-2.5"
              >
                <div className="flex items-center gap-2">
                  <div className="h-4 w-12 rounded-[4px] bg-[var(--surface-elevated)]" />
                  <div className="h-3.5 flex-1 rounded-[4px] bg-[var(--surface-elevated)]" />
                </div>
                <div className="flex items-center justify-between">
                  <div className="h-3 w-20 rounded-[4px] bg-[var(--surface-elevated)]" />
                  <div className="h-3 w-14 rounded-[4px] bg-[var(--surface-elevated)]" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredRequests.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-[var(--text-muted)]">
            {requests.length === 0
              ? 'Nenhuma requisição capturada ainda.'
              : 'Nenhuma requisição corresponde aos filtros.'}
          </div>
        ) : (
          filteredRequests.map((req) => {
            const isSelected = selectedRequestId === req.id;
            return (
              <button
                key={req.id}
                type="button"
                aria-current={isSelected ? 'true' : undefined}
                onClick={() => onSelectRequest(req.id)}
                className={cn(
                  'group relative flex w-full cursor-pointer flex-col gap-1.5 border-l-2 px-3 py-2.5 text-left transition-colors duration-100',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring-accent)]',
                  isSelected
                    ? 'border-l-[var(--accent)] bg-[var(--surface-canvas)]'
                    : 'border-l-transparent hover:bg-[var(--surface-hover)]'
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <MethodBadge method={req.method} compact />
                  <span
                    title={req.subpath}
                    className="min-w-0 flex-1 truncate font-mono text-[12.5px] font-medium text-[var(--text-primary)]"
                  >
                    {req.subpath}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 pl-[62px] font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  <span className="truncate">
                    <span
                      className={cn(isSelected && 'text-[var(--accent-text)]')}
                    >
                      #{req.seq}
                    </span>{' '}
                    · {formatBytes(req.sizeBytes)}
                  </span>
                  <span className="shrink-0">
                    {formatShortTime(req.receivedAt)}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
