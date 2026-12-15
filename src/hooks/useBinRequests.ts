'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PollOutcome } from '@/lib/polling';
import type { CapturedRequest } from '@/lib/types';
import type { RecentBinItem } from './useRecentBins';

export type BinStatus = 'loading' | 'ready' | 'not_found' | 'error';

interface UseBinRequestsOptions {
  binId: string;
  onBinLoaded: (bin: RecentBinItem) => void;
  onBinNotFound: () => void;
  onInitialSync?: () => void;
  onRequestsAdded?: (requests: CapturedRequest[], maxSeq: number) => void;
  onRequestDeleted?: (requestId: string) => void;
  onRequestsCleared?: () => void;
}

export function useBinRequests({
  binId,
  onBinLoaded,
  onBinNotFound,
  onInitialSync,
  onRequestsAdded,
  onRequestDeleted,
  onRequestsCleared,
}: UseBinRequestsOptions) {
  const [binStatus, setBinStatus] = useState<BinStatus>('loading');
  const [binError, setBinError] = useState<string | null>(null);
  const [pollDegraded, setPollDegraded] = useState(false);

  const [requests, setRequests] = useState<CapturedRequest[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const lastSeqRef = useRef<number>(0);
  const pollInFlightRef = useRef<boolean>(false);
  const consecutivePollErrorsRef = useRef<number>(0);
  const initialAbortRef = useRef<AbortController | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);
  const requestsRef = useRef<CapturedRequest[]>([]);

  const callbacksRef = useRef({
    onInitialSync,
    onRequestsAdded,
    onRequestDeleted,
    onRequestsCleared,
  });

  useEffect(() => {
    callbacksRef.current = {
      onInitialSync,
      onRequestsAdded,
      onRequestDeleted,
      onRequestsCleared,
    };
  }, [onInitialSync, onRequestsAdded, onRequestDeleted, onRequestsCleared]);

  useEffect(() => {
    requestsRef.current = requests;
  }, [requests]);

  const mergeIncomingRequests = useCallback(
    (incoming: CapturedRequest[], maxSeq: number) => {
      if (incoming.length === 0) return;
      const newestFirst = [...incoming].reverse();
      if (maxSeq > lastSeqRef.current) {
        lastSeqRef.current = maxSeq;
      }

      setRequests((prev) => {
        const existingIds = new Set(prev.map((r) => r.id));
        const uniqueIncoming = newestFirst.filter(
          (r) => !existingIds.has(r.id)
        );
        if (uniqueIncoming.length === 0) return prev;
        return [...uniqueIncoming, ...prev];
      });

      setSelectedId((prev) => prev ?? newestFirst[0]?.id ?? null);
    },
    []
  );

  const clearPollDegraded = useCallback(() => {
    consecutivePollErrorsRef.current = 0;
    setPollDegraded(false);
  }, []);

  const applyRemoteAdded = useCallback(
    (incoming: CapturedRequest[], maxSeq: number) => {
      consecutivePollErrorsRef.current = 0;
      setPollDegraded(false);
      mergeIncomingRequests(incoming, maxSeq);
    },
    [mergeIncomingRequests]
  );

  const applyRemoteDeleted = useCallback((requestId: string) => {
    const fallbackNextId =
      requestsRef.current.find((r) => r.id !== requestId)?.id ?? null;
    setRequests((prev) => prev.filter((r) => r.id !== requestId));
    setSelectedId((current) =>
      current === requestId ? fallbackNextId : current
    );
  }, []);

  const applyRemoteCleared = useCallback(() => {
    setRequests([]);
    setSelectedId(null);
  }, []);

  const fetchInitial = useCallback(async () => {
    initialAbortRef.current?.abort();
    pollAbortRef.current?.abort();
    pollAbortRef.current = null;
    pollInFlightRef.current = false;
    setIsRefreshing(false);

    const controller = new AbortController();
    initialAbortRef.current = controller;

    setBinStatus('loading');
    setBinError(null);
    setPollDegraded(false);
    setRequests([]);
    setSelectedId(null);
    consecutivePollErrorsRef.current = 0;
    lastSeqRef.current = 0;

    try {
      const res = await fetch(
        `/api/bins/${encodeURIComponent(binId)}/requests?limit=200`,
        {
          cache: 'no-store',
          signal: controller.signal,
        }
      );
      if (res.status === 404) {
        if (controller.signal.aborted) return;
        setBinStatus('not_found');
        onBinNotFound();
        return;
      }
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errData.error || 'Erro ao carregar endpoint');
      }

      const data = (await res.json()) as {
        bin?: RecentBinItem;
        requests?: CapturedRequest[];
      };
      if (controller.signal.aborted) return;

      onBinLoaded(
        data.bin ?? { id: binId, createdAt: new Date().toISOString() }
      );

      const loaded = data.requests ?? [];
      setRequests(loaded);
      lastSeqRef.current = loaded.reduce(
        (max, r) => (r.seq > max ? r.seq : max),
        0
      );
      setSelectedId((prev) => {
        if (prev && loaded.some((r) => r.id === prev)) return prev;
        return loaded[0]?.id ?? null;
      });
      callbacksRef.current.onInitialSync?.();
      setBinStatus('ready');
    } catch (err) {
      if (controller.signal.aborted) return;
      setBinError(
        err instanceof Error ? err.message : 'Erro desconhecido ao carregar'
      );
      setBinStatus('error');
    }
  }, [binId, onBinLoaded, onBinNotFound]);

  useEffect(() => {
    void fetchInitial();
    return () => {
      initialAbortRef.current?.abort();
      pollAbortRef.current?.abort();
      pollAbortRef.current = null;
      pollInFlightRef.current = false;
    };
  }, [fetchInitial]);

  const pollNewRequests = useCallback(async (): Promise<PollOutcome> => {
    if (binStatus !== 'ready' || pollInFlightRef.current) {
      return { ok: true, newCount: 0, skipped: true };
    }
    pollInFlightRef.current = true;
    setIsRefreshing(true);

    const controller = new AbortController();
    pollAbortRef.current = controller;

    try {
      const res = await fetch(
        `/api/bins/${encodeURIComponent(binId)}/requests?after=${lastSeqRef.current}`,
        {
          cache: 'no-store',
          signal: controller.signal,
        }
      );
      if (controller.signal.aborted) {
        return { ok: true, newCount: 0, skipped: true };
      }

      if (!res.ok) {
        consecutivePollErrorsRef.current += 1;
        if (consecutivePollErrorsRef.current >= 2) {
          setPollDegraded(true);
        }
        return { ok: false, newCount: 0 };
      }

      consecutivePollErrorsRef.current = 0;
      setPollDegraded(false);

      const data = (await res.json()) as { requests: CapturedRequest[] };
      if (controller.signal.aborted) {
        return { ok: true, newCount: 0, skipped: true };
      }

      const incoming = data.requests ?? [];
      if (incoming.length > 0) {
        const maxSeq = incoming.reduce(
          (max, r) => (r.seq > max ? r.seq : max),
          lastSeqRef.current
        );
        mergeIncomingRequests(incoming, maxSeq);
        callbacksRef.current.onRequestsAdded?.(incoming, maxSeq);
      }

      return { ok: true, newCount: incoming.length };
    } catch {
      if (controller.signal.aborted) {
        return { ok: true, newCount: 0, skipped: true };
      }
      consecutivePollErrorsRef.current += 1;
      if (consecutivePollErrorsRef.current >= 2) {
        setPollDegraded(true);
      }
      return { ok: false, newCount: 0 };
    } finally {
      if (pollAbortRef.current === controller) {
        pollAbortRef.current = null;
        pollInFlightRef.current = false;
        setIsRefreshing(false);
      }
    }
  }, [binId, binStatus, mergeIncomingRequests]);

  const sendTestRequest = useCallback(async (): Promise<boolean> => {
    setSendingTest(true);
    try {
      const res = await fetch(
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
      if (!res.ok) return false;
      await pollNewRequests();
      return true;
    } catch {
      return false;
    } finally {
      setSendingTest(false);
    }
  }, [binId, pollNewRequests]);

  const deleteSingleRequest = useCallback(
    async (requestId: string): Promise<boolean> => {
      setDeletingId(requestId);
      try {
        const res = await fetch(
          `/api/bins/${encodeURIComponent(binId)}/requests/${encodeURIComponent(requestId)}`,
          { method: 'DELETE' }
        );
        if (!res.ok) return false;
        applyRemoteDeleted(requestId);
        callbacksRef.current.onRequestDeleted?.(requestId);
        return true;
      } catch {
        return false;
      } finally {
        setDeletingId(null);
      }
    },
    [binId, applyRemoteDeleted]
  );

  const clearAllRequests = useCallback(async (): Promise<boolean> => {
    setClearingAll(true);
    try {
      const res = await fetch(
        `/api/bins/${encodeURIComponent(binId)}/requests`,
        { method: 'DELETE' }
      );
      if (!res.ok) return false;
      applyRemoteCleared();
      callbacksRef.current.onRequestsCleared?.();
      return true;
    } catch {
      return false;
    } finally {
      setClearingAll(false);
    }
  }, [binId, applyRemoteCleared]);

  return {
    binStatus,
    binError,
    pollDegraded,
    requests,
    selectedId,
    setSelectedId,
    isRefreshing,
    sendingTest,
    clearingAll,
    deletingId,
    fetchInitial,
    pollNewRequests,
    sendTestRequest,
    deleteSingleRequest,
    clearAllRequests,
    applyRemoteAdded,
    applyRemoteDeleted,
    applyRemoteCleared,
    clearPollDegraded,
  };
}
