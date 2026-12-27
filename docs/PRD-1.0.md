# FreeLang Front 1.0 PRD (초안)

작성 2026-12-27 · 상태: **검수 전 초안** · 기준: `dev` `d06677b`

## 1. 목표

`.flx`로 라우팅·SSR·API·Island UI·SSE를 만들고, 빌드·시험·타입 검사 결과를 그대로 믿을 수 있는 1.0을 낸다.

순서: (1) 상태 점검 → **(2) 1.0** → (3) Node·TS 걷어내기.

## 2. 원칙 (총감독 지시)

- 기준 언어는 **FX**다.
- AFJ는 참고만 하고 **연결하지 않는다**.
- C를 쓰지 않는다. 필요한 기능은 **FX 표준 함수**로 만든다.

## 3. 현재 상태

| 항목 | 결과 |
|---|---|
| 브랜치 | `dev` = `origin/dev`. `master`보다 3 앞섬. `feat/build-fl`과는 141 / 34로 갈라짐 |
| 빌드 | PASS. 221 라우트, 헬퍼 파일 15, 오류 0, 경고 12, Island 시험 12/12 |
| `.fl`·`.flx` 시험 46개 | 45 PASS(준비 조건을 갖춘 뒤), 1 미실행(`test_server.fl`, 포트 40850 고정) |
| JS 시험 4개 | 3 PASS, 1 FAIL(`test-fl-loop-humanshare.js`) |
| 정적 라우트 GET 209개 | 200: 137, 302: 63, 401: 1, 404: 1, 405: 4, **500: 3** |
| 500 라우트 | `/shop`, `/examples/32-afldb-batch-write`, `/examples/35-date-contract` (`master`에서도 동일) |
| 게이트 | SSE·SPA·next90 matrix PASS. 계약 스크립트 15개 중 13 PASS |
| 게이트 FAIL | `front-language-conformance`(erp2 페이지의 `db-query` 직접 호출), `ai-contract-gate`(build 단계 exit 1, 원인 UNVERIFIED) |
| 타입 검사 | **FAIL/미완.** 전체 스크립트는 500초에도 안 끝남. 생성물 `_app.fl` 단독 검사는 2초에 오류 16건(`round` 인자 수) |

500 원인: 예제 32·35는 `page_…__inner` 함수 없음. `/shop`은 UNVERIFIED.

### 기능별 확인 범위

| 기능 | 돌려 본 것 | UNVERIFIED |
|---|---|---|
| 라우팅·SSR | 정적 GET 209개 | 동적 라우트 12개 |
| API | GET, next90 matrix | POST 전반 |
| Island | 빌드 시 12건, SPA 계약 | 실제 브라우저 조작 |
| SSE | 스트림 2개와 계약 | 장시간 연결 |
| 헬퍼 | 빌드 로드, 라우트를 통한 간접 실행 | 함수별 시험 |

AFLDB는 닫힌 포트로 돌려 놓고 점검했으므로 **실제 AFLDB 연동은 UNVERIFIED**.

### Node·TS·Python

- JS 50파일: 런타임 번들 1(46,317줄), 그 밖 49(11,955줄; `scripts` 26, 루트 17, `tests` 3, 기타 3)
- TS 0, Python 파일 0. raw `<script>`가 있는 `.flx` 2
- 빌드 도구, 개발 서버, 런타임 모두 Node 위에서 돈다.

### FX·AFJ와의 관계

- `runtime/bootstrap.js`는 `freelang-v11-fx`(`b4e7e17`, 45,096줄)의 `bootstrap.js`와 **다르다**. 출처 버전은 UNVERIFIED.
- `package.json`이 `freelang-v11 ^11.6.19`에 의존한다.
- `ai-eval.js`, `ai-eval-model.js`의 기본 실행기가 **AFJ 경로**다.
- 언어 계약이 `server-*`·`db-*`를 v11-AFJ, `afldb-*`를 AFJ-DB95로 분류한다.
- `next90-release-gate.js`의 기본 FX 경로(`platform/freelang-v11-fx`)는 이 PC에 없다.

## 4. 범위

**안**
- FX 런타임 기준 고정(버전·출처 기록)과 AFJ 연결 제거
- 타입 검사 완주와 오류 0
- 500 라우트, 실패 게이트, 실패 시험 수정
- 한 번에 돌리는 검증 명령 하나
- 언어 명세(`FRONT-LANG.md`)와 실제 동작 일치
- `erp2`를 언어 저장소에서 분리 ([계획](ERP2-SPLIT-PLAN.md))

**밖**
- Node·TS 걷어내기(1.0 다음 단계)
- 네이티브 빌드(`feat/build-fl`)의 기본값 전환
- `erp2` 업무 기능 추가, DB 자체 엔진

## 5. 합격 기준

| # | 기준 | 확인 방법 |
|---|---|---|
| 1 | 빌드 오류 0, 경고 0 | `node fl-front-build.js` |
| 2 | 타입 검사 120초 안에 완료, 오류 0 | `npm run typecheck` |
| 3 | 언어 시험 전부 PASS, 미실행 0 (분리 전 50개. 분리 후 옮겨 쓸 시험 수는 미정) | 검증 명령 |
| 4 | 정적 GET 500 0건, 동적 12개 확인 | 라우트 점검 스크립트 |
| 5 | POST 라우트 전부에 시험 1개 이상 | 시험 목록 대조 |
| 6 | 게이트 전부 PASS | `npm run verify` (BASE_URL 지정) |
| 7 | AFJ 경로 참조 0 (문서 제외) | 검색 |
| 8 | Island 핵심 4패턴 브라우저 확인 4/4 | 브라우저 계약 |
| 9 | 깨끗한 복제본에서 위 전부 재현 | 새 clone |

## 6. 단계

1. **검증을 믿을 수 있게:** 타입 검사 정지 원인 해결, 시험 준비 조건을 실행기에 담기 (기준 2, 3). FX 표준 함수에 없는 기능 목록을 함께 조사
2. **빨간불 끄기:** `round` 16건, 500 3건, 게이트 2건, JS 시험 1건 (1, 4, 6)
3. **FX 고정·AFJ 분리** (7)
3-1. **erp2 분리:** 외부 앱 폴더 빌드 지원 → 복사·검증 → 제거
4. **빈 곳 시험:** POST, 동적 라우트, 브라우저 (4, 5, 8)
5. **1.0 판정:** 깨끗한 복제본 재현 후 태그 (9)

각 단계에서 `fix/reliable-build-diagnostics` 반영 여부를 먼저 본다(1단계).

## 7. 위험

- FX 런타임으로 바꾸면 지금 통과하는 시험이 깨질 수 있다. 차이 규모는 UNVERIFIED.
- FX 표준 함수에 없는 기능(SSE, multipart, SQLite 등)이 있으면 FX 쪽 작업이 먼저 필요하다. 목록은 UNVERIFIED.
- FX 런타임도 JS 번들이라 3단계(Node 제거)는 런타임 자체의 문제다.
- 공개 저장소의 git 기록에는 분리 후에도 `erp2`가 남는다.

## 8. 결정 (2026-12-27)

1. `erp2`는 언어 저장소에서 분리한다 (Kim). 원격 반영과 공개 기록 삭제는 별도 승인
2. 합격 기준 1의 "경고 0"은 유지한다 (총감독)
