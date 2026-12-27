#!/usr/bin/env node
'use strict';

// Local Ollama generation loop for the fixed FreeLang Front acceptance suite.
// Node is the bridge for HTTP, filesystem isolation, and existing project checks.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const registry = JSON.parse(fs.readFileSync(path.join(ROOT, 'ai-eval.json'), 'utf8'));
const args = process.argv.slice(2);
const arg = (name, fallback = null) => {
  const index = args.indexOf(name);
  return index < 0 ? fallback : (args[index + 1] || fallback);
};
const model = arg('--model', process.env.OLLAMA_MODEL || 'qwen2.5:7b');
const ollama = (arg('--ollama', process.env.OLLAMA_URL || 'http://127.0.0.1:11434')).replace(/\/$/, '');
const maxAttempts = Math.max(1, Math.min(5, Number(arg('--attempts', '3')) || 3));
const selected = arg('--case', 'ssr-page').split(',').filter(Boolean);
const seed = Number(arg('--seed', '42'));
const temperature = Number(arg('--temperature', '0'));
const repairTemperature = Math.max(0, Math.min(1, Number(arg('--repair-temperature', '0.3')) || 0.3));
const outFile = arg('--out');
const candidateOut = arg('--candidate-out');
const attemptsOut = arg('--attempts-out');
const scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fl-front-model-'));
const baselineRoot = path.join(scratchRoot, 'baseline');
const tempRoot = path.join(scratchRoot, 'candidate');
const ignoreDirs = new Set(['.git', 'node_modules', 'uploads']);
const ignoreFiles = new Set(['.build-state.json', '_app.fl']);

function safeTarget(root, name) {
  if (typeof name !== 'string' || path.isAbsolute(name)) throw new Error(`invalid target path: ${name}`);
  const full = path.resolve(root, name);
  if (!full.startsWith(`${root}${path.sep}`)) throw new Error(`target escapes candidate: ${name}`);
  return full;
}

function copyFilter(source, sourceRoot) {
  const relative = path.relative(sourceRoot, source);
  if (!relative) return true;
  const parts = relative.split(path.sep);
  if (parts.some((part) => ignoreDirs.has(part))) return false;
  const base = path.basename(source);
  return !ignoreFiles.has(base) && !/^\.env(?:\.|$)/.test(base) && !/\.(?:db|sqlite|sqlite3)$/i.test(base);
}

function fingerprintProject(root) {
  const files = [];
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (!copyFilter(full, root)) continue;
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile()) {
        const relative = path.relative(root, full).split(path.sep).join('/');
        const sha256 = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
        files.push({ path: relative, sha256 });
      }
    }
  }
  visit(root);
  files.sort((a, b) => a.path.localeCompare(b.path));
  const tree = crypto.createHash('sha256');
  for (const file of files) tree.update(`${file.path}\0${file.sha256}\n`);
  return { fingerprint: tree.digest('hex'), file_count: files.length };
}

function runEvaluator(caseId, candidate, metricsFile, reportFile) {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/ai-eval.js'), '--case', caseId,
    '--project', candidate, '--metrics', metricsFile, '--out', reportFile], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 240000,
    maxBuffer: 64 * 1024 * 1024,
    env: {
      ...process.env,
      FL_TOOLS_DISPATCH_ROOT: process.env.FL_TOOLS_DISPATCH_ROOT || '/home/kim/kim/platform/freelang-tools',
      FREELANG_AFJ_RUNNER: process.env.FREELANG_AFJ_RUNNER || '/home/kim/kim/platform/freelang-afj/bootstrap.js',
    },
  });
  if (!fs.existsSync(reportFile)) throw new Error(`acceptance evaluator did not create report: ${result.stderr || result.error?.message || result.status}`);
  return JSON.parse(fs.readFileSync(reportFile, 'utf8'));
}

