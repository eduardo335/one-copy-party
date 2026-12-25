'use client';

import { useEffect, useState } from 'react';
import { MoonIcon, SunIcon } from '@/components/icons/PartyIcons';

const THEME_KEY = 'one-copy-party-theme';

export function ThemeToggle() {
  const [night, setNight] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      if (saved === 'night') {
        document.documentElement.dataset.theme = 'night';
        setNight(true);
      }
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  function toggle() {
    const next = !night;
    setNight(next);
    document.documentElement.dataset.theme = next ? 'night' : 'chalk';
    try {
      window.localStorage.setItem(THEME_KEY, next ? 'night' : 'chalk');
    } catch {
      // Ignore storage restrictions
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={night ? '주간 보드 테마로 전환' : '금요일 밤 다크 테마로 전환'}
      className="inline-flex items-center gap-1 rounded border border-[var(--line-soft)] bg-[var(--surface-ticket)] px-2 py-1 text-[11px] font-bold text-[var(--ink)] transition hover:border-[var(--ink)]"
    >
      {night ? <SunIcon className="h-3.5 w-3.5" /> : <MoonIcon className="h-3.5 w-3.5" />}
      <span className="hidden sm:inline">{night ? '주간 보드' : '밤 모드'}</span>
    </button>
  );
}
