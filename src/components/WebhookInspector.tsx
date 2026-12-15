'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAdaptivePolling } from '@/hooks/useAdaptivePolling';
import { useBinBroadcastSync } from '@/hooks/useBinBroadcastSync';
import { useBinRequests } from '@/hooks/useBinRequests';
import { useClipboardFeedback } from '@/hooks/useClipboardFeedback';
import { useInspectorShortcuts } from '@/hooks/useInspectorShortcuts';
import { useRecentBins, type RecentBinItem } from '@/hooks/useRecentBins';
import { useTheme } from '@/hooks/useTheme';
import { cn } from '@/lib/cn';
import { buildCurlCommand } from '@/lib/curl';
import { filterCapturedRequests } from '@/lib/format';
import { shouldResetBackoffAfterManualPoll } from '@/lib/polling';
import type { CapturedRequest } from '@/lib/types';
import { EmptyState } from './EmptyState';
import { BinStatusState } from './inspector/BinStatusState';
import { InspectorHeader } from './inspector/InspectorHeader';
import { RequestDetailPanel } from './inspector/RequestDetailPanel';
import { RequestSidebar } from './inspector/RequestSidebar';
import { SegmentedControl } from './ui/SegmentedControl';

export function WebhookInspector({ binId }: { binId: string }) {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const { recentBins, recordBin, refreshRecentBins } = useRecentBins();

  const [origin, setOrigin] = useState('');
  const [isLive, setIsLive] = useState(true);
  const [creatingBin, setCreatingBin] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [methodFilter, setMethodFilter] = useState<string>('ALL');
  const [mobilePane, setMobilePane] = useState<'list' | 'detail'>('list');

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const { copied: curlCopied, copy: copyCurlText } = useClipboardFeedback();

  const broadcastActionsRef = useRef<{
    added: (requests: CapturedRequest[], maxSeq: number) => void;
    deleted: (requestId: string) => void;
    cleared: () => void;
    wake: () => void;
  } | null>(null);

  const pollingActionsRef = useRef<{
    recordExternalSync: (options?: { resetBackoff?: boolean }) => void;
    handleRemoteWake: () => void;
  } | null>(null);

  const isLiveRef = useRef(isLive);

  useEffect(() => {
    isLiveRef.current = isLive;
  }, [isLive]);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const {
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
  } = useBinRequests({
    binId,
    onBinLoaded: recordBin,
    onBinNotFound: refreshRecentBins,
    onInitialSync: () => pollingActionsRef.current?.recordExternalSync(),
    onRequestsAdded: (incoming, maxSeq) =>
      broadcastActionsRef.current?.added(incoming, maxSeq),
    onRequestDeleted: (requestId) =>
      broadcastActionsRef.current?.deleted(requestId),
    onRequestsCleared: () => broadcastActionsRef.current?.cleared(),
  });

  const handleRefreshNow = useCallback(async () => {
    const outcome = await pollNewRequests();
    if (shouldResetBackoffAfterManualPoll(outcome)) {
      pollingActionsRef.current?.recordExternalSync({ resetBackoff: true });
    }
  }, [pollNewRequests]);

  const handleNetworkOnline = useCallback(() => {
    clearPollDegraded();
    if (isLiveRef.current) {
      void handleRefreshNow();
    }
  }, [clearPollDegraded, handleRefreshNow]);

  const {
    pollingStatus,
    currentDelayMs,
    isLeader,
    isIdle,
    wakeAndPoll,
    handleRemoteWake,
    recordExternalSync,
  } = useAdaptivePolling({
    binId,
    enabled: binStatus === 'ready' && isLive,
    isLive,
    pollDegraded,
    onPoll: pollNewRequests,
    onRequestRemoteWake: () => broadcastActionsRef.current?.wake(),
    onNetworkOnline: handleNetworkOnline,
  });

  useEffect(() => {
    pollingActionsRef.current = { recordExternalSync, handleRemoteWake };
  }, [recordExternalSync, handleRemoteWake]);

  const handleRemoteAdded = useCallback(
    (incoming: CapturedRequest[], maxSeq: number) => {
      if (!isLiveRef.current) return;
      applyRemoteAdded(incoming, maxSeq);
      pollingActionsRef.current?.recordExternalSync({ resetBackoff: true });
    },
    [applyRemoteAdded]
  );

  const handleRemotePollWake = useCallback(() => {
    pollingActionsRef.current?.handleRemoteWake();
  }, []);

  const {
    broadcastRequestsAdded,
    broadcastRequestDeleted,
    broadcastRequestsCleared,
    broadcastPollWake,
  } = useBinBroadcastSync({
    binId,
    onRequestsAdded: handleRemoteAdded,
    onRequestDeleted: applyRemoteDeleted,
    onRequestsCleared: applyRemoteCleared,
    onPollWake: handleRemotePollWake,
  });

  useEffect(() => {
    broadcastActionsRef.current = {
      added: broadcastRequestsAdded,
      deleted: broadcastRequestDeleted,
      cleared: broadcastRequestsCleared,
      wake: broadcastPollWake,
    };
  }, [
    broadcastRequestsAdded,
    broadcastRequestDeleted,
    broadcastRequestsCleared,
    broadcastPollWake,
  ]);

  const hookUrl = origin ? `${origin}/hook/${binId}` : `/hook/${binId}`;

  const filteredRequests = useMemo(
    () => filterCapturedRequests(requests, searchQuery, methodFilter),
    [requests, searchQuery, methodFilter]
  );

  const selectedRequest = useMemo(() => {
    if (!selectedId) return filteredRequests[0] ?? null;
    return (
      requests.find((r) => r.id === selectedId) ?? filteredRequests[0] ?? null
    );
  }, [requests, filteredRequests, selectedId]);

  const handleCopyCurl = useCallback(() => {
    if (!selectedRequest) return;
    void copyCurlText(buildCurlCommand(selectedRequest));
  }, [selectedRequest, copyCurlText]);

  const handleToggleLive = useCallback(() => {
    if (isLive && isIdle) {
      wakeAndPoll({ forcePoll: true });
      return;
    }
    if (!isLive) {
      setIsLive(true);
      void handleRefreshNow();
      return;
    }
    setIsLive(false);
  }, [isLive, isIdle, wakeAndPoll, handleRefreshNow]);

  const handleSendTest = useCallback(async () => {
    const ok = await sendTestRequest();
    if (ok) {
      recordExternalSync({ resetBackoff: true });
    }
  }, [sendTestRequest, recordExternalSync]);

  const handleSelectStep = useCallback(
    (delta: 1 | -1) => {
      if (filteredRequests.length === 0) return;
      const currentIdx = selectedRequest
        ? filteredRequests.findIndex((r) => r.id === selectedRequest.id)
        : -1;
      const nextIdx =
        currentIdx === -1
          ? 0
          : Math.min(
              filteredRequests.length - 1,
              Math.max(0, currentIdx + delta)
            );
      const target = filteredRequests[nextIdx];
      if (target) {
        setSelectedId(target.id);
      }
    },
    [filteredRequests, selectedRequest, setSelectedId]
  );

  useInspectorShortcuts({
    enabled: binStatus === 'ready',
    onSelectNext: () => handleSelectStep(1),
    onSelectPrev: () => handleSelectStep(-1),
    onFocusSearch: () => {
      setMobilePane('list');
      searchInputRef.current?.focus();
    },
    onCopyCurl: handleCopyCurl,
    onToggleLive: handleToggleLive,
    onRefreshNow: () => void handleRefreshNow(),
    onEscape: () => {
      if (confirmClear) {
        setConfirmClear(false);
      } else if (searchQuery) {
        setSearchQuery('');
      }
    },
  });

  const handleCreateNewBin = useCallback(async () => {
    setCreatingBin(true);
    try {
      const res = await fetch('/api/bins', {
        method: 'POST',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const bin = (await res.json()) as RecentBinItem;
      recordBin(bin);
      router.push(`/view/${bin.id}`);
    } catch {
      // ignore transient network failure
    } finally {
      setCreatingBin(false);
    }
  }, [recordBin, router]);

  const handleClearAll = useCallback(async () => {
    const ok = await clearAllRequests();
    if (ok) {
      setConfirmClear(false);
      setMobilePane('list');
    }
  }, [clearAllRequests]);

  const handleSelectRequest = useCallback(
    (id: string) => {
      setSelectedId(id);
      setMobilePane('detail');
    },
    [setSelectedId]
  );

  if (binStatus === 'not_found' || binStatus === 'error') {
    return (
      <BinStatusState
        status={binStatus}
        binId={binId}
        binError={binError}
        recentBins={recentBins}
        creatingBin={creatingBin}
        onCreateNewBin={() => void handleCreateNewBin()}
        onSelectBin={(id) => router.push(`/view/${id}`)}
        onRetry={() => void fetchInitial()}
      />
    );
  }

  const mobilePaneOptions = [
    { value: 'list' as const, label: 'Requisições', count: requests.length },
    { value: 'detail' as const, label: 'Detalhes' },
  ];

  const showMobileDetail = mobilePane === 'detail' || requests.length === 0;

  return (
    <div className="flex min-h-screen flex-col bg-[var(--surface-canvas)] text-[var(--text-primary)] lg:h-screen lg:overflow-hidden">
      <InspectorHeader
        binId={binId}
        binStatus={binStatus}
        recentBins={recentBins}
        theme={theme}
        isLive={isLive}
        pollingStatus={pollingStatus}
        currentDelayMs={currentDelayMs}
        isLeader={isLeader}
        isRefreshing={isRefreshing}
        creatingBin={creatingBin}
        onSelectBin={(id) => router.push(`/view/${id}`)}
        onCreateNewBin={() => void handleCreateNewBin()}
        onToggleLive={handleToggleLive}
        onRefreshNow={() => void handleRefreshNow()}
        onToggleTheme={toggleTheme}
      />

      {/* Mobile Pane Switcher (visible when requests exist) */}
      {requests.length > 0 && (
        <div className="flex items-center justify-center border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-3 py-2 lg:hidden">
          <SegmentedControl
            options={mobilePaneOptions}
            value={mobilePane}
            onChange={setMobilePane}
            ariaLabel="Alternar entre lista e detalhes"
          />
        </div>
      )}

      {/* Split Workbench */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row lg:overflow-hidden">
        <RequestSidebar
          binStatus={binStatus}
          requests={requests}
          filteredRequests={filteredRequests}
          selectedRequestId={selectedRequest?.id ?? null}
          searchQuery={searchQuery}
          methodFilter={methodFilter}
          confirmClear={confirmClear}
          clearingAll={clearingAll}
          searchInputRef={searchInputRef}
          onSearchChange={setSearchQuery}
          onMethodFilterChange={setMethodFilter}
          onSelectRequest={handleSelectRequest}
          onConfirmClearChange={setConfirmClear}
          onClearAll={() => void handleClearAll()}
          className={cn(showMobileDetail && 'hidden lg:flex')}
        />

        <main
          className={cn(
            'min-w-0 flex-1 overflow-y-auto lg:h-full lg:overflow-hidden',
            !showMobileDetail && 'hidden lg:block'
          )}
        >
          {binStatus === 'loading' ? (
            <div
              className="mx-auto max-w-5xl space-y-5 px-4 py-6 lg:px-6"
              aria-busy="true"
              aria-label="Carregando detalhes do endpoint"
            >
              <div className="space-y-2.5 border-b border-[var(--border-hairline)] pb-5">
                <div className="flex items-center gap-2">
                  <div className="h-5 w-14 rounded-[5px] bg-[var(--surface-elevated)]" />
                  <div className="h-5 w-64 max-w-full rounded-[5px] bg-[var(--surface-elevated)]" />
                </div>
                <div className="h-3.5 w-96 max-w-full rounded-[4px] bg-[var(--surface-elevated)]" />
              </div>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {[0, 1, 2, 3].map((idx) => (
                  <div key={idx} className="space-y-1.5">
                    <div className="h-3 w-16 rounded-[4px] bg-[var(--surface-elevated)]" />
                    <div className="h-4 w-28 rounded-[4px] bg-[var(--surface-elevated)]" />
                  </div>
                ))}
              </div>
              <div className="h-48 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </div>
          ) : !selectedRequest ? (
            <EmptyState
              hookUrl={hookUrl}
              onSendTest={handleSendTest}
              sendingTest={sendingTest}
            />
          ) : (
            <RequestDetailPanel
              request={selectedRequest}
              curlCopied={curlCopied}
              deletingId={deletingId}
              onCopyCurl={handleCopyCurl}
              onDeleteSingle={(id) => void deleteSingleRequest(id)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