function failedChecks(report) {
  const item = report.cases?.[0];
  if (!item) return Array.isArray(report.error) ? report.error.join('\n') : (report.error || 'No case result');
  const failures = [];
  for (const check of item.checks || []) {
    if (check.status === 'PASS') continue;
    if (check.id === 'build' && item.checks.some((candidate) => candidate.id === 'typecheck' && candidate.status === 'FAIL')) continue;
    if (check.id === 'form-runtime' && item.checks.some((candidate) => ['build', 'typecheck'].includes(candidate.id) && candidate.status === 'FAIL')) continue;
    const details = [];
    for (const evidence of check.evidence || []) {
      let parsed;
      try { parsed = JSON.parse(evidence); } catch {}
      if (parsed?.schema === 'fl-front-typecheck/1') {
        for (const failed of (parsed.checks || []).filter((entry) => entry.status === 'FAIL')) {
          const sourceLines = failed.evidence || [];
          const useful = sourceLines.flatMap((line, index) => {
            if (!/arity|E_PARSE|파싱 오류|type-check|필요|Expected|Unexpected/i.test(line)) return [];
            return sourceLines.slice(Math.max(0, index - 1), Math.min(sourceLines.length, index + 3));
          });
          details.push(`${failed.name}: ${failed.detail || 'failed'}${useful.length ? `\n${useful.slice(-4).join('\n')}` : ''}`);
        }
      } else {
        const sourceDiagnostic = evidence.match(/^([\w./\[\]-]+\.flx):(\d+):\s*(.*)$/);
        if (sourceDiagnostic) {
          const [, sourceFile, sourceLine, message] = sourceDiagnostic;
          try {
            const full = safeTarget(tempRoot, sourceFile);
            if (fs.existsSync(full)) {
              const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
              const line = Number(sourceLine);
              const excerpt = lines.slice(Math.max(0, line - 3), Math.min(lines.length, line + 2))
                .map((text, index) => `${Math.max(1, line - 2) + index}: ${text}`);
              const repairHint = /여는 짝 없는|unmatched|extra closing/i.test(message)
                ? `Compiler repair: line ${sourceLine} contains one unmatched closing parenthesis. Remove exactly one closing ) on that line; preserve the request argument inside layout-html.`
                : /닫는 짝 없는|unclosed|missing closing/i.test(message)
                  ? `Compiler repair: add the missing closing parenthesis around the expression at line ${sourceLine}; keep the existing arguments and behavior.`
                  : '';
              details.push(`${sourceFile}:${sourceLine}: ${message}${repairHint ? `\n${repairHint}` : ''}\n${excerpt.join('\n')}`);
            } else details.push(evidence);
          } catch { details.push(evidence); }
        } else {
          details.push(evidence);
        }
      }
    }
    failures.push(`${check.id}: ${check.status}\n${details.join('\n')}`);
  }
  const failedAssertions = (item.assertions || []).filter((assertion) => !assertion.pass);
  if (failedAssertions.length) {
    failures.push(`Acceptance assertions failed: ${failedAssertions.map((x) => {
      if (x.contains) return `${x.file} contains ${JSON.stringify(x.contains)}`;
      if (x.contains_any) return `${x.file} contains none of ${x.contains_any.map((value) => JSON.stringify(value)).join(', ')}`;
      if (x.not_contains) return `${x.file} must not contain ${JSON.stringify(x.not_contains)}`;
      if (x.text !== undefined) return `${x.file} has ${x.actual} occurrences of ${JSON.stringify(x.text)}; expected ${x.equals}`;
      return JSON.stringify(x);
    }).join('; ')}`);
  }
  if (item.missing_sources?.length) failures.push(`Missing required source files: ${item.missing_sources.join(', ')}`);
  return (failures.join('\n\n') || `Overall status: ${item.status}`).slice(-3000);
}

