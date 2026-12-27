# 완료 보고 01: 동기화 · 상태 점검 · PRD 초안 (2026-12-27)

## 한 일
1. 흩어진 사본 비교 후 `freelang-front-dev` 폴더를 만들고 `dev` 브랜치를 GitHub(`kimjindol2025/freelang-front`)에 푸시. 커밋 `d06677b` = POS 브랜치 + 옛 `freelang-front` 폴더의 미커밋 수정 + erp2
2. 상태 점검(임시 복사본에서 실행)
3. `docs/PRD-1.0.md`, `docs/ERP2-SPLIT-PLAN.md`, `docs/WORKORDER-STAGE1.md` 작성

## 결과
| 항목 | 값 |
|---|---|
| 빌드 | 221 라우트, 오류 0, 경고 12 |
| `.fl`·`.flx` 시험 | 45/46 PASS, 1 미실행 |
| JS 시험 | 3/4 PASS |
| 정적 GET 209 | 500 오류 3 (`/shop`, 예제 32·35; `master`도 동일) |
| 게이트 | SSE·SPA·matrix PASS, 계약 13/15 |
| 타입 검사 | 생성물 오류 16, 전체 스크립트 500초 미완료 |

UNVERIFIED: POST, 동적 라우트 12, 실제 브라우저, AFLDB 연동.

## 결정
- erp2는 언어 저장소에서 분리 (Kim). 원격 반영·공개 기록 삭제는 별도 승인
- 경고 0 기준 유지 (총감독)

## 점검할 때 알아둘 것
- 서버 기동에 약 9초. 6초만 기다리면 접속 실패로 보인다
- 시험 일부는 준비 조건이 필요하다 (`WORKORDER-STAGE1.md` 2번)
- `AFLDB_URL`은 닫힌 포트로 돌리고 점검
- `test-fl-loop-humanshare.js`는 `pages/hs-fixture/`를 남긴다
- GitHub 기본 브랜치는 옛 계열 `feat/research-notes`. `fg.dclub.kr`에는 `dev` 미반영

## 지금 진행 중
1단계 "검증 정상화": `freelang-front-dev-codex`가 `work/verify-1`에서 작업. 검수자는 Claude 세션, 총괄은 클로드듀엣.

## 커밋 상태
`d06677b` 이후 커밋·푸시 없음. `HANDOFF.airc`와 `docs/` 문서는 미커밋.

## 왜 바꿨나
| 바꾼 것 | 이유 |
|---|---|
| 새 폴더와 `dev` 브랜치 | 언어 사본이 여러 폴더·브랜치로 갈라져 어느 것도 전부를 담지 않았다. 개발 기준을 하나로 만들기 위해 |
| POS 브랜치를 바탕으로 선택 | `master` 전부에 2커밋이 더 있었다 |
| 옛 폴더의 미커밋 수정 포함 | GitHub 어디에도 없어 잃기 쉬웠다 |
| `feat/build-fl`은 합치지 않음 | 옛 빌드 기준이라 바로 합치면 최근 진단 기능이 빠질 수 있다 |
| PRD 작성 | 다음 개발의 목표와 합격 기준을 숫자로 정하기 위해 (Kim 요청) |
