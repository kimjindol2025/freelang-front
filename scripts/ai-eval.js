#!/usr/bin/env node
'use strict';

// Deterministic acceptance runner for the FreeLang Front AI task set.
// Node is used as a minimal bridge because the benchmark must launch existing
// npm/FreeLang/browser processes and aggregate their machine-readable results.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');

const ROOT = path.resolve(__dirname, '..');
const registry = JSON.parse(fs.readFileSync(path.join(ROOT, 'ai-eval.json'), 'utf8'));
const excludedDirectories = new Set(['.git', 'node_modules']);
const excludedFiles = new Set(['.build-state.json', '_app.fl']);
const args = process.argv.slice(2);
const getArg = (name) => {
  const at = args.indexOf(name);
  return at < 0 ? null : args[at + 1] || null;
};
const hasFlag = (name) => args.includes(name);
const checkDefinitions = {
  build: { command: process.execPath, args: ['fl-front-build.js', '--json'], required: true },
  language: { command: 'npm', args: ['run', 'language:check'], required: true },
  typecheck: { command: 'npm', args: ['run', 'typecheck'], required: true },
  scaffold: { command: 'npm', args: ['run', 'scaffold:contract'], required: true },
  adapter: { command: 'npm', args: ['run', 'adapter:collection'], required: true },
  browser: { command: 'npm', args: ['run', 'browser:contract'], required: true },
  'form-runtime': { command: process.execPath, args: ['scripts/form-runtime-contract.js'], required: true },
  'people-api': { command: process.execPath, args: ['scripts/people-api-contract.js'], required: true },
};

function emit(result, outFile) {
  const json = `${JSON.stringify(result, null, 2)}\n`;
  if (outFile) fs.writeFileSync(path.resolve(outFile), json);
  process.stdout.write(json);
}

function tail(value, maxLines = 10) {
  return String(value || '').trim().split(/\r?\n/).filter(Boolean).slice(-maxLines);
}

function checkEvidence(id, result) {
  const output = `${result.stdout || ''}\n${result.stderr || ''}`;
  if (id === 'build') {
    const start = output.indexOf('{');
    if (start >= 0) {
      try {
        const report = JSON.parse(output.slice(start));
        const diagnostics = Array.isArray(report.diagnostics) ? report.diagnostics : [];
        const errors = diagnostics.filter((item) => /error/i.test(String(item.severity || item.level || '')));
        const items = errors.length ? errors : (Array.isArray(report.issues) ? report.issues.filter((item) => item.level === 'error') : []);
        const evidence = items.slice(0, 10).map((item) => {
          const location = item.file ? `${item.file}${item.line ? `:${item.line}` : ''}${item.column ? `:${item.column}` : ''}: ` : '';
          return `${location}${item.code ? `${item.code} ` : ''}${item.message || item.message_en || JSON.stringify(item)}`;
        });
        if (evidence.length) return evidence;
      } catch {}
    }
  }
  const lines = tail(output);
  if (lines.length) return lines;
  return [result.error?.message || `process exited with status ${result.status}`];
}

function wait(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

function choosePort() {
  const source = 'const net=require("node:net");const s=net.createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})';
  const result = spawnSync(process.execPath, ['-e', source], { encoding: 'utf8', timeout: 5000 });
  const port = Number(String(result.stdout || '').trim());
  return result.status === 0 && port > 0 ? port : null;
}

function startCandidateServer(root) {
  const port = choosePort();
  if (!port) return { error: 'could not reserve a local candidate-server port' };
  const server = spawn(process.execPath, ['runtime/bootstrap.js', 'run', 'server.fl'], {
    cwd: root,
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, PORT: String(port), FL_HTTP_ALLOW: '127.0.0.1,localhost' },
  });
  server.unref();
  const baseUrl = `http://127.0.0.1:${port}`;
  const curl = ['-fsS', '--max-time', '1', `${baseUrl}/people`];
  for (let attempt = 0; attempt < 30; attempt++) {
    if (server.exitCode !== null) return { error: `candidate server exited with code ${server.exitCode}` };
    const probe = spawnSync('curl', curl, { encoding: 'utf8', stdio: 'ignore', timeout: 1500 });
    if (probe.status === 0) return { server, baseUrl, port };
    wait(500);
  }
  try { server.kill('SIGTERM'); } catch {}
  return { error: `candidate server did not become ready at ${baseUrl}/people` };
}

