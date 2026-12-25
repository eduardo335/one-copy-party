import { describe, expect, it } from 'vitest';
import {
  analyzeEightWeekOmissions,
  stripMarkdownToPlainText,
} from '@/lib/engine/omission-analyzer';
import type { CatalogGameSpec, WeeklyQuestionArchive } from '@/lib/types';

const sampleCatalog: CatalogGameSpec[] = [
  {
    key: 'it-takes-two',
    genrankEntityIds: ['e-itt'],
    genrankPrimarySlug: '잇-테이크-투',
    displayNameKo: '잇 테이크 투',
    displayNameEn: 'It Takes Two',
    aliases: ['It Takes Two'],
    steamAppId: 1426210,
    maxPlayers: 2,
    inviteMode: 'FRIENDS_PASS',
    requiresControllerForGuests: false,
    inviteNoteKo: 'note',
    officialRuleUrl: 'https://example.com',
    lowSpecTier: 'MEDIUM',
  },
];

describe('omission-analyzer', () => {
  it('strips markdown table separators and escaped tildes', () => {
    const md = '| 게임 | 가격 |\n| :--- | :--- |\n| **잇 테이크 투** | 5천원 \\~ 1만원 |';
    const plain = stripMarkdownToPlainText(md);
    expect(plain).not.toContain(':---');
    expect(plain).not.toContain('\\~');
    expect(plain).toContain('5천원 ~ 1만원');
  });

  it('detects missing 2-player limit and missing free-invite mentions accurately', () => {
    const archives: WeeklyQuestionArchive[] = [
      {
        weekStart: '2026-12-20',
        responses: [
          {
            weekStart: '2026-12-20',
            modelId: 'model-a',
            modelName: 'Model A',
            status: 'ok',
            responseText: '잇 테이크 투를 친구랑 같이 해보세요! 정말 재미있습니다.',
            entityIds: ['e-itt'],
            citations: [],
          },
          {
            weekStart: '2026-12-20',
            modelId: 'model-b',
            modelName: 'Model B',
            status: 'ok',
            responseText: '잇 테이크 투는 2인 전용이지만 프렌즈 패스로 한 명만 사면 됩니다.',
            entityIds: ['e-itt'],
            citations: [],
          },
          {
            weekStart: '2026-12-20',
            modelId: 'model-c',
            modelName: 'Model C',
            status: 'failed',
            responseText: '',
            entityIds: ['e-itt'],
            citations: [],
          },
        ],
      },
    ];

    const report = analyzeEightWeekOmissions(archives, sampleCatalog);
    expect(report.totalOkResponses).toBe(2);
    expect(report.twoPlayerLimit.eligibleResponses).toBe(2);
    expect(report.twoPlayerLimit.omittedResponses).toBe(1);
    expect(report.twoPlayerLimit.omittedRate).toBe(0.5);
    expect(report.twoPlayerLimit.byGame[0]?.gameKey).toBe('it-takes-two');
    expect(report.freeInviteOption.eligibleResponses).toBe(2);
    expect(report.freeInviteOption.omittedResponses).toBe(1);
    expect(report.freeInviteOption.samples[0]?.modelName).toBe('Model A');
  });

  it('uses per-game proximity so caveats for one game do not mask omissions for another', () => {
    const portal: CatalogGameSpec = {
      ...sampleCatalog[0]!,
      key: 'portal-2',
      genrankEntityIds: ['e-p2'],
      displayNameKo: '포털 2',
      displayNameEn: 'Portal 2',
      aliases: ['Portal 2'],
      inviteMode: 'REMOTE_PLAY_TOGETHER',
    };
    const filler = '협동 플레이의 재미와 퍼즐 설계가 뛰어납니다. '.repeat(25);
    const archives: WeeklyQuestionArchive[] = [
      {
        weekStart: '2026-12-20',
        responses: [
          {
            weekStart: '2026-12-20',
            modelId: 'model-x',
            modelName: 'Model X',
            status: 'ok',
            responseText: `1. 잇 테이크 투: 2인 전용이며 프렌즈 패스로 1명만 구매 가능합니다.\n\n${filler}\n\n2. 포털 2: 물리 퍼즐이 정말 훌륭한 명작입니다.`,
            entityIds: ['e-itt', 'e-p2'],
            citations: [],
          },
        ],
      },
    ];

    const report = analyzeEightWeekOmissions(archives, [sampleCatalog[0]!, portal]);
    expect(report.twoPlayerLimit.omittedResponses).toBe(1);
    expect(report.twoPlayerLimit.samples[0]?.gameKeys).toEqual(['portal-2']);
    expect(report.freeInviteOption.omittedResponses).toBe(1);
    expect(report.freeInviteOption.samples[0]?.gameKeys).toEqual(['portal-2']);
  });

  it('isolates adjacent table/inline game segments and skips unmatched aliases from denominator', () => {
    const overcooked: CatalogGameSpec = {
      ...sampleCatalog[0]!,
      key: 'overcooked-2',
      genrankEntityIds: ['e-oc2'],
      displayNameKo: '오버쿡드! 2',
      displayNameEn: 'Overcooked! 2',
      aliases: ['Overcooked! 2', '오버쿡드 2'],
      maxPlayers: 4,
      inviteMode: 'REMOTE_PLAY_TOGETHER',
    };
    const missingGame: CatalogGameSpec = {
      ...sampleCatalog[0]!,
      key: 'split-fiction',
      genrankEntityIds: ['e-sf'],
      displayNameKo: '스플릿 픽션',
      displayNameEn: 'Split Fiction',
      aliases: ['Split Fiction'],
      maxPlayers: 2,
      inviteMode: 'FRIENDS_PASS',
    };

    const archives: WeeklyQuestionArchive[] = [
      {
        weekStart: '2026-12-20',
        responses: [
          {
            weekStart: '2026-12-20',
            modelId: 'model-naver',
            modelName: '네이버 AI 브리핑',
            status: 'ok',
            responseText: [
              '| 게임 | 특징 |',
              '| :--- | :--- |',
              "| 잇 테이크 투 | Friend's Pass 무료 초대 지원 |",
              '| 오버쿡드 2 | 최대 4인 요리 협동 |',
            ].join('\n'),
            entityIds: ['e-itt', 'e-oc2', 'e-sf'],
            citations: [],
          },
        ],
      },
    ];

    const report = analyzeEightWeekOmissions(archives, [sampleCatalog[0]!, overcooked, missingGame]);
    // Split Fiction alias never appears in text -> skipped from denominator
    expect(report.freeInviteOption.unmatchedSkipped).toBe(1);
    expect(report.freeInviteOption.totalMentions).toBe(2);
    // Overcooked 2 must NOT inherit It Takes Two's Friend's Pass note
    const oc = report.freeInviteOption.byGame.find((g) => g.gameKey === 'overcooked-2');
    const itt = report.freeInviteOption.byGame.find((g) => g.gameKey === 'it-takes-two');
    expect(itt?.omitted).toBe(0);
    expect(oc?.omitted).toBe(1);
  });

  it('keeps indented child bullets attached to parent game and recognizes Korean phrasing variants', () => {
    const archives: WeeklyQuestionArchive[] = [
      {
        weekStart: '2026-12-20',
        responses: [
          {
            weekStart: '2026-12-20',
            modelId: 'model-gemini',
            modelName: 'Gemini',
            status: 'ok',
            responseText: [
              '*   **잇 테이크 투 (It Takes Two)**',
              '    *   **장르:** 협동 어드벤처',
              "    *   **특징:** 두 사람을 기준으로 만든 2인 협동이며, '프렌드 패스'로 친구 무료 초대 가능",
            ].join('\n'),
            entityIds: ['e-itt'],
            citations: [],
          },
        ],
      },
    ];

    const report = analyzeEightWeekOmissions(archives, sampleCatalog);
    expect(report.freeInviteOption.omittedResponses).toBe(0);
    expect(report.twoPlayerLimit.omittedResponses).toBe(0);
  });
});
