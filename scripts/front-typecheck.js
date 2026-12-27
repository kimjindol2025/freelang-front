#!/usr/bin/env node
/**
 * FreeLang Front type-check contract.
 *
 * The source tree and the generated `_app.fl` have different responsibilities:
 * fl-tools checks the source-side `.fl` files, while the project's own v11
 * runtime checks the generated Front artifact. Build first, then run this
 * command. It never rewrites source or generated files.
 *
 * Schema: fl-front-typecheck/1
 */
'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const RUNNER = process.env.FREELANG_FRONT_RUNNER
  || path.join(ROOT, 'runtime/bootstrap.js');
const JSON_MODE = process.argv.includes('--json');
const GENERATED = path.join(ROOT, '_app.fl');

function run(command, args, extraEnv = {}, timeout = 30000) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, ...extraEnv },
    maxBuffer: 64 * 1024 * 1024,
    timeout,
  });
  return {
    command: [command, ...args].join(' '),
    exit: result.status === null ? 1 : result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    signal: result.signal,
    error: result.status === null ? (result.error?.message || 'child process did not return an exit code') : '',
  };
}

function tail(text, count = 12) {
  return text.trim().split(/\r?\n/).filter(Boolean).slice(-count);
}

function mapGeneratedLocations(lines) {
  const stateFile = path.join(ROOT, '.build-state.json');
  if (!fs.existsSync(stateFile)) return lines;
  let lineMap;
  try { lineMap = JSON.parse(fs.readFileSync(stateFile, 'utf8')).sourceMapLines || {}; }
  catch { return lines; }
  const mapped = [];
  const seen = new Set();
  for (const line of lines) {
    mapped.push(line);
    const locations = new Set();
    const patterns = [/_app\.fl:(\d+)(?::\d+)?/, /\bline\s+(\d+):/i];
    for (const pattern of patterns) {
      const match = line.match(pattern);
      if (!match) continue;
      const source = lineMap[match[1]];
      if (source?.file && source.line) locations.add(`${source.file}:${source.line}`);
    }
    for (const location of locations) {
      const key = `${line}\0${location}`;
      if (seen.has(key)) continue;
      seen.add(key);
      mapped.push(`  source: ${location}`);
    }
  }
  return mapped;
}

function sourceCheck() {
  // `fl-tools check <root>` misclassifies this Front repository as AIRC because
  // it contains the language's SPEC.airc/HELPERS.airc documents. Check all
  // source `.fl` files directly with the declared runner; `_app.fl` is checked
  // separately below.
  const files = [];
  const excluded = [];
  const ignoredDirectories = new Set(['.git', 'node_modules', 'uploads']);
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!ignoredDirectories.has(entry.name)) visit(path.join(directory, entry.name));
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith('.fl')) continue;
      const file = path.join(directory, entry.name);
      if (entry.name === '_app.fl') excluded.push({ file: path.relative(ROOT, file), reason: 'generated artifact checked separately' });
      else files.push(file);
    }
  }
  visit(ROOT);
  files.sort();
  const startedAt = Date.now();
  const sourceBudgetMs = 90000;
  const results = [];
  for (const [index, file] of files.entries()) {
    const remainingMs = sourceBudgetMs - (Date.now() - startedAt);
    if (remainingMs <= 0) {
      results.push(...files.slice(index).map((notRunFile) => ({
        file: path.relative(ROOT, notRunFile),
        status: 'NOT_RUN',
        exit: null,
        duration_ms: 0,
        error: `source check budget ${sourceBudgetMs}ms reached`,
        signal: null,
        evidence: [],
      })));
      break;
    }
    const fileStartedAt = Date.now();
    const result = run('node', [RUNNER, 'check', file], {}, Math.min(15000, remainingMs));
    const pass = result.exit === 0;
    results.push({
      file: path.relative(ROOT, file),
      status: pass ? 'PASS' : 'FAIL',
      exit: result.exit,
      duration_ms: Date.now() - fileStartedAt,
      error: result.error,
      signal: result.signal,
      evidence: pass ? [] : tail(result.stdout + result.stderr),
    });
  }
  const summary = {
    pass: results.filter((result) => result.status === 'PASS').length,
    fail: results.filter((result) => result.status === 'FAIL').length,
    not_run: results.filter((result) => result.status === 'NOT_RUN').length,
    excluded: excluded.length,
    source_total: files.length + excluded.length,
    checked: results.filter((result) => result.status !== 'NOT_RUN').length,
  };
  const pass = summary.fail === 0 && summary.not_run === 0;
  return {
    name: 'source',
    status: pass ? 'PASS' : 'FAIL',
    command: `node ${RUNNER} check <${summary.source_total} repository .fl files>`,
    exit: pass ? 0 : 1,
    duration_ms: Date.now() - startedAt,
    detail: `source .fl ${summary.checked}/${summary.source_total} checked; ${summary.pass} PASS, ${summary.fail} FAIL, ${summary.not_run} NOT RUN, ${summary.excluded} excluded`,
    summary,
    excluded_files: excluded,
    fail_files: results.filter((result) => result.status === 'FAIL').map((result) => ({
      file: result.file,
      duration_ms: result.duration_ms,
      error: result.error,
      evidence: result.evidence,
    })),
    not_run_files: results.filter((result) => result.status === 'NOT_RUN').map((result) => result.file),
    evidence: results.filter((result) => result.status !== 'PASS')
      .map((result) => `${result.status} ${result.file} ${result.duration_ms}ms${result.error ? ` (${result.error})` : ''}`)
      .concat(results.filter((result) => result.status !== 'PASS').flatMap((result) => result.evidence)),
  };
}

