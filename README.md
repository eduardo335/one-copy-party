# 한 명만 사면 돼? — AI가 추천한 게임에 친구 넷을 앉혀봤다 (`one-copy-party`)

> **이번 주 GenRank.com AI 6곳이 처음 꺼낸 협동게임에 친구 2~6명을 직접 앉혀보고, 같은 AI 답변 안의 1명 구매 대안을 절취선으로 꺼내 실시간 탑승·1/N 정산 티켓을 발급하는 서비스입니다.**

- **라이브 URL:** https://one-copy-party.vercel.app
- **8주 인원별 생존율 & 조건 분석:** https://one-copy-party.vercel.app/analysis
- **게임별 전용 페이지 예시:**
  - [오버쿡드! 2 (`4인 · Remote Play · 1/N ₩1,625`)](https://one-copy-party.vercel.app/games/overcooked-2)
  - [스타듀 밸리 (`PC 온라인 8인 · 화면분할 4인`)](https://one-copy-party.vercel.app/games/stardew-valley)
  - [잇 테이크 투 (`2인 전용 · Friend's Pass`)](https://one-copy-party.vercel.app/games/it-takes-two)
- **출처:** [GenRank.com](https://www.genrank.com/ko-kr/c/content-gaming-pc) (`Source: GenRank.com`) · Steam Store API (`cc=kr&l=korean`, 가격 수집일 표기)
- **외부 LLM 의존성:** 0% (100% 결정론적 TypeScript 규칙 엔진)

---

## 실제 화면 (375px 모바일 · 1280px 데스크톱)

| 375px 모바일 — AI 좌석 재배정 | 375px 모바일 — 실시간 탑승 티켓 | 375px 모바일 — 8주 분석 |
| :---: | :---: | :---: |
| <img src="./public/screenshots/mobile-lobby-375.png" alt="375px 모바일 AI 6곳 좌석 테스트" width="240" /> | <img src="./public/screenshots/mobile-room-375.png" alt="375px 모바일 실시간 탑승 티켓" width="240" /> | <img src="./public/screenshots/mobile-analysis-375.png" alt="375px 모바일 8주 인원별 분석" width="240" /> |

<p align="center">
  <img src="./public/screenshots/desktop-lobby-1280.png" alt="1280px 데스크톱 6 AI 티켓 로비" width="760" />
</p>

---

## `2026-12-20-r2` 실측 데이터에서 확인한 핵심 발견

최근 8주(`2026-11-01 ~ 2026-12-20`) GenRank.com [**"친구랑 같이 하기 좋은 PC 게임 추천해 줘"**](https://www.genrank.com/ko-kr/q/gaming-pc-best-general-2) 실제 응답 **58건**과 23종 Steam Store 한국 가격(수집일: `2026-12-25`)을 결합해 얻은 결과입니다.

### 1. 이번 주 AI 6곳의 ‘처음 등장한 게임’에 4명을 앉힌 결과
- **첫 등장 게임 4인 가능:** **`0 / 6곳`** (ChatGPT · Claude · Gemini · Google AI 개요 · 네이버 AI 브리핑 = `잇 테이크 투`, 네이버 AI탭 = `스플릿 픽션` — 모두 2인 전용)
- **같은 AI 답변 안의 4인 1카피 대안:** **`4 / 6곳`** (`오버쿡드! 2`, `스타듀 밸리`, `플레이트업!`)
- *(※ ‘처음 등장한 게임’은 원문 텍스트 등장 순서이며 AI의 절대 순위나 오류를 뜻하지 않습니다. 원 질문에는 인원 조건이 없습니다.)*

### 2. 인원별 유료 1회 구매 가능 비율 (8주 언급 380건 · 23종 매핑 기준)
- **2명 파티:** **`48.7%`** (`10종` · `185 / 380회`, 무료 `2종` 별도)
- **3명 파티:** **`17.6%`** (`3종` · `67 / 380회`, 무료 `2종` 별도)
- **4명 파티:** **`17.6%`** (`3종` · `67 / 380회`, 무료 `1종` 별도)
- **5~6명 파티:** **`0%`** (`0종`, 무료 `1종`만 즉시 합류)

### 3. 문단·중첩 불릿 분리 기반 구매 조건 안내 분석 (분모 분리 기준)
타 게임의 `Friend's Pass` / `2인` 문구가 인접 게임에 섞이지 않도록 문단·표 행·들여쓰기 불릿 단위로 분리하고, 원문 미매칭 건은 분모에서 제외했습니다 ([`lib/engine/omission-analyzer.ts`](./lib/engine/omission-analyzer.ts)).

- **무료 초대 안내 미검출:** 응답 단위 **`50 / 56건 (89%)`** · 게임 언급 단위 **`141 / 179회 (79%)`** · 미매칭 제외 `4건`
- **2인 정원 제한 미검출:** 응답 단위 **`14 / 52건 (27%)`** · 게임 언급 단위 **`18 / 96회 (19%)`** · 미매칭 제외 `2건`
- **가상 구매 차액 참고(분석 페이지 전용):** 게임별 최대 무료초대 인원 · `2026-12-25` Steam 가격 가정 시 미검출 언급당 평균 `₩19,436` *(실제 결제나 소비자 피해 조사가 아니며, 메인·OG에서 가상 누적액은 사용하지 않습니다)*
- **저사양 노트북 질문 교차:** `5종` (`스타듀 밸리`, `포털 2`, `테라리아`, `레프트 4 데드 2`, `어몽 어스`)

---

## 주요 기능 및 코드 구조

1. **AI 6곳 첫 등장 좌석 재배정 무대 ([`components/party/AiSeatingStage.tsx`](./components/party/AiSeatingStage.tsx), [`lib/engine/ai-seating.ts`](./lib/engine/ai-seating.ts))**
   - 2~6명 인원을 누르면 이번 주 AI 6곳의 첫 등장 게임에 좌석 도트(`● ● ○ ○`)가 실시간으로 채워지고 정원 초과 여부를 즉시 표시
   - **절취선 버튼(`아무도 빼지 않고 다시 찾기`)** 을 누르면 **같은 AI 답변 원문 안의 1카피 대안**으로 티켓이 뒤집히고, 카드별 원문 발췌와 GenRank 원문 질문 링크를 바로 확인
2. **친구가 탑승할 때마다 가격이 바뀌는 실시간 티켓 ([`app/room/[code]/page.tsx`](./app/room/[code]/page.tsx), [`components/room/LiveRoomClient.tsx`](./components/room/LiveRoomClient.tsx), [`lib/storage/room-store.ts`](./lib/storage/room-store.ts))**
   - [`POST /api/rooms`](./app/api/rooms/route.ts)로 익명 파티 방 생성 (24시간 만료, 정원 초과·패드 상태 모순 `400` 차단, IP/인스턴스 생성 빈도 제한 `429`, Vercel Private Blob `useCache: false` + 로컬 락파일 폴백)
   - [`GET/PATCH /api/rooms/[code]`](./app/api/rooms/[code]/route.ts)는 **`ETag`(`ifMatch`, 약한 `W/` 정규화) 조건부 쓰기 + 충돌 시 재조회·좌석 재병합(최대 4회, 초과 시 `409`)**으로 동시 탑승 시 기록 유실을 방지합니다.
   - 친구가 각자 닉네임·보유 여부·컨트롤러(`Gamepad API` 기기 실측 vs 수동 명시 분리)를 제출하면 **총 결제액(`₩6,500 → ₩0`)과 호스트 배정**이 즉시 바뀌며, 방 OG(`/api/og?room=...`)는 `no-store`로 최신 상태를 반영합니다.
   - 폴링은 `useRef` 기반 `15초 간격 · 최대 10분/40회` 상한으로 제한되며 `410`/`503` 시 즉시 중단하고, 개인 Steam ID/전체 라이브러리는 저장하지 않습니다.
3. **정확한 좌석 배정 & 1원 보존 1/N 정산 ([`lib/engine/seat-allocator.ts`](./lib/engine/seat-allocator.ts), [`components/party/PartyLobbyClient.tsx`](./components/party/PartyLobbyClient.tsx))**
   - 초대 절약률은 **순수 추가 구매 비용(`naiveAdditionalCostKrw`) 기준**으로 계산 (`리썰 컴퍼니` 4인·1명 보유 → 절약 `₩0`, `0%`)
   - 나머지 1원 보존 정수 분할 (`오버쿡드! 2` 3인 `₩6,500` → `₩2,166 + ₩2,167 + ₩2,167`)
   - `스타듀 밸리` PC 온라인 최대 8인 / Remote Play 화면 분할 4인 정확 분리
   - **공유 링크 읽기 전용 분리:** 친구 설정 링크 진입 시 기존 개인 `playedKeys` 기록을 절대 덮어쓰지 않음 (`[내 설정으로 저장]` 시에만 반영)
4. **게임별 상세 · ITAD 공식 리셀러 참고 · 동적 한글 OG**
   - 23개 개별 라우트 ([`app/games/[key]/page.tsx`](./app/games/[key]/page.tsx)) — 없는 키 진짜 HTTP 404 + `noindex`, `Steam 가격` 수집일 표기, `IsThereAnyDeal(ITAD)` 공식 리셀러·역대 최저가 링크(환불 불가·KR 지역 주의문 병기)
   - 동적 OG PNG ([`app/api/og/route.tsx`](./app/api/og/route.tsx)) — 기본(`0/6 → 4/6`), `?game=&seats=&owners=`, `?room={code}`, `?view=analysis`

---

## 주간 자동 갱신 & 사용한 API 경로

- **자동 갱신 워크플로:** [`.github/workflows/refresh-weekly.yml`](./.github/workflows/refresh-weekly.yml) (매주 일요일 `10:00 UTC / 19:00 KST` 실행 + 수동 실행)
- **수집·검증·발행 스크립트:** [`scripts/refresh-edition.ts`](./scripts/refresh-edition.ts) (불변 번들 `editions/{week}-r{n}/bundle.json` + ETag 조건부 포인터 `latest.json`)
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

npm test          # 8개 테스트 파일, 30/30 통과 (동시 탑승 직렬화 포함)
npm run typecheck # TypeScript 타입 오류 0건
npm run build
npm run refresh:local
npm run dev
```

*(※ `.env*` 및 `.local-blob/`은 `.gitignore` 처리되어 비밀 키나 하드코딩 스냅샷을 커밋하지 않습니다.)*
