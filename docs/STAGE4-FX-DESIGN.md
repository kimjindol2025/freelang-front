# 4단계 설계: FX 고정 · AFJ 분리 (2026-12-27, 코덱스 미전달)

기준 `bcaef0a`, FX `freelang-v11-fx` `b4e7e17`.

## 측정
| 항목 | 값 |
|---|---|
| FX에 없는 함수 (언어) | **4개**: `server_sse`(2회), `sse_send`(4회), `sse_alive`(2회), `http_request_multipart`(시험 1회) |
| FX에 없는 함수 (erp2) | 1개: `server_sse` |
| FX로 `server.fl` 실행 | 실패: `server_sse` 함수 없음 |
| `server_sse` 2줄을 뺀 복사본 | 기동 성공, 정적 GET 144개: 200 136 · 302 2 · 401 1 · 404 1 · 405 4 · **500 0** |
| FX `check _app.fl` | 오류 **1,805건** (`h` 1,103, `layout-html` 99 …). 실행은 되므로 검사기 차이로 추정(원인 UNVERIFIED) |
| AFJ 문자열이 있는 소스 파일 | 10개 (`scripts` 9 중심, 언어 계약 JSON 포함) |

함수 목록은 이름 대조 방식이라 누락이 있을 수 있음. FX에서 시험 11개·POST·multipart는 **미실행**.

## 설계
1. **FX 실행을 시험에 올린다:** `FREELANG_FRONT_RUNNER`로 FX를 지정해 시험 11개·라우트를 돌리고 실패 목록 작성
2. **없는 함수 4개:** 먼저 FX의 `server_hold_response`·`server_send_held` 위에 `.fl`로 SSE를 만들 수 있는지 확인. 안 되면 FX 표준 함수로 추가(FX 저장소 변경, 별도 승인). C 금지
3. **검사기:** 1,805건의 원인 분류 후 FX 쪽 문제인지 생성 코드 문제인지 판정. 검사 완화 금지
4. **런타임 고정:** `runtime/bootstrap.js`를 FX 커밋 해시로 기록, `freelang-v11` npm 의존 제거 검토
5. **AFJ 제거:** 10개 파일의 기본 경로·계약 분류를 FX로

## 합격 기준
FX로 언어 시험 11/11, erp2 41/41, GET 500 0, SSE 2 라우트 실제 수신, 타입 검사 오류 0, AFJ 참조 0.

## 코덱스 지시 (1차, 조사만)
`work/fx-pin`을 `work/erp2-split`에서 생성. 설계 1·2·3을 조사해 실패 목록·개수·SSE 구현 가능 여부를 보고. FX 저장소 수정 금지, 푸시 0, 커밋은 검수 뒤.
