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

  const localCount = detectedNames.length;
  const friendsCount = Math.max(0, guestSlotsNeeded);

  return (
    <div className="space-y-1.5 rounded border border-[var(--line-soft)] bg-[var(--bg-muted)] p-2.5 text-[11px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-bold text-[var(--ink)]">
          <GamepadIcon className="h-3.5 w-3.5" />
          내 기기 컨트롤러 확인 (Gamepad API)
        </span>
        <span
          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
            !supported
              ? 'badge-neutral'
              : localCount > 0
              ? 'badge-ok'
              : 'badge-neutral'
          }`}
        >
          {!supported ? '브라우저 미지원' : `내 기기 패드 ${localCount}대 감지`}
        </span>
      </div>

      <p className="text-[var(--ink-muted)] leading-relaxed">
        {!supported
          ? '이 브라우저는 컨트롤러 자동 감지를 지원하지 않습니다.'
          : localCount > 0
          ? `감지된 장치: ${detectedNames.join(', ')}`
          : '현재 브라우저에 연결된 패드가 없습니다. USB/블루투스 패드 연결 후 아무 버튼을 누르면 자동 감지됩니다.'}
      </p>

      {friendsCount > 0 && (
        <p className="border-t border-dashed border-[var(--line-soft)] pt-1.5 text-[var(--ink-muted)]">
          {requiresControllerForGuests
            ? `원격 친구 ${friendsCount}명의 패드 준비 상태는 여기서 알 수 없습니다. 위 [실시간 탑승 티켓 발급] 링크를 보내 각자 기기에서 확인하세요.`
            : `이 게임은 친구 ${friendsCount}명이 키보드·마우스로도 합류할 수 있습니다.`}
        </p>
      )}
    </div>
  );
}
