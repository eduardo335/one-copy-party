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
    default: '한 명만 사면 돼? — 1/N 협동게임 공구 티켓',
    template: '%s | 한 명만 사면 돼?',
  },
  description:
    '금요일 밤 친구 수만 누르면 GenRank.com 추천 협동게임의 1명 구매 · 1/N 더치페이 티켓 단가, 실시간 Steam 원화 절약 금액, 컨트롤러(Gamepad API) 준비 상태, 디스코드 정산 소집장을 즉시 발급합니다.',
  openGraph: {
    type: 'website',
    locale: 'ko_KR',
    siteName: '한 명만 사면 돼?',
    title: '한 명만 사면 돼? — 1/N 협동게임 공구 티켓',
    description:
      'GenRank.com 8주 응답 × Steam 실시간 KRW 가격 × Gamepad API 감지로 1인당 공구 단가와 무료 초대 좌석을 배정합니다.',
    images: [{ url: '/api/og', width: 1200, height: 630, alt: '한 명만 사면 돼? 1/N 협동게임 공구 티켓' }],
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
                1/N 공구 티켓
              </Link>
              <Link href="/analysis" className="hover:text-[var(--ink)] hover:underline underline-offset-4">
                8주 과지출 리포트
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
              출처: GenRank.com (Source: GenRank.com) · Steam Store API (KRW 실시간 가격)
            </p>
            <p className="mt-1">
              본 서비스의 1/N 더치페이 단가·좌석 배정·8주 과지출 추산치는 GenRank.com 측정 응답과 Steam Store 공개 가격·태그를 결합해 규칙 기반으로 계산한 참고 결과이며, 게임의 품질 보증이나 실시간 프로모션 변동을 보장하지 않습니다.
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