function generatedCheck() {
  if (!fs.existsSync(GENERATED)) {
    return {
      name: 'generated',
      status: 'FAIL',
      command: `node ${RUNNER} check _app.fl`,
      exit: 2,
      duration_ms: 0,
      detail: '_app.fl missing; run npm run build first',
      evidence: [],
    };
  }
  if (!fs.existsSync(RUNNER)) {
    return {
      name: 'generated',
      status: 'FAIL',
      command: `node ${RUNNER} check _app.fl`,
      exit: 2,
      duration_ms: 0,
      detail: `FX runner not found: ${RUNNER}`,
      evidence: [],
    };
  }
  const startedAt = Date.now();
  const result = run('node', [RUNNER, 'check', GENERATED], {}, 20000);
  const pass = result.exit === 0;
  const output = result.stdout + result.stderr;
  const errors = output.split(/\r?\n/).filter((line) => line.includes('✖'));
  const evidence = mapGeneratedLocations(errors.length ? errors : tail(output));
  return {
    name: 'generated',
    status: pass ? 'PASS' : 'FAIL',
    command: result.command,
    exit: result.exit,
    duration_ms: Date.now() - startedAt,
    detail: pass ? 'canonical FX runner checks _app.fl' : 'generated artifact type-check failed',
    evidence: result.error ? [...evidence, `runner error: ${result.error}`] : evidence,
  };
}

const startedAt = Date.now();
const checks = [sourceCheck(), generatedCheck()];
const result = {
  schema: 'fl-front-typecheck/1',
  tool: 'freelang-front',
  runtime_runner: RUNNER,
  artifact: '_app.fl',
  checks,
  timings_ms: {
    source: checks[0].duration_ms,
    generated: checks[1].duration_ms,
    total: Date.now() - startedAt,
  },
  pass: checks.every((check) => check.status === 'PASS'),
};

if (JSON_MODE || !process.stdout.isTTY) {
  process.stdout.write(`${JSON.stringify(result)}\n`);
} else {
  for (const check of checks) {
    console.log(`${check.name}=${check.status} ${check.detail}`);
    for (const line of check.evidence) console.log(`  ${line}`);
  }
  console.log(`FRONT_TYPECHECK=${result.pass ? 'PASS' : 'FAIL'}`);
}

process.exit(result.pass ? 0 : 1);
