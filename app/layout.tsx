import type { Metadata } from 'next';
import Link from 'next/link';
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
    default: '한 명만 사면 돼? — 오늘 밤 협동게임 소집기',
    template: '%s | 한 명만 사면 돼?',
  },
  description:
    '금요일 밤 디스코드 친구 수만 누르면 GenRank.com AI 추천 협동게임 중 1명만 구매해 전원 탑승하는 좌석 배정·실시간 Steam 원화 절약 금액·디스코드 소집장을 즉시 계산합니다.',
  openGraph: {
    type: 'website',
    locale: 'ko_KR',
    siteName: '한 명만 사면 돼?',
    title: '한 명만 사면 돼? — 오늘 밤 협동게임 소집기',
    description:
      'GenRank.com 8주 AI 추천 × Steam 실시간 원화 가격 × 친구 보유 게임으로 추가 구매 최소 좌석과 무료 초대 방법을 배정합니다.',
    images: [{ url: '/api/og', width: 1200, height: 630, alt: '한 명만 사면 돼? 오늘 밤 협동게임 소집기' }],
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
        <div className="mx-auto flex min-h-screen w-full max-w-[1160px] flex-col px-4 py-3 sm:px-6 sm:py-4">
          <header className="mb-4 border-b-[1.5px] border-[#18181B] pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link
                href="/"
                className="font-display text-2xl tracking-tight text-[#18181B] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#18181B] sm:text-3xl"
              >
                한 명만 사면 돼?
              </Link>
              <a
                href={categoryUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded border border-[#18181B]/25 bg-white px-2 py-0.5 text-[11px] font-bold text-[#18181B] hover:border-[#18181B]"
              >
                출처: GenRank.com
              </a>
            </div>
            <nav className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-[#52525B]" aria-label="주요 메뉴">
              <Link href="/" className="text-[#18181B] hover:underline underline-offset-4">
                소집 테이블
              </Link>
              <Link href="/analysis" className="hover:text-[#18181B] hover:underline underline-offset-4">
                8주 AI 누락 리포트
              </Link>
              <a
                href={primaryQUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#18181B] hover:underline underline-offset-4"
              >
                GenRank 협동 질문 ↗
              </a>
              <a
                href={lowSpecQUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#18181B] hover:underline underline-offset-4"
              >
                GenRank 저사양 질문 ↗
              </a>
            </nav>
          </header>

          <main className="flex-1">{children}</main>

          <footer className="mt-10 border-t border-[#18181B]/20 pt-4 pb-6 text-xs leading-relaxed text-[#52525B]">
            <p className="font-bold text-[#18181B]">
              출처: GenRank.com (Source: GenRank.com) · Steam Store API (KRW 실시간 가격)
            </p>
            <p className="mt-1">
              본 서비스의 협동 좌석·구매 수량·절약 금액은 GenRank.com 측정 응답과 Steam Store 공개 가격·태그를 결합해 규칙 기반으로 계산한 참고 결과이며, 게임의 품질 보증이나 실시간 프로모션 변동을 보장하지 않습니다.
            </p>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-medium text-[#18181B]">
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