function promptFor(entry, context, targets, previousFailure, attempt) {
  const contextText = context.map((item) => `### ${item.file}:${item.from}-${item.to}\n${item.body}`).join('\n\n');
  const acceptanceGaps = (entry.assertions || []).filter((assertion) => targets.includes(assertion.file)).flatMap((assertion) => {
    const full = safeTarget(tempRoot, assertion.file);
    const exists = fs.existsSync(full);
    const source = exists ? fs.readFileSync(full, 'utf8') : '';
    const gaps = (assertion.contains || []).filter((literal) => !source.includes(literal))
      .map((literal) => `${assertion.file}: include the exact literal ${JSON.stringify(literal)}`);
    for (const alternatives of assertion.contains_any || []) {
      if (!alternatives.some((literal) => source.includes(literal))) {
        gaps.push(`${assertion.file}: include one valid form of this requirement: ${alternatives.map((literal) => JSON.stringify(literal)).join(' or ')}`);
      }
    }
    for (const count of assertion.counts || []) {
      const actual = source.split(count.text).length - 1;
      if (!exists || actual !== count.equals) gaps.push(`${assertion.file}: ${JSON.stringify(count.text)} occurs ${actual} times; required ${count.equals}`);
    }
    for (const literal of assertion.not_contains || []) {
      if (source.includes(literal)) gaps.push(`${assertion.file}: remove the forbidden literal ${JSON.stringify(literal)}`);
    }
    return gaps;
  });
  const current = targets.map((name) => {
    const file = safeTarget(tempRoot, name);
    return `### Current ${name}\n${fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '(not created)'}`;
  }).join('\n\n');
  const sourceOnly = entry.generation.output_format === 'source';
  return [
    sourceOnly
      ? 'You are implementing a FreeLang Front task. Return only the complete FreeLang source file. Do not return JSON, markdown fences, a filename, or an explanation.'
      : 'You are implementing a FreeLang Front task. Return only valid JSON matching {"files":[{"path":"...","content":"..."}]}.',
    'Use only FreeLang syntax demonstrated in the supplied context. Do not add markdown fences, comments outside source, or files outside the listed target paths.',
    `Task: ${entry.task}`,
    `Allowed target paths: ${targets.join(', ')}`,
    `Attempt: ${attempt} of ${maxAttempts}`,
    (targets.length === 1 ? entry.generation.target_instructions?.[targets[0]] : null) || entry.generation.instructions || 'Requirements: page modules expose (defn render [req]); call the shared layout with the request value and the exact number of arguments shown in the examples; avoid trailing commas; preserve valid FreeLang forms.',
    sourceOnly
      ? `Output only the source contents for ${targets[0]}.`
      : `Return every allowed target exactly once: ${targets.join(', ')}.`,
    previousFailure && acceptanceGaps.length
      ? `Unmet acceptance requirements (copy these literals exactly; do not paraphrase):\n${acceptanceGaps.join('\n')}`
      : '',
    previousFailure ? `Repair directive: change the current target to fix these exact acceptance failures. Do not repeat the same invalid output. Address the source file and line named by compiler diagnostics first:\n${previousFailure}` : '',
    'Selected project context:', contextText,
    'Current target files:', current,
  ].filter(Boolean).join('\n\n');
}

