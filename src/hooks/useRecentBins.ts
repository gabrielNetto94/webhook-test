'use client';

import { useCallback, useEffect, useState } from 'react';
import type { BinRecord } from '@/lib/types';

export type RecentBinItem = BinRecord;

const LAST_BIN_KEY = 'webhook_last_bin';
const RECENT_BINS_KEY = 'webhook_recent_bins';
const MAX_RECENT_BINS = 20;

export function loadRecentBins(): RecentBinItem[] {
  try {
    const raw = localStorage.getItem(RECENT_BINS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RecentBinItem =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as Record<string, unknown>).id === 'string' &&
        typeof (item as Record<string, unknown>).createdAt === 'string'
    );
  } catch {
    return [];
  }
}

export function persistRecentBin(bin: RecentBinItem): RecentBinItem[] {
  const existing = loadRecentBins().filter((item) => item.id !== bin.id);
  const updated = [bin, ...existing].slice(0, MAX_RECENT_BINS);
  try {
    localStorage.setItem(RECENT_BINS_KEY, JSON.stringify(updated));
    localStorage.setItem(LAST_BIN_KEY, bin.id);
  } catch {
    // ignore storage quota errors
  }
  return updated;
}

export function useRecentBins() {
  const [recentBins, setRecentBins] = useState<RecentBinItem[]>([]);

  useEffect(() => {
    setRecentBins(loadRecentBins());
  }, []);

  const recordBin = useCallback((bin: RecentBinItem) => {
    const updated = persistRecentBin(bin);
    setRecentBins(updated);
  }, []);

  const refreshRecentBins = useCallback(() => {
    setRecentBins(loadRecentBins());
  }, []);

  return { recentBins, recordBin, refreshRecentBins };
}
