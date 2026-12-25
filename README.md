# 한 명만 사면 돼? — 1/N 협동게임 공구 티켓 (`one-copy-party`)

> **금요일 밤 디스코드 친구 수만 누르면, GenRank.com 실제 AI 추천 협동게임 중 1명만 구매해 전원 탑승하는 1/N 더치페이 티켓·컨트롤러(Gamepad API) 준비 상태·실시간 Steam 원화 절약 금액을 즉시 발급합니다.**

- **라이브 URL:** https://one-copy-party.vercel.app
- **8주 과지출 & 누락 리포트:** https://one-copy-party.vercel.app/analysis
- **게임별 전용 페이지 예시:**
  - [오버쿡드! 2 (`1/N ₩1,625`)](https://one-copy-party.vercel.app/games/overcooked-2)
  - [잇 테이크 투 (`2인 전용 · Friend's Pass`)](https://one-copy-party.vercel.app/games/it-takes-two)
  - [스타듀 밸리 (`저사양 · Remote Play`)](https://one-copy-party.vercel.app/games/stardew-valley)
- **출처:** [GenRank.com](https://www.genrank.com/ko-kr/c/content-gaming-pc) (`Source: GenRank.com`) · Steam Store API (`cc=kr&l=korean`)
- **외부 LLM 의존성:** 0% (100% 결정론적 TypeScript 규칙 엔진)

---

## 실제 화면 (375px 모바일 주간/야간 · 1280px 데스크톱)

| 375px 모바일 (주간 보드) | 375px 모바일 (금요일 밤 모드) |
| :---: | :---: |
| <img src="./public/screenshots/mobile-lobby-375.png" alt="375px 모바일 1/N 공구 티켓" width="270" /> | <img src="./public/screenshots/mobile-night-375.png" alt="375px 모바일 금요일 밤 다크 모드" width="270" /> |

<p align="center">
  <img src="./public/screenshots/desktop-lobby-1280.png" alt="1280px 데스크톱 2열 로비" width="760" />
</p>

---

## 8주 실제 GenRank 원문 × Steam 가격에서 찾아낸 과지출 반전

최근 8주(`2026-11-01 ~ 2026-12-20`) GenRank.com [**"친구랑 같이 하기 좋은 PC 게임 추천해 줘"**](https://www.genrank.com/ko-kr/q/gaming-pc-best-general-2) 실제 응답 **58건**을 **게임별 근접 문맥(앞 80자 ~ 뒤 260자)** 으로 분석하고 Steam 실시간 한국 원화(KRW) 가격을 곱했습니다 ([`lib/engine/overpayment.ts`](./lib/engine/overpayment.ts)).

- **1명 구매 무료 초대 옵션 누락 `82%` (`46 / 56건`)**
- **누락 1건당 평균 과지출 `₩20,894`** *(누락 추천 1건당 1팀이 전원 개별 구매 시 가정)*
- **8주 누적 과지출 위험액 `₩2,319,220`**
- **2인 전용 정원 제한 누락 `17%` (`9 / 52건`)** — 잇 테이크 투·스플릿 픽션·포털 2 등
- **저사양 노트북 질문 교차 `5종`** — `스타듀 밸리`, `포털 2`, `테라리아`, `레프트 4 데드 2`, `어몽 어스`

---

## 주요 기능 및 코드 구조

1. **1/N 공구 티켓 & 파티 좌석 테이블 ([`components/party/PartyLobbyClient.tsx`](./components/party/PartyLobbyClient.tsx), [`lib/engine/seat-allocator.ts`](./lib/engine/seat-allocator.ts))**
   - 2~6명 인원 선택, 저사양 노트북 필터, 좌석별 보유/미보유 1탭 전환
   - 5가지 실제 초대 방식(`FRIENDS_PASS`, `REMOTE_PLAY_TOGETHER` 분할 상한 반영, `GIFT_COPY_BUNDLE` 1+1 선물 사본, `FREE_TO_PLAY`, `EACH_MUST_OWN`)
   - **양쪽 절취선 티켓 스텁**에 `1/N 인당 단가`, `각자 구매 대비 절약률(%)`, `총 절약액(₩)` 즉시 계산
   - **디스코드 정산·소집장 복사** (1/N 송금 정산 문구 + 실행 안내 자동 포함) & 파티 공유 URL
   - **재방문 루프 2종:** 상단 `이번 주 1/N 최저가` 실시간 할인 스트립 + `오늘 플레이 완료` 기록(`localStorage`, `안 해본 게임` 필터)
   - **금요일 밤 다크 모드** ([`components/party/ThemeToggle.tsx`](./components/party/ThemeToggle.tsx), `app/globals.css`)
2. **실시간 컨트롤러 감지 — 브라우저 `Gamepad API` ([`components/party/GamepadDetector.tsx`](./components/party/GamepadDetector.tsx))**
   - `navigator.getGamepads()`로 연결된 USB/블루투스 패드를 실시간 감지해 Remote Play Together 게스트 조작 준비 여부 안내 (패드 미연결 시 0~3대 시뮬레이션 지원)
3. **가격 투명성 — Steam 실시간 KRW + IsThereAnyDeal(ITAD)**
   - 기본 1/N 정산은 지역 가격·2시간 환불이 보장되는 **Steam Store API KRW**를 기준으로 계산
   - 유료 게임마다 **공식 리셀러·역대 최저가 (`isthereanydeal.com/steam/app/{appId}/`)** 링크와 환불 불가·KR 지역 등록 주의 안내 병기
4. **Steam 보유 게임 연동 & 친절한 예외/지연 안내 ([`app/api/steam/owned/route.ts`](./app/api/steam/owned/route.ts), [`lib/steam/owned-client.ts`](./lib/steam/owned-client.ts))**
   - 공개 Steam 프로필 URL·SteamID64·커스텀 ID 조회 (`STEAM_WEB_API_KEY` 미설정 시 공개 XML 폴백)
   - 2초 이상 지연 안내, 비공개 프로필 안내, 필터 빈 결과 초기화 버튼, 저장소 오류 화면(`noindex`) 완비
5. **게임별 SEO 페이지 & 동적 한글 OG 이미지**
   - 23개 개별 라우트 ([`app/games/[key]/page.tsx`](./app/games/[key]/page.tsx)) — 고유 `<title>`, `<meta description>`, `canonical`, 없는 키 진짜 HTTP 404 + `noindex`
   - 동적 OG PNG 생성 ([`app/api/og/route.tsx`](./app/api/og/route.tsx)) — `/api/og`, `/api/og?game={key}`, `/api/og?view=analysis`
   - [`app/sitemap.ts`](./app/sitemap.ts) (25개 실도메인 URL), [`app/robots.ts`](./app/robots.ts)

---

## 주간 자동 갱신 & 사용한 API 경로

- **자동 갱신 워크플로:** [`.github/workflows/refresh-weekly.yml`](./.github/workflows/refresh-weekly.yml) (매주 일요일 `10:00 UTC / 19:00 KST` 실행 + 수동 실행)
- **수집·검증·발행 스크립트:** [`scripts/refresh-edition.ts`](./scripts/refresh-edition.ts) (불변 번들 `editions/{week}-r1/bundle.json` + ETag 조건부 포인터 `latest.json`, `X-GenRank-Stale`·주차 불일치·부분 실패 시 발행 차단)
- **로컬 원자적 교체 & 오류 마스킹:** [`lib/storage/refresh-helpers.ts`](./lib/storage/refresh-helpers.ts)
- **GenRank.com API v2 (서버/CLI 전용 · `Authorization: Bearer`, `language=ko`):**
  - `GET /api/v2/runs?language=ko&scope=national&weeks=8`
  - `GET /api/v2/categories/content-gaming-pc/matrix?language=ko&limit=30`
  - `GET /api/v2/questions/gaming-pc-best-general-2/results?language=ko&week={week}`
  - `GET /api/v2/questions/gaming-pc-best-general-5/results?language=ko&week={week}`
- **Steam Store API:** `GET https://store.steampowered.com/api/appdetails?appids={id}&cc=kr&l=korean`

---

## 로컬 실행 & 테스트

```bash
npm install
cp .env.example .env.local
# .env.local에 GENRANK_API_KEY 입력 (BLOB_READ_WRITE_TOKEN 미입력 시 .local-blob/ 모드)

npm test          # 6개 테스트 파일, 21/21 통과
npm run typecheck # TypeScript 타입 오류 0건
npm run refresh:local
npm run dev
```

*(※ `.env*` 및 `.local-blob/`은 `.gitignore` 처리되어 비밀 키나 하드코딩 스냅샷을 커밋하지 않습니다.)*
