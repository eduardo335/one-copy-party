'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CheckIcon,
  CopyIcon,
  CrownIcon,
  ExternalIcon,
  GamepadIcon,
  TicketIcon,
} from '@/components/icons/PartyIcons';
import { buildLiveRoomInviteText, describePadStatus } from '@/lib/engine/room-utils';
import { formatKrw } from '@/lib/engine/seat-allocator';
import type {
  EnrichedGameRecord,
  LivePadStatus,
  LivePartyRoom,
  SeatAllocationResult,
} from '@/lib/types';

interface LiveRoomClientProps {
  initialRoom: LivePartyRoom;
  initialGame: EnrichedGameRecord;
  initialAllocation: SeatAllocationResult;
  initialSeatParam?: number;
}

const POLL_INTERVAL_MS = 15_000;
const POLL_MAX_DURATION_MS = 10 * 60 * 1000;
const POLL_MAX_ATTEMPTS = 40;

export function LiveRoomClient({
  initialRoom,
  initialGame,
  initialAllocation,
  initialSeatParam,
}: LiveRoomClientProps) {
  const [room, setRoom] = useState(initialRoom);
  const [game, setGame] = useState(initialGame);
  const [allocation, setAllocation] = useState(initialAllocation);

  const defaultSeat =
    typeof initialSeatParam === 'number' &&
    initialSeatParam >= 0 &&
    initialSeatParam < initialRoom.partySize
      ? initialSeatParam
      : Math.max(
          0,
          initialRoom.seats.findIndex((s) => !s.joined)
        );

  const [selectedSeat, setSelectedSeat] = useState(defaultSeat);
  const [nickname, setNickname] = useState(initialRoom.seats[defaultSeat]?.nickname ?? '친구');
  const [ownsGame, setOwnsGame] = useState(initialRoom.seats[defaultSeat]?.ownsGame ?? false);
  const [manualPadChoice, setManualPadChoice] = useState<'manual_yes' | 'manual_no' | 'unknown'>(
    initialRoom.seats[defaultSeat]?.padStatus === 'manual_yes' ||
      initialRoom.seats[defaultSeat]?.padStatus === 'manual_no'
      ? initialRoom.seats[defaultSeat].padStatus
      : 'unknown'
  );
  const [detectedPads, setDetectedPads] = useState(0);
  const [gamepadSupported, setGamepadSupported] = useState(true);
  const [myClaimedSeat, setMyClaimedSeat] = useState<number | null>(null);

  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(
    null
  );
  const [pollError, setPollError] = useState<string | null>(null);
  const [pollPausedNote, setPollPausedNote] = useState<string | null>(null);
  const [copied, setCopied] = useState<'idle' | 'link' | 'discord'>('idle');

  const pollStartedAtRef = useRef<number>(Date.now());
  const pollCountRef = useRef<number>(0);
  const pollStoppedRef = useRef<boolean>(false);

  // Detect THIS visitor's own physical controllers via Gamepad API
  useEffect(() => {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      setGamepadSupported(false);
      return;
    }
    const scan = () => {
      try {
        const pads = navigator.getGamepads().filter((p): p is Gamepad => Boolean(p && p.connected));
        setDetectedPads(Math.min(4, pads.length));
      } catch {
        setGamepadSupported(false);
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

  function selectSeat(idx: number) {
    setSelectedSeat(idx);
    const s = room.seats[idx];
    if (!s) return;
    setNickname(s.nickname);
    setOwnsGame(s.ownsGame);
    setManualPadChoice(
      s.padStatus === 'manual_yes' || s.padStatus === 'manual_no' ? s.padStatus : 'unknown'
    );
    setStatusMessage(null);
  }

  const refreshRoom = useCallback(async (fromPoll = false) => {
    if (!fromPoll) setRefreshing(true);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(room.code)}`, { cache: 'no-store' });
      if (res.status === 410 || res.status === 404 || res.status === 503) {
        pollStoppedRef.current = true;
        setPollError(
          res.status === 410
            ? '이 파티 티켓은 유효 기간이 지나 만료되었습니다. 자동 갱신을 중지했습니다.'
            : res.status === 404
            ? '파티 티켓을 찾을 수 없어 자동 갱신을 중지했습니다.'
            : '저장소 응답이 지연되어 자동 갱신을 잠시 멈췄습니다. 수동 새로고침을 눌러 주세요.'
        );
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as {
        room: LivePartyRoom;
        game: EnrichedGameRecord;
        allocation: SeatAllocationResult;
      };
      setRoom(data.room);
      setGame(data.game);
      setAllocation(data.allocation);
      setPollError(null);
    } catch {
      if (!fromPoll) {
        setStatusMessage({ kind: 'err', text: '네트워크 오류로 상태를 새로고침하지 못했습니다.' });
      }
    } finally {
      if (!fromPoll) setRefreshing(false);
    }
  }, [room.code]);

  // Bounded polling with refs so updates NEVER reset the 10-minute / 40-attempt cap
  useEffect(() => {
    pollStartedAtRef.current = Date.now();
    pollCountRef.current = 0;
    pollStoppedRef.current = false;

    const timer = setInterval(() => {
      if (pollStoppedRef.current) {
        clearInterval(timer);
        return;
      }
      const elapsed = Date.now() - pollStartedAtRef.current;
      if (elapsed >= POLL_MAX_DURATION_MS || pollCountRef.current >= POLL_MAX_ATTEMPTS) {
        pollStoppedRef.current = true;
        clearInterval(timer);
        setPollPausedNote('절약을 위해 자동 갱신이 종료되었습니다. 최신 상태는 [새로고침]을 눌러 확인하세요.');
        return;
      }
      if (document.visibilityState === 'visible') {
        pollCountRef.current += 1;
        void refreshRoom(true);
      }
    }, POLL_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [room.code, refreshRoom]);

  async function handleCheckIn(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatusMessage(null);

    const padStatus: LivePadStatus = detectedPads > 0 ? 'detected' : manualPadChoice;
    const detectedCount = detectedPads > 0 ? Math.max(1, detectedPads) : 0;

    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(room.code)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seatIndex: selectedSeat,
          nickname: nickname.trim() || `친구 ${selectedSeat + 1}`,
          joined: true,
          ownsGame,
          padStatus,
          detectedPadCount: detectedCount,
        }),
      });
      const data = (await res.json()) as {
        room?: LivePartyRoom;
        game?: EnrichedGameRecord;
        allocation?: SeatAllocationResult;
        error?: string;
      };
      if (res.status === 409) {
        await refreshRoom(false);
        setStatusMessage({
          kind: 'warn',
          text: data.error || '다른 친구와 동시에 저장되어 충돌했습니다. 최신 상태를 반영했으니 다시 눌러 주세요.',
        });
        return;
      }
      if (!res.ok || !data.room || !data.allocation || !data.game) {
        setStatusMessage({ kind: 'err', text: data.error || '좌석 저장에 실패했습니다.' });
        return;
      }
      setRoom(data.room);
      setGame(data.game);
      setAllocation(data.allocation);
      setMyClaimedSeat(selectedSeat);
      setStatusMessage({
        kind: 'ok',
        text:
          data.allocation.canEveryonePlay && data.allocation.smartAdditionalCostKrw === 0 && ownsGame
            ? '탑승 완료! 보유 확인으로 방 전체 추가 결제액이 ₩0이 되었습니다.'
            : '좌석 탑승 정보가 반영되었습니다.',
      });
    } catch {
      setStatusMessage({ kind: 'err', text: '네트워크 오류로 저장하지 못했습니다.' });
    } finally {
      setSaving(false);
    }
  }

  const joinedCount = room.seats.slice(0, room.partySize).filter((s) => s.joined).length;
  const hostSeat = allocation.seatAssignments.find(
    (s) => s.role === 'HOST_OWNER' || s.role === 'HOST_TO_BUY' || s.role === 'BUY_HOST'
  );
  const nextUnjoinedSeat = room.seats.findIndex((s) => !s.joined);
  const friendTabUrl =
    nextUnjoinedSeat >= 0
      ? `/room/${room.code}?as=${nextUnjoinedSeat + 1}`
      : `/room/${room.code}?as=2`;
  const selectedSeatObj = room.seats[selectedSeat];
  const selectedSeatTakenByOther =
    Boolean(selectedSeatObj?.joined) && myClaimedSeat !== selectedSeat;

  async function copyShareLink() {
    const url = `${window.location.origin}/room/${room.code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied('link');
      setTimeout(() => setCopied('idle'), 2000);
    } catch {
      // Fallback noop
    }
  }

  async function copyDiscordSummary() {
    const url = `${window.location.origin}/room/${room.code}`;
    const text = buildLiveRoomInviteText(room, game, allocation, url);
    try {
      await navigator.clipboard.writeText(text);
      setCopied('discord');
      setTimeout(() => setCopied('idle'), 2000);
    } catch {
      // Fallback noop
    }
  }

  const expiresDate = new Date(room.expiresAt).toLocaleString('ko-KR', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
        <Link href="/" className="font-bold text-[var(--ink)] underline underline-offset-2">
          ← AI 좌석 재배정 화면으로
        </Link>
        <span className="font-mono-num">
          방 코드 {room.code.toUpperCase()} · {expiresDate} 만료
        </span>
      </div>

      {pollError && (
        <p role="alert" className="badge-stop rounded-lg px-3.5 py-2 text-xs font-bold">
          {pollError}
        </p>
      )}
      {!pollError && pollPausedNote && (
        <p role="status" className="badge-neutral rounded-lg px-3.5 py-2 text-xs font-semibold">
          {pollPausedNote}
        </p>
      )}

      {/* Live Shared Ticket */}
      <section className="ticket-frame overflow-hidden" aria-label="실시간 협동게임 탑승 티켓">
        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <img
                src={game.steam.headerImageUrl}
                alt={`${game.displayNameKo} Steam 대표 이미지`}
                className="h-14 w-24 shrink-0 rounded border border-[var(--line-soft)] object-cover sm:h-20 sm:w-36"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="badge-ok rounded px-1.5 py-0.5 font-mono-num text-[10px] font-bold">
                    {joinedCount}/{room.partySize}명 탑승
                  </span>
                  <span className="rounded border border-[var(--line-soft)] bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--ink)]">
                    최대 {game.maxPlayers}인
                  </span>
                </div>
                <h1 className="font-display mt-1 text-2xl leading-tight text-[var(--ink)] sm:text-3xl">
                  {game.displayNameKo}
                </h1>
                <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                  Steam {game.steam.isFree ? '무료' : formatKrw(game.steam.priceKrw)} ·{' '}
                  <a
                    href={game.genrankUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[var(--ink)] underline underline-offset-2"
                  >
                    GenRank ↗
                  </a>
                </p>
              </div>
            </div>

            <div className="shrink-0 rounded-lg bg-[var(--accent-invert-bg)] px-3.5 py-2.5 text-right text-[var(--accent-invert-fg)]">
              <p className="text-[10px] opacity-80">
                {!allocation.canEveryonePlay ? '정원 상태' : '현재 방 결제 총액'}
              </p>
              <p className="font-mono-num text-2xl font-bold leading-tight">
                {!allocation.canEveryonePlay
                  ? `초과 ${allocation.overflowCount}명`
                  : formatKrw(allocation.smartAdditionalCostKrw)}
              </p>
              <p className="font-mono-num text-[10px] opacity-85">
                {!allocation.canEveryonePlay
                  ? `최대 ${game.maxPlayers}인 게임`
                  : allocation.smartAdditionalCostKrw === 0
                  ? '추가 구매 ₩0 · 바로 실행!'
                  : `1/N 인당 ${formatKrw(allocation.dutchPaySplit.basePerPersonKrw)}`}
              </p>
            </div>
          </div>

          {!allocation.canEveryonePlay ? (
            <div className="badge-stop mt-3 rounded-lg px-3.5 py-2.5 text-xs font-bold">
              이 게임은 최대 {game.maxPlayers}인까지 가능해 {room.partySize}명이 모두 참여할 수 없습니다. 새 게임을 선택해 주세요.
            </div>
          ) : (
            allocation.smartAdditionalCostKrw === 0 &&
            allocation.ownerCount > 0 &&
            hostSeat && (
              <div className="badge-ok mt-3 rounded-lg px-3.5 py-2.5 text-xs font-bold">
                {hostSeat.name}님이 게임을 보유하고 있어 {formatKrw(allocation.unitPriceKrw)} → ₩0으로 바뀌었습니다!{' '}
                {hostSeat.name}님이 호스트로 실행하고 나머지는 무료로 합류합니다.
              </div>
            )
          )}

          {allocation.canEveryonePlay &&
            allocation.copiesToBuy > 0 &&
            allocation.dutchPaySplit.remainderKrw > 0 && (
              <p className="mt-2 font-mono-num text-xs text-[var(--ink-muted)]">
                정산 상세: {allocation.dutchPaySplit.summaryKo}
              </p>
            )}
        </div>

        {/* Seat Board */}
        <div className="ticket-tear-divider bg-[var(--bg-muted)] p-4 sm:p-5">
          <div className="mb-2 flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[var(--ink)]">실시간 좌석 현황</span>
            <button
              type="button"
              onClick={() => void refreshRoom(false)}
              disabled={refreshing}
              className="rounded border border-[var(--line-soft)] bg-[var(--surface-ticket)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink)] hover:border-[var(--ink)] disabled:opacity-60"
            >
              {refreshing ? '갱신 중…' : '새로고침'}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {room.seats.slice(0, room.partySize).map((seat, idx) => {
              const assign = allocation.seatAssignments[idx];
              const padInfo = describePadStatus(seat.padStatus, seat.detectedPadCount);
              const isSelected = idx === selectedSeat;
              return (
                <button
                  key={seat.seatIndex}
                  type="button"
                  onClick={() => selectSeat(idx)}
                  className={`flex flex-col gap-1.5 rounded-lg border-[1.5px] bg-[var(--surface-ticket)] p-3 text-left transition ${
                    isSelected
                      ? 'border-[var(--ink)] ring-2 ring-[var(--ink)] ring-offset-1 ring-offset-[var(--bg-muted)]'
                      : 'border-[var(--line-soft)] hover:border-[var(--ink)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--ink)]">
                      {assign?.role === 'HOST_OWNER' || assign?.role === 'HOST_TO_BUY' ? (
                        <CrownIcon className="h-3.5 w-3.5" />
                      ) : (
                        <TicketIcon className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                      )}
                      {seat.nickname}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        seat.joined ? 'badge-ok' : 'badge-neutral'
                      }`}
                    >
                      {seat.joined ? '탑승 완료' : '대기 중'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span
                      className={`rounded px-1.5 py-0.5 font-bold ${
                        seat.ownsGame ? 'badge-ok' : 'badge-neutral'
                      }`}
                    >
                      {seat.ownsGame ? '보유 확인' : '미보유'}
                    </span>
                    {assign && (
                      <span className="rounded border border-[var(--line-soft)] bg-[var(--bg-muted)] px-1.5 py-0.5 font-semibold text-[var(--ink)]">
                        {assign.roleLabelKo}
                      </span>
                    )}
                    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-bold ${padInfo.cls}`}>
                      <GamepadIcon className="h-3 w-3" />
                      {padInfo.label}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Check-in Panel */}
      <form onSubmit={handleCheckIn} className="ticket-frame space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[var(--ink)]">
            내 좌석 받기 — {selectedSeat + 1}번 좌석 ({room.seats[selectedSeat]?.nickname})
          </h2>
          <span className="text-[11px] text-[var(--ink-muted)]">
            개인 Steam ID/라이브러리는 저장하지 않습니다
          </span>
        </div>

        {selectedSeatTakenByOther && (
          <p className="badge-warn rounded px-3 py-2 text-[11px] font-semibold">
            이미 탑승 완료된 좌석입니다. 본인 좌석을 수정하는 게 아니라면 위에서 &lsquo;대기 중&rsquo;인 다른 좌석을 선택해 주세요.
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1 text-xs">
            <span className="font-bold text-[var(--ink)]">1. 닉네임</span>
            <input
              type="text"
              maxLength={20}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder={`친구 ${selectedSeat + 1}`}
              className="w-full rounded border-[1.5px] border-[var(--line-soft)] bg-[var(--bg-muted)] px-3 py-2 text-xs text-[var(--ink)] focus:border-[var(--ink)] focus:outline-none"
            />
          </label>

          <div className="space-y-1 text-xs">
            <span className="font-bold text-[var(--ink)]">2. 이 게임을 이미 갖고 있나요?</span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setOwnsGame(true)}
                aria-pressed={ownsGame}
                className={`flex-1 rounded border-[1.5px] py-2 font-bold transition ${
                  ownsGame
                    ? 'border-[var(--ok-line)] bg-[var(--ok-bg)] text-[var(--ok-fg)]'
                    : 'border-[var(--line-soft)] bg-[var(--bg-muted)] text-[var(--ink)]'
                }`}
              >
                이미 보유 중
              </button>
              <button
                type="button"
                onClick={() => setOwnsGame(false)}
                aria-pressed={!ownsGame}
                className={`flex-1 rounded border-[1.5px] py-2 font-bold transition ${
                  !ownsGame
                    ? 'border-[var(--ink)] bg-[var(--accent-invert-bg)] text-[var(--accent-invert-fg)]'
                    : 'border-[var(--line-soft)] bg-[var(--bg-muted)] text-[var(--ink)]'
                }`}
              >
                미보유
              </button>
            </div>
          </div>
        </div>

        <div className="space-y-1.5 text-xs">
          <span className="font-bold text-[var(--ink)]">3. 내 기기 컨트롤러 준비</span>
          {detectedPads > 0 ? (
            <p className="badge-ok inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[11px] font-bold">
              <GamepadIcon className="h-3.5 w-3.5" />
              내 기기 패드 {detectedPads}대 자동 감지됨 (Gamepad API 실측)
            </p>
          ) : (
            <div className="space-y-1.5">
              <p className="text-[11px] text-[var(--ink-muted)]">
                {gamepadSupported
                  ? '현재 브라우저에서 감지된 패드 0대 — 수동으로 선택할 수 있습니다.'
                  : '이 브라우저는 Gamepad API를 지원하지 않아 수동 선택만 가능합니다.'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['manual_yes', '패드 있음 (수동)'],
                    ['manual_no', '키보드만 있음 (수동)'],
                    ['unknown', '미확인'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setManualPadChoice(val)}
                    aria-pressed={manualPadChoice === val}
                    className={`rounded border px-2.5 py-1.5 text-[11px] font-bold transition ${
                      manualPadChoice === val
                        ? 'border-[var(--ink)] bg-[var(--accent-invert-bg)] text-[var(--accent-invert-fg)]'
                        : 'border-[var(--line-soft)] bg-[var(--bg-muted)] text-[var(--ink)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded border-[1.5px] border-[var(--ink)] bg-[var(--accent-invert-bg)] px-4 py-2.5 text-xs font-bold text-[var(--accent-invert-fg)] hover:opacity-90 disabled:opacity-60 sm:flex-none"
          >
            <CheckIcon className="h-3.5 w-3.5" />
            {saving ? '반영 중…' : '내 좌석 탑승 확인'}
          </button>
          <button
            type="button"
            onClick={() => void copyShareLink()}
            className="inline-flex items-center gap-1 rounded border-[1.5px] border-[var(--ink)] bg-[var(--surface-ticket)] px-3 py-2.5 text-xs font-bold text-[var(--ink)] hover:bg-[var(--bg-muted)]"
          >
            <CopyIcon className="h-3.5 w-3.5" />
            {copied === 'link' ? '링크 복사됨' : '친구 초대 링크 복사'}
          </button>
          <button
            type="button"
            onClick={() => void copyDiscordSummary()}
            className="inline-flex items-center gap-1 rounded border border-[var(--line-soft)] bg-[var(--bg-muted)] px-3 py-2.5 text-xs font-bold text-[var(--ink)] hover:border-[var(--ink)]"
          >
            {copied === 'discord' ? '복사됨' : '디스코드 현황 복사'}
          </button>
          <a
            href={friendTabUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded border border-[var(--line-soft)] bg-[var(--surface-ticket)] px-3 py-2.5 text-xs font-semibold text-[var(--ink-muted)] hover:border-[var(--ink)] hover:text-[var(--ink)]"
          >
            친구 시점으로 열기
            <ExternalIcon className="h-3 w-3" />
          </a>
        </div>

        {statusMessage && (
          <p
            role="status"
            className={`rounded px-3 py-2 text-xs font-bold ${
              statusMessage.kind === 'ok'
                ? 'badge-ok'
                : statusMessage.kind === 'warn'
                ? 'badge-warn'
                : 'badge-stop'
            }`}
          >
            {statusMessage.text}
          </p>
        )}
      </form>
    </div>
  );
}
