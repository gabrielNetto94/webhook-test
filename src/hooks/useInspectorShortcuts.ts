'use client';

import { useEffect, useRef } from 'react';

interface UseInspectorShortcutsOptions {
  enabled: boolean;
  onSelectNext: () => void;
  onSelectPrev: () => void;
  onFocusSearch: () => void;
  onCopyCurl: () => void;
  onToggleLive: () => void;
  onRefreshNow: () => void;
  onEscape: () => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export function useInspectorShortcuts({
  enabled,
  onSelectNext,
  onSelectPrev,
  onFocusSearch,
  onCopyCurl,
  onToggleLive,
  onRefreshNow,
  onEscape,
}: UseInspectorShortcutsOptions): void {
  const handlersRef = useRef({
    onSelectNext,
    onSelectPrev,
    onFocusSearch,
    onCopyCurl,
    onToggleLive,
    onRefreshNow,
    onEscape,
  });

  useEffect(() => {
    handlersRef.current = {
      onSelectNext,
      onSelectPrev,
      onFocusSearch,
      onCopyCurl,
      onToggleLive,
      onRefreshNow,
      onEscape,
    };
  }, [
    onSelectNext,
    onSelectPrev,
    onFocusSearch,
    onCopyCurl,
    onToggleLive,
    onRefreshNow,
    onEscape,
  ]);

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === 'Escape') {
        handlersRef.current.onEscape();
        if (isEditableTarget(event.target)) {
          (event.target as HTMLElement).blur();
        }
        return;
      }

      if (isEditableTarget(event.target)) return;

      switch (event.key) {
        case 'ArrowDown':
        case 'j':
          event.preventDefault();
          handlersRef.current.onSelectNext();
          break;
        case 'ArrowUp':
        case 'k':
          event.preventDefault();
          handlersRef.current.onSelectPrev();
          break;
        case '/':
          event.preventDefault();
          handlersRef.current.onFocusSearch();
          break;
        case 'c':
          event.preventDefault();
          handlersRef.current.onCopyCurl();
          break;
        case 'p':
          event.preventDefault();
          handlersRef.current.onToggleLive();
          break;
        case 'r':
          event.preventDefault();
          handlersRef.current.onRefreshNow();
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [enabled]);
}
