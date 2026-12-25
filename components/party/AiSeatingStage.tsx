'use client';

import { useState } from 'react';
import { ExternalIcon } from '@/components/icons/PartyIcons';
import { formatKrw } from '@/lib/engine/seat-allocator';
import type { AiSeatingStageResult } from '@/lib/types';

interface AiSeatingStageProps {
  stage: AiSeatingStageResult;
  partySize: number;
  onPartySizeChange: (size: number) => void;
  reassigned: boolean;
  onToggleReassigned: (next: boolean) => void;
  selectedGameKey: string;
  selectedGameName: string;
  selectedPerPersonKrw: number;
  selectedCanPlay: boolean;
  onSelectGame: (gameKey: string) => void;
}

function SeatDots({ total, filled, overflow }: { total: number; filled: number; overflow: boolean }) {
  return (
    <span className="inline-flex items-center gap-1" aria-label={`총 ${total}명 중 ${filled}명 착석`}>
      {Array.from({ length: total }, (_, idx) => {
        const seated = idx < filled;
        return (
          <span
            key={idx}
            className={`inline-block h-2.5 w-2.5 rounded-full border ${
              seated
                ? overflow
                  ? 'border-[var(--ink)] bg-[var(--ink)]'
                  : 'border-[var(--ok-line)] bg-[var(--ok-line)]'
                : 'border-[var(--stop-line)] bg-transparent'
            }`}
          />
        );
      })}
    </span>
  );
}

