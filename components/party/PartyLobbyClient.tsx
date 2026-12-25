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
  FlameIcon,
  GiftIcon,
  LaptopIcon,
  TicketIcon,
} from '@/components/icons/PartyIcons';
import { GamepadDetector } from '@/components/party/GamepadDetector';
import { allocatePartySeats, formatKrw } from '@/lib/engine/seat-allocator';
import type {
  EnrichedGameRecord,
  InviteMode,
  OneCopyDeal,
  PartySeatInput,
  SeatRole,
} from '@/lib/types';

type DeckFilter = 'ALL' | 'ZERO_OR_ONE' | 'UNPLAYED' | 'ALL_FIT' | 'TRAP';

interface SavedSquadState {
  partySize: number;
  lowSpecRequired: boolean;
  names: string[];
  steamIds: string[];
  ownedMaps: Record<string, boolean>[];
  playedKeys: string[];
}

const STORAGE_KEY = 'one-copy-party-squad-v1';

interface PartyLobbyClientProps {
  games: EnrichedGameRecord[];
  cheapestDeals?: OneCopyDeal[];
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
      return <CrownIcon className="h-3.5 w-3.5" />;
    case 'FREE_GUEST':
    case 'FREE_PLAYER':
      return <TicketIcon className="h-3.5 w-3.5" />;
    case 'BUY_HOST':
    case 'GIFT_RECIPIENT':
      return <GiftIcon className="h-3.5 w-3.5" />;
    case 'OWNER':
      return <CheckIcon className="h-3.5 w-3.5" />;
    case 'MUST_BUY':
      return <CardIcon className="h-3.5 w-3.5" />;
    case 'OVER_CAPACITY':
      return <BlockIcon className="h-3.5 w-3.5" />;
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
  cheapestDeals = [],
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
  const [playedKeys, setPlayedKeys] = useState<string[]>([]);
  const [filter, setFilter] = useState<DeckFilter>('ALL');
  const [copiedMode, setCopiedMode] = useState<'idle' | 'invite' | 'link' | 'manual'>('idle');
  const [receiptOpen, setReceiptOpen] = useState(false);

