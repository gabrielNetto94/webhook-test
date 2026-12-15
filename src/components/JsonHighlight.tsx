'use client';

import React, { useMemo } from 'react';

type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

function renderJsonNode(
  value: JsonValue,
  depth: number,
  keyPrefix: string
): React.ReactNode {
  if (value === null) {
    return <span className="text-slate-400 dark:text-slate-500">null</span>;
  }
  if (typeof value === 'boolean') {
    return (
      <span className="text-amber-600 dark:text-amber-400">
        {value ? 'true' : 'false'}
      </span>
    );
  }
  if (typeof value === 'number') {
    return (
      <span className="text-sky-600 dark:text-sky-400">{String(value)}</span>
    );
  }
  if (typeof value === 'string') {
    return (
      <span className="text-emerald-700 dark:text-emerald-400">
        {JSON.stringify(value)}
      </span>
    );
  }

  const indent = '  '.repeat(depth);
  const childIndent = '  '.repeat(depth + 1);

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return <span className="text-slate-500 dark:text-slate-400">[]</span>;
    }
    if (depth >= 40) {
      return (
        <span className="text-slate-500 dark:text-slate-400">
          {JSON.stringify(value)}
        </span>
      );
    }
    return (
      <>
        <span className="text-slate-500 dark:text-slate-400">{'[\n'}</span>
        {value.map((item, idx) => (
          <React.Fragment key={`${keyPrefix}-${idx}`}>
            {childIndent}
            {renderJsonNode(item, depth + 1, `${keyPrefix}-${idx}`)}
            {idx < value.length - 1 ? (
              <span className="text-slate-500 dark:text-slate-400">
                {',\n'}
              </span>
            ) : (
              '\n'
            )}
          </React.Fragment>
        ))}
        {indent}
        <span className="text-slate-500 dark:text-slate-400">]</span>
      </>
    );
  }

  const entries = Object.entries(value);
  if (entries.length === 0) {
    return <span className="text-slate-500 dark:text-slate-400">{'{}'}</span>;
  }
  if (depth >= 40) {
    return (
      <span className="text-slate-500 dark:text-slate-400">
        {JSON.stringify(value)}
      </span>
    );
  }

  return (
    <>
      <span className="text-slate-500 dark:text-slate-400">{'{\n'}</span>
      {entries.map(([k, v], idx) => (
        <React.Fragment key={`${keyPrefix}-${k}-${idx}`}>
          {childIndent}
          <span className="text-indigo-600 dark:text-indigo-300">
            {JSON.stringify(k)}
          </span>
          <span className="text-slate-500 dark:text-slate-400">: </span>
          {renderJsonNode(v, depth + 1, `${keyPrefix}-${k}-${idx}`)}
          {idx < entries.length - 1 ? (
            <span className="text-slate-500 dark:text-slate-400">{',\n'}</span>
          ) : (
            '\n'
          )}
        </React.Fragment>
      ))}
      {indent}
      <span className="text-slate-500 dark:text-slate-400">{'}'}</span>
    </>
  );
}

export function JsonHighlight({ raw }: { raw: string }) {
  const parsed = useMemo(() => {
    try {
      return { ok: true as const, value: JSON.parse(raw) as JsonValue };
    } catch {
      return { ok: false as const };
    }
  }, [raw]);

  if (!parsed.ok) {
    return (
      <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200">
        {raw}
      </pre>
    );
  }

  return (
    <pre className="overflow-x-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed">
      {renderJsonNode(parsed.value, 0, 'root')}
    </pre>
  );
}