export function AiSeatingStage({
  stage,
  partySize,
  onPartySizeChange,
  reassigned,
  onToggleReassigned,
  selectedGameKey,
  selectedGameName,
  selectedPerPersonKrw,
  selectedCanPlay,
  onSelectGame,
}: AiSeatingStageProps) {
  const [openExcerptModelId, setOpenExcerptModelId] = useState<string | null>(null);

  const summaryOkCount = reassigned ? stage.reassignedOneCopyCount : stage.firstMentionFitCount;
  const allFirstMissed = stage.firstMentionFitCount === 0;

  return (
    <section
      className="ticket-frame overflow-hidden"
      aria-label="AI 6곳 첫 등장 게임 좌석 테스트"
    >
      <div className="p-3.5 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-mono-num text-[10px] font-bold uppercase tracking-wide text-[var(--ink-muted)] sm:text-[11px]">
              {stage.weekStart}주 · GenRank AI {stage.totalModels}곳 원문 기준
            </p>
            <h1 className="font-display mt-0.5 break-keep text-[22px] leading-tight text-[var(--ink)] sm:text-[30px]">
              {allFirstMissed && partySize >= 3
                ? `AI 여섯 곳이 처음 꺼낸 게임, ${partySize}명이 앉으니 전부 꽉 찼다`
                : `이번 주 AI 여섯 곳이 처음 꺼낸 게임에 ${partySize}명을 앉혀봤다`}
            </h1>
          </div>

          <span
            className={`shrink-0 rounded-md px-2.5 py-1 font-mono-num text-xs font-bold ${
              summaryOkCount === 0
                ? 'badge-stop'
                : reassigned
                ? 'badge-ok'
                : 'badge-warn'
            }`}
          >
            {reassigned
              ? `1카피 재배정 ${summaryOkCount}/${stage.totalModels}`
              : `첫 등장 가능 ${summaryOkCount}/${stage.totalModels}`}
          </span>
        </div>

        {/* Party size selector */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-[var(--ink-muted)]">오늘 모인 친구</span>
          <div className="flex flex-1 items-center gap-1.5" role="group" aria-label="모인 인원 선택">
            {[2, 3, 4, 5, 6].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => onPartySizeChange(n)}
                aria-pressed={partySize === n}
                className={`min-w-[44px] flex-1 rounded border-[1.5px] py-1.5 text-xs font-bold transition ${
                  partySize === n
                    ? 'border-[var(--ink)] bg-[var(--accent-invert-bg)] text-[var(--accent-invert-fg)]'
                    : 'border-[var(--line-soft)] bg-[var(--bg-muted)] text-[var(--ink)] hover:border-[var(--ink)]'
                }`}
              >
                {n}명
              </button>
            ))}
          </div>
        </div>

        {/* 6 AI Tickets Grid */}
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {stage.tickets.map((t) => {
            const isFlippedToAlt = reassigned && t.alternativeGameKey !== null;
            const isFlippedNoAlt = reassigned && t.alternativeGameKey === null;
            const activeKey = isFlippedToAlt
              ? t.alternativeGameKey!
              : isFlippedNoAlt
              ? t.paidFallbackGameKey
              : t.firstGameKey;
            const isSelected = activeKey !== null && activeKey === selectedGameKey;
            const excerptOpen = openExcerptModelId === t.modelId;

            const seatedCount = isFlippedToAlt
              ? partySize
              : Math.min(partySize, t.firstGameMaxPlayers);
            const overflow = isFlippedToAlt ? false : !t.firstGameFits;

            return (
              <div
                key={`${t.modelId}-${reassigned ? 'alt' : 'first'}`}
                className={`seat-flip-card flex min-w-0 flex-col justify-between rounded-lg border-[1.5px] p-2.5 transition ${
                  isSelected
                    ? 'border-[var(--ink)] ring-2 ring-[var(--ink)] ring-offset-1 ring-offset-[var(--surface-ticket)]'
                    : 'border-[var(--line-soft)]'
                } ${
                  isFlippedToAlt
                    ? 'bg-[var(--ok-bg)]'
                    : overflow && !isFlippedNoAlt
                    ? 'bg-[var(--stop-bg)]'
                    : 'bg-[var(--bg-muted)]'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-1">
                    <span className="truncate text-[10px] font-bold text-[var(--ink-muted)]">
                      {t.modelName.replace(' (GPT-6 Luna)', '').replace(' Haiku 5.5', '').replace(' 3.5 Flash-Lite', '')}
                    </span>
                    <span
                      className={`shrink-0 rounded px-1 py-0.5 font-mono-num text-[9px] font-bold ${
                        isFlippedToAlt
                          ? 'badge-ok'
                          : isFlippedNoAlt
                          ? 'badge-neutral'
                          : t.firstGameFits
                          ? 'badge-ok'
                          : 'badge-stop'
                      }`}
                    >
                      {isFlippedToAlt
                        ? t.alternativeCopiesToBuy === 0
                          ? '무료 전원'
                          : '1개 가능'
                        : isFlippedNoAlt
                        ? '1카피 없음'
                        : t.firstGameFits
                        ? `${partySize}인 가능`
                        : `${t.firstGameOverflow}명 초과`}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={!activeKey}
                    onClick={() => {
                      if (activeKey) onSelectGame(activeKey);
                    }}
                    className="mt-1 block w-full text-left disabled:cursor-default focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)]"
                  >
                    <p className="break-keep text-xs font-bold leading-snug text-[var(--ink)] sm:text-sm">
                      {isFlippedToAlt
                        ? t.alternativeGameNameKo
                        : isFlippedNoAlt
                        ? t.paidFallbackGameNameKo
                          ? `전원구매: ${t.paidFallbackGameNameKo}`
                          : '같은 답변 대안 없음'
                        : t.firstGameNameKo}
                    </p>
                  </button>

                  <div className="mt-1.5 flex items-center justify-between gap-1">
                    <SeatDots
                      total={partySize}
                      filled={isFlippedNoAlt ? 0 : seatedCount}
                      overflow={overflow && !isFlippedNoAlt}
                    />
                    <span className="break-keep font-mono-num text-[10px] font-semibold text-[var(--ink-muted)]">
                      {isFlippedToAlt
                        ? t.alternativePriceKrw === 0
                          ? '₩0'
                          : formatKrw(t.alternativePriceKrw ?? 0)
                        : isFlippedNoAlt
                        ? t.paidFallbackGameNameKo
                          ? '1카피 대안 없음'
                          : '대안 없음'
                        : `최대 ${t.firstGameMaxPlayers}인`}
                    </span>
                  </div>

                  {isFlippedToAlt && t.alternativeCandidates.length > 1 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {t.alternativeCandidates.slice(0, 3).map((c) => (
                        <button
                          key={c.key}
                          type="button"
                          onClick={() => onSelectGame(c.key)}
                          className={`rounded border px-1.5 py-0.5 text-[9px] font-bold transition ${
                            selectedGameKey === c.key
                              ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--bg-table)]'
                              : 'border-[var(--ok-line)] bg-[var(--surface-ticket)] text-[var(--ok-fg)] hover:border-[var(--ink)]'
                          }`}
                        >
                          {c.nameKo}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-2 border-t border-dashed border-[var(--line-soft)] pt-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenExcerptModelId(excerptOpen ? null : t.modelId)
                    }
                    className="text-[10px] font-semibold text-[var(--ink-muted)] underline underline-offset-2 hover:text-[var(--ink)]"
                  >
                    {excerptOpen ? '원문 근거 닫기' : '원문 근거 보기'}
                  </button>
                  {excerptOpen && (
                    <div className="mt-1.5 space-y-1 rounded border border-[var(--line-soft)] bg-[var(--surface-ticket)] p-2 text-[10px] leading-relaxed text-[var(--ink)]">
                      <p>
                        <strong className="text-[var(--ink-muted)]">
                          {isFlippedToAlt ? '재배정 근거:' : '첫 등장 발췌:'}
                        </strong>{' '}
                        {isFlippedToAlt
                          ? t.alternativeExcerpt || t.firstGameExcerpt
                          : t.firstGameExcerpt}
                      </p>
                      <a
                        href={t.genrankQuestionUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 font-bold underline underline-offset-2"
                      >
                        GenRank 원문 질문
                        <ExternalIcon className="h-2.5 w-2.5" />
                      </a>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <p className="mt-2 text-[10px] leading-snug text-[var(--ink-muted)]">
          * ‘처음 등장한 게임’은 원문 텍스트 등장 순서이며 AI의 절대 순위나 오류를 뜻하지 않습니다(원 질문에는 인원 조건이 없음).
        </p>
      </div>

      {/* Perforated Tear-Off Action Bar */}
      <div className="ticket-tear-divider bg-[var(--bg-muted)] px-3.5 py-3 sm:px-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={() => onToggleReassigned(!reassigned)}
            aria-pressed={reassigned}
            className={`tear-cta-btn inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-bold sm:w-auto sm:text-sm ${
              reassigned
                ? 'bg-[var(--surface-ticket)] text-[var(--ink)]'
                : 'bg-[var(--accent-invert-bg)] text-[var(--accent-invert-fg)]'
            }`}
          >
            <span aria-hidden="true">✂</span>
            {reassigned
              ? '첫 등장 게임으로 되돌리기'
              : '아무도 빼지 않고 다시 찾기 (같은 AI 답변 안에서)'}
          </button>
          {reassigned ? (
            <a
              href="#active-ticket"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border-[1.5px] border-[var(--ok-line)] bg-[var(--ok-bg)] px-3 py-2 text-center font-mono-num text-xs font-bold text-[var(--ok-fg)] hover:opacity-90"
            >
              {partySize}인 티켓 보기 · {selectedGameName}
              {selectedCanPlay ? ` ${formatKrw(selectedPerPersonKrw)}/인` : ''} ↓
            </a>
          ) : (
            <span className="text-center font-mono-num text-[11px] font-semibold text-[var(--ink-muted)] sm:text-right">
              첫 등장만으로 {partySize}인 가능 {stage.firstMentionFitCount}/{stage.totalModels}곳
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
