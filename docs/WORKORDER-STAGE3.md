# 3단계 지시서: erp2 분리 + 경고 0 (대상: freelang-front-dev-codex)

결정: conformance 남은 FAIL은 A안(분리 앞당김). `work/fix-2`(8668a84)에서 `work/erp2-split` 생성. 근거: `docs/ERP2-SPLIT-PLAN.md`.

1. 빌드가 바깥 앱 폴더(`pages`·`_layout`·`public`·`_app.fl`)를 읽는 기능 + 시험.
2. 언어 시험 보강: SQLite·POST·multipart 시험을 언어 쪽에 새로 작성 (erp2 제거 전에 PASS).
3. erp2를 `/home/kim/kim/apps/freelang-erp2`로 이동. 언어 커밋 해시를 고정해 참조.
4. 분리 전후 수치: 파일 수, 라우트, 시험, 게이트, 타입 검사, 정적 GET 상태 코드.
5. 빌드 경고 11 → 0. 진단 규칙을 끄거나 낮추지 말 것.

금지: 새 원격 저장소 생성, 푸시, 기존 git 기록 정리, AFJ 연결, C.
시험 실행기의 `total !== 50` 고정값은 분리에 맞춰 바꾸되, 전후 시험 수와 이유를 보고.
커밋은 검수 뒤. 숫자로 보고, 못 돌린 것은 UNVERIFIED, `HANDOFF.airc` 갱신.
