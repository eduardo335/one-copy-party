# 한 명만 사면 돼? — 오늘 밤 협동게임 소집기 (`one-copy-party`)

> **금요일 밤 디스코드 친구 수만 누르면, GenRank.com 실제 AI 추천 협동게임 중 1명만 구매해 전원 탑승하는 좌석과 실시간 Steam 원화 절약 금액을 배정합니다.**

- **라이브 URL:** https://one-copy-party.vercel.app
- **출처:** [GenRank.com](https://www.genrank.com/ko-kr/c/content-gaming-pc) (`Source: GenRank.com`) · Steam Store API (`cc=kr&l=korean`)
- **8주 AI 누락 리포트:** https://one-copy-party.vercel.app/analysis
- **외부 LLM 의존성:** 0% (100% 결정론적 TypeScript 규칙 엔진)

---

## 실제 화면 (375px 모바일 · 1280px 데스크톱)

| 375px 모바일 소집 테이블 | 1280px 데스크톱 2열 로비 |
| :---: | :---: |
| <img src="./public/screenshots/mobile-lobby-375.png" alt="375px 모바일 소집 테이블" width="280" /> | <img src="./public/screenshots/desktop-lobby-1280.png" alt="1280px 데스크톱 2열 로비" width="520" /> |

---

## 해결하려는 문제와 여는 순간

금요일 밤 10시 디스코드에 친구 4명이 모였을 때, AI에게 *"친구랑 같이 하기 좋은 PC 게임 추천해 줘"* 라고 물어보면 매번 비슷한 게임이 나옵니다.  
하지만 **최근 8주(`2026-11-01 ~ 2026-12-20`) 실제 GenRank 응답 58건을 게임별 근접 문맥으로 분석**한 결과:

- **1명 구매 무료 초대 옵션 누락 `82%` (`46 / 56건`)** — Friend's Pass나 Remote Play Together 지원 게임을 추천하면서, 해당 게임 설명 주변에 무료 초대 옵션을 적지 않았습니다.
- **2인 전용 정원 제한 누락 `17%` (`9 / 52건`)** — 잇 테이크 투·스플릿 픽션·포털 2 등 2인 전용 게임을 추천하면서, 해당 게임 설명 주변에 인원 제한을 적지 않았습니다.
- **저사양 노트북 질문 교차 `5종`** — `스타듀 밸리`, `포털 2`, `테라리아`, `레프트 4 데드 2`, `어몽 어스`

이 서비스는 단순 순위표가 아니라 **실제 좌석 배정 + 추가 구매 수량 + 실시간 Steam 원화 절약 금액 + 디스코드 소집장 복사**를 첫 화면 3초 안에 끝내는 파티 실행 도구입니다.

---

## 주요 기능

1. **오늘 밤 파티 좌석 테이블 (`/`):**
   - 인원(`2~6명`), **저사양 노트북 포함** 토글, 1탭 시나리오(`4인 · 1명 보유`, `2인 · 잇테이크투 0원`, `전원 미보유`) 지원
   - 5가지 실제 초대 방식 정밀 계산: `FREE_TO_PLAY`, `FRIENDS_PASS`(2인), `REMOTE_PLAY_TOGETHER`(게임별 분할 인원 상한 반영 — 예: *Baldur's Gate 3*·*Left 4 Dead 2*는 2인 분할 RPT / 3~4인 온라인 개별 구매), `GIFT_COPY_BUNDLE`(*Don't Starve Together* 1+1 사본), `EACH_MUST_OWN`
   - 좌석을 탭해 보유/미보유 전환 시 `호스트 (보유)` / `무료 탑승` / `1+1 구매` / `정원 초과` 역할과 절약 금액이 즉시 갱신됨
   - **Steam 보유 게임 불러오기 (`/api/steam/owned`)**: SteamID64·프로필 URL·커스텀 ID 지원, 비공개 프로필·응답 지연(`>2s`)·오류 시 1탭 수동 체크 대안 안내, `localStorage`에 우리 파티 저장
   - **디스코드 소집장 원탭 복사** + 공유 URL(`?game=&seats=&owners=&lowspec=&edition=`)
2. **8주 AI 누락 리포트 (`/analysis`):**
   - 게임별·모델별 누락률 표와 실제 응답 발췌(마크다운 표 구분선 `:---`·이스케이프 `\~` 정리 완료)
3. **게임별 전용 페이지 (`/games/[key]`, 23종):**
   - 각 게임 고유 `<title>`, `<meta description>`, `canonical`, 동적 OG 이미지(`/api/og?game={key}`), 2·3·4·6인 최소 구매 시뮬레이션 표
4. **GenRank.com 직접 연결:**
   - 홈(`/`)과 모든 게임 카드·리포트·푸터에 실제 카테고리(`/c/content-gaming-pc`), 질문(`/q/gaming-pc-best-general-2`, `/q/gaming-pc-best-general-5`), 개별 게임(`/e/{slug}`) 원페이지 링크와 측정 주(`2026-12-20`) 표시

---

## 사용한 외부 API 경로

### 1. GenRank.com API v2 (서버/CLI 전용 · `Authorization: Bearer`, `language=ko`)
- `GET /api/v2/runs?language=ko&scope=national&weeks=8` — 최근 8주 완료 측정 주 확보
- `GET /api/v2/categories/content-gaming-pc/matrix?language=ko&limit=30` — 4주 카테고리 맥락 원수
- `GET /api/v2/questions/gaming-pc-best-general-2/results?language=ko&week={week}` — 8주 협동게임 응답 원문·엔티티·출처
- `GET /api/v2/questions/gaming-pc-best-general-5/results?language=ko&week={week}` — 저사양 노트북 질문 교차 필터

### 2. Steam Store / Community API (실시간 가격·태그·보유 목록)
- `GET https://store.steampowered.com/api/appdetails?appids={id}&cc=kr&l=korean` — 실시간 KRW 가격·할인율·헤더 이미지·`Remote Play Together(44)`·`온라인 협동(38)` 태그
- `GET /api/steam/owned?id={steamIdOrUrl}` — 서버 측 보유 게임 조회 (`STEAM_WEB_API_KEY` 미설정 시 공개 XML 폴백)

---

## 주간 자동 갱신 및 저장 구조

- **불변 아카이브:** Vercel Private Blob(`editions/{week}-r1/bundle.json`) + ETag 조건부 포인터(`latest.json`)
- **Fail-Closed 게이트:** `X-GenRank-Stale` 헤더, 부분 실패, 주차 불일치 시 발행 차단
- **주간 자동화:** [`.github/workflows/refresh-weekly.yml`](./.github/workflows/refresh-weekly.yml) — 매주 일요일 `10:00 UTC (19:00 KST)` 자동 실행 및 수동 트리거 지원 (`GENRANK_API_KEY`, `BLOB_READ_WRITE_TOKEN` 시크릿 사용)
- **로컬 원자적 갱신 & 마스킹:** `lib/storage/refresh-helpers.ts` — 임시 파일→`rename` 원자적 포인터 교체, 손상 JSON 복구, 허용 코드 외 upstream 오류/토큰 마스킹

---

## 로컬 실행 & 테스트

```bash
npm install
cp .env.example .env.local
# .env.local에 GENRANK_API_KEY 입력 (BLOB_READ_WRITE_TOKEN 미입력 시 .local-blob/ 모드)

# 단위 테스트 (20개) & 타입 체크
npm test
npm run typecheck

# 8주 GenRank + 23개 Steam KRW 로컬 아카이브 발행
npm run refresh:local

# 개발 서버 실행
npm run dev
```

*(※ `.env*` 및 `.local-blob/`은 `.gitignore` 처리되어 저장소에 비밀 키나 하드코딩 스냅샷을 커밋하지 않습니다.)*
