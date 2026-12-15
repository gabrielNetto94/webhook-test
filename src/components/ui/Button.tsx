'use client';

import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'icon';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--accent)] text-[var(--accent-foreground)] enabled:hover:bg-[var(--accent-hover)]',
  secondary:
    'border border-[var(--border-strong)] bg-[var(--surface-canvas)] text-[var(--text-primary)] enabled:hover:border-[var(--accent-border)] enabled:hover:bg-[var(--surface-hover)]',
  ghost:
    'text-[var(--text-secondary)] enabled:hover:bg-[var(--surface-hover)] enabled:hover:text-[var(--text-primary)]',
  danger:
    'border border-rose-500/25 bg-rose-500/[0.08] text-rose-700 enabled:hover:border-rose-500/40 enabled:hover:bg-rose-500/[0.15] dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-400 dark:enabled:hover:border-rose-400/45 dark:enabled:hover:bg-rose-500/20',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-8 px-2.5 text-xs gap-1.5 rounded-[7px]',
  md: 'h-9 px-3.5 text-[13px] gap-1.5 rounded-[8px]',
  icon: 'h-8 w-8 p-0 rounded-[7px]',
};

export function Button({
  variant = 'secondary',
  size = 'sm',
  type = 'button',
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center justify-center font-medium select-none',
        'transition-[background-color,border-color,color,transform] duration-150 [transition-timing-function:var(--ease-out-expo)]',
        'enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-accent)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface-canvas)]',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className
      )}
      {...props}
    />
  );
}
