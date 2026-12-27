# FreeLang Front AI evaluation

`npm run ai:eval` runs fixed acceptance checks for SSR, server forms, and an
Island backed by a JSON API. `npm run ai:eval:model` asks a local Ollama model
to generate configured target files, applies the same evaluator after each
attempt, and passes failed diagnostics into a bounded repair loop. Each run
starts from an isolated project copy and leaves generated files out of the
worktree.

```sh
npm run ai:eval -- --list
npm run ai:eval -- --case ssr-page --project /path/to/candidate --out /tmp/ssr-eval.json
npm run ai:eval:model -- --case ssr-page --model qwen2.5:7b --attempts 3 --out /tmp/ssr-model-eval.json
npm run ai:eval:model -- --case ssr-page,server-form,island-data-ui --model qwen2.5:7b --attempts 3 --seed 42 --temperature 0 --out /tmp/model-suite.json
```

The model runner defaults to `http://127.0.0.1:11434`; `OLLAMA_URL` and
`OLLAMA_MODEL` select another local endpoint or model. `ai-eval.json` defines
target paths, task-specific source ranges, assertions, and checks. With
`sequential_targets: true`, the runner requests one target per model call and
evaluates all targets together. `output_format: "source"` accepts raw FreeLang
source without wrapping it in JSON, avoiding escaping errors for FreeLang maps
and strings. Other cases use JSON output. Optional `num_ctx`, `max_tokens`, and
`timeout_ms` set the Ollama context window, per-call output limit, and request
timeout.

Reports include the starting project fingerprint, prompt and context hashes,
per-call prompt and completion token counts, attempt count, source revisions,
output hashes, and acceptance checks. Malformed JSON, missing targets,
unauthorized paths, and timed-out calls are retained as failed attempts. When
Ollama does not report token usage, zero means unavailable; raw error responses
are saved under the path passed with `--attempts-out`.

The Island task also runs `people-api`: against an isolated candidate server it
checks GET output, valid add, persistence through a follow-up GET, and rejection
of a blank name. Browser checks use the same candidate copy and report
`BLOCKED` when Chrome DevTools Protocol is unavailable. Build-dependent checks
are `BLOCKED` after build failure. Failed and blocked results are distinct;
blocked checks never count as passes.

`candidate_acceptance_rate` excludes blocked cases, while
`task_completion_rate` shows how much of the suite ran. `input.total_bytes` is
the UTF-8 size of the task prompt plus selected context ranges. It is a stable
context-size proxy, not a model token count; use the measured prompt token
counts for actual model usage.

For a reproducible comparison, keep the model, seed, temperature, task
configuration, starting fingerprint, and browser checks fixed. Rerun the full
suite and compare prompt/context hashes, token counts, attempts, revisions,
output hashes, and check results. A changed starting fingerprint or context
is a new measurement and should be recorded as such.