function stopCandidateServer(server) {
  if (!server?.pid) return;
  try { server.kill('SIGTERM'); } catch {}
  for (let attempt = 0; attempt < 10; attempt++) {
    if (server.exitCode !== null) return;
    wait(100);
  }
  try { server.kill('SIGKILL'); } catch {}
}

function copyFilter(source, sourceRoot) {
  const relative = path.relative(sourceRoot, source);
  if (!relative) return true;
  const parts = relative.split(path.sep);
  if (parts.some((part) => excludedDirectories.has(part) || part === 'uploads')) return false;
  const base = path.basename(source);
  if (excludedFiles.has(base) || /^\.env(?:\.|$)/.test(base)) return false;
  return !/\.(?:db|sqlite|sqlite3)$/i.test(base);
}

function snapshot(root, sourceRoot, gitRoot) {
  const files = [];
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (!copyFilter(full, sourceRoot)) continue;
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile()) {
        const relative = path.relative(sourceRoot, full).split(path.sep).join('/');
        const hash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
        files.push({ path: relative, sha256: hash });
      }
    }
  }
  visit(root);
  files.sort((a, b) => a.path.localeCompare(b.path));
  const treeHash = crypto.createHash('sha256');
  for (const file of files) treeHash.update(`${file.path}\0${file.sha256}\n`);
  const revision = spawnSync('git', ['-C', gitRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  return {
    revision: revision.status === 0 ? revision.stdout.trim() : null,
    fingerprint: treeHash.digest('hex'),
    file_count: files.length,
  };
}

function checkCase(entry, root, metric) {
  const sources = entry.sources.map((file) => {
    const full = path.resolve(root, file);
    const inside = full.startsWith(`${root}${path.sep}`);
    if (!inside || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
      return { file, exists: false, bytes: 0, sha256: null };
    }
    const body = fs.readFileSync(full);
    return {
      file,
      exists: true,
      bytes: body.length,
      sha256: crypto.createHash('sha256').update(body).digest('hex'),
    };
  });
  const contextSpecs = entry.context || entry.sources.map((file) => ({ file }));
  const context = contextSpecs.map((item) => {
    const full = path.resolve(root, item.file);
    const inside = full.startsWith(`${root}${path.sep}`);
    if (!inside || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
      return { file: item.file, exists: false, from: null, to: null, bytes: 0, sha256: null };
    }
    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
    const from = Math.max(1, Number.isInteger(item.from) ? item.from : 1);
    const to = Math.min(lines.length, Math.max(from, Number.isInteger(item.to) ? item.to : lines.length));
    const selected = lines.slice(from - 1, to).join('\n');
    return {
      file: item.file,
      exists: true,
      from,
      to,
      bytes: Buffer.byteLength(selected, 'utf8'),
      sha256: crypto.createHash('sha256').update(selected).digest('hex'),
    };
  });
  const assertions = (entry.assertions || []).flatMap((item) => {
    const full = path.resolve(root, item.file);
    const inside = full.startsWith(`${root}${path.sep}`);
    const exists = inside && fs.existsSync(full) && fs.statSync(full).isFile();
    const source = exists ? fs.readFileSync(full, 'utf8') : '';
    const contains = (item.contains || []).map((text) => ({
      file: item.file,
      contains: text,
      pass: exists && source.includes(text),
    }));
    const containsAny = (item.contains_any || []).map((texts) => ({
      file: item.file,
      contains_any: texts,
      pass: exists && texts.some((text) => source.includes(text)),
    }));
    const counts = (item.counts || []).map(({ text, equals }) => {
      const actual = source.split(text).length - 1;
      return { file: item.file, text, equals, actual, pass: exists && actual === equals };
    });
    const excludes = (item.not_contains || []).map((text) => ({
      file: item.file,
      not_contains: text,
      pass: exists && !source.includes(text),
    }));
    return [...contains, ...containsAny, ...counts, ...excludes];
  });
  const promptBytes = Buffer.byteLength(entry.task, 'utf8');
  const contextBytes = promptBytes + context.reduce((sum, item) => sum + item.bytes, 0);
  const checks = [];
  let browserServer = null;
  for (const id of entry.checks) {
    const definition = checkDefinitions[id];
    if (!definition) {
      checks.push({ id, required: true, status: 'FAIL', exit: null, error: 'unknown check id' });
      continue;
    }
    const buildCheck = checks.find((check) => check.id === 'build');
    if (buildCheck?.status === 'FAIL' && ['typecheck', 'adapter', 'browser', 'form-runtime'].includes(id)) {
      checks.push({
        id,
        required: definition.required,
        status: 'BLOCKED',
        exit: null,
        evidence: ['skipped because the candidate build failed'],
      });
      continue;
    }
    let browserServerError = null;
    let browserBaseUrl = null;
    if (id === 'browser' || id === 'form-runtime' || id === 'people-api') {
      const needsCdp = id === 'browser';
      const browserUrl = (process.env.FL_BROWSER_DEBUG_URL || 'http://127.0.0.1:9222').replace(/\/$/, '');
      const cdp = needsCdp
        ? spawnSync('curl', ['-fsS', '--max-time', '2', `${browserUrl}/json/version`], {
          encoding: 'utf8', stdio: 'ignore', timeout: 3000,
        })
        : { status: 0 };
      if (cdp.status === 0) {
        const started = startCandidateServer(root);
        browserServer = started.server || null;
        browserBaseUrl = started.baseUrl || null;
        browserServerError = started.error || null;
      }
    }
    const started = performance.now();
    const result = browserServerError
      ? { status: 1, stdout: '', stderr: browserServerError }
      : spawnSync(definition.command, definition.args, {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        FL_TOOLS_DISPATCH_ROOT: process.env.FL_TOOLS_DISPATCH_ROOT || '/home/kim/kim/platform/freelang-tools',
        FREELANG_AFJ_RUNNER: process.env.FREELANG_AFJ_RUNNER || '/home/kim/kim/platform/freelang-afj/bootstrap.js',
        ...(browserBaseUrl ? { FL_FRONT_BASE_URL: browserBaseUrl } : {}),
      },
      timeout: 180000,
      maxBuffer: 64 * 1024 * 1024,
    });
    if (browserServer) {
      stopCandidateServer(browserServer);
      browserServer = null;
    }
    const output = `${result.stdout || ''}\n${result.stderr || ''}`;
    const blocked = id === 'browser' && /BROWSER_CONTRACT=BLOCKED|CDP_UNAVAILABLE/.test(output);
    const timedOut = result.error?.code === 'ETIMEDOUT';
    const status = blocked ? 'BLOCKED' : (!timedOut && result.status === 0 ? 'PASS' : 'FAIL');
    checks.push({
      id,
      required: definition.required,
      status,
      exit: result.status,
      duration_ms: Math.round(performance.now() - started),
      evidence: checkEvidence(id, result),
      ...(browserBaseUrl ? { candidate_server_url: browserBaseUrl } : {}),
      ...(result.error ? { error: result.error.message } : {}),
    });
  }
  const missingSources = sources.filter((source) => !source.exists).map((source) => source.file);
  const missingContext = context.filter((item) => !item.exists).map((item) => item.file);
  const requiredChecks = checks.filter((check) => check.required);
  const status = missingSources.length || missingContext.length || assertions.some((assertion) => !assertion.pass)
    || requiredChecks.some((check) => check.status === 'FAIL')
    ? 'FAIL'
    : requiredChecks.some((check) => check.status === 'BLOCKED')
      ? 'BLOCKED'
      : 'PASS';
  return {
    id: entry.id,
    task: entry.task,
    status,
    sources,
    missing_sources: missingSources,
    assertions,
    checks,
    context,
    missing_context: missingContext,
    input: { prompt_bytes: promptBytes, context_bytes: contextBytes - promptBytes, total_bytes: contextBytes },
    model_metrics: metric || null,
  };
}

