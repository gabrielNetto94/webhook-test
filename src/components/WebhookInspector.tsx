'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Check,
  Copy,
  Moon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sun,
  Terminal,
  Trash2,
  Webhook,
  AlertTriangle,
} from 'lucide-react';
import { buildCurlCommand } from '@/lib/curl';
import type { CapturedRequest } from '@/lib/types';
import { HTTP_METHODS } from '@/lib/validation';
import { BodyViewer, formatBytes } from './BodyViewer';
import { EmptyState } from './EmptyState';

interface RecentBinItem {
  id: string;
  createdAt: string;
}

const LAST_BIN_KEY = 'webhook_last_bin';
const RECENT_BINS_KEY = 'webhook_recent_bins';
const THEME_KEY = 'webhook_theme';
const POLL_INTERVAL_MS = 2000;

function methodBadgeClass(method: string): string {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:text-emerald-300';
    case 'POST':
      return 'bg-sky-500/15 text-sky-700 border-sky-500/30 dark:text-sky-300';
    case 'PUT':
      return 'bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-300';
    case 'PATCH':
      return 'bg-violet-500/15 text-violet-700 border-violet-500/30 dark:text-violet-300';
    case 'DELETE':
      return 'bg-rose-500/15 text-rose-700 border-rose-500/30 dark:text-rose-300';
    case 'HEAD':
      return 'bg-teal-500/15 text-teal-700 border-teal-500/30 dark:text-teal-300';
    case 'OPTIONS':
      return 'bg-slate-500/15 text-slate-700 border-slate-500/30 dark:text-slate-300';
    default:
      return 'bg-slate-500/15 text-slate-700 border-slate-500/30 dark:text-slate-300';
  }
}

function formatShortTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

function formatFullDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('pt-BR');
  } catch {
    return iso;
  }
}

function loadRecentBins(): RecentBinItem[] {
  try {
    const raw = localStorage.getItem(RECENT_BINS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RecentBinItem =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.id === 'string' &&
        typeof item.createdAt === 'string'
    );
  } catch {
    return [];
  }
}

function registerRecentBin(bin: RecentBinItem): RecentBinItem[] {
  const existing = loadRecentBins().filter((item) => item.id !== bin.id);
  const updated = [bin, ...existing].slice(0, 20);
  try {
    localStorage.setItem(RECENT_BINS_KEY, JSON.stringify(updated));
    localStorage.setItem(LAST_BIN_KEY, bin.id);
  } catch {
    // ignore storage quota errors
  }
  return updated;
}

