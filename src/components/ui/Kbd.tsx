import { cn } from '@/lib/cn';

interface KbdProps {
  children: React.ReactNode;
  className?: string;
}

export function Kbd({ children, className }: KbdProps) {
  return (
    <kbd
      className={cn(
        'hidden h-[18px] min-w-[18px] items-center justify-center rounded-[4px] border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-1 font-mono text-[10px] leading-none font-medium text-[var(--text-muted)] select-none sm:inline-flex',
        className
      )}
    >
      {children}
    </kbd>
  );
}