const selectedIds = getArg('--case');
const selected = selectedIds ? selectedIds.split(',').filter(Boolean) : registry.cases.map((item) => item.id);
const unknownIds = selected.filter((id) => !registry.cases.some((item) => item.id === id));
if (registry.schema !== 'fl-front-ai-eval/1' || unknownIds.length) {
  emit({ schema: 'fl-front-ai-eval-result/1', status: 'FAIL', error: unknownIds.length ? `unknown cases: ${unknownIds.join(',')}` : 'invalid registry schema' });
  process.exit(2);
}
if (hasFlag('--list')) {
  process.stdout.write(`${JSON.stringify({ schema: registry.schema, cases: registry.cases }, null, 2)}\n`);
  process.exit(0);
}

const root = path.resolve(getArg('--project') || ROOT);
if (!fs.existsSync(path.join(root, 'package.json'))) {
  emit({ schema: 'fl-front-ai-eval-result/1', status: 'FAIL', error: `project package.json not found: ${root}` }, getArg('--out'));
  process.exit(2);
}
let metrics = {};
if (getArg('--metrics')) {
  try { metrics = JSON.parse(fs.readFileSync(path.resolve(getArg('--metrics')), 'utf8')); }
  catch (error) {
    emit({ schema: 'fl-front-ai-eval-result/1', status: 'FAIL', error: `invalid --metrics JSON: ${error.message}` }, getArg('--out'));
    process.exit(2);
  }
}
const metricErrors = [];
if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics)) metricErrors.push('metrics must be a JSON object');
else {
  for (const [caseId, value] of Object.entries(metrics)) {
    if (!registry.cases.some((entry) => entry.id === caseId)) metricErrors.push(`unknown metrics case: ${caseId}`);
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      metricErrors.push(`${caseId}: metrics must be an object`);
      continue;
    }
    for (const field of ['ai_attempts', 'revisions', 'context_tokens']) {
      const minimum = field === 'ai_attempts' ? 1 : 0;
      if (!Number.isInteger(value[field]) || value[field] < minimum) {
        metricErrors.push(`${caseId}: ${field} must be an integer >= ${minimum}`);
      }
    }
  }
}
if (metricErrors.length) {
  emit({ schema: 'fl-front-ai-eval-result/1', status: 'FAIL', error: metricErrors }, getArg('--out'));
  process.exit(2);
}
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'fl-front-ai-eval-'));
try {
  fs.cpSync(root, temp, { recursive: true, filter: (source) => copyFilter(source, root) });
  const candidateSnapshot = snapshot(temp, temp, root);
  const cases = registry.cases.filter((entry) => selected.includes(entry.id))
    .map((entry) => checkCase(entry, temp, metrics[entry.id] || null));
const passed = cases.filter((entry) => entry.status === 'PASS').length;
const blocked = cases.filter((entry) => entry.status === 'BLOCKED').length;
const completed = cases.length - blocked;
const browserChecks = cases.flatMap((entry) => entry.checks).filter((check) => check.id === 'browser');
const browserDone = browserChecks.filter((check) => check.status !== 'BLOCKED');
const result = {
  schema: 'fl-front-ai-eval-result/1',
  status: cases.some((entry) => entry.status === 'FAIL') ? 'FAIL' : blocked ? 'BLOCKED' : 'PASS',
  project: path.relative(process.cwd(), root) || '.',
  isolated_copy: true,
  candidate: candidateSnapshot,
  started_at: new Date().toISOString(),
  case_count: cases.length,
  summary: {
    passed_cases: passed,
    failed_cases: cases.filter((entry) => entry.status === 'FAIL').length,
    blocked_cases: blocked,
    candidate_acceptance_rate: completed ? Number((passed / completed).toFixed(4)) : null,
    task_completion_rate: cases.length ? Number((completed / cases.length).toFixed(4)) : null,
    browser_pass_rate: browserDone.length
      ? Number((browserDone.filter((check) => check.status === 'PASS').length / browserDone.length).toFixed(4))
      : null,
    browser_blocked: browserChecks.filter((check) => check.status === 'BLOCKED').length,
  },
  metric_notes: {
    input_bytes: 'task prompt UTF-8 bytes plus selected context line ranges; deterministic proxy, not model token usage',
    model_metrics: 'optional values from --metrics JSON; provide ai_attempts, revisions, and context_tokens per case from actual model runs',
  },
  cases,
};
emit(result, getArg('--out'));
process.exitCode = result.status === 'PASS' ? 0 : result.status === 'BLOCKED' ? 3 : 1;
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
