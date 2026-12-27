# 1단계 지시서: 검증 정상화 (대상: freelang-front-dev-codex)

폴더 `/home/kim/kim/platform/freelang-front-dev`, `dev`(d06677b)에서 작업 브랜치 `work/verify-1` 생성. 푸시 0, 커밋은 검수 뒤.
기준 언어 FX, AFJ 연결 금지, C 금지. 근거: `docs/PRD-1.0.md`.

1. `npm run typecheck`가 500초에도 안 끝나는 원인을 구간별 시간으로 제시하고 고친다.
   합격: 120초 안에 종료. 참고: `_app.fl` 단독 검사는 2초, 오류 16건(`round` 인자 수).
2. 시험 실행기 하나를 만든다(FreeLang 우선). 준비 조건 포함:
   임시 DB `/tmp/erp2-test-*.db`, migration 시험은 `-prepare`를 같은 DB에 먼저, 모의 서버 44091(201)·Resend(`MESSAGE_MODE=resend`, `RESEND_API_URL`),
   `ECOUNT_MODE=test` + 가짜 `ECOUNT_COM_CODE/USER_ID/API_CERT_KEY`, `test_server.fl`의 40850 서버. `AFLDB_URL`은 닫힌 포트, 서버 기동 대기(약 9초).
   합격: 한 명령으로 `.fl`·`.flx` 46 + JS 4의 PASS/FAIL/미실행 수 출력, FAIL이 있으면 exit≠0.
3. FX 표준 함수에 없는 기능(SSE, multipart, SQLite 등) 목록을 `freelang-v11-fx`와 대조해 개수와 근거로 보고. 연결·수정 없이 조사만.

보고: 숫자로, 못 돌린 것은 UNVERIFIED, HANDOFF.airc 갱신, "다 됐다" 금지.
