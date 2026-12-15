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
    return <span className="text-[var(--text-muted)]">null</span>;
  }
  if (typeof value === 'boolean') {
    return (
      <span className="text-violet-700 dark:text-violet-400">
        {value ? 'true' : 'false'}
      </span>
    );
  }
  if (typeof value === 'number') {
    return (
      <span className="text-amber-700 dark:text-amber-400">
        {String(value)}
      </span>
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
      return <span className="text-[var(--text-muted)]">[]</span>;
    }
    if (depth >= 40) {
      return (
        <span className="text-[var(--text-muted)]">
          {JSON.stringify(value)}
        </span>
      );
    }
    return (
      <>
        <span className="text-[var(--text-muted)]">{'[\n'}</span>
        {value.map((item, idx) => (
          <React.Fragment key={`${keyPrefix}-${idx}`}>
            {childIndent}
            {renderJsonNode(item, depth + 1, `${keyPrefix}-${idx}`)}
            {idx < value.length - 1 ? (
              <span className="text-[var(--text-muted)]">{',\n'}</span>
            ) : (
              '\n'
            )}
          </React.Fragment>
        ))}
        {indent}
        <span className="text-[var(--text-muted)]">]</span>
      </>
    );
  }

  const entries = Object.entries(value);
  if (entries.length === 0) {
    return <span className="text-[var(--text-muted)]">{'{}'}</span>;
  }
  if (depth >= 40) {
    return (
      <span className="text-[var(--text-muted)]">{JSON.stringify(value)}</span>
    );
  }

  return (
    <>
      <span className="text-[var(--text-muted)]">{'{\n'}</span>
      {entries.map(([k, v], idx) => (
        <React.Fragment key={`${keyPrefix}-${k}-${idx}`}>
          {childIndent}
          <span className="text-sky-700 dark:text-sky-300">
            {JSON.stringify(k)}
          </span>
          <span className="text-[var(--text-muted)]">: </span>
          {renderJsonNode(v, depth + 1, `${keyPrefix}-${k}-${idx}`)}
          {idx < entries.length - 1 ? (
            <span className="text-[var(--text-muted)]">{',\n'}</span>
          ) : (
            '\n'
          )}
        </React.Fragment>
      ))}
      {indent}
      <span className="text-[var(--text-muted)]">{'}'}</span>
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
      <pre className="overflow-x-auto font-mono text-xs leading-relaxed break-all whitespace-pre-wrap text-[var(--text-primary)]">
        {raw}
      </pre>
    );
  }

  return (
    <pre className="overflow-x-auto font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">
      {renderJsonNode(parsed.value, 0, 'root')}
    </pre>
  );
}
