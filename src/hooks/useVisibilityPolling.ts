'use client';

import { useEffect, useRef } from 'react';

export function useVisibilityPolling(
  enabled: boolean,
  onPoll: () => void | Promise<void>,
  intervalMs = 2000
): void {
  const onPollRef = useRef(onPoll);

  useEffect(() => {
    onPollRef.current = onPoll;
  }, [onPoll]);

  useEffect(() => {
    if (!enabled) return;

    const startTimer = () => {
      if (document.hidden) return null;
      return window.setInterval(() => {
        if (!document.hidden) {
          void onPollRef.current();
        }
      }, intervalMs);
    };

    let timerId = startTimer();

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (timerId !== null) {
          window.clearInterval(timerId);
          timerId = null;
        }
      } else {
        void onPollRef.current();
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
  }, [enabled, intervalMs]);
}
