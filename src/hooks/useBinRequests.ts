'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CapturedRequest } from '@/lib/types';
import type { RecentBinItem } from './useRecentBins';

export type BinStatus = 'loading' | 'ready' | 'not_found' | 'error';

interface UseBinRequestsOptions {
  binId: string;
  onBinLoaded: (bin: RecentBinItem) => void;
  onBinNotFound: () => void;
}

export function useBinRequests({
  binId,
  onBinLoaded,
  onBinNotFound,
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

  useEffect(() => {
    requestsRef.current = requests;
  }, [requests]);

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
      const binRes = await fetch(`/api/bins/${encodeURIComponent(binId)}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (binRes.status === 404) {
        if (controller.signal.aborted) return;
        setBinStatus('not_found');
        onBinNotFound();
        return;
      }
      if (!binRes.ok) {
        const errData = (await binRes.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errData.error || 'Erro ao carregar endpoint');
      }

      const binData = (await binRes.json()) as RecentBinItem;
      if (controller.signal.aborted) return;
      onBinLoaded(binData);

      const reqRes = await fetch(
        `/api/bins/${encodeURIComponent(binId)}/requests?limit=200`,
        {
          cache: 'no-store',
          signal: controller.signal,
        }
      );
      if (!reqRes.ok) {
        throw new Error('Erro ao carregar requisições');
      }
      const reqData = (await reqRes.json()) as { requests: CapturedRequest[] };
      if (controller.signal.aborted) return;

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

  const pollNewRequests = useCallback(async () => {
    if (binStatus !== 'ready' || pollInFlightRef.current) return;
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
      if (controller.signal.aborted) return;

      if (!res.ok) {
        consecutivePollErrorsRef.current += 1;
        if (consecutivePollErrorsRef.current >= 2) {
          setPollDegraded(true);
        }
        return;
      }

      consecutivePollErrorsRef.current = 0;
      setPollDegraded(false);

      const data = (await res.json()) as { requests: CapturedRequest[] };
      if (controller.signal.aborted) return;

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
      if (controller.signal.aborted) return;
      consecutivePollErrorsRef.current += 1;
      if (consecutivePollErrorsRef.current >= 2) {
        setPollDegraded(true);
      }
    } finally {
      if (pollAbortRef.current === controller) {
        pollAbortRef.current = null;
        pollInFlightRef.current = false;
        setIsRefreshing(false);
      }
    }
  }, [binId, binStatus]);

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
        const fallbackNextId =
          requestsRef.current.find((r) => r.id !== requestId)?.id ?? null;
        setRequests((prev) => prev.filter((r) => r.id !== requestId));
        setSelectedId((current) =>
          current === requestId ? fallbackNextId : current
        );
        return true;
      } catch {
        return false;
      } finally {
        setDeletingId(null);
      }
    },
    [binId]
  );

  const clearAllRequests = useCallback(async (): Promise<boolean> => {
    setClearingAll(true);
    try {
      const res = await fetch(
        `/api/bins/${encodeURIComponent(binId)}/requests`,
        { method: 'DELETE' }
      );
      if (!res.ok) return false;
      setRequests([]);
      setSelectedId(null);
      return true;
    } catch {
      return false;
    } finally {
      setClearingAll(false);
    }
  }, [binId]);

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
  };
}