async function generate(prompt, targetPaths, maxTokens, attemptSeed, attemptTemperature, contextWindow, outputFormat, timeoutMs) {
  const response = await fetch(`${ollama}/api/generate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      prompt,
      stream: false,
      ...(outputFormat === 'source' ? {} : { format: 'json' }),
      options: { seed: attemptSeed, temperature: attemptTemperature, num_predict: maxTokens, num_ctx: contextWindow },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`Ollama HTTP ${response.status}: ${(await response.text()).slice(0, 1000)}`);
  const payload = await response.json();
  if (outputFormat === 'source') {
    if (targetPaths.length !== 1) throw new Error('source output format requires exactly one target path');
    const rawResponse = String(payload.response || '');
    const content = rawResponse.trim().replace(/^```[\w-]*\s*\r?\n([\s\S]*?)\r?\n```\s*$/i, '$1');
    if (!content) {
      const error = new Error('model returned an empty source file');
      error.promptTokens = Number(payload.prompt_eval_count) || 0;
      error.completionTokens = Number(payload.eval_count) || 0;
      error.rawResponse = rawResponse;
      throw error;
    }
    return {
      parsed: { files: [{ path: targetPaths[0], content }] },
      promptTokens: Number(payload.prompt_eval_count) || 0,
      completionTokens: Number(payload.eval_count) || 0,
    };
  }
  let parsed;
  try { parsed = JSON.parse(payload.response); }
  catch {
    const error = new Error(`model response was not valid JSON: ${String(payload.response).slice(0, 1200)}`);
    error.promptTokens = Number(payload.prompt_eval_count) || 0;
    error.completionTokens = Number(payload.eval_count) || 0;
    error.rawResponse = String(payload.response);
    throw error;
  }
  if (!parsed || !Array.isArray(parsed.files) || parsed.files.length === 0) throw new Error('model JSON must contain a non-empty files array');
  return { parsed, promptTokens: Number(payload.prompt_eval_count) || 0, completionTokens: Number(payload.eval_count) || 0 };
}

async function main() {
  const unknown = selected.filter((id) => !registry.cases.some((entry) => entry.id === id));
  if (unknown.length) throw new Error(`unknown case(s): ${unknown.join(', ')}`);
  fs.mkdirSync(baselineRoot, { recursive: true });
  fs.cpSync(ROOT, baselineRoot, { recursive: true, filter: (source) => copyFilter(source, ROOT) });
  const startingCandidate = fingerprintProject(baselineRoot);
  const caseResults = [];
  for (const caseId of selected) {
    const entry = registry.cases.find((item) => item.id === caseId);
    if (!entry.generation?.targets?.length || !entry.generation.context?.length) throw new Error(`${caseId}: generation targets/context are required in ai-eval.json`);
    fs.rmSync(tempRoot, { recursive: true, force: true });
    fs.cpSync(baselineRoot, tempRoot, { recursive: true });
    const caseStartingCandidate = fingerprintProject(tempRoot);
    const targets = entry.generation.targets;
    const context = entry.generation.context.map((item) => {
      const full = safeTarget(tempRoot, item.file);
      if (!fs.existsSync(full)) throw new Error(`${caseId}: missing generation context ${item.file}`);
      const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
      const from = Math.max(1, item.from || 1);
      const to = Math.min(lines.length, Math.max(from, item.to || lines.length));
      const body = lines.slice(from - 1, to).join('\n');
      return { file: item.file, from, to, body, bytes: Buffer.byteLength(body), sha256: crypto.createHash('sha256').update(body).digest('hex') };
    });
    for (const name of targets) {
      const full = safeTarget(tempRoot, name);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      if (fs.existsSync(full)) fs.rmSync(full, { force: true });
    }
    let failure = '';
    let report = null;
    let attempts = 0;
    let generationCalls = 0;
    let promptTokens = 0;
    let completionTokens = 0;
    const contextWindow = Math.max(2048, Math.min(32768, Number(entry.generation.num_ctx) || 4096));
    const promptHashes = [];
    const promptBytes = [];
    const promptTokensByAttempt = [];
    const completionTokensByAttempt = [];
    const attemptSeeds = [];
    const attemptTemperatures = [];
    let candidateHashes = [];
    const attemptHistory = [];
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      attempts++;
      const attemptTemperature = Math.min(2, temperature + (attempt - 1) * repairTemperature);
      const targetGroups = entry.generation.sequential_targets ? targets.map((name) => [name]) : [targets];
      const roundErrors = [];
      const roundCalls = [];
      for (const targetGroup of targetGroups) {
        const prompt = promptFor(entry, context, targetGroup, failure, attempt);
        const promptHash = crypto.createHash('sha256').update(prompt).digest('hex');
        const promptSize = Buffer.byteLength(prompt, 'utf8');
        promptHashes.push(promptHash);
        promptBytes.push(promptSize);
        const attemptSeed = seed + generationCalls;
        attemptSeeds.push(attemptSeed);
        attemptTemperatures.push(attemptTemperature);
        let generated = null;
        let generationError = null;
        const outputFormat = entry.generation.output_format || 'json';
        const timeoutMs = Math.max(30000, Math.min(900000, Number(entry.generation.timeout_ms) || 300000));
        try {
          generated = await generate(
            prompt,
            targetGroup,
            entry.generation.max_tokens || 1200,
            attemptSeed,
            attemptTemperature,
            contextWindow,
            outputFormat,
            timeoutMs,
          );
        }
        catch (error) { generationError = error; }
        generationCalls++;
        const callPromptTokens = generated?.promptTokens || generationError?.promptTokens || 0;
        const callCompletionTokens = generated?.completionTokens || generationError?.completionTokens || 0;
        promptTokens += callPromptTokens;
        completionTokens += callCompletionTokens;
        promptTokensByAttempt.push(callPromptTokens);
        completionTokensByAttempt.push(callCompletionTokens);
        const writtenTargets = new Set();
        if (generated) {
          const outputPaths = generated.parsed.files.map((output) => output.path);
          const missingTargets = targetGroup.filter((name) => !outputPaths.includes(name));
          const duplicateTargets = outputPaths.filter((name, index) => outputPaths.indexOf(name) !== index);
          const unauthorizedPaths = outputPaths.filter((name) => !targetGroup.includes(name));
          if (missingTargets.length || duplicateTargets.length || unauthorizedPaths.length) {
            generationError = new Error(`${caseId}: response must contain target ${targetGroup.join(',')} exactly once; missing=${missingTargets.join(',') || 'none'} duplicate=${duplicateTargets.join(',') || 'none'} unauthorized=${unauthorizedPaths.join(',') || 'none'}`);
          }
          for (const output of generated.parsed.files) {
            if (!targetGroup.includes(output.path) || writtenTargets.has(output.path)) continue;
            writtenTargets.add(output.path);
            const full = safeTarget(tempRoot, output.path);
            if (typeof output.content !== 'string') {
              generationError = generationError || new Error(`${caseId}: ${output.path} content must be a string`);
              writtenTargets.delete(output.path);
              continue;
            }
            fs.mkdirSync(path.dirname(full), { recursive: true });
            fs.writeFileSync(full, output.content);
          }
        }
        for (const name of targetGroup) {
          if (writtenTargets.has(name)) continue;
          const full = safeTarget(tempRoot, name);
          if (!fs.existsSync(full)) fs.writeFileSync(full, '');
        }
        if (generationError) roundErrors.push(generationError.message);
        roundCalls.push({
          target_paths: targetGroup,
          seed: attemptSeed,
          temperature: attemptTemperature,
          prompt_sha256: promptHash,
          prompt_bytes: promptSize,
          prompt_tokens: callPromptTokens,
          completion_tokens: callCompletionTokens,
          output_format: outputFormat,
          timeout_ms: timeoutMs,
          ...(generationError ? { error: generationError.message.slice(0, 1200) } : {}),
        });
        if (attemptsOut && generationError?.rawResponse) {
          const attemptRoot = path.resolve(attemptsOut, caseId, `attempt-${String(attempt).padStart(2, '0')}`);
          fs.mkdirSync(attemptRoot, { recursive: true });
          const tag = targetGroup.length === 1 ? path.basename(targetGroup[0]).replace(/[^a-z0-9_.-]/gi, '_') : 'all-targets';
          fs.writeFileSync(path.join(attemptRoot, `_model-response-${tag}.txt`), generationError.rawResponse);
        }
      }
      const generationError = roundErrors.length ? new Error(roundErrors.join('\n')) : null;
      const hashes = targets.map((name) => crypto.createHash('sha256').update(fs.readFileSync(safeTarget(tempRoot, name))).digest('hex'));
      const revisions = candidateHashes.reduce((count, previous, index) => {
        const next = index + 1 < candidateHashes.length ? candidateHashes[index + 1] : hashes;
        return count + (JSON.stringify(previous) !== JSON.stringify(next) ? 1 : 0);
      }, 0);
      const metrics = {
        [caseId]: {
          ai_attempts: generationCalls,
          revisions,
          context_tokens: promptTokens,
          completion_tokens: completionTokens,
          repair_rounds: attempts,
          model_calls: generationCalls,
          context_window: contextWindow,
          model,
          seed,
          attempt_seeds: attemptSeeds,
          attempt_temperatures: attemptTemperatures,
          temperature,
          prompt_sha256: promptHashes,
          selected_context: context.map(({ file, from, to, bytes, sha256 }) => ({ file, from, to, bytes, sha256 })),
        },
      };
      const metricsFile = path.join(scratchRoot, `${caseId}-metrics.json`);
      const reportFile = path.join(scratchRoot, `${caseId}-report.json`);
      fs.writeFileSync(metricsFile, JSON.stringify(metrics));
      report = runEvaluator(caseId, tempRoot, metricsFile, reportFile);
      candidateHashes.push(hashes);
      const checkedCase = report.cases?.[0];
      const diagnostics = checkedCase ? failedChecks(report) : report.error || report.status;
      attemptHistory.push({
        attempt,
        model_calls: roundCalls,
        status: checkedCase?.status || report.status,
        output_sha256: hashes,
        check_statuses: (checkedCase?.checks || []).map(({ id, status }) => ({ id, status })),
        failed_assertions: (checkedCase?.assertions || []).filter((assertion) => !assertion.pass),
        ...(generationError ? { generation_error: generationError.message.slice(0, 1200) } : {}),
      diagnostics: checkedCase?.status === 'PASS' ? [] : String(diagnostics).split('\n').slice(0, 24),
      });
      if (attemptsOut) {
        const attemptRoot = path.resolve(attemptsOut, caseId, `attempt-${String(attempt).padStart(2, '0')}`);
        for (const name of targets) {
          const destination = safeTarget(attemptRoot, name);
          fs.mkdirSync(path.dirname(destination), { recursive: true });
          fs.copyFileSync(safeTarget(tempRoot, name), destination);
        }
      }
      if (report.cases?.[0]?.status === 'PASS') break;
      failure = [
        generationError ? `The previous response was invalid or unavailable: ${generationError.message.slice(0, 1200)}` : '',
        failedChecks(report),
      ].filter(Boolean).join('\n\n');
    }
    const finalCase = report.cases?.[0] || null;
    caseResults.push({
      id: caseId,
      status: finalCase?.status || report.status,
      starting_candidate: caseStartingCandidate,
      attempts,
      model_calls: generationCalls,
      revisions: Math.max(0, candidateHashes.slice(1).filter((hashes, index) => JSON.stringify(hashes) !== JSON.stringify(candidateHashes[index])).length),
      model,
      seed,
      attempt_seeds: attemptSeeds,
      attempt_temperatures: attemptTemperatures,
      temperature,
      context_window: contextWindow,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      prompt_bytes: promptBytes,
      prompt_tokens_by_attempt: promptTokensByAttempt,
      completion_tokens_by_attempt: completionTokensByAttempt,
      selected_context_bytes: context.reduce((sum, item) => sum + item.bytes, 0),
      prompt_sha256: promptHashes,
      attempt_history: attemptHistory,
      context: context.map(({ file, from, to, bytes, sha256 }) => ({ file, from, to, bytes, sha256 })),
      acceptance_report: report,
      output_files: targets.map((name) => ({ path: name, sha256: crypto.createHash('sha256').update(fs.readFileSync(safeTarget(tempRoot, name))).digest('hex') })),
    });
    if (candidateOut) {
      const outputRoot = path.resolve(candidateOut);
      for (const name of targets) {
        const destination = safeTarget(outputRoot, name);
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.copyFileSync(safeTarget(tempRoot, name), destination);
      }
      caseResults[caseResults.length - 1].candidate_files_saved_to = outputRoot;
    }
  }
  const result = {
    schema: 'fl-front-ai-model-eval/1',
    status: caseResults.every((item) => item.status === 'PASS') ? 'PASS' : caseResults.some((item) => item.status === 'BLOCKED') ? 'BLOCKED' : 'FAIL',
    endpoint: ollama,
    starting_candidate: startingCandidate,
    cases: caseResults,
  };
  const json = `${JSON.stringify(result, null, 2)}\n`;
  if (outFile) fs.writeFileSync(path.resolve(outFile), json);
  process.stdout.write(json);
  process.exitCode = result.status === 'PASS' ? 0 : result.status === 'BLOCKED' ? 3 : 1;
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 2;
}).finally(() => {
  fs.rmSync(scratchRoot, { recursive: true, force: true });
});
