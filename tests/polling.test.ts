import { describe, expect, it } from 'vitest';
import {
  computeAdaptiveDelayMs,
  computeErrorBackoffMs,
  derivePollingStatus,
  formatPollIntervalLabel,
  INITIAL_POLL_DELAY_MS,
  parseBinSyncMessage,
  POLL_IDLE_TIMEOUT_MS,
  shouldEnterIdleSleep,
  shouldResetBackoffAfterManualPoll,
} from '@/lib/polling';
import type { CapturedRequest } from '@/lib/types';

function makeCapturedRequest(
  overrides: Partial<CapturedRequest> = {}
): CapturedRequest {
  return {
    id: 'req-1',
    seq: 1,
    binId: '11111111-1111-4111-8111-111111111111',
    method: 'POST',
    subpath: '/webhook',
    url: 'http://localhost:3000/hook/11111111-1111-4111-8111-111111111111/webhook',
    queryParams: [],
    headers: [['content-type', 'application/json']],
    contentType: 'application/json',
    bodyType: 'json',
    body: '{"ok":true}',
    sizeBytes: 11,
    ip: '127.0.0.1',
    userAgent: 'vitest',
    receivedAt: '2026-06-15T14:30:05.000Z',
    ...overrides,
  };
}

describe('Adaptive polling helpers', () => {
  it('steps back across adaptive delay tiers and caps at 30s', () => {
    expect(computeAdaptiveDelayMs(-5)).toBe(2_000);
    expect(computeAdaptiveDelayMs(Number.NaN)).toBe(2_000);
    expect(computeAdaptiveDelayMs(0)).toBe(2_000);
    expect(computeAdaptiveDelayMs(4)).toBe(2_000);
    expect(computeAdaptiveDelayMs(5)).toBe(5_000);
    expect(computeAdaptiveDelayMs(9)).toBe(5_000);
    expect(computeAdaptiveDelayMs(10)).toBe(10_000);
    expect(computeAdaptiveDelayMs(15)).toBe(10_000);
    expect(computeAdaptiveDelayMs(16)).toBe(20_000);
    expect(computeAdaptiveDelayMs(21)).toBe(20_000);
    expect(computeAdaptiveDelayMs(22)).toBe(30_000);
    expect(computeAdaptiveDelayMs(500)).toBe(30_000);
  });

  it('computes exponential error backoff capped at 60s with +/-15% jitter', () => {
    const mid = () => 0.5;
    expect(computeErrorBackoffMs(0, mid)).toBe(INITIAL_POLL_DELAY_MS);
    expect(computeErrorBackoffMs(1, mid)).toBe(4_000);
    expect(computeErrorBackoffMs(2, mid)).toBe(8_000);
    expect(computeErrorBackoffMs(3, mid)).toBe(16_000);
    expect(computeErrorBackoffMs(4, mid)).toBe(32_000);
    expect(computeErrorBackoffMs(5, mid)).toBe(60_000);
    expect(computeErrorBackoffMs(20, mid)).toBe(60_000);

    expect(computeErrorBackoffMs(1, () => 0)).toBe(3_400);
    expect(computeErrorBackoffMs(1, () => 1)).toBe(4_600);
    expect(computeErrorBackoffMs(5, () => 0)).toBe(51_000);
    expect(computeErrorBackoffMs(5, () => 1)).toBe(69_000);
  });

  it('detects idle auto-sleep boundaries accurately', () => {
    const start = 1_000_000;
    expect(shouldEnterIdleSleep(start, start + POLL_IDLE_TIMEOUT_MS - 1)).toBe(
      false
    );
    expect(shouldEnterIdleSleep(start, start + POLL_IDLE_TIMEOUT_MS)).toBe(
      true
    );
    expect(shouldEnterIdleSleep(start, start + 10_000, 10_000)).toBe(true);
    expect(shouldEnterIdleSleep(start, start + 10_000, 0)).toBe(false);
  });

  it('only resets backoff after a successful non-skipped manual poll', () => {
    expect(shouldResetBackoffAfterManualPoll({ ok: true, newCount: 0 })).toBe(
      true
    );
    expect(shouldResetBackoffAfterManualPoll({ ok: true, newCount: 3 })).toBe(
      true
    );
    expect(shouldResetBackoffAfterManualPoll({ ok: false, newCount: 0 })).toBe(
      false
    );
    expect(
      shouldResetBackoffAfterManualPoll({
        ok: true,
        newCount: 0,
        skipped: true,
      })
    ).toBe(false);
  });

  it('formats interval labels in compact seconds', () => {
    expect(formatPollIntervalLabel(2_000)).toBe('2s');
    expect(formatPollIntervalLabel(5_000)).toBe('5s');
    expect(formatPollIntervalLabel(30_000)).toBe('30s');
    expect(formatPollIntervalLabel(400)).toBe('1s');
    expect(formatPollIntervalLabel(Number.NaN)).toBe('2s');
  });

  it('derives polling status with strict precedence', () => {
    expect(
      derivePollingStatus({
        isLive: false,
        isOffline: true,
        isIdle: true,
        isDegraded: true,
      })
    ).toBe('paused');

    expect(
      derivePollingStatus({
        isLive: true,
        isOffline: true,
        isIdle: true,
        isDegraded: true,
      })
    ).toBe('offline');

    expect(
      derivePollingStatus({
        isLive: true,
        isOffline: false,
        isIdle: true,
        isDegraded: true,
      })
    ).toBe('idle');

    expect(
      derivePollingStatus({
        isLive: true,
        isOffline: false,
        isIdle: false,
        isDegraded: true,
      })
    ).toBe('degraded');

    expect(
      derivePollingStatus({
        isLive: true,
        isOffline: false,
        isIdle: false,
        isDegraded: false,
      })
    ).toBe('live');
  });

  it('validates BroadcastChannel bin sync payloads defensively', () => {
    const binId = '11111111-1111-4111-8111-111111111111';
    const req = makeCapturedRequest({ binId, seq: 12 });

    expect(
      parseBinSyncMessage(
        { type: 'requests:added', binId, requests: [req], maxSeq: 12 },
        binId
      )
    ).toEqual({
      type: 'requests:added',
      binId,
      requests: [req],
      maxSeq: 12,
    });

    expect(
      parseBinSyncMessage(
        { type: 'request:deleted', binId, requestId: 'req-1' },
        binId
      )
    ).toEqual({ type: 'request:deleted', binId, requestId: 'req-1' });

    expect(
      parseBinSyncMessage({ type: 'requests:cleared', binId }, binId)
    ).toEqual({ type: 'requests:cleared', binId });

    expect(parseBinSyncMessage({ type: 'poll:wake', binId }, binId)).toEqual({
      type: 'poll:wake',
      binId,
    });

    // Reject wrong bin, malformed requests, empty requestId, or unknown types
    expect(
      parseBinSyncMessage(
        {
          type: 'requests:added',
          binId: '22222222-2222-4222-8222-222222222222',
          requests: [req],
          maxSeq: 12,
        },
        binId
      )
    ).toBeNull();
    expect(
      parseBinSyncMessage(
        { type: 'requests:added', binId, requests: [{ bad: true }], maxSeq: 1 },
        binId
      )
    ).toBeNull();
    expect(
      parseBinSyncMessage(
        { type: 'request:deleted', binId, requestId: '' },
        binId
      )
    ).toBeNull();
    expect(parseBinSyncMessage({ type: 'unknown', binId }, binId)).toBeNull();
    expect(parseBinSyncMessage(null, binId)).toBeNull();
  });
});
