'use client';

import { useEffect, useState } from 'react';
import { GamepadIcon } from '@/components/icons/PartyIcons';

interface GamepadDetectorProps {
  guestSlotsNeeded: number;
  requiresControllerForGuests: boolean;
}

export function GamepadDetector({
  guestSlotsNeeded,
  requiresControllerForGuests,
}: GamepadDetectorProps) {
  const [detectedNames, setDetectedNames] = useState<string[]>([]);
  const [supported, setSupported] = useState(true);
  const [manualPads, setManualPads] = useState<number | null>(null);

  useEffect(() => {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      setSupported(false);
      return;
    }

    const scan = () => {
      try {
        const pads = navigator.getGamepads().filter((p): p is Gamepad => Boolean(p && p.connected));
        setDetectedNames(pads.map((p) => p.id.split('(')[0]?.trim() || 'Controller'));
      } catch {
        setSupported(false);
      }
    };

    scan();
    window.addEventListener('gamepadconnected', scan);
    window.addEventListener('gamepaddisconnected', scan);
    return () => {
      window.removeEventListener('gamepadconnected', scan);
      window.removeEventListener('gamepaddisconnected', scan);
    };
  }, []);

  const activePads = manualPads !== null ? manualPads : detectedNames.length;
  const needed = Math.max(0, guestSlotsNeeded);
  const ready = !requiresControllerForGuests || activePads >= needed;

  return (
    <div className="mt-2 rounded border border-[var(--line-soft)] bg-[var(--bg-muted)] p-2.5 text-[11px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-bold text-[var(--ink)]">
          <GamepadIcon className="h-3.5 w-3.5" />
          실시간 컨트롤러 감지 (Gamepad API)
        </span>
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${ready ? 'badge-ok' : 'badge-warn'}`}>
          {ready
            ? `게스트 패드 OK (${activePads}/${needed})`
            : `패드 ${Math.max(0, needed - activePads)}대 추가 권장`}
        </span>
      </div>

      <p className="mt-1 text-[var(--ink-muted)]">
        {!supported
          ? '이 브라우저는 Gamepad API를 지원하지 않습니다. 아래 버튼으로 게스트 패드 수를 확인하세요.'
          : detectedNames.length > 0
          ? `감지됨: ${detectedNames.join(', ')}`
          : '연결된 패드 0대 감지 (USB/블루투스 패드를 연결하고 아무 버튼을 누르면 자동 인식됩니다)'}
      </p>

      <div className="mt-2 flex flex-wrap items-center gap-1">
        <span className="mr-1 font-semibold text-[var(--ink-muted)]">게스트 패드 시뮬레이션:</span>
        {[0, 1, 2, 3].map((n) => {
          const isSelected = manualPads === n;
          return (
            <button
              key={n}
              type="button"
              onClick={() => setManualPads(isSelected ? null : n)}
              aria-pressed={isSelected}
              className={`rounded border px-2 py-0.5 font-mono-num text-[10px] font-bold transition ${
                isSelected
                  ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--bg-table)]'
                  : 'border-[var(--line-soft)] bg-[var(--surface-ticket)] text-[var(--ink)] hover:border-[var(--ink)]'
              }`}
            >
              {n}대
            </button>
          );
        })}
      </div>
    </div>
  );
}