  // Steam profile import state
  const [steamOpen, setSteamOpen] = useState(false);
  const [steamTargetSeat, setSteamTargetSeat] = useState(0);
  const [steamInput, setSteamInput] = useState('');
  const [steamLoading, setSteamLoading] = useState(false);
  const [steamSlow, setSteamSlow] = useState(false);
  const [steamMessage, setSteamMessage] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const slowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
      if (Array.isArray(saved.playedKeys)) {
        setPlayedKeys(saved.playedKeys.filter((k): k is string => typeof k === 'string'));
      }
      if (!compactMode && typeof saved.partySize === 'number' && saved.partySize >= 2 && saved.partySize <= 6) {
        setPartySize(saved.partySize);
      }
      if (typeof saved.lowSpecRequired === 'boolean') {
        setLowSpecRequired(saved.lowSpecRequired);
      }
    } catch {
      // Ignore storage restrictions
    }
  }, [initialOwnersMask, compactMode]);

  useEffect(() => {
    try {
      const state: SavedSquadState = {
        partySize,
        lowSpecRequired,
        names,
        steamIds,
        ownedMaps,
        playedKeys,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage restrictions
    }
  }, [partySize, lowSpecRequired, names, steamIds, ownedMaps, playedKeys]);

  const activeGame = useMemo(
    () => games.find((g) => g.key === selectedGameKey) ?? games[0]!,
    [games, selectedGameKey]
  );

  const seatsForGame = useMemo((): PartySeatInput[] => {
    return Array.from({ length: partySize }, (_, idx) => ({
      id: `seat-${idx + 1}`,
      name: names[idx]?.trim() || (idx === 0 ? '나' : `친구 ${idx + 1}`),
      ownsGame: Boolean(ownedMaps[idx]?.[activeGame.key]),
      source: steamIds[idx] ? 'steam' : 'manual',
    }));
  }, [partySize, names, ownedMaps, activeGame.key, steamIds]);

  const allocation = useMemo(
    () => allocatePartySeats(activeGame, seatsForGame, { lowSpecRequired }),
    [activeGame, seatsForGame, lowSpecRequired]
  );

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

  const playedSet = useMemo(() => new Set(playedKeys), [playedKeys]);

  const filteredDeck = useMemo(() => {
    return gameAllocations.filter(({ game, alloc }) => {
      if (lowSpecRequired && game.lowSpecTier === 'HIGH' && !game.isLowSpecRecommended) {
        if (filter === 'ZERO_OR_ONE' || filter === 'ALL_FIT') return false;
      }
      if (filter === 'ALL_FIT') return alloc.canEveryonePlay;
      if (filter === 'ZERO_OR_ONE') return alloc.canEveryonePlay && alloc.copiesToBuy <= 1;
      if (filter === 'UNPLAYED') return !playedSet.has(game.key);
      if (filter === 'TRAP') return !alloc.canEveryonePlay;
      return true;
    });
  }, [gameAllocations, filter, lowSpecRequired, playedSet]);

  function toggleSeatOwnership(seatIdx: number) {
    setOwnedMaps((prev) =>
      prev.map((m, idx) =>
        idx === seatIdx ? { ...m, [activeGame.key]: !m[activeGame.key] } : m
      )
    );
  }

  function togglePlayed(gameKey: string) {
    setPlayedKeys((prev) =>
      prev.includes(gameKey) ? prev.filter((k) => k !== gameKey) : [...prev, gameKey]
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
      setReceiptOpen(true);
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
      setReceiptOpen(true);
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
  const isPlayed = playedSet.has(activeGame.key);
  const itadUrl = `https://isthereanydeal.com/steam/app/${activeGame.steamAppId}/`;
  const oneCopyPerPerson =
    !activeGame.steam.isFree && activeGame.steam.priceKrw > 0
      ? Math.ceil(
          activeGame.steam.priceKrw /
            (activeGame.inviteMode === 'GIFT_COPY_BUNDLE'
              ? 2
              : Math.min(partySize, activeGame.maxRemotePlayPlayers ?? activeGame.maxPlayers))
        )
      : 0;
  const showOneCopyDutch =
    allocation.effectiveModeUsed !== 'EACH_MUST_OWN' &&
    !activeGame.steam.isFree &&
    allocation.activeSeatCount >= 2;
  const guestPadsNeeded =
    allocation.effectiveModeUsed === 'REMOTE_PLAY_TOGETHER'
      ? Math.max(0, allocation.activeSeatCount - 1)
      : 0;

  return (
    <div className={compactMode ? 'space-y-3' : 'grid gap-4 lg:grid-cols-[1.08fr_0.92fr] lg:items-start'}>
      {/* Left / Primary: Interactive 1/N Ticket & Seat Table */}
      <section className="min-w-0 space-y-2.5" aria-label="1/N 공구 티켓 및 파티 좌석 테이블">
        {/* Compact Controls Strip (375px first-screen friendly) */}
        <div className="ticket-frame p-2.5 sm:p-3.5">
          <div className="flex items-center gap-1.5" role="group" aria-label="참여 인원 선택">
            {[2, 3, 4, 5, 6].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setPartySize(n)}
                aria-pressed={partySize === n}
                className={`flex-1 rounded border-[1.5px] py-1.5 text-xs font-bold transition ${
                  partySize === n
                    ? 'border-[var(--ink)] bg-[var(--accent-invert-bg)] text-[var(--accent-invert-fg)]'
                    : 'border-[var(--line-soft)] bg-[var(--bg-muted)] text-[var(--ink)] hover:border-[var(--ink)]'
                }`}
              >
                {n}명
              </button>
            ))}
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => setLowSpecRequired((v) => !v)}
              aria-pressed={lowSpecRequired}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 font-bold transition ${
                lowSpecRequired
                  ? 'border-[var(--ink)] bg-[var(--accent-invert-bg)] text-[var(--accent-invert-fg)]'
                  : 'border-[var(--line-soft)] bg-[var(--surface-ticket)] text-[var(--ink-muted)] hover:border-[var(--ink)] hover:text-[var(--ink)]'
              }`}
            >
              <LaptopIcon className="h-3 w-3" />
              저사양
            </button>
            <button
              type="button"
              onClick={() => applyPreset('FOUR_ONE_OWNER')}
              className="rounded border border-[var(--line-soft)] bg-[var(--surface-ticket)] px-2 py-1 font-semibold text-[var(--ink)] hover:border-[var(--ink)]"
            >
              4인·1명보유
            </button>
            <button
              type="button"
              onClick={() => applyPreset('ALL_UNOWNED')}
              className="rounded border border-[var(--line-soft)] bg-[var(--surface-ticket)] px-2 py-1 font-semibold text-[var(--ink)] hover:border-[var(--ink)]"
            >
              1/N 전원신규
            </button>
            <button
              type="button"
              onClick={() => setSteamOpen((v) => !v)}
              className="ml-auto rounded border border-[var(--ink)] bg-[var(--bg-muted)] px-2 py-1 font-bold text-[var(--ink)] hover:opacity-85"
            >
              {steamOpen ? 'Steam 닫기' : 'Steam 연동'}
            </button>
          </div>

          {steamOpen && (
            <form onSubmit={handleSteamImport} className="mt-2.5 space-y-2 border-t border-dashed border-[var(--line-soft)] pt-2.5">
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="font-semibold text-[var(--ink-muted)]">좌석:</span>
                <select
                  value={steamTargetSeat}
                  onChange={(e) => setSteamTargetSeat(Number(e.target.value))}
                  aria-label="Steam 연동 대상 좌석"
                  className="rounded border border-[var(--line-soft)] bg-[var(--surface-ticket)] px-2 py-1 text-xs font-semibold text-[var(--ink)]"
                >
                  {Array.from({ length: partySize }, (_, i) => (
                    <option key={i} value={i}>
                      {names[i] || `친구 ${i + 1}`}
                    </option>
                  ))}
                </select>
                <span className="text-[var(--ink-muted)]">공개 프로필 URL / SteamID64 / ID</span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={steamInput}
                  onChange={(e) => setSteamInput(e.target.value)}
                  placeholder="https://steamcommunity.com/id/... 또는 7656119..."
                  className="min-w-0 flex-1 rounded border border-[var(--line-soft)] bg-[var(--surface-ticket)] px-2.5 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)]"
                />
                <button
                  type="submit"
                  disabled={steamLoading}
                  className="shrink-0 rounded border-[1.5px] border-[var(--ink)] bg-[var(--accent-invert-bg)] px-3 py-1.5 text-xs font-bold text-[var(--accent-invert-fg)] disabled:opacity-60"
                >
                  {steamLoading ? '조회 중' : '불러오기'}
                </button>
              </div>
              {steamSlow && (
                <p className="text-[11px] font-medium text-[var(--warn-fg)]">
                  Steam 응답이 평소보다 느립니다. 계속 기다리거나 아래 좌석에서 직접 체크할 수 있습니다.
                </p>
              )}
              {steamMessage && (
                <p
                  role="status"
                  className={`rounded px-2.5 py-1.5 text-[11px] font-medium ${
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

        {/* Weekly Steam Discount 1/N Deals Strip (Return-visit hook) */}
        {!compactMode && cheapestDeals.length > 0 && (
          <div className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px]">
            <span className="inline-flex shrink-0 items-center gap-1 font-bold text-[var(--ink)]">
              <FlameIcon className="h-3.5 w-3.5" />
              1/N 최저가
            </span>
            {cheapestDeals.map((deal) => {
              const active = deal.gameKey === activeGame.key;
              return (
                <button
                  key={deal.gameKey}
                  type="button"
                  onClick={() => setSelectedGameKey(deal.gameKey)}
                  className={`shrink-0 rounded-full border px-2.5 py-1 font-semibold transition ${
                    active
                      ? 'border-[var(--ink)] bg-[var(--accent-invert-bg)] text-[var(--accent-invert-fg)]'
                      : 'border-[var(--line-soft)] bg-[var(--surface-ticket)] text-[var(--ink)] hover:border-[var(--ink)]'
                  }`}
                >
                  {deal.gameNameKo}
                  {deal.discountPercent > 0 ? ` -${deal.discountPercent}%` : ''}{' '}
                  <span className="font-mono-num font-bold">₩{deal.perPersonKrw.toLocaleString('ko-KR')}/인</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Active Game Perforated 1/N Co-op Ticket */}
        <article className="ticket-frame overflow-hidden">
          {/* Ticket Top: Game Identity + Live Price */}
          <div className="flex items-start gap-2.5 p-3 sm:gap-3 sm:p-4">
            <img
              src={activeGame.steam.headerImageUrl}
              alt={`${activeGame.displayNameKo} Steam 대표 이미지`}
              className="h-16 w-24 shrink-0 rounded border border-[var(--line-soft)] object-cover sm:h-24 sm:w-44"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1">
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${activeBadge.cls}`}>
                  {activeBadge.label}
                </span>
                <span className="rounded border border-[var(--line-soft)] bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--ink)]">
                  최대 {activeGame.maxPlayers}인
                </span>
                {activeGame.isLowSpecRecommended && (
                  <span className="badge-ok rounded px-1.5 py-0.5 text-[10px] font-bold">저사양</span>
                )}
              </div>

              <h2 className="truncate text-base font-bold leading-tight text-[var(--ink)] sm:text-lg">
                {activeGame.displayNameKo}
              </h2>

              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="font-mono-num text-sm font-bold text-[var(--ink)]">
                  {activeGame.steam.isFree ? '무료' : formatKrw(activeGame.steam.priceKrw)}
                </span>
                {activeGame.steam.discountPercent > 0 && (
                  <span className="rounded bg-[var(--accent-invert-bg)] px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-[var(--accent-invert-fg)]">
                    -{activeGame.steam.discountPercent}%
                  </span>
                )}
                {showOneCopyDutch && (
                  <span className="font-mono-num text-[11px] font-bold text-[var(--ok-fg)]">
                    (1카피 공구 시 ₩{oneCopyPerPerson.toLocaleString('ko-KR')}/인)
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-[var(--ink-muted)] sm:text-[11px]">
                <span className="font-mono-num">
                  {latestWeekStart}주 {activeGame.latestWeekMentions}/6 · 8주 {activeGame.totalMentions8w}회
                </span>
                <a
                  href={activeGame.genrankUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 font-bold text-[var(--ink)] underline underline-offset-2"
                >
                  GenRank
                  <ExternalIcon className="h-2.5 w-2.5" />
                </a>
                <button
                  type="button"
                  onClick={() => togglePlayed(activeGame.key)}
                  className={`font-bold underline underline-offset-2 ${
                    isPlayed ? 'text-[var(--ok-fg)]' : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {isPlayed ? '플레이 완료됨' : '완료 표시'}
                </button>
              </div>
            </div>
          </div>

          {/* Perforated Ticket Tear Divider + Hero 1/N Receipt */}
          <div className="ticket-tear-divider bg-[var(--bg-muted)] px-3 py-3 sm:px-4">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-mono-num text-[10px] font-semibold tracking-wider text-[var(--ink-muted)]">
                  TICKET · {latestWeekStart} · {partySize}P · {allocation.copiesToBuy} COPY
                </p>
                <p
                  className={`mt-0.5 inline-flex rounded px-2 py-0.5 text-xs font-bold ${
                    !allocation.canEveryonePlay
                      ? 'badge-stop'
                      : allocation.copiesToBuy === 0 || allocation.savedKrw > 0
                      ? 'badge-ok'
                      : 'badge-warn'
                  }`}
                >
                  {allocation.verdictBadgeKo}
                </p>
              </div>
              <div className="shrink-0 rounded-lg bg-[var(--accent-invert-bg)] px-2.5 py-1.5 text-right text-[var(--accent-invert-fg)]">
                <p className="text-[10px] opacity-80">
                  {allocation.copiesToBuy === 0 ? '절약 금액' : '1/N 인당 단가'}
                </p>
                <p className="font-mono-num text-base font-bold leading-tight sm:text-lg">
                  {allocation.copiesToBuy === 0
                    ? allocation.savedKrw > 0
                      ? `-${formatKrw(allocation.savedKrw)}`
                      : '₩0'
                    : formatKrw(allocation.perPersonDutchPayKrw)}
                </p>
              </div>
            </div>

            <p className="mt-1.5 text-xs leading-snug text-[var(--ink)]">
              {allocation.verdictSummaryKo}
              {allocation.copiesToBuy > 0 && allocation.dutchPaySavingsPercent > 0 && (
                <span className="ml-1 font-mono-num font-bold text-[var(--ok-fg)]">
                  (각자 구매 대비 -{allocation.dutchPaySavingsPercent}%)
                </span>
              )}
            </p>
          </div>

          {/* Seat Assignments Grid */}
          <div className="ticket-divider bg-[var(--surface-ticket)] px-3 py-3 sm:px-4">
            <div className="mb-1.5 flex items-center justify-between text-[11px]">
              <span className="font-bold text-[var(--ink)]">좌석을 탭해 보유/미보유 전환</span>
              <span className="font-mono-num text-[var(--ink-muted)]">{partySize}석 배정</span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {allocation.seatAssignments.map((seat, idx) => (
                <button
                  key={seat.seatId}
                  type="button"
                  onClick={() => toggleSeatOwnership(idx)}
                  className={`flex flex-col items-start gap-1 rounded border-[1.5px] bg-[var(--bg-muted)] p-2 text-left transition hover:border-[var(--ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] ${
                    seat.role === 'OVER_CAPACITY' ? 'border-[var(--stop-line)]' : 'border-[var(--line-soft)]'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span className="truncate text-xs font-bold text-[var(--ink)]">{seat.name}</span>
                    <span className="text-[10px] font-semibold text-[var(--ink-muted)]">
                      {seat.ownsGame ? '보유' : '미보유'}
                    </span>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${roleBadgeClass(
                      seat.role
                    )}`}
                  >
                    {roleIcon(seat.role)}
                    {seat.roleLabelKo}
                  </span>
                  <span className="font-mono-num text-[10px] font-semibold text-[var(--ink-muted)]">
                    {seat.role === 'OVER_CAPACITY'
                      ? '참여 불가'
                      : seat.additionalCostKrw > 0
                      ? `+${formatKrw(seat.additionalCostKrw)}`
                      : '₩0'}
                  </span>
                </button>
              ))}
            </div>

            {/* Real Browser Gamepad API Detector for Remote Play Together */}
            {allocation.effectiveModeUsed === 'REMOTE_PLAY_TOGETHER' && (
              <GamepadDetector
                guestSlotsNeeded={guestPadsNeeded}
                requiresControllerForGuests={activeGame.requiresControllerForGuests}
              />
            )}

            {allocation.lowSpecWarning && (
              <p className="badge-stop mt-2 rounded px-2.5 py-1.5 text-[11px] font-medium">
                저사양 노트북 주의: 고사양 게임입니다. 오른쪽 목록에서 저사양 추천 게임을 확인하세요.
              </p>
            )}

            {!compactMode && partySize >= 3 && activeGame.key !== 'it-takes-two' && (
              <div className="badge-stop mt-2 flex items-center justify-between gap-2 rounded px-2.5 py-1.5 text-[11px]">
                <span>AI 1위 잇 테이크 투는 {partySize}명 동시 플레이 불가</span>
                <button
                  type="button"
                  onClick={() => setSelectedGameKey('it-takes-two')}
                  className="shrink-0 font-bold underline underline-offset-2"
                >
                  좌석 확인
                </button>
              </div>
            )}

            <p className="mt-2 text-[11px] leading-relaxed text-[var(--ink-muted)]">
              실행 방법: <strong className="text-[var(--ink)]">{activeGame.inviteNoteKo}</strong>
            </p>

            {/* Primary Actions */}
            <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              <button
                type="button"
                onClick={handleCopyInvite}
                className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded border-[1.5px] border-[var(--ink)] bg-[var(--accent-invert-bg)] px-3 py-2 text-xs font-bold text-[var(--accent-invert-fg)] hover:opacity-90"
              >
                <CopyIcon className="h-3.5 w-3.5" />
                {copiedMode === 'invite' ? '1/N 정산·소집장 복사됨' : '디스코드 정산·소집장 복사'}
              </button>
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="inline-flex items-center justify-center gap-1 rounded border-[1.5px] border-[var(--ink)] bg-[var(--surface-ticket)] px-2 py-2 text-xs font-bold text-[var(--ink)] hover:bg-[var(--bg-muted)]"
              >
                {copiedMode === 'link' ? '링크 복사됨' : '파티 링크'}
              </button>
              <a
                href={activeGame.steamStoreUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1 rounded border-[1.5px] border-[var(--ink)] bg-[var(--surface-ticket)] px-2 py-2 text-xs font-bold text-[var(--ink)] hover:bg-[var(--bg-muted)]"
              >
                Steam
                <ExternalIcon className="h-3 w-3" />
              </a>
            </div>

            {!activeGame.steam.isFree && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--line-soft)] bg-[var(--bg-muted)] px-2.5 py-1.5 text-[10px] text-[var(--ink-muted)]">
                <span>공식 리셀러 키는 환불 불가 · 한국(KR) 등록 가능 여부 확인 권장</span>
                <a
                  href={itadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-0.5 font-bold text-[var(--ink)] underline underline-offset-2"
                >
                  역대 최저가 (ITAD)
                  <ExternalIcon className="h-2.5 w-2.5" />
                </a>
              </div>
            )}

            {copiedMode === 'manual' && (
              <p role="alert" className="mt-2 text-[11px] font-medium text-[var(--stop-fg)]">
                자동 복사가 제한되었습니다. 아래 문구를 직접 선택해 복사하세요.
              </p>
            )}

            <details
              open={receiptOpen}
              onToggle={(e) => setReceiptOpen(e.currentTarget.open)}
              className="mt-2 rounded border border-[var(--line-soft)] bg-[var(--bg-muted)]"
            >
              <summary className="cursor-pointer list-none px-2.5 py-1.5 text-[11px] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">
                1/N 정산·소집장 문구 {receiptOpen ? '접기' : '미리보기 / 직접 선택'}
              </summary>
              <div className="border-t border-[var(--line-soft)] p-2">
                <textarea
                  readOnly
                  rows={7}
                  value={allocation.discordInviteText}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="디스코드 정산 및 소집장 문구"
                  className="w-full rounded border border-[var(--line-soft)] bg-[var(--surface-ticket)] p-2 font-mono-num text-[11px] leading-relaxed text-[var(--ink)]"
                />
              </div>
            </details>
          </div>
        </article>
      </section>

      {/* Right / Secondary: Game Selector Deck */}
      {!compactMode && (
        <section className="min-w-0 space-y-2.5" aria-label="GenRank 협동게임 선택 목록">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--ink)]">
              AI 추천 협동게임 ({filteredDeck.length}/{games.length})
              <span className="ml-2 font-mono-num text-[11px] font-semibold text-[var(--ink-muted)]">
                완료 {playedKeys.length}/{games.length}
              </span>
            </h2>
            <div className="flex flex-wrap gap-1 text-[10px] sm:text-[11px]" role="group" aria-label="게임 필터">
              {(
                [
                  ['ALL', '전체'],
                  ['ZERO_OR_ONE', '추가 0~1개'],
                  ['UNPLAYED', '안 해본 게임'],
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
                      ? 'border-[var(--ink)] bg-[var(--accent-invert-bg)] text-[var(--accent-invert-fg)]'
                      : 'border-[var(--line-soft)] bg-[var(--surface-ticket)] text-[var(--ink-muted)] hover:border-[var(--ink)] hover:text-[var(--ink)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filteredDeck.length === 0 ? (
            <div className="ticket-frame p-5 text-center text-xs text-[var(--ink-muted)]">
              <p className="font-bold text-[var(--ink)]">조건에 맞는 게임이 없습니다.</p>
              <p className="mt-1">현재 인원({partySize}명)과 필터 조건을 만족하는 게임을 찾지 못했습니다.</p>
              <button
                type="button"
                onClick={() => {
                  setFilter('ALL');
                  setLowSpecRequired(false);
                }}
                className="mt-3 rounded border-[1.5px] border-[var(--ink)] bg-[var(--accent-invert-bg)] px-3 py-1.5 font-bold text-[var(--accent-invert-fg)]"
              >
                필터 초기화
              </button>
            </div>
          ) : (
            <div className="max-h-[780px] space-y-2 overflow-y-auto pr-0.5">
              {filteredDeck.map(({ game, alloc }) => {
                const selected = game.key === activeGame.key;
                const done = playedSet.has(game.key);
                const badge = inviteModeBadge(game.inviteMode);
                return (
                  <div
                    key={game.key}
                    className={`ticket-frame p-2.5 transition ${
                      selected ? 'ring-2 ring-[var(--ink)] ring-offset-1 ring-offset-[var(--bg-table)]' : 'hover:border-[var(--ink)]'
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
                        className="h-14 w-24 shrink-0 rounded border border-[var(--line-soft)] object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <span className="truncate text-sm font-bold text-[var(--ink)]">
                            {game.displayNameKo}
                          </span>
                          <span className="font-mono-num shrink-0 text-xs font-bold text-[var(--ink)]">
                            {game.steam.isFree ? '무료' : formatKrw(game.steam.priceKrw)}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              !alloc.canEveryonePlay
                                ? 'badge-stop'
                                : alloc.copiesToBuy === 0 || alloc.savedKrw > 0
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
                            <span className="badge-ok rounded px-1.5 py-0.5 text-[10px] font-semibold">
                              저사양
                            </span>
                          )}
                          {done && (
                            <span className="badge-neutral rounded px-1.5 py-0.5 text-[10px] font-semibold">
                              완료
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line-soft)] pt-1.5 text-[11px] text-[var(--ink-muted)]">
                      <span className="font-mono-num">
                        8주 {game.totalMentions8w}회 · 최근 {game.latestWeekMentions}/6
                      </span>
                      <div className="flex items-center gap-2.5">
                        <a
                          href={game.genrankUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 font-semibold text-[var(--ink)] underline underline-offset-2"
                        >
                          GenRank
                          <ExternalIcon className="h-2.5 w-2.5" />
                        </a>
                        <Link
                          href={`/games/${game.key}`}
                          className="font-semibold text-[var(--ink-muted)] underline underline-offset-2 hover:text-[var(--ink)]"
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