export function WebhookInspector({ binId }: { binId: string }) {
  const router = useRouter();

  const [origin, setOrigin] = useState('');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [binStatus, setBinStatus] = useState<
    'loading' | 'ready' | 'not_found' | 'error'
  >('loading');
  const [binError, setBinError] = useState<string | null>(null);
  const [recentBins, setRecentBins] = useState<RecentBinItem[]>([]);

  const [requests, setRequests] = useState<CapturedRequest[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [methodFilter, setMethodFilter] = useState<string>('ALL');
  const [headerSearch, setHeaderSearch] = useState('');

  const [isLive, setIsLive] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [creatingBin, setCreatingBin] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [copiedHeaders, setCopiedHeaders] = useState(false);

  const lastSeqRef = useRef<number>(0);
  const pollInFlightRef = useRef<boolean>(false);

  useEffect(() => {
    setOrigin(window.location.origin);
    setTheme(
      document.documentElement.classList.contains('dark') ? 'dark' : 'light'
    );
    setRecentBins(loadRecentBins());
  }, []);

  const hookUrl = origin ? `${origin}/hook/${binId}` : `/hook/${binId}`;

  const toggleTheme = () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    if (nextTheme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, nextTheme);
    } catch {
      // ignore
    }
  };

  const fetchInitial = useCallback(async () => {
    setBinStatus('loading');
    setBinError(null);
    lastSeqRef.current = 0;

    try {
      const binRes = await fetch(`/api/bins/${encodeURIComponent(binId)}`, {
        cache: 'no-store',
      });
      if (binRes.status === 404) {
        setBinStatus('not_found');
        setRecentBins(loadRecentBins());
        return;
      }
      if (!binRes.ok) {
        const errData = (await binRes.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errData.error || 'Erro ao carregar endpoint');
      }

      const binData = (await binRes.json()) as RecentBinItem;
      const updatedRecents = registerRecentBin(binData);
      setRecentBins(updatedRecents);

      const reqRes = await fetch(
        `/api/bins/${encodeURIComponent(binId)}/requests?limit=200`,
        { cache: 'no-store' }
      );
      if (!reqRes.ok) {
        throw new Error('Erro ao carregar requisições');
      }
      const reqData = (await reqRes.json()) as { requests: CapturedRequest[] };
      const loaded = reqData.requests ?? [];
      setRequests(loaded);
      lastSeqRef.current = loaded.reduce(
        (max, r) => (r.seq > max ? r.seq : max),
        0
      );
      setSelectedId((prev) => {
        if (prev && loaded.some((r) => r.id === prev)) return prev;
        return loaded[0]?.id ?? null;
      });
      setBinStatus('ready');
    } catch (err) {
      setBinError(
        err instanceof Error ? err.message : 'Erro desconhecido ao carregar'
      );
      setBinStatus('error');
    }
  }, [binId]);

  useEffect(() => {
    fetchInitial();
  }, [fetchInitial]);

  const pollNewRequests = useCallback(async () => {
    if (binStatus !== 'ready' || pollInFlightRef.current) return;
    pollInFlightRef.current = true;
    setIsRefreshing(true);

    try {
      const res = await fetch(
        `/api/bins/${encodeURIComponent(binId)}/requests?after=${lastSeqRef.current}`,
        { cache: 'no-store' }
      );
      if (!res.ok) return;
      const data = (await res.json()) as { requests: CapturedRequest[] };
      const incoming = data.requests ?? [];
      if (incoming.length > 0) {
        const newestFirst = [...incoming].reverse();
        const maxSeq = incoming.reduce(
          (max, r) => (r.seq > max ? r.seq : max),
          lastSeqRef.current
        );
        lastSeqRef.current = maxSeq;

        setRequests((prev) => {
          const existingIds = new Set(prev.map((r) => r.id));
          const uniqueIncoming = newestFirst.filter(
            (r) => !existingIds.has(r.id)
          );
          if (uniqueIncoming.length === 0) return prev;
          return [...uniqueIncoming, ...prev];
        });

        setSelectedId((prev) => prev ?? newestFirst[0]?.id ?? null);
      }
    } catch {
      // transient network failure during polling
    } finally {
      pollInFlightRef.current = false;
      setIsRefreshing(false);
    }
  }, [binId, binStatus]);

  useEffect(() => {
    if (binStatus !== 'ready' || !isLive) return;

    const startTimer = () => {
      if (document.hidden) return null;
      return window.setInterval(() => {
        if (!document.hidden) {
          void pollNewRequests();
        }
      }, POLL_INTERVAL_MS);
    };

    let timerId = startTimer();

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (timerId !== null) {
          window.clearInterval(timerId);
          timerId = null;
        }
      } else {
        void pollNewRequests();
        if (timerId === null) {
          timerId = startTimer();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (timerId !== null) {
        window.clearInterval(timerId);
      }
    };
  }, [binStatus, isLive, pollNewRequests]);

  const handleCreateNewBin = async () => {
    setCreatingBin(true);
    try {
      const res = await fetch('/api/bins', {
        method: 'POST',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const bin = (await res.json()) as RecentBinItem;
      registerRecentBin(bin);
      router.push(`/view/${bin.id}`);
    } finally {
      setCreatingBin(false);
    }
  };

  const handleSendTest = async () => {
    setSendingTest(true);
    try {
      await fetch(
        `/hook/${encodeURIComponent(binId)}/webhook-test?source=ui&tag=demo`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Webhook-Test': 'true',
          },
          body: JSON.stringify({
            event: 'webhook.test',
            message: 'Requisição de teste enviada pela interface web',
            timestamp: new Date().toISOString(),
            metadata: {
              environment: 'inspector-ui',
              ok: true,
            },
          }),
        }
      );
      await pollNewRequests();
    } finally {
      setSendingTest(false);
    }
  };

  const handleDeleteSingle = async (requestId: string) => {
    setDeletingId(requestId);
    try {
      const res = await fetch(
        `/api/bins/${encodeURIComponent(binId)}/requests/${encodeURIComponent(requestId)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) return;
      setRequests((prev) => {
        const next = prev.filter((r) => r.id !== requestId);
        if (selectedId === requestId) {
          setSelectedId(next[0]?.id ?? null);
        }
        return next;
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleClearAll = async () => {
    setClearingAll(true);
    try {
      const res = await fetch(
        `/api/bins/${encodeURIComponent(binId)}/requests`,
        { method: 'DELETE' }
      );
      if (!res.ok) return;
      setRequests([]);
      setSelectedId(null);
      setConfirmClear(false);
    } finally {
      setClearingAll(false);
    }
  };

  const filteredRequests = useMemo(() => {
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
  }, [requests, searchQuery, methodFilter]);

  const selectedRequest = useMemo(() => {
    if (!selectedId) return filteredRequests[0] ?? null;
    return (
      requests.find((r) => r.id === selectedId) ?? filteredRequests[0] ?? null
    );
  }, [requests, filteredRequests, selectedId]);

  const filteredHeaders = useMemo(() => {
    if (!selectedRequest) return [];
    const q = headerSearch.trim().toLowerCase();
    if (!q) return selectedRequest.headers;
    return selectedRequest.headers.filter(
      ([k, v]) => k.toLowerCase().includes(q) || v.toLowerCase().includes(q)
    );
  }, [selectedRequest, headerSearch]);

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(hookUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleCopyCurl = async () => {
    if (!selectedRequest) return;
    try {
      const cmd = buildCurlCommand(selectedRequest);
      await navigator.clipboard.writeText(cmd);
      setCopiedCurl(true);
      setTimeout(() => setCopiedCurl(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleCopyHeaders = async () => {
    if (!selectedRequest) return;
    try {
      const text = selectedRequest.headers
        .map(([k, v]) => `${k}: ${v}`)
        .join('\n');
      await navigator.clipboard.writeText(text);
      setCopiedHeaders(true);
      setTimeout(() => setCopiedHeaders(false), 1800);
    } catch {
      // ignore
    }
  };

  if (binStatus === 'not_found') {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/10 text-amber-500">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-semibold">Endpoint não encontrado</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            O UUID <code className="font-mono text-xs">{binId}</code> é inválido
            ou ainda não foi criado neste banco.
          </p>
          <div className="mt-6 flex flex-col gap-3">
            <button
              type="button"
              onClick={handleCreateNewBin}
              disabled={creatingBin}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              {creatingBin ? 'Criando...' : 'Criar novo UUID'}
            </button>

            {recentBins.length > 0 && (
              <div className="pt-2 text-left">
                <label className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
                  Ou abrir endpoint recente:
                </label>
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) {
                      router.push(`/view/${e.target.value}`);
                    }
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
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

  if (binStatus === 'error') {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h1 className="text-lg font-semibold text-rose-500">
            Erro ao carregar endpoint
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            {binError}
          </p>
          <button
            type="button"
            onClick={fetchInitial}
            className="mt-5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
          >
            Tentar novamente
          </button>
        </div>
      </main>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          {/* Left: Brand + Endpoint Selector + New UUID */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 pr-1">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
                <Webhook className="h-4 w-4" />
              </div>
              <span className="text-sm font-bold tracking-tight">
                Webhook Inspector
              </span>
            </div>

            <select
              aria-label="Endpoints recentes"
              value={binId}
              onChange={(e) => {
                if (e.target.value && e.target.value !== binId) {
                  router.push(`/view/${e.target.value}`);
                }
              }}
              className="max-w-[230px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              {recentBins.some((b) => b.id === binId) ? null : (
                <option value={binId}>{binId}</option>
              )}
              {recentBins.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.id}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleCreateNewBin}
              disabled={creatingBin}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Novo UUID
            </button>
          </div>

          {/* Center: Highlighted Hook URL */}
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/5 px-3 py-1.5 lg:max-w-xl">
            <span className="truncate font-mono text-xs text-indigo-700 dark:text-indigo-300">
              {hookUrl}
            </span>
            <button
              type="button"
              onClick={handleCopyUrl}
              className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-indigo-500"
            >
              {copiedUrl ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Copiada
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copiar URL
                </>
              )}
            </button>
          </div>

          {/* Right: Actions + Live Toggle + Theme */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSendTest}
              disabled={sendingTest || binStatus !== 'ready'}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-500 disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              {sendingTest ? 'Enviando...' : 'Enviar teste'}
            </button>

            <button
              type="button"
              onClick={() => setIsLive((prev) => !prev)}
              aria-pressed={isLive}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                isLive
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
              }`}
            >
              {isLive ? (
                <>
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                  </span>
                  <Pause className="h-3 w-3" />
                  Ao vivo
                </>
              ) : (
                <>
                  <Play className="h-3 w-3" />
                  Pausado
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void pollNewRequests()}
              disabled={isRefreshing || binStatus !== 'ready'}
              title="Atualizar agora"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              />
              <span className="hidden sm:inline">Atualizar agora</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'
              }
              title={
                theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'
              }
              className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-indigo-600" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex flex-1 flex-col lg:flex-row">
        {/* Left Sidebar */}
        <aside className="flex w-full shrink-0 flex-col border-b border-slate-200 bg-white lg:h-[calc(100vh-57px)] lg:w-80 lg:border-r lg:border-b-0 xl:w-96 dark:border-slate-800 dark:bg-slate-900">
          <div className="space-y-2.5 border-b border-slate-200 p-3 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {filteredRequests.length === requests.length
                  ? `${requests.length} ${
                      requests.length === 1 ? 'requisição' : 'requisições'
                    }`
                  : `${filteredRequests.length} de ${requests.length} requisições`}
              </span>

              {requests.length > 0 &&
                (confirmClear ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleClearAll}
                      disabled={clearingAll}
                      className="rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-500 disabled:opacity-60"
                    >
                      {clearingAll ? 'Limpando...' : 'Confirmar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Limpar histórico
                  </button>
                ))}
            </div>

            {/* Search */}
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por path, body, header, query..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              />
            </div>

            {/* Method Filter */}
            <div className="flex flex-wrap gap-1">
              {(['ALL', ...HTTP_METHODS] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMethodFilter(m)}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                    methodFilter === m
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700'
                  }`}
                >
                  {m === 'ALL' ? 'Todos' : m}
                </button>
              ))}
            </div>
          </div>

          {/* Request List */}
          <div className="max-h-72 flex-1 divide-y divide-slate-200 overflow-y-auto lg:max-h-none dark:divide-slate-800">
            {binStatus === 'loading' ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Carregando requisições...
              </div>
            ) : filteredRequests.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                {requests.length === 0
                  ? 'Nenhuma requisição capturada ainda.'
                  : 'Nenhuma requisição corresponde aos filtros.'}
              </div>
            ) : (
              filteredRequests.map((req) => {
                const isSelected = selectedRequest?.id === req.id;
                return (
                  <button
                    key={req.id}
                    type="button"
                    onClick={() => setSelectedId(req.id)}
                    className={`flex w-full flex-col gap-1.5 px-3.5 py-3 text-left transition-colors ${
                      isSelected
                        ? 'border-l-2 border-l-indigo-500 bg-indigo-500/10'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${methodBadgeClass(
                          req.method
                        )}`}
                      >
                        {req.method}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {formatShortTime(req.receivedAt)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-xs text-slate-800 dark:text-slate-200">
                        {req.subpath}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {formatBytes(req.sizeBytes)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Details Panel */}
        <main className="flex-1 overflow-y-auto p-4 lg:h-[calc(100vh-57px)] lg:p-6">
          {!selectedRequest ? (
            <EmptyState
              hookUrl={hookUrl}
              onSendTest={handleSendTest}
              sendingTest={sendingTest}
            />
          ) : (
            <div className="mx-auto flex max-w-5xl flex-col gap-5">
              {/* Request Summary & Actions */}
              <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-xs font-bold ${methodBadgeClass(
                          selectedRequest.method
                        )}`}
                      >
                        {selectedRequest.method}
                      </span>
                      <span className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
                        {selectedRequest.subpath}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        #{selectedRequest.seq}
                      </span>
                    </div>
                    <div className="break-all font-mono text-xs text-slate-500 dark:text-slate-400">
                      {selectedRequest.url}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyCurl}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      {copiedCurl ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                          cURL copiado
                        </>
                      ) : (
                        <>
                          <Terminal className="h-3.5 w-3.5" />
                          Copiar como cURL
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteSingle(selectedRequest.id)}
                      disabled={deletingId === selectedRequest.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-500/20 disabled:opacity-60 dark:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {deletingId === selectedRequest.id
                        ? 'Excluindo...'
                        : 'Excluir'}
                    </button>
                  </div>
                </div>

                {/* Metadata grid */}
                <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-200 pt-4 text-xs sm:grid-cols-4 dark:border-slate-800">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Data / Hora
                    </div>
                    <div className="mt-0.5 font-mono text-slate-800 dark:text-slate-200">
                      {formatFullDateTime(selectedRequest.receivedAt)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      IP de origem
                    </div>
                    <div className="mt-0.5 font-mono text-slate-800 dark:text-slate-200">
                      {selectedRequest.ip ?? 'local / desconhecido'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Tamanho
                    </div>
                    <div className="mt-0.5 font-mono text-slate-800 dark:text-slate-200">
                      {formatBytes(selectedRequest.sizeBytes)} (
                      {selectedRequest.sizeBytes} B)
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Content-Type
                    </div>
                    <div className="mt-0.5 truncate font-mono text-slate-800 dark:text-slate-200">
                      {selectedRequest.contentType ?? '—'}
                    </div>
                  </div>
                </div>
              </section>

              {/* Query Params */}
              <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Query Params ({selectedRequest.queryParams.length})
                  </h3>
                </div>
                <div className="p-4">
                  {selectedRequest.queryParams.length === 0 ? (
                    <p className="text-xs italic text-slate-500 dark:text-slate-400">
                      Nenhum parâmetro de query enviado.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="bg-slate-50 text-slate-500 dark:bg-slate-950 dark:text-slate-400">
                          <tr>
                            <th className="w-1/3 border-b border-slate-200 px-3 py-2 font-semibold dark:border-slate-800">
                              Chave
                            </th>
                            <th className="border-b border-slate-200 px-3 py-2 font-semibold dark:border-slate-800">
                              Valor
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {selectedRequest.queryParams.map(([k, v], idx) => (
                            <tr key={`${k}-${idx}`}>
                              <td className="px-3 py-2 font-mono font-medium text-indigo-600 dark:text-indigo-300">
                                {k}
                              </td>
                              <td className="break-all px-3 py-2 font-mono text-slate-800 dark:text-slate-200">
                                {v}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </section>

              {/* Headers */}
              <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Headers ({selectedRequest.headers.length})
                  </h3>

                  <div className="flex items-center gap-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={headerSearch}
                        onChange={(e) => setHeaderSearch(e.target.value)}
                        placeholder="Filtrar headers..."
                        className="w-44 rounded-lg border border-slate-200 bg-slate-50 py-1 pr-2.5 pl-7 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={handleCopyHeaders}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      {copiedHeaders ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                          Copiados
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copiar headers
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="p-4">
                  {filteredHeaders.length === 0 ? (
                    <p className="text-xs italic text-slate-500 dark:text-slate-400">
                      Nenhum header encontrado.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="bg-slate-50 text-slate-500 dark:bg-slate-950 dark:text-slate-400">
                          <tr>
                            <th className="w-1/3 border-b border-slate-200 px-3 py-2 font-semibold dark:border-slate-800">
                              Header
                            </th>
                            <th className="border-b border-slate-200 px-3 py-2 font-semibold dark:border-slate-800">
                              Valor
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {filteredHeaders.map(([k, v], idx) => (
                            <tr key={`${k}-${idx}`}>
                              <td className="px-3 py-2 font-mono font-medium text-indigo-600 dark:text-indigo-300">
                                {k}
                              </td>
                              <td className="break-all px-3 py-2 font-mono text-slate-800 dark:text-slate-200">
                                {v}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </section>

              {/* BodyViewer */}
              <BodyViewer
                bodyType={selectedRequest.bodyType}
                body={selectedRequest.body}
                sizeBytes={selectedRequest.sizeBytes}
                contentType={selectedRequest.contentType}
              />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
