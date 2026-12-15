'use client';

import { useMemo, useState } from 'react';
import { formatBytes } from '@/lib/format';
import type {
  BinaryBodyPayload,
  BodyType,
  MultipartBodyPayload,
} from '@/lib/types';
import { CopyButton } from './ui/CopyButton';
import { KeyValueTable } from './ui/KeyValueTable';
import { SegmentedControl } from './ui/SegmentedControl';
import { JsonHighlight } from './JsonHighlight';

export { formatBytes };

interface BodyViewerProps {
  bodyType: BodyType;
  body: string | null;
  sizeBytes: number;
  contentType: string | null;
  embedded?: boolean;
}

const VIEW_MODE_OPTIONS = [
  { value: 'formatted', label: 'Formatado' },
  { value: 'raw', label: 'Raw' },
] as const;

function formatXmlIfLikely(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith('<') || !trimmed.endsWith('>')) {
    return text;
  }
  try {
    const normalized = trimmed.replace(/(>)(<)(\/*)/g, '$1\n$2$3');
    const lines = normalized.split('\n');
    let indent = 0;
    return lines
      .map((line) => {
        const l = line.trim();
        if (l.startsWith('</')) {
          indent = Math.max(0, indent - 1);
        }
        const pad = '  '.repeat(indent);
        if (
          l.startsWith('<') &&
          !l.startsWith('</') &&
          !l.startsWith('<?') &&
          !l.startsWith('<!') &&
          !l.endsWith('/>') &&
          !l.includes('</')
        ) {
          indent += 1;
        }
        return `${pad}${l}`;
      })
      .join('\n');
  } catch {
    return text;
  }
}

export function BodyViewer({
  bodyType,
  body,
  sizeBytes,
  contentType,
  embedded = false,
}: BodyViewerProps) {
  const [tab, setTab] = useState<'formatted' | 'raw'>('formatted');

  const formEntries = useMemo(() => {
    if (bodyType !== 'form' || body === null) return [];
    return Array.from(new URLSearchParams(body).entries());
  }, [bodyType, body]);

  const multipartData = useMemo<MultipartBodyPayload | null>(() => {
    if (bodyType !== 'multipart' || body === null) return null;
    try {
      const parsed: unknown = JSON.parse(body);
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        Array.isArray((parsed as Record<string, unknown>).fields) &&
        Array.isArray((parsed as Record<string, unknown>).files)
      ) {
        return parsed as MultipartBodyPayload;
      }
      return null;
    } catch {
      return null;
    }
  }, [bodyType, body]);

  const binaryData = useMemo<BinaryBodyPayload | null>(() => {
    if (bodyType !== 'binary' || body === null) return null;
    try {
      const parsed: unknown = JSON.parse(body);
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        typeof (parsed as Record<string, unknown>).sizeBytes === 'number' &&
        typeof (parsed as Record<string, unknown>).hexPreview === 'string'
      ) {
        return parsed as BinaryBodyPayload;
      }
      return null;
    } catch {
      return null;
    }
  }, [bodyType, body]);

  const formattedText = useMemo(() => {
    if (body === null) return '';
    if (bodyType === 'text') {
      return formatXmlIfLikely(body);
    }
    return body;
  }, [body, bodyType]);

  const hasBody = bodyType !== 'empty' && body !== null;

  return (
    <section
      className={
        embedded
          ? 'space-y-3'
          : 'rounded-[10px] border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-4'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
            Corpo
          </h3>
          <span className="rounded-[5px] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--accent-text)]">
            {bodyType}
          </span>
          <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
            {formatBytes(sizeBytes)}
          </span>
        </div>

        {hasBody && (
          <div className="flex items-center gap-2">
            <SegmentedControl
              options={VIEW_MODE_OPTIONS}
              value={tab}
              onChange={setTab}
              ariaLabel="Modo de visualização do corpo"
            />
            <CopyButton text={body} label="Copiar body" copiedLabel="Copiado" />
          </div>
        )}
      </div>

      {!hasBody ? (
        <p className="py-6 text-xs text-[var(--text-muted)]">
          Nenhum corpo enviado nesta requisição (0 B).
        </p>
      ) : tab === 'raw' ? (
        <pre className="workbench-scroll max-h-[540px] overflow-auto rounded-[8px] border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3.5 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap text-[var(--text-primary)]">
          {body}
        </pre>
      ) : bodyType === 'json' ? (
        <div className="workbench-scroll max-h-[540px] overflow-auto rounded-[8px] border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3.5">
          <JsonHighlight raw={body} />
        </div>
      ) : bodyType === 'form' ? (
        formEntries.length === 0 ? (
          <pre className="workbench-scroll overflow-x-auto rounded-[8px] border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3.5 font-mono text-xs text-[var(--text-primary)]">
            {body}
          </pre>
        ) : (
          <KeyValueTable
            entries={formEntries}
            keyLabel="Campo"
            valueLabel="Valor"
            emptyMessage="Nenhum campo encontrado."
          />
        )
      ) : bodyType === 'multipart' && multipartData ? (
        <div className="space-y-4">
          {multipartData.fields.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-medium text-[var(--text-secondary)]">
                Campos de texto{' '}
                <span className="font-mono tabular-nums text-[var(--text-muted)]">
                  ({multipartData.fields.length})
                </span>
              </h4>
              <KeyValueTable
                entries={multipartData.fields.map((f) => [f.name, f.value])}
                keyLabel="Nome"
                valueLabel="Valor"
                emptyMessage="Nenhum campo de texto."
              />
            </div>
          )}

          {multipartData.files.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-medium text-[var(--text-secondary)]">
                Arquivos recebidos{' '}
                <span className="font-mono tabular-nums text-[var(--text-muted)]">
                  ({multipartData.files.length})
                </span>
              </h4>
              <div className="grid gap-2 sm:grid-cols-2">
                {multipartData.files.map((file, idx) => (
                  <div
                    key={`${file.name}-${file.filename}-${idx}`}
                    className="flex flex-col gap-1.5 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        title={file.filename}
                        className="truncate font-mono font-medium text-[var(--text-primary)]"
                      >
                        {file.filename}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                        {formatBytes(file.size)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-[var(--text-muted)]">
                      <span className="rounded-[4px] border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-1.5 py-0.5">
                        campo: {file.name}
                      </span>
                      <span className="rounded-[4px] border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-1.5 py-0.5">
                        {file.type}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {multipartData.fields.length === 0 &&
            multipartData.files.length === 0 && (
              <p className="py-4 text-xs text-[var(--text-muted)]">
                Multipart vazio.
              </p>
            )}
        </div>
      ) : bodyType === 'binary' && binaryData ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-[8px] border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-2.5 text-xs">
            <span className="font-medium text-amber-700 dark:text-amber-400">
              Payload binário
            </span>
            <span className="text-[var(--text-secondary)]">
              Tamanho:{' '}
              <strong className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
                {formatBytes(binaryData.sizeBytes)}
              </strong>
            </span>
            <span className="text-[var(--text-secondary)]">
              Content-Type:{' '}
              <code className="font-mono text-[var(--text-primary)]">
                {binaryData.contentType ?? contentType ?? 'desconhecido'}
              </code>
            </span>
            {binaryData.truncated && (
              <span className="rounded-[4px] border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                Preview limitado aos primeiros 256 bytes
              </span>
            )}
          </div>
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-[var(--text-muted)]">
              Preview hexadecimal
            </div>
            <pre className="workbench-scroll max-h-[380px] overflow-auto rounded-[8px] border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3.5 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap text-[var(--text-primary)]">
              {binaryData.hexPreview || '(vazio)'}
            </pre>
          </div>
        </div>
      ) : (
        <pre className="workbench-scroll max-h-[540px] overflow-auto rounded-[8px] border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3.5 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-[var(--text-primary)]">
          {formattedText}
        </pre>
      )}
    </section>
  );
}
