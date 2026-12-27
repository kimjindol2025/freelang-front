# FreeLang Front AI evaluation baseline

Captured 2026-10-18. The evaluator and model runner copy the project into
isolated temporary directories, so generated files and contract data do not
change the worktree. The first deterministic run used fingerprint
`6a2fcad11f8bdd2f8e98aa421687175f6e7b09a739d0bc5f382188d3ebd7b003` (394 files).
The current run uses fingerprint
`d8a9027ac3f0074a6049ed95c94ed2c3ba485f92fe416cf3d1af34585353b241` (398 files).
The 398-file fingerprint includes the added verified contexts and API contract.

## Deterministic candidate acceptance

| Case | Result | Input bytes | Assertions | Required checks |
|---|---:|---:|---:|---|
| `ssr-page` | PASS | 2,432 | 2/2 | build, language, typecheck |
| `server-form` | PASS | 4,662 | 11/11 | build, language, typecheck, GET/POST runtime, scaffold |
| `island-data-ui` | PASS | 4,034 | all pass | build, language, adapter, People API runtime, browser |

The full suite passed 3/3 cases with zero blocked checks and a 100% browser pass
rate. The browser contract ran three People/Market steps with zero console and
network errors. The People API contract verified GET, valid add, persistence
through a follow-up GET, and a 400 response for a blank name. The form contract
verified GET fields, valid POST success, and invalid POST error behavior.

## Final model run

Qwen `qwen2.5:7b` completed the same three generation tasks twice using seed 42,
temperature 0, and the same starting fingerprint. Both full runs passed, and
both produced identical output hashes, token counts, and attempt counts per
case.

| Case | Result in both runs | Attempts / revisions | Prompt / completion tokens | Selected context bytes |
|---|---:|---:|---:|---:|
| `ssr-page` | PASS | 2 / 1 | 1,633 / 446 | 1,259 |
| `server-form` | PASS | 2 / 1 | 1,395 / 489 | 657 |
| `island-data-ui` | PASS | 1 / 0 | 1,767 / 586 | 2,263 |

The final Qwen solve rate was 3/3 in both repeated runs. The first model
measurement in the earlier 394-file setup passed only the SSR case; the formal
form and Island cases failed. The setup has since changed through targeted
examples, improved source diagnostics, a raw-source response option, stronger
runtime checks, and acceptance of equivalent valid data representations. These
results show a repeatable end-to-end improvement in the current setup, but are
not a controlled estimate of how much each individual change contributed.

## Changes informed by failures

The initial formal form attempts repeatedly had an unmatched parenthesis at
`pages/ai-eval/form.flx:11`. A short, compiler-verified
`server-form-pattern.fl` was added as the selected task context. Qwen then
passed the formal form case in two attempts and one revision.

The initial Island runs omitted the API file, emitted invalid JSON around
FreeLang object literals, or produced incomplete source. The runner now supports
sequential per-file requests with raw FreeLang source output, strips common
Markdown fences, and preserves prompt/context hashes and per-call token counts.
Two small, complete `.flx` examples provide compiler-verified UI and API
patterns. A runtime API contract checks the generated endpoint behavior.

A later failed candidate exposed `Unexpected token 'for'` and unmatched
parentheses, while JSON build mode returned no diagnostic because the Island
JavaScript validator exited early. The build now records Island JavaScript
syntax failures in its JSON report with the source path, allowing the repair
prompt to see the compiler error. The compiler-verified pattern then yielded an
Island candidate that passed build, API, adapter, and browser checks on its
first attempt.

The initial 3B Island candidate also omitted `pages/people/api.flx`; adapter
and browser checks were marked BLOCKED after build failure. The failure was
retained as a task-size and output-format result, not counted as a pass.

## Interpretation and next work

The fixed acceptance suite and current Qwen setup are reproducible on the
recorded fingerprint: the repeated full model runs produced identical passing
results. Keep the fingerprint, model, seed, temperature, prompt/context hashes,
actual token counts, attempts, revisions, output hashes, and check results with
future comparisons. A new model or materially changed context requires a new
paired run before drawing a solve-rate comparison.
