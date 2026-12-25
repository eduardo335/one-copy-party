'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  BlockIcon,
  CardIcon,
  CheckIcon,
  CopyIcon,
  CrownIcon,
  ExternalIcon,
  GiftIcon,
  LaptopIcon,
  TicketIcon,
} from '@/components/icons/PartyIcons';
import { allocatePartySeats, formatKrw } from '@/lib/engine/seat-allocator';
import type { EnrichedGameRecord, InviteMode, PartySeatInput, SeatRole } from '@/lib/types';

type DeckFilter = 'ALL_FIT' | 'ZERO_OR_ONE' | 'TRAP' | 'ALL';

interface SavedSquadState {
  partySize: number;
  lowSpecRequired: boolean;
  names: string[];
  steamIds: string[];
  ownedMaps: Record<string, boolean>[];
}

const STORAGE_KEY = 'one-copy-party-squad-v1';

interface PartyLobbyClientProps {
  games: EnrichedGameRecord[];
  latestWeekStart: string;
  editionRev: string;
  initialGameKey?: string;
  initialSeats?: number;
  initialOwnersMask?: string;
  initialLowSpec?: boolean;
  compactMode?: boolean;
}

function inviteModeBadge(mode: InviteMode): { label: string; cls: string } {
  switch (mode) {
    case 'FREE_TO_PLAY':
      return { label: '전원 무료', cls: 'badge-ok' };
    case 'FRIENDS_PASS':
      return { label: '1명 구매 · Friend’s Pass', cls: 'badge-ok' };
    case 'REMOTE_PLAY_TOGETHER':
      return { label: '1명 구매 · Remote Play', cls: 'badge-ok' };
    case 'GIFT_COPY_BUNDLE':
      return { label: '1+1 선물 사본', cls: 'badge-warn' };
    default:
      return { label: '각자 구매', cls: 'badge-neutral' };
  }
}

function roleIcon(role: SeatRole) {
  switch (role) {
    case 'HOST_OWNER':
    case 'HOST_TO_BUY':
      return <CrownIcon className="h-4 w-4" />;
    case 'FREE_GUEST':
    case 'FREE_PLAYER':
      return <TicketIcon className="h-4 w-4" />;
    case 'BUY_HOST':
    case 'GIFT_RECIPIENT':
      return <GiftIcon className="h-4 w-4" />;
    case 'OWNER':
      return <CheckIcon className="h-4 w-4" />;
    case 'MUST_BUY':
      return <CardIcon className="h-4 w-4" />;
    case 'OVER_CAPACITY':
      return <BlockIcon className="h-4 w-4" />;
  }
}

function roleBadgeClass(role: SeatRole): string {
  switch (role) {
    case 'HOST_OWNER':
    case 'FREE_GUEST':
    case 'FREE_PLAYER':
    case 'GIFT_RECIPIENT':
    case 'OWNER':
      return 'badge-ok';
    case 'HOST_TO_BUY':
    case 'BUY_HOST':
      return 'badge-warn';
    case 'OVER_CAPACITY':
    case 'MUST_BUY':
      return 'badge-stop';
  }
}

function defaultNames(): string[] {
  return ['나', '친구 2', '친구 3', '친구 4', '친구 5', '친구 6'];
}

function defaultOwnedMaps(initialMask?: string, gameKey = 'overcooked-2'): Record<string, boolean>[] {
  const maps: Record<string, boolean>[] = Array.from({ length: 6 }, () => ({}));
  if (initialMask) {
    for (let i = 0; i < Math.min(6, initialMask.length); i++) {
      maps[i]![gameKey] = initialMask[i] === '1';
    }
  } else {
    // Default Friday-night scenario: Seat 1 owns Overcooked! 2 & It Takes Two
    maps[0]!['overcooked-2'] = true;
    maps[0]!['it-takes-two'] = true;
    maps[0]!['stardew-valley'] = true;
    maps[0]!['portal-2'] = true;
    maps[0]!['split-fiction'] = true;
  }
  return maps;
}

