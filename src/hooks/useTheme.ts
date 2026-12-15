'use client';

import { useCallback, useEffect, useState } from 'react';

const THEME_KEY = 'webhook_theme';

export function useTheme() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  useEffect(() => {
    setTheme(
      document.documentElement.classList.contains('dark') ? 'dark' : 'light'
    );
  }, []);

  const toggleTheme = useCallback(() => {
    const isCurrentlyDark = document.documentElement.classList.contains('dark');
    const next: 'dark' | 'light' = isCurrentlyDark ? 'light' : 'dark';

    if (next === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // ignore storage quota errors
    }
    setTheme(next);
  }, []);

  return { theme, toggleTheme };
}
