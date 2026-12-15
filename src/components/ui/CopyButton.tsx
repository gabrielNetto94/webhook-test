'use client';

import { Check, Copy } from 'lucide-react';
import { useClipboardFeedback } from '@/hooks/useClipboardFeedback';
import { Button, type ButtonSize, type ButtonVariant } from './Button';
import { Kbd } from './Kbd';

interface CopyButtonProps {
  text: string;
  label?: string;
  copiedLabel?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  showIcon?: boolean;
  shortcut?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

export function CopyButton({
  text,
  label = 'Copiar',
  copiedLabel = 'Copiado',
  variant = 'secondary',
  size = 'sm',
  showIcon = false,
  shortcut,
  disabled = false,
  className,
  ariaLabel,
}: CopyButtonProps) {
  const { copied, copy } = useClipboardFeedback();

  return (
    <Button
      variant={variant}
      size={size}
      disabled={disabled}
      onClick={() => void copy(text)}
      aria-label={ariaLabel}
      className={className}
    >
      {copied ? (
        <>
          <Check
            className={
              variant === 'primary'
                ? 'h-3.5 w-3.5 text-current'
                : 'h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400'
            }
            strokeWidth={2}
          />
          <span>{copiedLabel}</span>
        </>
      ) : (
        <>
          {showIcon && <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />}
          <span>{label}</span>
          {shortcut && <Kbd>{shortcut}</Kbd>}
        </>
      )}
    </Button>
  );
}