export function PartyLobbyClient({
  games,
  latestWeekStart,
  editionRev,
  initialGameKey = 'overcooked-2',
  initialSeats = 4,
  initialOwnersMask,
  initialLowSpec = false,
  compactMode = false,
}: PartyLobbyClientProps) {
  const safeInitialKey = games.some((g) => g.key === initialGameKey)
    ? initialGameKey
    : games[0]?.key ?? 'overcooked-2';

  const [partySize, setPartySize] = useState(Math.max(2, Math.min(6, initialSeats)));
  const [selectedGameKey, setSelectedGameKey] = useState(safeInitialKey);
  const [lowSpecRequired, setLowSpecRequired] = useState(initialLowSpec);
  const [names, setNames] = useState<string[]>(defaultNames);
  const [steamIds, setSteamIds] = useState<string[]>(() => Array(6).fill(''));
  const [ownedMaps, setOwnedMaps] = useState<Record<string, boolean>[]>(() =>
    defaultOwnedMaps(initialOwnersMask, safeInitialKey)
  );
  const [filter, setFilter] = useState<DeckFilter>('ALL');
  const [copiedMode, setCopiedMode] = useState<'idle' | 'invite' | 'link' | 'manual'>('idle');
  const [previewOpen, setPreviewOpen] = useState(false);

  // Steam profile import state
  const [steamOpen, setSteamOpen] = useState(false);
  const [steamTargetSeat, setSteamTargetSeat] = useState(0);
  const [steamInput, setSteamInput] = useState('');
  const [steamLoading, setSteamLoading] = useState(false);
  const [steamSlow, setSteamSlow] = useState(false);
  const [steamMessage, setSteamMessage] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const slowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Restore saved squad from localStorage when no explicit query mask was supplied
  useEffect(() => {
    if (initialOwnersMask) return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as Partial<SavedSquadState>;
      if (Array.isArray(saved.names) && saved.names.length === 6) setNames(saved.names);
      if (Array.isArray(saved.steamIds) && saved.steamIds.length === 6) setSteamIds(saved.steamIds);
      if (Array.isArray(saved.ownedMaps) && saved.ownedMaps.length === 6) {
        setOwnedMaps(saved.ownedMaps);
      }
      if (!compactMode && typeof saved.partySize === 'number' && saved.partySize >= 2 && saved.partySize <= 6) {
        setPartySize(saved.partySize);
      }
      if (typeof saved.lowSpecRequired === 'boolean') {
        setLowSpecRequired(saved.lowSpecRequired);
      }
    } catch {
      // Ignore storage errors
    }
  }, [initialOwnersMask, compactMode]);

  useEffect(() => {
    try {
      const state: SavedSquadState = { partySize, lowSpecRequired, names, steamIds, ownedMaps };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage errors
    }
  }, [partySize, lowSpecRequired, names, steamIds, ownedMaps]);

  const activeGame = useMemo(
    () => games.find((g) => g.key === selectedGameKey) ?? games[0]!,
    [games, selectedGameKey]
  );

  const seatsForGame = useMemo(
    (keyOverride?: string): PartySeatInput[] => {
      const key = keyOverride ?? activeGame.key;
      return Array.from({ length: partySize }, (_, idx) => ({
        id: `seat-${idx + 1}`,
        name: names[idx]?.trim() || (idx === 0 ? '나' : `친구 ${idx + 1}`),
        ownsGame: Boolean(ownedMaps[idx]?.[key]),
        source: steamIds[idx] ? 'steam' : 'manual',
      }));
    },
    [partySize, names, ownedMaps, activeGame.key, steamIds]
  );

  const allocation = useMemo(
    () => allocatePartySeats(activeGame, seatsForGame, { lowSpecRequired }),
    [activeGame, seatsForGame, lowSpecRequired]
  );

  // Pre-compute allocation for every game in the deck
  const gameAllocations = useMemo(() => {
    return games.map((g) => {
      const gSeats: PartySeatInput[] = Array.from({ length: partySize }, (_, idx) => ({
        id: `seat-${idx + 1}`,
        name: names[idx]?.trim() || (idx === 0 ? '나' : `친구 ${idx + 1}`),
        ownsGame: Boolean(ownedMaps[idx]?.[g.key]),
        source: steamIds[idx] ? 'steam' : 'manual',
      }));
      return {
        game: g,
        alloc: allocatePartySeats(g, gSeats, { lowSpecRequired }),
      };
    });
  }, [games, partySize, names, ownedMaps, steamIds, lowSpecRequired]);

  const filteredDeck = useMemo(() => {
    return gameAllocations.filter(({ game, alloc }) => {
      if (lowSpecRequired && game.lowSpecTier === 'HIGH' && !game.isLowSpecRecommended) {
        if (filter === 'ZERO_OR_ONE' || filter === 'ALL_FIT') return false;
      }
      if (filter === 'ALL_FIT') return alloc.canEveryonePlay;
      if (filter === 'ZERO_OR_ONE') return alloc.canEveryonePlay && alloc.copiesToBuy <= 1;
      if (filter === 'TRAP') return !alloc.canEveryonePlay;
      return true;
    });
  }, [gameAllocations, filter, lowSpecRequired]);

  function toggleSeatOwnership(seatIdx: number) {
    setOwnedMaps((prev) =>
      prev.map((m, idx) =>
        idx === seatIdx ? { ...m, [activeGame.key]: !m[activeGame.key] } : m
      )
    );
  }

  function applyPreset(kind: 'FOUR_ONE_OWNER' | 'TWO_FREE' | 'ALL_UNOWNED') {
    if (kind === 'FOUR_ONE_OWNER') {
      setPartySize(4);
      setOwnedMaps((prev) =>
        prev.map((m, idx) => ({ ...m, [activeGame.key]: idx === 0 }))
      );
    } else if (kind === 'TWO_FREE') {
      setPartySize(2);
      setSelectedGameKey('it-takes-two');
      setOwnedMaps((prev) =>
        prev.map((m, idx) => ({ ...m, 'it-takes-two': idx === 0 }))
      );
    } else {
      setOwnedMaps((prev) =>
        prev.map((m) => ({ ...m, [activeGame.key]: false }))
      );
    }
  }

  async function handleCopyInvite() {
    try {
      await navigator.clipboard.writeText(allocation.discordInviteText);
      setCopiedMode('invite');
      setTimeout(() => setCopiedMode('idle'), 2200);
    } catch {
      setCopiedMode('manual');
      setPreviewOpen(true);
    }
  }

  async function handleCopyShareLink() {
    const mask = Array.from({ length: partySize }, (_, i) => (ownedMaps[i]?.[activeGame.key] ? '1' : '0')).join('');
    const url = `${window.location.origin}/?game=${encodeURIComponent(
      activeGame.key
    )}&seats=${partySize}&owners=${mask}&lowspec=${lowSpecRequired ? '1' : '0'}&edition=${encodeURIComponent(
      editionRev
    )}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedMode('link');
      setTimeout(() => setCopiedMode('idle'), 2200);
    } catch {
      setCopiedMode('manual');
      setPreviewOpen(true);
    }
  }

  async function handleSteamImport(e: React.FormEvent) {
    e.preventDefault();
    if (!steamInput.trim()) return;
    setSteamLoading(true);
    setSteamSlow(false);
    setSteamMessage(null);
    slowTimerRef.current = setTimeout(() => setSteamSlow(true), 2000);

    try {
      const res = await fetch(`/api/steam/owned?id=${encodeURIComponent(steamInput.trim())}`);
      const data = (await res.json()) as {
        status?: string;
        matchedGameKeys?: string[];
        totalGamesCount?: number;
        message?: string;
      };
      if (data.status === 'OK' && Array.isArray(data.matchedGameKeys)) {
        const keySet = new Set(data.matchedGameKeys);
        setOwnedMaps((prev) =>
          prev.map((m, idx) => {
            if (idx !== steamTargetSeat) return m;
            const next = { ...m };
            for (const g of games) next[g.key] = keySet.has(g.key);
            return next;
          })
        );
        setSteamIds((prev) => prev.map((v, i) => (i === steamTargetSeat ? steamInput.trim() : v)));
        setSteamMessage({
          kind: 'ok',
          text: `${names[steamTargetSeat]} 좌석에 Steam 게임 ${data.totalGamesCount ?? 0}개 중 협동 목록 ${keySet.size}종 보유 반영 완료`,
        });
      } else if (data.status === 'PRIVATE_PROFILE') {
        setSteamMessage({
          kind: 'warn',
          text: data.message || '프로필이 비공개입니다. 아래 좌석에서 직접 보유 여부를 탭해 주세요.',
        });
      } else {
        setSteamMessage({
          kind: 'err',
          text: data.message || 'Steam 정보를 불러오지 못했습니다. 좌석에서 직접 체크해 주세요.',
        });
      }
    } catch {
      setSteamMessage({
        kind: 'err',
        text: '네트워크 오류로 Steam 조회에 실패했습니다. 아래 좌석에서 수동 체크로 바로 사용하세요.',
      });
    } finally {
      if (slowTimerRef.current) clearTimeout(slowTimerRef.current);
      setSteamLoading(false);
      setSteamSlow(false);
    }
  }

  const activeBadge = inviteModeBadge(activeGame.inviteMode);

  return (
    <div className={compactMode ? 'space-y-4' : 'grid gap-5 lg:grid-cols-[1.08fr_0.92fr] lg:items-start'}>
      {/* Left / Primary: Interactive Party Seat Table */}
      <section className="space-y-3" aria-label="오늘 밤 파티 좌석 테이블">
        {/* Controls strip */}
        <div className="ticket-frame p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#18181B]">오늘 모인 인원</span>
            <button
              type="button"
              onClick={() => setLowSpecRequired((v) => !v)}
              aria-pressed={lowSpecRequired}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-bold transition ${
                lowSpecRequired
                  ? 'border-[#18181B] bg-[#18181B] text-white'
                  : 'border-[#18181B]/30 bg-white text-[#52525B] hover:border-[#18181B] hover:text-[#18181B]'
              }`}
            >
              <LaptopIcon className="h-3.5 w-3.5" />
              저사양 노트북 포함
            </button>
          </div>

          <div className="mt-2 grid grid-cols-5 gap-1.5" role="group" aria-label="참여 인원 선택">
            {[2, 3, 4, 5, 6].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setPartySize(n)}
                aria-pressed={partySize === n}
                className={`rounded border-[1.5px] py-2 text-xs font-bold transition ${
                  partySize === n
                    ? 'border-[#18181B] bg-[#18181B] text-white'
                    : 'border-[#18181B]/30 bg-[#F4F1EA] text-[#18181B] hover:border-[#18181B]'
                }`}
              >
                {n}명
              </button>
            ))}
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => applyPreset('FOUR_ONE_OWNER')}
              className="rounded border border-[#18181B]/25 bg-white px-2 py-1 font-semibold text-[#18181B] hover:border-[#18181B]"
            >
              4인 · 1명 보유
            </button>
            <button
              type="button"
              onClick={() => applyPreset('TWO_FREE')}
              className="rounded border border-[#18181B]/25 bg-white px-2 py-1 font-semibold text-[#18181B] hover:border-[#18181B]"
            >
              2인 · 잇테이크투 0원
            </button>
            <button
              type="button"
              onClick={() => applyPreset('ALL_UNOWNED')}
              className="rounded border border-[#18181B]/25 bg-white px-2 py-1 font-semibold text-[#18181B] hover:border-[#18181B]"
            >
              전원 미보유
            </button>
            <button
              type="button"
              onClick={() => setSteamOpen((v) => !v)}
              className="ml-auto rounded border border-[#18181B] bg-[#F4F1EA] px-2 py-1 font-bold text-[#18181B] hover:bg-[#E4E4E7]"
            >
              {steamOpen ? 'Steam 연동 닫기' : 'Steam 보유 불러오기'}
            </button>
          </div>

          {steamOpen && (
            <form onSubmit={handleSteamImport} className="mt-3 space-y-2 border-t border-dashed border-[#A1A1AA] pt-3">
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="font-semibold text-[#52525B]">반영 좌석:</span>
                <select
                  value={steamTargetSeat}
                  onChange={(e) => setSteamTargetSeat(Number(e.target.value))}
                  aria-label="Steam 연동 대상 좌석"
                  className="rounded border border-[#18181B]/40 bg-white px-2 py-1 text-xs font-semibold text-[#18181B]"
                >
                  {Array.from({ length: partySize }, (_, i) => (
                    <option key={i} value={i}>
                      {names[i] || `친구 ${i + 1}`}
                    </option>
                  ))}
                </select>
                <span className="text-[#52525B]">공개 프로필 URL / SteamID64 / 커스텀 ID</span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={steamInput}
                  onChange={(e) => setSteamInput(e.target.value)}
                  placeholder="https://steamcommunity.com/id/... 또는 7656119..."
                  className="min-w-0 flex-1 rounded border border-[#18181B]/40 bg-white px-2.5 py-2 text-xs text-[#18181B] placeholder:text-[#71717A]"
                />
                <button
                  type="submit"
                  disabled={steamLoading}
                  className="shrink-0 rounded border-[1.5px] border-[#18181B] bg-[#18181B] px-3 py-2 text-xs font-bold text-white disabled:opacity-60"
                >
                  {steamLoading ? '조회 중' : '불러오기'}
                </button>
              </div>
              {steamSlow && (
                <p className="text-[11px] font-medium text-[#92400E]">
                  Steam 응답이 평소보다 느립니다. 계속 기다리거나 아래 좌석에서 직접 체크할 수 있습니다.
                </p>
              )}
              {steamMessage && (
                <p
                  role="status"
                  className={`rounded border px-2.5 py-1.5 text-[11px] font-medium ${
                    steamMessage.kind === 'ok'
                      ? 'badge-ok'
                      : steamMessage.kind === 'warn'
                      ? 'badge-warn'
                      : 'badge-stop'
                  }`}
                >
                  {steamMessage.text}
                </p>
              )}
            </form>
          )}
        </div>

        {/* Active Game Party Seat Ticket */}
        <article className="ticket-frame overflow-hidden">
          <div className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-start sm:p-4">
            <img
              src={activeGame.steam.headerImageUrl}
              alt={`${activeGame.displayNameKo} Steam 대표 이미지`}
              className="h-28 w-full shrink-0 rounded border border-[#18181B]/20 object-cover sm:h-24 sm:w-44"
            />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`rounded px-2 py-0.5 text-[11px] font-bold ${activeBadge.cls}`}>
                  {activeBadge.label}
                </span>
                <span className="rounded border border-[#18181B]/20 bg-[#F4F1EA] px-2 py-0.5 text-[11px] font-bold text-[#18181B]">
                  최대 {activeGame.maxPlayers}인
                </span>
                {activeGame.isLowSpecRecommended && (
                  <span className="badge-ok rounded px-2 py-0.5 text-[11px] font-bold">
                    저사양 추천
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h2 className="text-lg font-bold leading-tight text-[#18181B]">
                  {activeGame.displayNameKo}
                  <span className="ml-1.5 text-xs font-medium text-[#52525B]">
                    {activeGame.displayNameEn}
                  </span>
                </h2>
                <div className="font-mono-num text-right text-sm font-bold text-[#18181B]">
                  {activeGame.steam.isFree ? '무료' : formatKrw(activeGame.steam.priceKrw)}
                  {activeGame.steam.discountPercent > 0 && (
                    <span className="ml-1 rounded bg-[#18181B] px-1.5 py-0.5 text-[10px] text-white">
                      -{activeGame.steam.discountPercent}%
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#52525B]">
                <span className="font-mono-num">
                  {latestWeekStart}주 {activeGame.latestWeekMentions}/6 채널 · 8주 {activeGame.totalMentions8w}회
                </span>
                <a
                  href={activeGame.genrankUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 font-bold text-[#18181B] underline underline-offset-2"
                >
                  GenRank 원페이지
                  <ExternalIcon className="h-3 w-3" />
                </a>
                {!compactMode && (
                  <Link
                    href={`/games/${activeGame.key}`}
                    className="font-semibold text-[#52525B] underline underline-offset-2 hover:text-[#18181B]"
                  >
                    상세 규칙
                  </Link>
                )}
              </div>
            </div>
          </div>

          {/* Seat Assignments Grid */}
          <div className="ticket-divider bg-[#FAF9F6] px-3.5 py-3.5 sm:px-4">
            <div className="mb-2 flex items-center justify-between text-[11px]">
              <span className="font-bold text-[#18181B]">좌석을 탭해 보유/미보유 전환</span>
              <span className="text-[#52525B]">{partySize}석 배정 결과</span>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {allocation.seatAssignments.map((seat, idx) => (
                <button
                  key={seat.seatId}
                  type="button"
                  onClick={() => toggleSeatOwnership(idx)}
                  className={`flex flex-col items-start gap-1.5 rounded border-[1.5px] bg-white p-2.5 text-left transition hover:border-[#18181B] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#18181B] ${
                    seat.role === 'OVER_CAPACITY' ? 'border-[#E11D48] bg-[#FFF1F2]/60' : 'border-[#18181B]/30'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span className="truncate text-xs font-bold text-[#18181B]">{seat.name}</span>
                    <span className="text-[10px] font-semibold text-[#52525B]">
                      {seat.ownsGame ? '보유' : '미보유'}
                    </span>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-bold ${roleBadgeClass(
                      seat.role
                    )}`}
                  >
                    {roleIcon(seat.role)}
                    {seat.roleLabelKo}
                  </span>
                  <span className="font-mono-num text-[11px] font-semibold text-[#52525B]">
                    {seat.role === 'OVER_CAPACITY'
                      ? '세션 참여 불가'
                      : seat.additionalCostKrw > 0
                      ? `+${formatKrw(seat.additionalCostKrw)}`
                      : '₩0'}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Perforated Ticket-Stub Savings Receipt */}
          <div className="ticket-divider bg-white p-3.5 sm:p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <span
                  className={`inline-flex rounded px-2 py-0.5 text-xs font-bold ${
                    !allocation.canEveryonePlay
                      ? 'badge-stop'
                      : allocation.copiesToBuy === 0 || allocation.savedKrw > 0
                      ? 'badge-ok'
                      : 'badge-warn'
                  }`}
                >
                  {allocation.verdictBadgeKo}
                </span>
                <p className="text-xs leading-relaxed text-[#18181B]">{allocation.verdictSummaryKo}</p>
              </div>
              {allocation.savedKrw > 0 && (
                <div className="rounded bg-[#18181B] px-3 py-1.5 text-right text-[#F4F1EA]">
                  <p className="text-[10px] text-[#D4D4D8]">절약 금액</p>
                  <p className="font-mono-num text-base font-bold">-{formatKrw(allocation.savedKrw)}</p>
                </div>
              )}
            </div>

            <p className="mt-2.5 text-[11px] leading-relaxed text-[#52525B]">
              실행 방법: <strong className="text-[#18181B]">{activeGame.inviteNoteKo}</strong>
            </p>

            {allocation.controllerCaveatKo && (
              <p className="badge-warn mt-2 rounded px-2.5 py-1.5 text-[11px] font-medium">
                {allocation.controllerCaveatKo}
              </p>
            )}
            {allocation.lowSpecWarning && (
              <p className="badge-stop mt-2 rounded px-2.5 py-1.5 text-[11px] font-medium">
                저사양 노트북 주의: 고사양 게임입니다. 위 필터에서 저사양 추천 게임을 확인하세요.
              </p>
            )}

            {/* Quick contrast jump for AI #1 trap */}
            {!compactMode && partySize >= 3 && activeGame.key !== 'it-takes-two' && (
              <div className="mt-2.5 flex items-center justify-between gap-2 rounded border border-[#E11D48]/35 bg-[#FFF1F2] px-2.5 py-1.5 text-[11px] text-[#9F1239]">
                <span>AI 1위 잇 테이크 투는 {partySize}명이 함께 할 수 없습니다.</span>
                <button
                  type="button"
                  onClick={() => setSelectedGameKey('it-takes-two')}
                  className="shrink-0 font-bold underline underline-offset-2"
                >
                  좌석 확인
                </button>
              </div>
            )}

            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <button
                type="button"
                onClick={handleCopyInvite}
                className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded border-[1.5px] border-[#18181B] bg-[#18181B] px-3 py-2.5 text-xs font-bold text-white hover:bg-[#27272A]"
              >
                <CopyIcon className="h-3.5 w-3.5" />
                {copiedMode === 'invite' ? '소집장 복사 완료' : '디스코드 소집장 복사'}
              </button>
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="inline-flex items-center justify-center gap-1 rounded border-[1.5px] border-[#18181B] bg-white px-2.5 py-2 text-xs font-bold text-[#18181B] hover:bg-[#F4F1EA]"
              >
                {copiedMode === 'link' ? '링크 복사됨' : '파티 링크'}
              </button>
              <a
                href={activeGame.steamStoreUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1 rounded border-[1.5px] border-[#18181B] bg-white px-2.5 py-2 text-xs font-bold text-[#18181B] hover:bg-[#F4F1EA]"
              >
                Steam
                <ExternalIcon className="h-3 w-3" />
              </a>
            </div>

            {copiedMode === 'manual' && (
              <p role="alert" className="mt-2 text-[11px] font-medium text-[#9F1239]">
                자동 복사가 제한되었습니다. 아래 문구를 직접 선택해 복사하세요.
              </p>
            )}

            <details
              open={previewOpen}
              onToggle={(e) => setPreviewOpen(e.currentTarget.open)}
              className="mt-2.5 rounded border border-[#18181B]/20 bg-[#F4F1EA]/70"
            >
              <summary className="cursor-pointer list-none px-2.5 py-1.5 text-[11px] font-semibold text-[#52525B] hover:text-[#18181B]">
                소집장 문구 {previewOpen ? '접기' : '미리보기 / 직접 선택'}
              </summary>
              <div className="border-t border-[#18181B]/10 p-2">
                <textarea
                  readOnly
                  rows={7}
                  value={allocation.discordInviteText}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="디스코드 소집장 문구"
                  className="w-full rounded border border-[#18181B]/25 bg-white p-2 font-mono-num text-[11px] leading-relaxed text-[#18181B]"
                />
              </div>
            </details>
          </div>
        </article>
      </section>

      {/* Right / Secondary: Game Selector Deck */}
      {!compactMode && (
        <section className="space-y-3" aria-label="GenRank 협동게임 선택 목록">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#18181B]">
              AI 추천 협동게임 ({filteredDeck.length}/{games.length})
            </h2>
            <div className="flex flex-wrap gap-1 text-[11px]" role="group" aria-label="게임 필터">
              {(
                [
                  ['ALL', '전체'],
                  ['ZERO_OR_ONE', '추가 0~1개'],
                  ['ALL_FIT', '전원 가능'],
                  ['TRAP', '정원 초과'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  aria-pressed={filter === key}
                  className={`rounded border px-2 py-1 font-bold transition ${
                    filter === key
                      ? 'border-[#18181B] bg-[#18181B] text-white'
                      : 'border-[#18181B]/25 bg-white text-[#52525B] hover:border-[#18181B] hover:text-[#18181B]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filteredDeck.length === 0 ? (
            <div className="ticket-frame p-5 text-center text-xs text-[#52525B]">
              <p className="font-bold text-[#18181B]">조건에 맞는 게임이 없습니다.</p>
              <p className="mt-1">현재 인원({partySize}명)과 필터 조건을 만족하는 게임을 찾지 못했습니다.</p>
              <button
                type="button"
                onClick={() => {
                  setFilter('ALL');
                  setLowSpecRequired(false);
                }}
                className="mt-3 rounded border-[1.5px] border-[#18181B] bg-[#18181B] px-3 py-1.5 font-bold text-white"
              >
                필터 초기화
              </button>
            </div>
          ) : (
            <div className="max-h-[760px] space-y-2 overflow-y-auto pr-0.5">
              {filteredDeck.map(({ game, alloc }) => {
                const selected = game.key === activeGame.key;
                const badge = inviteModeBadge(game.inviteMode);
                return (
                  <div
                    key={game.key}
                    className={`ticket-frame p-2.5 transition ${
                      selected ? 'ring-2 ring-[#18181B] ring-offset-1 ring-offset-[#F4F1EA]' : 'hover:border-[#18181B]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedGameKey(game.key)}
                      className="flex w-full items-start gap-2.5 text-left"
                    >
                      <img
                        src={game.steam.headerImageUrl}
                        alt=""
                        loading="lazy"
                        className="h-14 w-24 shrink-0 rounded border border-[#18181B]/15 object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <span className="truncate text-sm font-bold text-[#18181B]">
                            {game.displayNameKo}
                          </span>
                          <span className="font-mono-num shrink-0 text-xs font-bold text-[#18181B]">
                            {game.steam.isFree ? '무료' : formatKrw(game.steam.priceKrw)}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              !alloc.canEveryonePlay
                                ? 'badge-stop'
                                : alloc.copiesToBuy === 0
                                ? 'badge-ok'
                                : alloc.savedKrw > 0
                                ? 'badge-ok'
                                : 'badge-neutral'
                            }`}
                          >
                            {!alloc.canEveryonePlay
                              ? `최대 ${game.maxPlayers}인 (초과)`
                              : alloc.copiesToBuy === 0
                              ? '추가 0개'
                              : `추가 ${alloc.copiesToBuy}개`}
                          </span>
                          <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                            {game.inviteMode === 'FRIENDS_PASS'
                              ? 'Friend’s Pass'
                              : game.inviteMode === 'REMOTE_PLAY_TOGETHER'
                              ? 'Remote Play'
                              : game.inviteMode === 'GIFT_COPY_BUNDLE'
                              ? '1+1 선물'
                              : game.inviteMode === 'FREE_TO_PLAY'
                              ? '무료'
                              : '개별 구매'}
                          </span>
                          {game.isLowSpecRecommended && (
                            <span className="rounded border border-[#059669]/50 bg-[#ECFDF5] px-1.5 py-0.5 text-[10px] font-semibold text-[#065F46]">
                              저사양
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#18181B]/10 pt-1.5 text-[11px] text-[#52525B]">
                      <span className="font-mono-num">
                        8주 {game.totalMentions8w}회 · 최근 {game.latestWeekMentions}/6
                      </span>
                      <div className="flex items-center gap-2.5">
                        <a
                          href={game.genrankUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 font-semibold text-[#18181B] underline underline-offset-2"
                        >
                          GenRank
                          <ExternalIcon className="h-2.5 w-2.5" />
                        </a>
                        <Link
                          href={`/games/${game.key}`}
                          className="font-semibold text-[#52525B] underline underline-offset-2 hover:text-[#18181B]"
                        >
                          상세
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
