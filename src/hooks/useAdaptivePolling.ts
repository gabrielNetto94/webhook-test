'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  computeAdaptiveDelayMs,
  computeErrorBackoffMs,
  derivePollingStatus,
  FOCUS_WAKE_COOLDOWN_MS,
  INITIAL_POLL_DELAY_MS,
  POLL_IDLE_TIMEOUT_MS,
  shouldEnterIdleSleep,
  type PollingStatus,
  type PollOutcome,
} from '@/lib/polling';

const ACTIVITY_THROTTLE_MS = 5_000;
const IDLE_CHECK_INTERVAL_MS = 30_000;

interface UseAdaptivePollingOptions {
  binId: string;
  enabled: boolean;
  isLive: boolean;
  pollDegraded: boolean;
  onPoll: () => Promise<PollOutcome>;
  onRequestRemoteWake?: () => void;
  onNetworkOnline?: () => void;
  idleTimeoutMs?: number;
}

export interface AdaptivePollingState {
  pollingStatus: PollingStatus;
  currentDelayMs: number;
  isLeader: boolean;
  isIdle: boolean;
  isOffline: boolean;
  wakeAndPoll: (options?: { forcePoll?: boolean }) => void;
  handleRemoteWake: () => void;
  recordExternalSync: (options?: { resetBackoff?: boolean }) => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export function useAdaptivePolling({
  binId,
  enabled,
  isLive,
  pollDegraded,
  onPoll,
  onRequestRemoteWake,
  onNetworkOnline,
  idleTimeoutMs = POLL_IDLE_TIMEOUT_MS,
}: UseAdaptivePollingOptions): AdaptivePollingState {
  // Initialize SSR-safe defaults; sync real document/navigator states on mount.
  const [isHidden, setIsHidden] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [isIdle, setIsIdle] = useState(false);
  const [isLeader, setIsLeader] = useState(false);
  const [currentDelayMs, setCurrentDelayMs] = useState(INITIAL_POLL_DELAY_MS);

  const onPollRef = useRef(onPoll);
  const onRequestRemoteWakeRef = useRef(onRequestRemoteWake);
  const onNetworkOnlineRef = useRef(onNetworkOnline);
  const enabledRef = useRef(enabled);
  const isHiddenRef = useRef(isHidden);
  const isOfflineRef = useRef(isOffline);
  const isIdleRef = useRef(isIdle);
  const isLeaderRef = useRef(isLeader);

  const emptyStreakRef = useRef(0);
  const consecutiveErrorsRef = useRef(0);
  const lastActivityAtRef = useRef(Date.now());
  const lastSyncAtRef = useRef(Date.now());
  const lastRemoteWakeSentAtRef = useRef(0);
  const triggerImmediateRef = useRef<((forcePoll?: boolean) => void) | null>(
    null
  );

  useEffect(() => {
    onPollRef.current = onPoll;
  }, [onPoll]);

  useEffect(() => {
    onRequestRemoteWakeRef.current = onRequestRemoteWake;
  }, [onRequestRemoteWake]);

  useEffect(() => {
    onNetworkOnlineRef.current = onNetworkOnline;
  }, [onNetworkOnline]);

  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  useEffect(() => {
    isHiddenRef.current = isHidden;
  }, [isHidden]);

  useEffect(() => {
    isOfflineRef.current = isOffline;
  }, [isOffline]);

  useEffect(() => {
    isIdleRef.current = isIdle;
  }, [isIdle]);

  useEffect(() => {
    isLeaderRef.current = isLeader;
  }, [isLeader]);

  // Reset per-bin polling cadence whenever switching bins.
  useEffect(() => {
    const now = Date.now();
    emptyStreakRef.current = 0;
    consecutiveErrorsRef.current = 0;
    lastActivityAtRef.current = now;
    lastSyncAtRef.current = now;
    isIdleRef.current = false;
    setIsIdle(false);
    setCurrentDelayMs(INITIAL_POLL_DELAY_MS);
  }, [binId]);

  const recordExternalSync = useCallback(
    (options?: { resetBackoff?: boolean }) => {
      const now = Date.now();
      lastSyncAtRef.current = now;
      lastActivityAtRef.current = now;
      if (options?.resetBackoff) {
        emptyStreakRef.current = 0;
        consecutiveErrorsRef.current = 0;
        setCurrentDelayMs(INITIAL_POLL_DELAY_MS);
        if (isIdleRef.current) {
          isIdleRef.current = false;
          setIsIdle(false);
        }
        if (isLeaderRef.current) {
          triggerImmediateRef.current?.(false);
        }
      }
    },
    []
  );

  const wakeAndPoll = useCallback((options?: { forcePoll?: boolean }) => {
    const now = Date.now();
    lastActivityAtRef.current = now;
    emptyStreakRef.current = 0;
    setCurrentDelayMs(INITIAL_POLL_DELAY_MS);

    if (isIdleRef.current) {
      isIdleRef.current = false;
      setIsIdle(false);
    }

    if (!enabledRef.current || isHiddenRef.current || isOfflineRef.current) {
      return;
    }

    if (isLeaderRef.current) {
      triggerImmediateRef.current?.(options?.forcePoll);
    } else if (
      options?.forcePoll ||
      now - lastRemoteWakeSentAtRef.current >= FOCUS_WAKE_COOLDOWN_MS
    ) {
      lastRemoteWakeSentAtRef.current = now;
      onRequestRemoteWakeRef.current?.();
    }
  }, []);

  const handleRemoteWake = useCallback(() => {
    // Only the active leader should react to sibling wakeups; never re-broadcast
    // or wake unattended idle follower tabs.
    if (
      !enabledRef.current ||
      isHiddenRef.current ||
      isOfflineRef.current ||
      isIdleRef.current ||
      !isLeaderRef.current
    ) {
      return;
    }
    const now = Date.now();
    lastActivityAtRef.current = now;
    emptyStreakRef.current = 0;
    setCurrentDelayMs(INITIAL_POLL_DELAY_MS);
    triggerImmediateRef.current?.(false);
  }, []);

  // Track visibility, window focus, online/offline, and user activity.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    const initialHidden = document.hidden;
    const initialOffline =
      typeof navigator !== 'undefined' && navigator.onLine === false;

    isHiddenRef.current = initialHidden;
    setIsHidden(initialHidden);
    isOfflineRef.current = initialOffline;
    setIsOffline(initialOffline);

    const handleVisibilityChange = () => {
      const hidden = document.hidden;
      isHiddenRef.current = hidden;
      setIsHidden(hidden);
      if (!hidden) {
        wakeAndPoll();
      }
    };

    const handleFocus = () => {
      if (!document.hidden) {
        wakeAndPoll();
      }
    };

    const handleOffline = () => {
      isOfflineRef.current = true;
      setIsOffline(true);
    };

    const handleOnline = () => {
      isOfflineRef.current = false;
      setIsOffline(false);
      consecutiveErrorsRef.current = 0;
      emptyStreakRef.current = 0;
      lastActivityAtRef.current = Date.now();
      setCurrentDelayMs(INITIAL_POLL_DELAY_MS);
      if (isIdleRef.current) {
        isIdleRef.current = false;
        setIsIdle(false);
      }
      onNetworkOnlineRef.current?.();
    };

    const handleUserActivity = (event: Event) => {
      if (
        event.target instanceof Element &&
        event.target.closest('[data-polling-toggle]')
      ) {
        return;
      }
      if (
        event instanceof KeyboardEvent &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        event.key === 'p' &&
        !isEditableElement(event.target)
      ) {
        return;
      }

      const now = Date.now();
      if (isIdleRef.current && enabledRef.current) {
        wakeAndPoll();
        return;
      }
      if (now - lastActivityAtRef.current >= ACTIVITY_THROTTLE_MS) {
        lastActivityAtRef.current = now;
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    window.addEventListener('pointerdown', handleUserActivity, {
      passive: true,
    });
    window.addEventListener('keydown', handleUserActivity, { passive: true });

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('pointerdown', handleUserActivity);
      window.removeEventListener('keydown', handleUserActivity);
    };
  }, [wakeAndPoll]);

