'use client';

import { useCallback, useEffect, useRef } from 'react';
import { parseBinSyncMessage, type BinSyncMessage } from '@/lib/polling';
import type { CapturedRequest } from '@/lib/types';

interface UseBinBroadcastSyncOptions {
  binId: string;
  onRequestsAdded: (requests: CapturedRequest[], maxSeq: number) => void;
  onRequestDeleted: (requestId: string) => void;
  onRequestsCleared: () => void;
  onPollWake: () => void;
}

export function useBinBroadcastSync({
  binId,
  onRequestsAdded,
  onRequestDeleted,
  onRequestsCleared,
  onPollWake,
}: UseBinBroadcastSyncOptions) {
  const channelRef = useRef<BroadcastChannel | null>(null);
  const handlersRef = useRef({
    onRequestsAdded,
    onRequestDeleted,
    onRequestsCleared,
    onPollWake,
  });

  useEffect(() => {
    handlersRef.current = {
      onRequestsAdded,
      onRequestDeleted,
      onRequestsCleared,
      onPollWake,
    };
  }, [onRequestsAdded, onRequestDeleted, onRequestsCleared, onPollWake]);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;

    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(`webhook-inspector:bin:${binId}`);
    } catch {
      return;
    }

    channelRef.current = channel;

    const handleMessage = (event: MessageEvent) => {
      const parsed = parseBinSyncMessage(event.data, binId);
      if (!parsed) return;

      switch (parsed.type) {
        case 'requests:added':
          handlersRef.current.onRequestsAdded(parsed.requests, parsed.maxSeq);
          break;
        case 'request:deleted':
          handlersRef.current.onRequestDeleted(parsed.requestId);
          break;
        case 'requests:cleared':
          handlersRef.current.onRequestsCleared();
          break;
        case 'poll:wake':
          handlersRef.current.onPollWake();
          break;
      }
    };

    channel.addEventListener('message', handleMessage);

    return () => {
      channel?.removeEventListener('message', handleMessage);
      try {
        channel?.close();
      } catch {
        // ignore close errors
      }
      if (channelRef.current === channel) {
        channelRef.current = null;
      }
    };
  }, [binId]);

  const postMessage = useCallback((message: BinSyncMessage) => {
    try {
      channelRef.current?.postMessage(message);
    } catch {
      // ignore closed or unsupported channel errors
    }
  }, []);

  const broadcastRequestsAdded = useCallback(
    (requests: CapturedRequest[], maxSeq: number) => {
      if (requests.length === 0) return;
      postMessage({
        type: 'requests:added',
        binId,
        requests,
        maxSeq,
      });
    },
    [binId, postMessage]
  );

  const broadcastRequestDeleted = useCallback(
    (requestId: string) => {
      postMessage({
        type: 'request:deleted',
        binId,
        requestId,
      });
    },
    [binId, postMessage]
  );

  const broadcastRequestsCleared = useCallback(() => {
    postMessage({
      type: 'requests:cleared',
      binId,
    });
  }, [binId, postMessage]);

  const broadcastPollWake = useCallback(() => {
    postMessage({
      type: 'poll:wake',
      binId,
    });
  }, [binId, postMessage]);

  return {
    broadcastRequestsAdded,
    broadcastRequestDeleted,
    broadcastRequestsCleared,
    broadcastPollWake,
  };
}
