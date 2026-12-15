'use client';

import { useMemo, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import { formatBytes, formatFullDateTime } from '@/lib/format';
import type { CapturedRequest } from '@/lib/types';
import { BodyViewer } from '@/components/BodyViewer';
import { Button } from '@/components/ui/Button';
import { CopyButton } from '@/components/ui/CopyButton';
import { Kbd } from '@/components/ui/Kbd';
import { KeyValueTable } from '@/components/ui/KeyValueTable';
import { MethodBadge } from '@/components/ui/MethodBadge';
import { SegmentedControl } from '@/components/ui/SegmentedControl';

type InspectorTab = 'body' | 'headers' | 'query' | 'all';

interface RequestDetailPanelProps {
  request: CapturedRequest;
  curlCopied: boolean;
  deletingId: string | null;
  onCopyCurl: () => void;
  onDeleteSingle: (requestId: string) => void;
}

interface HeadersToolbarProps {
  headerSearch: string;
  onHeaderSearchChange: (value: string) => void;
  rawHeadersText: string;
  hasHeaders: boolean;
  offsetSurface: 'subtle' | 'canvas';
}

function HeadersToolbar({
  headerSearch,
  onHeaderSearchChange,
  rawHeadersText,
  hasHeaders,
  offsetSurface,
}: HeadersToolbarProps) {
  return (
    <div className="flex items-center gap-2">
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-[var(--text-muted)]"
          strokeWidth={1.75}
        />
        <input
          type="text"
          aria-label="Filtrar headers"
          value={headerSearch}
          onChange={(e) => onHeaderSearchChange(e.target.value)}
          placeholder="Filtrar headers..."
          className={`h-8 w-44 rounded-[7px] border border-[var(--border-strong)] bg-[var(--surface-canvas)] pr-7 pl-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-accent)] focus-visible:ring-offset-1 ${
            offsetSurface === 'subtle'
              ? 'focus-visible:ring-offset-[var(--surface-subtle)]'
              : 'focus-visible:ring-offset-[var(--surface-canvas)]'
          }`}
        />
        {headerSearch && (
          <button
            type="button"
            onClick={() => onHeaderSearchChange('')}
            aria-label="Limpar filtro de headers"
            className="absolute top-1/2 right-1 inline-flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[5px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-accent)]"
          >
            <X className="h-3 w-3" strokeWidth={2} />
          </button>
        )}
      </div>

      <CopyButton
        text={rawHeadersText}
        label="Copiar headers"
        copiedLabel="Copiados"
        disabled={!hasHeaders}
      />
    </div>
  );
}

export function RequestDetailPanel({
  request,
  curlCopied,
  deletingId,
  onCopyCurl,
  onDeleteSingle,
}: RequestDetailPanelProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>('body');
  const [headerSearch, setHeaderSearch] = useState('');

  const filteredHeaders = useMemo(() => {
    const q = headerSearch.trim().toLowerCase();
    if (!q) return request.headers;
    return request.headers.filter(
      ([k, v]) => k.toLowerCase().includes(q) || v.toLowerCase().includes(q)
    );
  }, [request.headers, headerSearch]);

  const rawHeadersText = useMemo(
    () => request.headers.map(([k, v]) => `${k}: ${v}`).join('\n'),
    [request.headers]
  );

  const tabOptions = useMemo(
    () => [
      { value: 'body' as const, label: 'Body' },
      {
        value: 'headers' as const,
        label: 'Headers',
        count: request.headers.length,
      },
      {
        value: 'query' as const,
        label: 'Query',
        count: request.queryParams.length,
      },
      { value: 'all' as const, label: 'Tudo' },
    ],
    [request.headers.length, request.queryParams.length]
  );

  return (
    <div className="flex h-full flex-col bg-[var(--surface-canvas)]">
      {/* Sticky Request Summary Strip */}
      <div className="border-b border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-4 py-4 lg:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <MethodBadge method={request.method} />
              <h2 className="min-w-0 font-mono text-[14px] font-semibold tracking-[-0.01em] break-all text-[var(--text-primary)]">
                {request.subpath}
              </h2>
              <span className="rounded-[5px] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--accent-text)]">
                #{request.seq}
              </span>
            </div>
            <p className="font-mono text-xs break-all text-[var(--text-muted)]">
              {request.url}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onCopyCurl}>
              {curlCopied ? (
                <>
                  <Check
                    className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                    strokeWidth={2}
                  />
                  <span>cURL copiado</span>
                </>
              ) : (
                <>
                  <span>Copiar cURL</span>
                  <Kbd>C</Kbd>
                </>
              )}
            </Button>

            <Button
              variant="danger"
              size="sm"
              onClick={() => onDeleteSingle(request.id)}
              disabled={deletingId === request.id}
            >
              {deletingId === request.id ? 'Excluindo...' : 'Excluir'}
            </Button>
          </div>
        </div>

        {/* Clean Horizontal Metadata Strip (Sentence Case + Tabular Nums) */}
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2.5 border-t border-[var(--border-hairline)] pt-3.5 sm:grid-cols-4">
          <div className="min-w-0">
            <dt className="text-[11.5px] font-medium text-[var(--text-muted)]">
              Data e hora
            </dt>
            <dd className="mt-0.5 font-mono text-xs tabular-nums text-[var(--text-primary)]">
              {formatFullDateTime(request.receivedAt)}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[11.5px] font-medium text-[var(--text-muted)]">
              IP de origem
            </dt>
            <dd className="mt-0.5 truncate font-mono text-xs tabular-nums text-[var(--text-primary)]">
              {request.ip ?? 'local / desconhecido'}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[11.5px] font-medium text-[var(--text-muted)]">
              Tamanho
            </dt>
            <dd className="mt-0.5 font-mono text-xs tabular-nums text-[var(--text-primary)]">
              {formatBytes(request.sizeBytes)}{' '}
              <span className="text-[var(--text-muted)]">
                ({request.sizeBytes} B)
              </span>
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[11.5px] font-medium text-[var(--text-muted)]">
              Content-Type
            </dt>
            <dd
              title={request.contentType ?? undefined}
              className="mt-0.5 truncate font-mono text-xs text-[var(--text-primary)]"
            >
              {request.contentType ?? '—'}
            </dd>
          </div>
        </dl>
      </div>

      {/* Inspector Section Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-4 py-2.5 lg:px-6">
        <SegmentedControl
          options={tabOptions}
          value={activeTab}
          onChange={setActiveTab}
          ariaLabel="Seções da requisição"
        />

        {activeTab === 'headers' && (
          <HeadersToolbar
            headerSearch={headerSearch}
            onHeaderSearchChange={setHeaderSearch}
            rawHeadersText={rawHeadersText}
            hasHeaders={request.headers.length > 0}
            offsetSurface="subtle"
          />
        )}
      </div>

      {/* Scrollable Inspector Content */}
      <div className="workbench-scroll flex-1 overflow-y-auto px-4 py-5 lg:px-6">
        <div className="mx-auto max-w-5xl">
          {activeTab === 'body' && (
            <BodyViewer
              embedded
              bodyType={request.bodyType}
              body={request.body}
              sizeBytes={request.sizeBytes}
              contentType={request.contentType}
            />
          )}

          {activeTab === 'headers' && (
            <KeyValueTable
              entries={filteredHeaders}
              keyLabel="Header"
              valueLabel="Valor"
              emptyMessage={
                headerSearch
                  ? 'Nenhum header corresponde ao filtro.'
                  : 'Nenhum header capturado.'
              }
            />
          )}

          {activeTab === 'query' && (
            <KeyValueTable
              entries={request.queryParams}
              keyLabel="Chave"
              valueLabel="Valor"
              emptyMessage="Nenhum parâmetro de query enviado."
            />
          )}

          {activeTab === 'all' && (
            <div className="divide-y divide-[var(--border-hairline)]">
              <div className="pb-6">
                <BodyViewer
                  embedded
                  bodyType={request.bodyType}
                  body={request.body}
                  sizeBytes={request.sizeBytes}
                  contentType={request.contentType}
                />
              </div>

              <section className="space-y-3 py-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
                    Headers{' '}
                    <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                      ({request.headers.length})
                    </span>
                  </h3>
                  <HeadersToolbar
                    headerSearch={headerSearch}
                    onHeaderSearchChange={setHeaderSearch}
                    rawHeadersText={rawHeadersText}
                    hasHeaders={request.headers.length > 0}
                    offsetSurface="canvas"
                  />
                </div>
                <KeyValueTable
                  entries={filteredHeaders}
                  keyLabel="Header"
                  valueLabel="Valor"
                  emptyMessage={
                    headerSearch
                      ? 'Nenhum header corresponde ao filtro.'
                      : 'Nenhum header capturado.'
                  }
                />
              </section>

              <section className="space-y-3 pt-6">
                <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
                  Query Params{' '}
                  <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                    ({request.queryParams.length})
                  </span>
                </h3>
                <KeyValueTable
                  entries={request.queryParams}
                  keyLabel="Chave"
                  valueLabel="Valor"
                  emptyMessage="Nenhum parâmetro de query enviado."
                />
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
