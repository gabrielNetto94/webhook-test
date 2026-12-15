import { cn } from '@/lib/cn';

function methodColorClass(method: string): string {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'border-emerald-600/20 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-400';
    case 'POST':
      return 'border-sky-600/20 bg-sky-500/10 text-sky-700 dark:border-sky-400/20 dark:bg-sky-500/10 dark:text-sky-400';
    case 'PUT':
      return 'border-amber-600/20 bg-amber-500/10 text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-400';
    case 'PATCH':
      return 'border-violet-600/20 bg-violet-500/10 text-violet-700 dark:border-violet-400/20 dark:bg-violet-500/10 dark:text-violet-300';
    case 'DELETE':
      return 'border-rose-600/20 bg-rose-500/10 text-rose-700 dark:border-rose-400/20 dark:bg-rose-500/10 dark:text-rose-400';
    case 'HEAD':
      return 'border-teal-600/20 bg-teal-500/10 text-teal-700 dark:border-teal-400/20 dark:bg-teal-500/10 dark:text-teal-400';
    case 'QUERY':
      return 'border-cyan-600/25 bg-cyan-500/10 text-cyan-700 dark:border-cyan-400/25 dark:bg-cyan-500/10 dark:text-cyan-300';
    case 'OPTIONS':
    default:
      return 'border-zinc-500/25 bg-zinc-500/10 text-zinc-700 dark:border-zinc-500/25 dark:bg-zinc-500/15 dark:text-zinc-300';
  }
}

interface MethodBadgeProps {
  method: string;
  compact?: boolean;
  className?: string;
}

export function MethodBadge({
  method,
  compact = false,
  className,
}: MethodBadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-[5px] border font-mono text-[10.5px] leading-none font-semibold tracking-[0.02em] select-none',
        compact ? 'h-5 w-[54px] justify-center px-1' : 'h-[22px] px-1.5',
        methodColorClass(method),
        className
      )}
    >
      {method.toUpperCase()}
    </span>
  );
}
