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

## 추가 (총감독 지시)
- erp2에 로컬 git 생성: `main` `3847f55`, 120파일, 원격 0. 위의 "git 관리가 안 됨"은 해소
- 바깥 `/home/kim/kim` 저장소와 겹침: 그 폴더를 무시하는 규칙 없음, `?? apps/`로 보임. 바깥 저장소는 변경하지 않음. 거기서 `git add -A`를 하면 중첩 저장소로 잡힐 수 있음
- 4단계 설계: `docs/STAGE4-FX-DESIGN.md`

## 왜 바꿨나
| 바꾼 것 | 이유 |
|---|---|
| `erp2` 분리 | 언어 저장소가 공개인데 업무 앱이 섞여 있었다 (Kim 결정). 남은 `conformance` 실패도 `erp2` 코드였다 |
| 빌드에 `FL_APP_DIR` 추가 | 빌드가 `pages` 위치를 고정해 밖의 앱을 만들 수 없었다 |
| SQLite·POST·multipart 시험 신규 | 이 기능의 시험이 `erp2` 시험에 기대고 있어 분리하면 없어졌다 |
| JSON 진단 규칙 원복 | 경고를 없애려고 규칙 방향을 뒤집은 것은 앞선 결정과 문서에 어긋났다. 코드를 규칙에 맞췄다 |
| 시험 개수 고정 | 시험 파일이 사라져도 통과하는 것을 막기 위해 |
| `erp2`에 로컬 git | 분리한 파일이 어느 저장소에도 관리되지 않았다 |
| `dev`에 합쳐 푸시 | 검수한 3단계를 GitHub에 반영 (Kim 지시, `bcaef0a`까지) |
