# 완료 보고 04: 3단계 erp2 분리 + 경고 0 (2026-12-27)

작업 `freelang-front-dev-codex`, 검수 Claude 세션(복사본 재실행). 브랜치 `work/erp2-split`, 기준 `8668a84`.

| 항목 | 분리 전 | 분리 후 |
|---|---|---|
| 언어 라우트 | 221 | 157 |
| 경고 | 11 | 0 (언어·erp2 모두) |
| 언어 시험 | 50 | 11/11 (FL 6 + JS 5, 개수 고정) |
| erp2 시험 | - | 41/41 |
| conformance | 34/35 | 35/35 |
| 타입 검사 / AI 게이트 | exit 0 / 4/4 | exit 0 / 4/4 |
| GET 155 (SSE 2 제외) | 500 0 | 500 0 (코덱스 수치, 1차 검수에서 재현) |

- erp2 위치: `/home/kim/kim/apps/freelang-erp2` (113개 이동). 빌드: 언어 폴더에서 `FL_APP_DIR=<erp2> node fl-front-build.js`

## 위험 · 남은 것
- erp2 폴더는 **git 관리가 안 됨**(바깥 `/home/kim/kim` 저장소의 untracked). 비공개 저장소 결정 필요
- 공개 저장소 기록에는 erp2가 남아 있음
- UNVERIFIED: SSE 2 라우트 GET, 실제 브라우저, AFLDB 연동
- `server_sse`는 FX에 없음. FX 고정·AFJ 분리가 다음 단계
- GitHub 푸시 안 함 (`work/*` 브랜치는 로컬에만)

## 알아둘 것
- JSON 규칙: 서버 `json_parse`, Island `json-parse`. 1차 작업에서 규칙이 뒤집혔다가 검수 후 원복
