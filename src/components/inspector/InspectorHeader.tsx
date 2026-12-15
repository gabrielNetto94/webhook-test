'use client';

import { Moon, Plus, RefreshCw, Sun, Webhook } from 'lucide-react';
import type { BinStatus } from '@/hooks/useBinRequests';
import type { RecentBinItem } from '@/hooks/useRecentBins';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import { formatPollIntervalLabel, type PollingStatus } from '@/lib/polling';

interface InspectorHeaderProps {
  binId: string;
  binStatus: BinStatus;
  recentBins: RecentBinItem[];
  theme: 'dark' | 'light';
  isLive: boolean;
  pollingStatus: PollingStatus;
  currentDelayMs: number;
  isLeader: boolean;
  isRefreshing: boolean;
  creatingBin: boolean;
  onSelectBin: (id: string) => void;
  onCreateNewBin: () => void;
  onToggleLive: () => void;
  onRefreshNow: () => void;
  onToggleTheme: () => void;
}

export function InspectorHeader({
  binId,
  binStatus,
  recentBins,
  theme,
  isLive,
  pollingStatus,
  currentDelayMs,
  isLeader,
  isRefreshing,
  creatingBin,
  onSelectBin,
  onCreateNewBin,
  onToggleLive,
  onRefreshNow,
  onToggleTheme,
}: InspectorHeaderProps) {
  const intervalLabel = formatPollIntervalLabel(currentDelayMs);

  const statusDotClass =
    pollingStatus === 'live'
      ? 'bg-emerald-500'
      : pollingStatus === 'idle'
        ? 'bg-[var(--text-muted)]'
        : 'bg-amber-500';

  const statusLabel =
    pollingStatus === 'live'
      ? 'Ao vivo'
      : pollingStatus === 'idle'
        ? 'Em espera'
        : pollingStatus === 'offline'
          ? 'Offline'
          : pollingStatus === 'degraded'
            ? 'Reconectando'
            : 'Pausado';

  const showCadence =
    isLeader && (pollingStatus === 'live' || pollingStatus === 'degraded');

  const statusTitle =
    pollingStatus === 'live'
      ? binStatus !== 'ready'
        ? 'Carregando endpoint...'
        : isLeader
          ? `Atualização adaptativa (${intervalLabel}, até 30s ocioso). Pressione P para pausar.`
          : 'Sincronizado por outra aba ativa deste endpoint. Pressione P para pausar.'
      : pollingStatus === 'idle'
        ? 'Pausado automaticamente por inatividade para economizar requisições. Clique ou pressione P para retomar.'
        : pollingStatus === 'offline'
          ? 'Sem conexão com a internet. A atualização retomará ao reconectar. Pressione P para pausar.'
          : pollingStatus === 'degraded'
            ? isLeader
              ? `Falha temporária de conexão — nova tentativa em ${intervalLabel}. Pressione P para pausar.`
              : 'Falha temporária recente; sincronização coordenada por outra aba ativa. Pressione P para pausar.'
            : 'Retomar atualização automática (P)';

  return (
    <header className="sticky top-0 z-20 border-b border-[var(--border-hairline)] bg-[var(--surface-canvas)]/95 backdrop-blur-sm">
      <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-2 px-3 py-2 sm:flex-nowrap lg:px-4">
        {/* Left: Brand + Endpoint Switcher */}
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]">
              <Webhook className="h-3.5 w-3.5" strokeWidth={1.75} />
            </div>
            <span className="text-[13px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
              Webhook Inspector
            </span>
          </div>

          <span
            aria-hidden="true"
            className="hidden h-4 w-px bg-[var(--border-hairline)] sm:block"
          />

          <select
            aria-label="Endpoints recentes"
            value={binId}
            onChange={(e) => {
              if (e.target.value && e.target.value !== binId) {
                onSelectBin(e.target.value);
              }
            }}
            className="h-8 min-w-0 max-w-[156px] cursor-pointer rounded-[7px] border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-2 font-mono text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-accent)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface-canvas)] sm:max-w-[215px]"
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

          <Button
            variant="ghost"
            size="sm"
            onClick={onCreateNewBin}
            disabled={creatingBin}
            aria-label={
              creatingBin ? 'Criando novo endpoint' : 'Criar novo endpoint UUID'
            }
            title="Criar novo endpoint UUID"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span className="hidden sm:inline">
              {creatingBin ? 'Criando...' : 'Novo'}
            </span>
          </Button>
        </div>

        {/* Right: Live Control + Utilities */}
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            data-polling-toggle="true"
            onClick={onToggleLive}
            aria-pressed={isLive && pollingStatus !== 'idle'}
            className={cn(
              pollingStatus === 'live' &&
                'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)] enabled:hover:bg-emerald-600/15 dark:enabled:hover:bg-emerald-500/20'
            )}
            title={statusTitle}
          >
            <span
              aria-hidden="true"
              className={cn('h-1.5 w-1.5 rounded-full', statusDotClass)}
            />
            <span>{statusLabel}</span>
            {showCadence && (
              <span className="font-mono text-[11px] tabular-nums opacity-75">
                · {intervalLabel}
              </span>
            )}
          </Button>

          <Button
            variant="ghost"
            size="icon"
            onClick={onRefreshNow}
            disabled={isRefreshing || binStatus !== 'ready'}
            aria-label="Atualizar agora"
            title="Atualizar agora (R)"
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5', isRefreshing && 'animate-spin')}
              strokeWidth={1.75}
            />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            onClick={onToggleTheme}
            aria-label={
              theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'
            }
            title={
              theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'
            }
          >
            {theme === 'dark' ? (
              <Sun className="h-3.5 w-3.5" strokeWidth={1.75} />
            ) : (
              <Moon className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
          </Button>
        </div>
      </div>
    </header>
  );
}
