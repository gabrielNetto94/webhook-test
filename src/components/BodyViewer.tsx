'use client';

import { useMemo, useState } from 'react';
import { Check, Copy, FileText, Paperclip, Code2, Eye } from 'lucide-react';
import type {
  BinaryBodyPayload,
  BodyType,
  MultipartBodyPayload,
} from '@/lib/types';
import { JsonHighlight } from './JsonHighlight';

interface BodyViewerProps {
  bodyType: BodyType;
  body: string | null;
  sizeBytes: number;
  contentType: string | null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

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
}: BodyViewerProps) {
  const [tab, setTab] = useState<'formatted' | 'raw'>('formatted');
  const [copied, setCopied] = useState(false);

  const formEntries = useMemo(() => {
    if (bodyType !== 'form' || body === null) return [];
    return Array.from(new URLSearchParams(body).entries());
  }, [bodyType, body]);

  const multipartData = useMemo<MultipartBodyPayload | null>(() => {
    if (bodyType !== 'multipart' || body === null) return null;
    try {
      return JSON.parse(body) as MultipartBodyPayload;
    } catch {
      return null;
    }
  }, [bodyType, body]);

  const binaryData = useMemo<BinaryBodyPayload | null>(() => {
    if (bodyType !== 'binary' || body === null) return null;
    try {
      return JSON.parse(body) as BinaryBodyPayload;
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

  async function handleCopyBody() {
    if (!body) return;
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard failures
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Body
          </h3>
          <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {bodyType}
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {formatBytes(sizeBytes)}
          </span>
        </div>

        {bodyType !== 'empty' && body !== null && (
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setTab('formatted')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  tab === 'formatted'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                Formatado
              </button>
              <button
                type="button"
                onClick={() => setTab('raw')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  tab === 'raw'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                Raw
              </button>
            </div>

            <button
              type="button"
              onClick={handleCopyBody}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                  Copiado
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copiar body
                </>
              )}
            </button>
          </div>
        )}
      </div>

      <div className="p-4">
        {bodyType === 'empty' || body === null ? (
          <p className="text-sm italic text-slate-500 dark:text-slate-400">
            Nenhum corpo enviado nesta requisição (0 bytes).
          </p>
        ) : tab === 'raw' ? (
          <pre className="max-h-[480px] overflow-auto whitespace-pre-wrap break-all rounded-lg bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-800 dark:bg-slate-950 dark:text-slate-200">
            {body}
          </pre>
        ) : bodyType === 'json' ? (
          <div className="max-h-[480px] overflow-auto rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
            <JsonHighlight raw={body} />
          </div>
        ) : bodyType === 'form' ? (
          formEntries.length === 0 ? (
            <pre className="overflow-x-auto font-mono text-xs text-slate-700 dark:text-slate-300">
              {body}
            </pre>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 dark:bg-slate-950 dark:text-slate-400">
                  <tr>
                    <th className="w-1/3 border-b border-slate-200 px-3 py-2 font-semibold dark:border-slate-800">
                      Campo
                    </th>
                    <th className="border-b border-slate-200 px-3 py-2 font-semibold dark:border-slate-800">
                      Valor
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {formEntries.map(([key, val], idx) => (
                    <tr key={`${key}-${idx}`}>
                      <td className="px-3 py-2 font-mono font-medium text-indigo-600 dark:text-indigo-300">
                        {key}
                      </td>
                      <td className="break-all px-3 py-2 font-mono text-slate-800 dark:text-slate-200">
                        {val}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : bodyType === 'multipart' && multipartData ? (
          <div className="space-y-4">
            {multipartData.fields.length > 0 && (
              <div>
                <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <FileText className="h-3.5 w-3.5" />
                  Campos de texto ({multipartData.fields.length})
                </h4>
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 dark:bg-slate-950 dark:text-slate-400">
                      <tr>
                        <th className="w-1/3 border-b border-slate-200 px-3 py-2 font-semibold dark:border-slate-800">
                          Nome
                        </th>
                        <th className="border-b border-slate-200 px-3 py-2 font-semibold dark:border-slate-800">
                          Valor
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {multipartData.fields.map((field, idx) => (
                        <tr key={`${field.name}-${idx}`}>
                          <td className="px-3 py-2 font-mono font-medium text-indigo-600 dark:text-indigo-300">
                            {field.name}
                          </td>
                          <td className="break-all px-3 py-2 font-mono text-slate-800 dark:text-slate-200">
                            {field.value}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {multipartData.files.length > 0 && (
              <div>
                <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <Paperclip className="h-3.5 w-3.5" />
                  Arquivos recebidos ({multipartData.files.length})
                </h4>
                <div className="grid gap-2 sm:grid-cols-2">
                  {multipartData.files.map((file, idx) => (
                    <div
                      key={`${file.name}-${file.filename}-${idx}`}
                      className="flex flex-col gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {file.filename}
                        </span>
                        <span className="shrink-0 rounded-full bg-indigo-500/15 px-2 py-0.5 font-mono text-[11px] font-medium text-indigo-600 dark:text-indigo-300">
                          {formatBytes(file.size)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono dark:bg-slate-800">
                          campo: {file.name}
                        </span>
                        <span className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono dark:bg-slate-800">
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
                <p className="text-xs italic text-slate-500">
                  Multipart vazio.
                </p>
              )}
          </div>
        ) : bodyType === 'binary' && binaryData ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs">
              <span className="font-semibold text-amber-600 dark:text-amber-400">
                Payload binário
              </span>
              <span className="text-slate-600 dark:text-slate-300">
                Tamanho: <strong>{formatBytes(binaryData.sizeBytes)}</strong>
              </span>
              <span className="text-slate-600 dark:text-slate-300">
                Content-Type:{' '}
                <code className="font-mono">
                  {binaryData.contentType ?? contentType ?? 'desconhecido'}
                </code>
              </span>
              {binaryData.truncated && (
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                  Preview limitado aos primeiros 256 bytes
                </span>
              )}
            </div>
            <div>
              <div className="mb-1 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Preview Hexadecimal
              </div>
              <pre className="max-h-[360px] overflow-auto whitespace-pre-wrap break-all rounded-lg bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-800 dark:bg-slate-950 dark:text-slate-200">
                {binaryData.hexPreview || '(vazio)'}
              </pre>
            </div>
          </div>
        ) : (
          <pre className="max-h-[480px] overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-800 dark:bg-slate-950 dark:text-slate-200">
            {formattedText}
          </pre>
        )}
      </div>
    </section>
  );
}
