import type { CapturedRequest } from './types';

export interface AdaptivePollTier {
  readonly maxEmptyStreak: number;
  readonly delayMs: number;
}

export const ADAPTIVE_POLL_SCHEDULE: readonly AdaptivePollTier[] = [
  { maxEmptyStreak: 4, delayMs: 2_000 }, // 0..4 empty polls (~10s)
  { maxEmptyStreak: 9, delayMs: 5_000 }, // 5..9 empty polls (~25s)
  { maxEmptyStreak: 15, delayMs: 10_000 }, // 10..15 empty polls (~60s)
  { maxEmptyStreak: 21, delayMs: 20_000 }, // 16..21 empty polls (~2 min)
  { maxEmptyStreak: Number.POSITIVE_INFINITY, delayMs: 30_000 }, // 22+ empty polls
];

export const INITIAL_POLL_DELAY_MS = ADAPTIVE_POLL_SCHEDULE[0].delayMs;
export const POLL_IDLE_TIMEOUT_MS = 10 * 60 * 1_000;
export const ERROR_BACKOFF_BASE_MS = 4_000;
export const ERROR_BACKOFF_MAX_MS = 60_000;
export const FOCUS_WAKE_COOLDOWN_MS = 1_500;

export type PollingStatus = 'live' | 'idle' | 'offline' | 'degraded' | 'paused';

export interface PollOutcome {
  ok: boolean;
  newCount: number;
  skipped?: boolean;
}

export function computeAdaptiveDelayMs(emptyPollStreak: number): number {
  const streak =
    Number.isFinite(emptyPollStreak) && emptyPollStreak > 0
      ? Math.floor(emptyPollStreak)
      : 0;

  for (const tier of ADAPTIVE_POLL_SCHEDULE) {
    if (streak <= tier.maxEmptyStreak) {
      return tier.delayMs;
    }
  }
  return ADAPTIVE_POLL_SCHEDULE[ADAPTIVE_POLL_SCHEDULE.length - 1].delayMs;
}

export function computeErrorBackoffMs(
  consecutiveErrors: number,
  random: () => number = Math.random
): number {
  if (!Number.isFinite(consecutiveErrors) || consecutiveErrors <= 0) {
    return INITIAL_POLL_DELAY_MS;
  }

  const exponent = Math.min(Math.floor(consecutiveErrors) - 1, 10);
  const baseDelay = Math.min(
    ERROR_BACKOFF_MAX_MS,
    ERROR_BACKOFF_BASE_MS * 2 ** exponent
  );

  const rawRandom = random();
  const normalizedRandom = Number.isFinite(rawRandom)
    ? Math.min(1, Math.max(0, rawRandom))
    : 0.5;
  const jitterFactor = 0.85 + normalizedRandom * 0.3;

  return Math.round(baseDelay * jitterFactor);
}

export function shouldEnterIdleSleep(
  lastActivityAt: number,
  now: number,
  timeoutMs = POLL_IDLE_TIMEOUT_MS
): boolean {
  if (
    !Number.isFinite(lastActivityAt) ||
    !Number.isFinite(now) ||
    !Number.isFinite(timeoutMs) ||
    timeoutMs <= 0
  ) {
    return false;
  }
  return now - lastActivityAt >= timeoutMs;
}

export function formatPollIntervalLabel(ms: number): string {
  const safeMs = Number.isFinite(ms) && ms > 0 ? ms : INITIAL_POLL_DELAY_MS;
  const seconds = Math.max(1, Math.round(safeMs / 1_000));
  return `${seconds}s`;
}

export function shouldResetBackoffAfterManualPoll(
  outcome: PollOutcome
): boolean {
  return outcome.ok && !outcome.skipped;
}

export function derivePollingStatus(params: {
  isLive: boolean;
  isOffline: boolean;
  isIdle: boolean;
  isDegraded: boolean;
}): PollingStatus {
  if (!params.isLive) return 'paused';
  if (params.isOffline) return 'offline';
  if (params.isIdle) return 'idle';
  if (params.isDegraded) return 'degraded';
  return 'live';
}

export type BinSyncMessage =
  | {
      type: 'requests:added';
      binId: string;
      requests: CapturedRequest[];
      maxSeq: number;
    }
  | {
      type: 'request:deleted';
      binId: string;
      requestId: string;
    }
  | {
      type: 'requests:cleared';
      binId: string;
    }
  | {
      type: 'poll:wake';
      binId: string;
    };

function isCapturedRequestLike(value: unknown): value is CapturedRequest {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === 'string' &&
    typeof record.binId === 'string' &&
    typeof record.seq === 'number' &&
    Number.isFinite(record.seq) &&
    typeof record.method === 'string' &&
    typeof record.subpath === 'string' &&
    typeof record.url === 'string' &&
    Array.isArray(record.queryParams) &&
    Array.isArray(record.headers) &&
    typeof record.bodyType === 'string' &&
    typeof record.sizeBytes === 'number' &&
    typeof record.receivedAt === 'string'
  );
}

export function parseBinSyncMessage(
  raw: unknown,
  expectedBinId: string
): BinSyncMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const msg = raw as Record<string, unknown>;
  if (msg.binId !== expectedBinId) return null;

  switch (msg.type) {
    case 'requests:added': {
      if (
        !Array.isArray(msg.requests) ||
        typeof msg.maxSeq !== 'number' ||
        !Number.isFinite(msg.maxSeq)
      ) {
        return null;
      }
      const validRequests = msg.requests.filter(isCapturedRequestLike);
      if (validRequests.length === 0) return null;
      return {
        type: 'requests:added',
        binId: expectedBinId,
        requests: validRequests,
        maxSeq: msg.maxSeq,
      };
    }
    case 'request:deleted': {
      if (typeof msg.requestId !== 'string' || msg.requestId.length === 0) {
        return null;
      }
      return {
        type: 'request:deleted',
        binId: expectedBinId,
        requestId: msg.requestId,
      };
    }
    case 'requests:cleared':
      return { type: 'requests:cleared', binId: expectedBinId };
    case 'poll:wake':
      return { type: 'poll:wake', binId: expectedBinId };
    default:
      return null;
  }
}
