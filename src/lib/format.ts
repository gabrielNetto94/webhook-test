import type { CapturedRequest } from './types';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatShortTime(iso: string): string {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function formatFullDateTime(iso: string): string {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleString('pt-BR');
  } catch {
    return iso;
  }
}

export function filterCapturedRequests(
  requests: CapturedRequest[],
  searchQuery: string,
  methodFilter: string
): CapturedRequest[] {
  const q = searchQuery.trim().toLowerCase();
  return requests.filter((req) => {
    if (methodFilter !== 'ALL' && req.method !== methodFilter) {
      return false;
    }
    if (!q) return true;
    if (req.subpath.toLowerCase().includes(q)) return true;
    if (req.url.toLowerCase().includes(q)) return true;
    if (req.body && req.body.toLowerCase().includes(q)) return true;
    if (
      req.headers.some(
        ([k, v]) => k.toLowerCase().includes(q) || v.toLowerCase().includes(q)
      )
    ) {
      return true;
    }
    if (
      req.queryParams.some(
        ([k, v]) => k.toLowerCase().includes(q) || v.toLowerCase().includes(q)
      )
    ) {
      return true;
    }
    return false;
  });
}
