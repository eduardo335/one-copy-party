import type { Metadata } from 'next';
import Link from 'next/link';
import { ThemeToggle } from '@/components/party/ThemeToggle';
import {
  buildGenRankCategoryUrl,
  buildGenRankQuestionUrl,
  LOW_SPEC_QUESTION_SLUG,
  PRIMARY_QUESTION_SLUG,
} from '@/lib/catalog/steam-mapping';
import { getSiteUrl } from '@/lib/utils/site-url';
import './globals.css';

const siteUrl = getSiteUrl();

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: '한 명만 사면 돼? — AI가 추천한 게임에 친구 넷을 앉혀봤다',
    template: '%s | 한 명만 사면 돼?',
  },
  description:
    '이번 주 GenRank.com AI 6곳의 첫 등장 협동게임에 친구 인원을 직접 앉혀보고, 같은 AI 답변 안의 1명 구매 대안과 실시간 탑승·1/N 정산 티켓을 즉시 발급합니다.',
  openGraph: {
    type: 'website',
    locale: 'ko_KR',
    siteName: '한 명만 사면 돼?',
    title: '한 명만 사면 돼? — AI가 추천한 게임에 친구 넷을 앉혀봤다',
    description:
      'GenRank.com AI 응답 원문 순서 × Steam Store 공개 가격 × 친구 실시간 탑승 티켓으로 아무도 빠지지 않고 놀 수 있는 게임을 찾습니다.',
    images: [{ url: '/api/og', width: 1200, height: 630, alt: '한 명만 사면 돼? AI 좌석 재배정 티켓' }],
  },
  twitter: {
    card: 'summary_large_image',
    images: ['/api/og'],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const categoryUrl = buildGenRankCategoryUrl();
  const primaryQUrl = buildGenRankQuestionUrl(PRIMARY_QUESTION_SLUG);
  const lowSpecQUrl = buildGenRankQuestionUrl(LOW_SPEC_QUESTION_SLUG);

  return (
    <html lang="ko">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Do+Hyeon&family=JetBrains+Mono:wght@500;700&family=Noto+Sans+KR:wght@400;500;700&display=swap"
        />
      </head>
      <body className="min-h-screen antialiased">
        <div className="mx-auto flex min-h-screen w-full max-w-[1160px] flex-col px-3.5 py-2.5 sm:px-6 sm:py-4">
          <header className="mb-3 border-b-[1.5px] border-[var(--ink)] pb-2.5">
            <div className="flex items-center justify-between gap-2">
              <Link
                href="/"
                className="font-display shrink-0 text-xl tracking-tight text-[var(--ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] sm:text-3xl"
              >
                한 명만 사면 돼?
              </Link>
              <div className="flex items-center gap-1.5">
                <a
                  href={categoryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 rounded border border-[var(--line-soft)] bg-[var(--surface-ticket)] px-2 py-1 text-[10px] font-bold text-[var(--ink)] hover:border-[var(--ink)] sm:text-[11px]"
                >
                  출처: GenRank.com
                </a>
                <ThemeToggle />
              </div>
            </div>
            <nav
              className="no-scrollbar mt-1.5 flex items-center gap-4 overflow-x-auto whitespace-nowrap text-[11px] font-semibold text-[var(--ink-muted)] sm:text-xs"
              aria-label="주요 메뉴"
            >
              <Link href="/" className="text-[var(--ink)] hover:underline underline-offset-4">
                AI 좌석 재배정 · 티켓
              </Link>
              <Link href="/analysis" className="hover:text-[var(--ink)] hover:underline underline-offset-4">
                8주 인원·조건 분석
              </Link>
              <a
                href={primaryQUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[var(--ink)] hover:underline underline-offset-4"
              >
                GenRank 협동 질문 ↗
              </a>
              <a
                href={lowSpecQUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[var(--ink)] hover:underline underline-offset-4"
              >
                GenRank 저사양 질문 ↗
              </a>
            </nav>
          </header>

          <main className="flex-1">{children}</main>

          <footer className="mt-8 border-t border-[var(--line-soft)] pt-4 pb-6 text-xs leading-relaxed text-[var(--ink-muted)]">
            <p className="font-bold text-[var(--ink)]">
              출처: GenRank.com (Source: GenRank.com) · Steam Store API 공개 가격 (주간 수집 기준)
            </p>
            <p className="mt-1">
              본 서비스의 좌석 배정·1/N 정산 금액·8주 조건 분석은 GenRank.com 측정 응답 원문과 Steam Store 공개 가격·지원 태그(수집일 표기)를 결합해 규칙 기반으로 계산한 참고 결과이며, 게임의 품질 보증이나 실시간 프로모션 변동을 보장하지 않습니다.
            </p>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-medium text-[var(--ink)]">
              <a href={categoryUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                GenRank PC 게임 카테고리 ↗
              </a>
              <a href={primaryQUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                친구와 함께할 PC 게임 질문 ↗
              </a>
              <a href={lowSpecQUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                저사양 노트북 질문 ↗
              </a>
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