  const canParticipate = enabled && !isHidden && !isOffline && !isIdle;

  // Periodic idle check so both leader and follower tabs enter idle sleep cleanly.
  useEffect(() => {
    if (!canParticipate) return;

    const timerId = window.setInterval(() => {
      if (
        shouldEnterIdleSleep(
          lastActivityAtRef.current,
          Date.now(),
          idleTimeoutMs
        )
      ) {
        isIdleRef.current = true;
        setIsIdle(true);
      }
    }, IDLE_CHECK_INTERVAL_MS);

    return () => {
      window.clearInterval(timerId);
    };
  }, [canParticipate, idleTimeoutMs]);

  // Multi-tab leader election per binId via Web Locks API (with standalone fallback).
  useEffect(() => {
    if (!canParticipate) {
      isLeaderRef.current = false;
      setIsLeader(false);
      return;
    }

    let disposed = false;
    let releaseLock: (() => void) | null = null;
    const abortController = new AbortController();

    const supportsMultiTabCoordination =
      typeof navigator !== 'undefined' &&
      typeof navigator.locks?.request === 'function' &&
      typeof BroadcastChannel !== 'undefined';

    if (!supportsMultiTabCoordination) {
      isLeaderRef.current = true;
      setIsLeader(true);
      return () => {
        disposed = true;
        isLeaderRef.current = false;
        setIsLeader(false);
      };
    }

    void navigator.locks
      .request(
        `webhook-inspector:poller:${binId}`,
        { signal: abortController.signal },
        async () => {
          if (disposed) return;
          isLeaderRef.current = true;
          setIsLeader(true);
          await new Promise<void>((resolve) => {
            releaseLock = resolve;
            if (disposed) resolve();
          });
        }
      )
      .catch((err: unknown) => {
        if (disposed) return;
        const isAbort =
          err instanceof DOMException && err.name === 'AbortError';
        if (!isAbort) {
          // Fallback to standalone adaptive polling if Web Locks are restricted.
          isLeaderRef.current = true;
          setIsLeader(true);
        }
      });

    return () => {
      disposed = true;
      abortController.abort();
      releaseLock?.();
      isLeaderRef.current = false;
      setIsLeader(false);
    };
  }, [binId, canParticipate]);

