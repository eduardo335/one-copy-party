'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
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
import { AiSeatingStage } from '@/components/party/AiSeatingStage';
import { GamepadDetector } from '@/components/party/GamepadDetector';
import { buildAiSeatingStage } from '@/lib/engine/ai-seating';
import { allocatePartySeats, formatKrw } from '@/lib/engine/seat-allocator';
import type {
  EnrichedGameRecord,
  InviteMode,
  LivePadStatus,
  PartySeatInput,
  SeatRole,
  WeeklyRawResponse,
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
  latestWeekResponses?: WeeklyRawResponse[];
  primaryQuestionSlug?: string;
  latestWeekStart: string;
  steamFetchedDate: string;
  editionRev: string;
  initialGameKey?: string;
  initialSeats?: number;
  initialOwnersMask?: string;
  initialLowSpec?: boolean;
  initialHasShareParams?: boolean;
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

/**
 * Starts every new visitor unowned so first-impression 1/N pricing is accurate
 * rather than assuming arbitrary pre-owned games.
 */
function defaultOwnedMaps(initialMask?: string, gameKey = 'overcooked-2'): Record<string, boolean>[] {
  const maps: Record<string, boolean>[] = Array.from({ length: 6 }, () => ({}));
  if (initialMask) {
    for (let i = 0; i < Math.min(6, initialMask.length); i++) {
      maps[i]![gameKey] = initialMask[i] === '1';
    }
  }
  return maps;
}

export function PartyLobbyClient({
  games,
  latestWeekResponses = [],
  primaryQuestionSlug = 'gaming-pc-best-general-2',
  latestWeekStart,
  steamFetchedDate,
  editionRev,
  initialGameKey = 'overcooked-2',
  initialSeats = 4,
  initialOwnersMask,
  initialLowSpec = false,
  initialHasShareParams = false,
  compactMode = false,
}: PartyLobbyClientProps) {
  const router = useRouter();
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
  const [reassigned, setReassigned] = useState(false);

  // Shared-link read-only isolation: never clobber existing localStorage on open
  const [storageReady, setStorageReady] = useState(false);
  const [isSharedView, setIsSharedView] = useState(initialHasShareParams && !compactMode);
  const [savedBanner, setSavedBanner] = useState(false);

  // B-2 live room creation state
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);

  // Steam profile import state
  const [steamOpen, setSteamOpen] = useState(false);
  const [steamTargetSeat, setSteamTargetSeat] = useState(0);
  const [steamInput, setSteamInput] = useState('');
  const [steamLoading, setSteamLoading] = useState(false);
  const [steamSlow, setSteamSlow] = useState(false);
  const [steamMessage, setSteamMessage] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const slowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<SavedSquadState>;
        // Always preserve personal play history even when opening a shared link
        if (Array.isArray(saved.playedKeys)) {
          setPlayedKeys(saved.playedKeys.filter((k): k is string => typeof k === 'string'));
        }
        if (!isSharedView) {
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
        }
      }
    } catch {
      // Ignore storage restrictions
    } finally {
      setStorageReady(true);
    }
    // Run only once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!storageReady || isSharedView) return;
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
  }, [storageReady, isSharedView, partySize, lowSpecRequired, names, steamIds, ownedMaps, playedKeys]);

  const seatingStage = useMemo(() => {
    if (compactMode || latestWeekResponses.length === 0) return null;
    return buildAiSeatingStage(latestWeekResponses, games, partySize, {
      questionSlug: primaryQuestionSlug,
      lowSpecRequired,
    });
  }, [compactMode, latestWeekResponses, games, partySize, primaryQuestionSlug, lowSpecRequired]);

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

  function handleSaveSharedAsMine() {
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
      setIsSharedView(false);
      setSavedBanner(true);
      setTimeout(() => setSavedBanner(false), 2200);
    } catch {
      // Ignore storage errors
    }
  }

  function handleToggleReassigned(next: boolean) {
    setReassigned(next);
    if (next && seatingStage) {
      setSelectedGameKey(seatingStage.recommendedGameKey);
    }
  }

  function handleStagePartySizeChange(nextSize: number) {
    setPartySize(nextSize);
    if (reassigned && latestWeekResponses.length > 0) {
      const nextStage = buildAiSeatingStage(latestWeekResponses, games, nextSize, {
        questionSlug: primaryQuestionSlug,
        lowSpecRequired,
      });
      setSelectedGameKey(nextStage.recommendedGameKey);
    }
  }

  function toggleSeatOwnership(seatIdx: number) {
    setOwnedMaps((prev) =>
      prev.map((m, idx) =>
        idx === seatIdx ? { ...m, [activeGame.key]: !m[activeGame.key] } : m
      )
    );
  }

  function togglePlayed(gameKey: string) {
    const next = playedKeys.includes(gameKey)
      ? playedKeys.filter((k) => k !== gameKey)
      : [...playedKeys, gameKey];
    setPlayedKeys(next);
    // Personal play history is always saved directly without overwriting shared squad settings
    if (isSharedView) {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        const existing = raw ? (JSON.parse(raw) as Partial<SavedSquadState>) : {};
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            partySize: existing.partySize ?? 4,
            lowSpecRequired: existing.lowSpecRequired ?? false,
            names: Array.isArray(existing.names) && existing.names.length === 6 ? existing.names : defaultNames(),
            steamIds: Array.isArray(existing.steamIds) && existing.steamIds.length === 6 ? existing.steamIds : Array(6).fill(''),
            ownedMaps: Array.isArray(existing.ownedMaps) && existing.ownedMaps.length === 6 ? existing.ownedMaps : defaultOwnedMaps(),
            playedKeys: next,
          })
        );
      } catch {
        // Ignore storage errors
      }
    }
  }

  function applyPreset(kind: 'ONE_OWNER' | 'ALL_UNOWNED') {
    if (kind === 'ONE_OWNER') {
      setOwnedMaps((prev) =>
        prev.map((m, idx) => ({ ...m, [activeGame.key]: idx === 0 }))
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

  async function handleCreateLiveRoom() {
    setCreatingRoom(true);
    setRoomError(null);
    let hostPadStatus: LivePadStatus = 'unknown';
    let hostDetectedPadCount = 0;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
        const pads = navigator.getGamepads().filter((p): p is Gamepad => Boolean(p && p.connected));
        if (pads.length > 0) {
          hostPadStatus = 'detected';
          hostDetectedPadCount = Math.min(4, pads.length);
        }
      }
    } catch {
      // Ignore Gamepad API restrictions
    }

    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameKey: activeGame.key,
          partySize,
          lowSpecRequired,
          hostNickname: names[0]?.trim() || '나',
          hostOwnsGame: Boolean(ownedMaps[0]?.[activeGame.key]),
          hostPadStatus,
          hostDetectedPadCount,
        }),
      });
      const data = (await res.json()) as { roomUrl?: string; error?: string };
      if (!res.ok || !data.roomUrl) {
        setRoomError(data.error || '실시간 탑승 티켓 발급에 실패했습니다.');
        return;
      }
      router.push(data.roomUrl);
    } catch {
      setRoomError('네트워크 오류로 티켓을 발급하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setCreatingRoom(false);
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

  const activeBadge = inviteModeBadge(allocation.effectiveModeUsed);
  const isPlayed = playedSet.has(activeGame.key);
  const guestPadsNeeded =
    allocation.effectiveModeUsed === 'REMOTE_PLAY_TOGETHER'
      ? Math.max(0, allocation.activeSeatCount - 1)
      : 0;
  const inviteRoleCount = allocation.seatAssignments.filter(
    (s) => s.role === 'FREE_GUEST' || s.role === 'FREE_PLAYER' || s.role === 'GIFT_RECIPIENT'
  ).length;
  const buyRoleCount = allocation.copiesToBuy;

  return (
    <div className="space-y-4">
      {/* Shared Link Read-Only Notice */}
      {isSharedView && (
        <div className="badge-warn flex flex-wrap items-center justify-between gap-2 rounded-lg px-3.5 py-2 text-xs">
          <span>
            공유받은 파티 설정을 읽기 전용으로 보고 있습니다. 기존 개인 플레이 기록은 유지됩니다.
          </span>
          <button
            type="button"
            onClick={handleSaveSharedAsMine}
            className="shrink-0 rounded border-[1.5px] border-[var(--ink)] bg-[var(--surface-ticket)] px-2.5 py-1 text-[11px] font-bold text-[var(--ink)] hover:bg-[var(--bg-muted)]"
          >
            내 설정으로 저장
          </button>
        </div>
      )}
      {savedBanner && (
        <p role="status" className="badge-ok rounded-lg px-3.5 py-2 text-xs font-bold">
          현재 파티 설정을 내 브라우저에 저장했습니다.
        </p>
      )}

      {/* B-1 Hero Stage: Seat friends onto the 6 weekly AI first-mention games */}
      {seatingStage && (
        <AiSeatingStage
          stage={seatingStage}
          partySize={partySize}
          onPartySizeChange={handleStagePartySizeChange}
          reassigned={reassigned}
          onToggleReassigned={handleToggleReassigned}
          selectedGameKey={selectedGameKey}
          selectedGameName={activeGame.displayNameKo}
          selectedPerPersonKrw={allocation.dutchPaySplit.basePerPersonKrw}
          selectedCanPlay={allocation.canEveryonePlay}
          onSelectGame={setSelectedGameKey}
        />
      )}

      <div className={compactMode ? 'space-y-3' : 'grid gap-4 lg:grid-cols-[1.08fr_0.92fr] lg:items-start'}>
        {/* Left / Primary: Focused 1/N Co-op Ticket */}
        <section className="min-w-0 space-y-2.5" aria-label="선택한 게임의 1/N 정산 티켓">
          <article id="active-ticket" className="ticket-frame scroll-mt-4 overflow-hidden">
            {/* Ticket Top: Compact 3-number core readout */}
            <div className="flex items-start gap-3 p-3.5 sm:p-4">
              <img
                src={activeGame.steam.headerImageUrl}
                alt={`${activeGame.displayNameKo} Steam 대표 이미지`}
                className="h-16 w-24 shrink-0 rounded border border-[var(--line-soft)] object-cover sm:h-20 sm:w-36"
              />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1">
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${activeBadge.cls}`}>
                    {activeBadge.label}
                  </span>
                  <span className="rounded border border-[var(--line-soft)] bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--ink)]">
                    최대 {activeGame.maxPlayers}인
                  </span>
                </div>
                <h2 className="truncate text-base font-bold leading-tight text-[var(--ink)] sm:text-lg">
                  {activeGame.displayNameKo}
                </h2>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--ink-muted)]">
                  <span className="font-mono-num">
                    Steam {activeGame.steam.isFree ? '무료' : formatKrw(activeGame.steam.priceKrw)} ({steamFetchedDate} 수집)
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

            {/* 3-number perforated receipt */}
            <div className="ticket-tear-divider bg-[var(--bg-muted)] px-3.5 py-3 sm:px-4">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded border border-[var(--line-soft)] bg-[var(--surface-ticket)] p-2">
                  <p className="text-[10px] font-semibold text-[var(--ink-muted)]">구매 수량</p>
                  <p className="font-mono-num mt-0.5 text-sm font-bold text-[var(--ink)] sm:text-base">
                    {!allocation.canEveryonePlay
                      ? '인원 초과'
                      : `${buyRoleCount}개`}
                  </p>
                  <p className="text-[10px] text-[var(--ink-muted)]">
                    {!allocation.canEveryonePlay
                      ? `초과 ${allocation.overflowCount}명`
                      : `무료 합류 ${inviteRoleCount}명`}
                  </p>
                </div>

                <div className="rounded border border-[var(--line-soft)] bg-[var(--surface-ticket)] p-2">
                  <p className="text-[10px] font-semibold text-[var(--ink-muted)]">총 추가 결제</p>
                  <p className="font-mono-num mt-0.5 text-sm font-bold text-[var(--ink)] sm:text-base">
                    {formatKrw(allocation.smartAdditionalCostKrw)}
                  </p>
                  <p className="font-mono-num text-[10px] text-[var(--ink-muted)]">
                    {allocation.savedKrw > 0
                      ? `개별 ${formatKrw(allocation.naiveAdditionalCostKrw)}`
                      : '초대 절약 ₩0'}
                  </p>
                </div>

                <div className="rounded bg-[var(--accent-invert-bg)] p-2 text-[var(--accent-invert-fg)]">
                  <p className="text-[10px] opacity-80">1/N 인당</p>
                  <p className="font-mono-num mt-0.5 text-sm font-bold sm:text-base">
                    {allocation.activeSeatCount > 0
                      ? formatKrw(allocation.dutchPaySplit.basePerPersonKrw)
                      : '₩0'}
                  </p>
                  <p className="font-mono-num text-[10px] opacity-85">
                    {allocation.dutchPaySplit.remainderKrw > 0
                      ? `나머지 +${allocation.dutchPaySplit.remainderKrw}원`
                      : allocation.dutchPaySavingsPercent > 0
                      ? `-${allocation.dutchPaySavingsPercent}% 절약`
                      : '정확히 분할'}
                  </p>
                </div>
              </div>

              <p className="mt-2 text-xs leading-snug text-[var(--ink)]">
                <strong>{allocation.verdictSummaryKo}</strong>
                {allocation.copiesToBuy > 0 && allocation.dutchPaySplit.remainderKrw > 0 && (
                  <span className="ml-1 font-mono-num text-[11px] text-[var(--ink-muted)]">
                    · {allocation.dutchPaySplit.summaryKo}
                  </span>
                )}
              </p>

              {/* Primary CTAs right above the seat fold */}
              <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={handleCreateLiveRoom}
                  disabled={creatingRoom || !allocation.canEveryonePlay}
                  className="inline-flex items-center justify-center gap-1.5 rounded border-[1.5px] border-[var(--ok-line)] bg-[var(--ok-bg)] px-3 py-2.5 text-xs font-bold text-[var(--ok-fg)] hover:opacity-90 disabled:cursor-not-allowed disabled:border-[var(--line-soft)] disabled:bg-[var(--bg-muted)] disabled:text-[var(--ink-muted)]"
                >
                  <TicketIcon className="h-3.5 w-3.5" />
                  {!allocation.canEveryonePlay
                    ? '정원 초과 게임은 티켓 발급 불가'
                    : creatingRoom
                    ? '티켓 발급 중…'
                    : '실시간 탑승 티켓 발급 (친구 초대)'}
                </button>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="inline-flex items-center justify-center gap-1.5 rounded border-[1.5px] border-[var(--ink)] bg-[var(--accent-invert-bg)] px-3 py-2.5 text-xs font-bold text-[var(--accent-invert-fg)] hover:opacity-90"
                >
                  <CopyIcon className="h-3.5 w-3.5" />
                  {copiedMode === 'invite' ? '디스코드 소집장 복사됨' : '디스코드 소집장 복사'}
                </button>
              </div>
              {roomError && (
                <p role="alert" className="mt-1.5 text-[11px] font-medium text-[var(--stop-fg)]">
                  {roomError} (오른쪽 <strong>디스코드 소집장 복사</strong>로 바로 공유할 수 있습니다.)
                </p>
              )}
            </div>

            {/* Interactive Seats + Secondary Utilities */}
            <div className="ticket-divider bg-[var(--surface-ticket)] px-3.5 py-3 sm:px-4">
              {compactMode && (
                <div className="mb-2.5 flex items-center gap-1.5" role="group" aria-label="참여 인원 선택">
                  {[2, 3, 4, 5, 6].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setPartySize(n)}
                      aria-pressed={partySize === n}
                      className={`flex-1 rounded border-[1.5px] py-1 text-xs font-bold transition ${
                        partySize === n
                          ? 'border-[var(--ink)] bg-[var(--accent-invert-bg)] text-[var(--accent-invert-fg)]'
                          : 'border-[var(--line-soft)] bg-[var(--bg-muted)] text-[var(--ink)] hover:border-[var(--ink)]'
                      }`}
                    >
                      {n}명
                    </button>
                  ))}
                </div>
              )}

              <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                <span className="font-bold text-[var(--ink)]">좌석을 탭해 보유/미보유 전환</span>
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => applyPreset('ONE_OWNER')}
                    className="rounded border border-[var(--line-soft)] bg-[var(--bg-muted)] px-1.5 py-0.5 font-semibold text-[var(--ink)] hover:border-[var(--ink)]"
                  >
                    1명 보유
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('ALL_UNOWNED')}
                    className="rounded border border-[var(--line-soft)] bg-[var(--bg-muted)] px-1.5 py-0.5 font-semibold text-[var(--ink)] hover:border-[var(--ink)]"
                  >
                    전원 미보유
                  </button>
                  <button
                    type="button"
                    onClick={() => setLowSpecRequired((v) => !v)}
                    aria-pressed={lowSpecRequired}
                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-semibold ${
                      lowSpecRequired
                        ? 'border-[var(--ink)] bg-[var(--accent-invert-bg)] text-[var(--accent-invert-fg)]'
                        : 'border-[var(--line-soft)] bg-[var(--bg-muted)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <LaptopIcon className="h-3 w-3" />
                    저사양
                  </button>
                  <button
                    type="button"
                    onClick={() => setSteamOpen((v) => !v)}
                    className="rounded border border-[var(--ink)] bg-[var(--surface-ticket)] px-1.5 py-0.5 font-bold text-[var(--ink)] hover:bg-[var(--bg-muted)]"
                  >
                    {steamOpen ? 'Steam 닫기' : 'Steam 연동'}
                  </button>
                </div>
              </div>

              {steamOpen && (
                <form onSubmit={handleSteamImport} className="mb-2.5 space-y-2 rounded border border-[var(--line-soft)] bg-[var(--bg-muted)] p-2.5">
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
                    <span className="text-[var(--ink-muted)]">공개 프로필 URL / SteamID64</span>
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
                      Steam 응답이 느립니다. 아래 좌석에서 직접 체크할 수 있습니다.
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

              <p className="mt-2 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                실행 안내: <strong className="text-[var(--ink)]">{activeGame.inviteNoteKo}</strong>
              </p>

              {/* Secondary Links Row */}
              <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={handleCopyShareLink}
                  className="inline-flex items-center gap-1 rounded border border-[var(--line-soft)] bg-[var(--surface-ticket)] px-2.5 py-1 font-bold text-[var(--ink)] hover:border-[var(--ink)]"
                >
                  {copiedMode === 'link' ? '공유 링크 복사됨' : '설정 링크 복사'}
                </button>
                <a
                  href={activeGame.steamStoreUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded border border-[var(--line-soft)] bg-[var(--surface-ticket)] px-2.5 py-1 font-bold text-[var(--ink)] hover:border-[var(--ink)]"
                >
                  Steam 상점
                  <ExternalIcon className="h-3 w-3" />
                </a>
                {!compactMode && (
                  <Link
                    href={`/games/${activeGame.key}`}
                    className="inline-flex items-center gap-1 rounded border border-[var(--line-soft)] bg-[var(--surface-ticket)] px-2.5 py-1 font-bold text-[var(--ink)] hover:border-[var(--ink)]"
                  >
                    상세 · 역대 최저가(ITAD)
                  </Link>
                )}
              </div>

              {/* Collapsed Controller Check Drawer */}
              {allocation.effectiveModeUsed === 'REMOTE_PLAY_TOGETHER' && (
                <details className="mt-2 rounded border border-[var(--line-soft)] bg-[var(--bg-muted)]">
                  <summary className="cursor-pointer list-none px-2.5 py-1.5 text-[11px] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">
                    준비물 확인 — 내 기기 컨트롤러 감지 (Gamepad API)
                  </summary>
                  <div className="border-t border-[var(--line-soft)] p-2">
                    <GamepadDetector
                      guestSlotsNeeded={guestPadsNeeded}
                      requiresControllerForGuests={activeGame.requiresControllerForGuests}
                    />
                  </div>
                </details>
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
                  디스코드 소집장 문구 {receiptOpen ? '접기' : '미리보기 / 직접 선택'}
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
                    ['ALL_FIT', `${partySize}인 가능`],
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
              <div className="max-h-[680px] space-y-2 overflow-y-auto pr-0.5">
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
    </div>
  );
}