  // Adaptive recursive setTimeout polling loop (runs only on the active leader tab).
  useEffect(() => {
    if (!canParticipate || !isLeader) {
      triggerImmediateRef.current = null;
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;
    let cycleRunning = false;

    const clearScheduled = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const scheduleNext = (delayMs: number) => {
      clearScheduled();
      if (cancelled) return;
      setCurrentDelayMs(delayMs);
      timerId = window.setTimeout(() => {
        timerId = null;
        void runPollCycle();
      }, delayMs);
    };

    const runPollCycle = async () => {
      if (cancelled || cycleRunning) return;

      if (
        shouldEnterIdleSleep(
          lastActivityAtRef.current,
          Date.now(),
          idleTimeoutMs
        )
      ) {
        isIdleRef.current = true;
        setIsIdle(true);
        return;
      }

      cycleRunning = true;
      let outcome: PollOutcome;
      try {
        outcome = await onPollRef.current();
      } catch {
        outcome = { ok: false, newCount: 0 };
      } finally {
        cycleRunning = false;
      }

      if (cancelled) return;

      if (outcome.skipped) {
        scheduleNext(computeAdaptiveDelayMs(emptyStreakRef.current));
        return;
      }

      lastSyncAtRef.current = Date.now();

      if (outcome.ok) {
        consecutiveErrorsRef.current = 0;
        if (outcome.newCount > 0) {
          emptyStreakRef.current = 0;
          lastActivityAtRef.current = Date.now();
        } else {
          emptyStreakRef.current += 1;
        }

        if (
          outcome.newCount === 0 &&
          shouldEnterIdleSleep(
            lastActivityAtRef.current,
            Date.now(),
            idleTimeoutMs
          )
        ) {
          isIdleRef.current = true;
          setIsIdle(true);
          return;
        }

        scheduleNext(computeAdaptiveDelayMs(emptyStreakRef.current));
      } else {
        consecutiveErrorsRef.current += 1;
        scheduleNext(computeErrorBackoffMs(consecutiveErrorsRef.current));
      }
    };

    triggerImmediateRef.current = (forcePoll = false) => {
      if (cancelled) return;
      const elapsedSinceSync = Date.now() - lastSyncAtRef.current;
      if (forcePoll || elapsedSinceSync >= FOCUS_WAKE_COOLDOWN_MS) {
        clearScheduled();
        if (!cycleRunning) {
          void runPollCycle();
        }
      } else {
        scheduleNext(INITIAL_POLL_DELAY_MS);
      }
    };

    // Start snappy when acquiring leadership or resuming from pause/hidden/offline.
    emptyStreakRef.current = 0;
    setCurrentDelayMs(INITIAL_POLL_DELAY_MS);
    const elapsedSinceSync = Date.now() - lastSyncAtRef.current;
    if (elapsedSinceSync >= FOCUS_WAKE_COOLDOWN_MS) {
      void runPollCycle();
    } else {
      scheduleNext(INITIAL_POLL_DELAY_MS);
    }

    return () => {
      cancelled = true;
      clearScheduled();
      triggerImmediateRef.current = null;
    };
  }, [canParticipate, isLeader, idleTimeoutMs]);

  const pollingStatus = derivePollingStatus({
    isLive,
    isOffline,
    isIdle,
    isDegraded: pollDegraded,
  });

  return {
    pollingStatus,
    currentDelayMs,
    isLeader,
    isIdle,
    isOffline,
    wakeAndPoll,
    handleRemoteWake,
    recordExternalSync,
  };
}
