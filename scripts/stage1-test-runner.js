#!/usr/bin/env node
'use strict';

// The test bodies remain FreeLang. Node only supervises processes and local
// fixtures because FX currently exposes shell_exec_stdout but no process
// spawn/wait/terminate API with an exit status.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const RUNNER = process.env.FREELANG_FRONT_RUNNER || path.join(ROOT, 'runtime/bootstrap.js');
const APP_ROOT = path.resolve(process.env.FL_APP_DIR || ROOT);
const TEST_ROOT = path.join(APP_ROOT, 'tests');
const ERP2_APP_MODE = APP_ROOT !== ROOT;
const EXPECTED_TESTS = ERP2_APP_MODE
  ? { freelang: 41, js: 0 }
  : { freelang: 6, js: 5 };
const MOCK_PORT = 44091;
const FRONT_PORT = 40850;
const TEST_TIMEOUT_MS = Number(process.env.STAGE1_TEST_TIMEOUT_MS || 60000);
const SERVER_WAIT_MS = 9000;
const EXCLUDED_FL_TESTS = new Map([
  ['tests/fixtures/front-invalid-parens.flx', 'invalid source fixture used by front-diagnostics-contract'],
  ['tests/island.test.flx', 'Island declarations executed by the build contract, not standalone'],
  ['tests/front-post.fl', 'executed against isolated external-app server by external-app-build-contract.js'],
  ['tests/front-multipart.fl', 'executed against isolated external-app server by external-app-build-contract.js'],
]);
const JS_TESTS = ERP2_APP_MODE ? [] : [
  'test-fl-comment-defn-narrow.js',
  'test-fl-req-key-collision.js',
  'test-fl-loop-humanshare.js',
  'tests/external-app-build-contract.js',
  'tests/next90-app-matrix.js',
];
const results = [];
const tempDbPaths = new Set();
const jsFixtureDirs = [
  'pages/cdn-fixture',
  'pages/rkc-fixture',
  'pages/hs-fixture',
];
const preexistingJsFixtures = new Set(jsFixtureDirs.filter((directory) => fs.existsSync(path.join(APP_ROOT, directory))));

function walk(directory) {
  const found = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...walk(absolute));
    else if (entry.isFile()) found.push(absolute);
  }
  return found;
}

function tail(text, maxLines = 18) {
  return String(text || '').trim().split(/\r?\n/).filter(Boolean).slice(-maxLines).join('\n');
}

function appendTail(current, chunk, maxBytes = 96 * 1024) {
  const next = current + chunk.toString('utf8');
  return next.length > maxBytes ? next.slice(-maxBytes) : next;
}

function runChild(command, args, env, timeoutMs = TEST_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: APP_ROOT,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    let killTimer = null;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      killTimer = setTimeout(() => child.kill('SIGKILL'), 1500);
    }, timeoutMs);
    child.stdout.on('data', (chunk) => { stdout = appendTail(stdout, chunk); });
    child.stderr.on('data', (chunk) => { stderr = appendTail(stderr, chunk); });
    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      resolve({ code: null, signal: null, timedOut, error: error.message, stdout, stderr });
    });
    child.once('close', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      resolve({ code, signal, timedOut, error: '', stdout, stderr });
    });
  });
}

function createManagedProcess(command, args, env) {
  const child = spawn(command, args, {
    cwd: APP_ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const output = { stdout: '', stderr: '', error: '' };
  child.stdout.on('data', (chunk) => { output.stdout = appendTail(output.stdout, chunk); });
  child.stderr.on('data', (chunk) => { output.stderr = appendTail(output.stderr, chunk); });
  child.once('error', (error) => { output.error = error.message; });
  return { child, output };
}

function request(url, timeoutMs = 700) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      res.once('end', () => resolve({ ok: true, status: res.statusCode }));
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('probe timeout')));
    req.once('error', () => resolve({ ok: false, status: 0 }));
  });
}

function startMockServer() {
  let count = 0;
  const server = http.createServer((req, res) => {
    count += 1;
    req.resume();
    req.once('end', () => {
      const body = JSON.stringify({ id: `stage1-mock-${count}`, status: 'sent' });
      res.writeHead(201, {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(body),
      });
      res.end(body);
    });
  });
  return new Promise((resolve) => {
    server.once('error', (error) => resolve({ server: null, error: error.message }));
    server.listen(MOCK_PORT, '127.0.0.1', () => resolve({ server, error: '' }));
  });
}

function getClosedPort() {
  return new Promise((resolve, reject) => {
    const server = netServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

function netServer() {
  const net = require('node:net');
  return net.createServer();
}

function makeTempDb(label) {
  const safeLabel = label.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 32);
  const file = path.join('/tmp', `erp2-test-stage1-${process.pid}-${Date.now()}-${safeLabel}.db`);
  tempDbPaths.add(file);
  return file;
}

function addResult(name, status, details = {}) {
  const item = { name, status, ...details };
  results.push(item);
  const duration = details.duration_ms == null ? '' : ` ${details.duration_ms}ms`;
  const reason = details.reason ? ` — ${details.reason}` : '';
  console.log(`${status} ${name}${duration}${reason}`);
  if (status === 'FAIL') {
    const output = tail(`${details.stdout || ''}\n${details.stderr || ''}`);
    if (output) console.log(output);
    if (details.error) console.log(`ERROR ${details.error}`);
  }
}

function testEnv(base, file, dbPath) {
  const env = { ...base, ERP2_DB_PATH: dbPath };
  if (file === 'tests/erp2.ecount.fl') {
    env.ECOUNT_MODE = 'mock';
    delete env.ECOUNT_COM_CODE;
    delete env.ECOUNT_USER_ID;
    delete env.ECOUNT_API_CERT_KEY;
  }
  if (file === 'tests/erp2.email-resend.fl') env.MESSAGE_MODE = 'resend';
  if (file === 'tests/erp2.messages.fl') env.MESSAGE_MODE = 'mock';
  return env;
}

function dbGroup(file) {
  if (file === 'tests/erp2.purchases-migration-prepare.fl' || file === 'tests/erp2.purchases-migration.fl') return 'purchases-migration';
  if (file === 'tests/erp2.transfers-migration-prepare.fl' || file === 'tests/erp2.transfers-migration.fl') return 'transfers-migration';
  return file;
}

function orderedFlTests(files) {
  const pairs = [
    ['tests/erp2.purchases-migration-prepare.fl', 'tests/erp2.purchases-migration.fl'],
    ['tests/erp2.transfers-migration-prepare.fl', 'tests/erp2.transfers-migration.fl'],
  ];
  const paired = new Set(pairs.flat());
  const regular = files.filter((file) => !paired.has(file));
  const orderedPairs = pairs.flat().filter((file) => files.includes(file));
  return [...regular, ...orderedPairs];
}

async function waitForFrontServer(managed) {
  const startedAt = Date.now();
  const deadline = startedAt + SERVER_WAIT_MS;
  while (Date.now() < deadline) {
    if (managed.child.exitCode != null || managed.output.error) {
      return { ready: false, duration_ms: Date.now() - startedAt, reason: 'server process exited before readiness' };
    }
    const probe = await request(`http://127.0.0.1:${FRONT_PORT}/api/hello`);
    if (probe.ok) return { ready: true, duration_ms: Date.now() - startedAt, status: probe.status };
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return { ready: false, duration_ms: Date.now() - startedAt, reason: `no HTTP response within ${SERVER_WAIT_MS}ms` };
}

async function stopManaged(managed) {
  if (!managed || managed.child.exitCode != null) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      managed.child.kill('SIGKILL');
      resolve();
    }, 2000);
    managed.child.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
    managed.child.kill('SIGTERM');
  });
}

async function runFlTest(file, baseEnv, dbPaths, serverState) {
  if (file === 'tests/test_server.fl' && !serverState.ready) {
    addResult(file, 'NOT_RUN', { reason: serverState.reason || '40850 Front server unavailable' });
    return;
  }
  const group = dbGroup(file);
  if (!dbPaths.has(group)) dbPaths.set(group, makeTempDb(group));
  const dbPath = dbPaths.get(group);
  const env = testEnv(baseEnv, file, dbPath);
  if (file === 'tests/front-sqlite.fl') env.FL_STAGE3_SQLITE_PATH = dbPath;
  const startedAt = Date.now();
  const result = await runChild(process.execPath, [RUNNER, 'run', file], env);
  const status = !result.error && !result.timedOut && result.code === 0 ? 'PASS' : 'FAIL';
  addResult(file, status, {
    duration_ms: Date.now() - startedAt,
    exit: result.code,
    signal: result.signal,
    timeout: result.timedOut,
    error: result.error,
    stdout: result.stdout,
    stderr: result.stderr,
    database_group: group,
  });
}

async function runJsTest(file, baseEnv, serverState) {
  if (file === 'tests/next90-app-matrix.js' && !serverState.ready) {
    addResult(file, 'NOT_RUN', { reason: serverState.reason || '40850 Front server unavailable' });
    return;
  }
  const env = { ...baseEnv };
  if (file === 'tests/next90-app-matrix.js') env.FL_FRONT = `http://127.0.0.1:${FRONT_PORT}`;
  if (file === 'test-fl-comment-defn-narrow.js') {
    if (fs.existsSync(path.join(APP_ROOT, 'pages/cdn-fixture'))) {
      addResult(file, 'NOT_RUN', { reason: 'pages/cdn-fixture already exists; test would overwrite it' });
      return;
    }
  }
  if (file === 'test-fl-req-key-collision.js') {
    if (fs.existsSync(path.join(APP_ROOT, 'pages/rkc-fixture'))) {
      addResult(file, 'NOT_RUN', { reason: 'pages/rkc-fixture already exists; test would overwrite it' });
      return;
    }
  }
  if (file === 'test-fl-loop-humanshare.js') {
    if (fs.existsSync(path.join(APP_ROOT, 'pages/hs-fixture'))) {
      addResult(file, 'NOT_RUN', { reason: 'pages/hs-fixture already exists; test would overwrite it' });
      return;
    }
  }
  const startedAt = Date.now();
  const result = await runChild(process.execPath, [path.join(APP_ROOT, file)], env);
  const status = !result.error && !result.timedOut && result.code === 0 ? 'PASS' : 'FAIL';
  addResult(file, status, {
    duration_ms: Date.now() - startedAt,
    exit: result.code,
    signal: result.signal,
    timeout: result.timedOut,
    error: result.error,
    stdout: result.stdout,
    stderr: result.stderr,
  });
}

async function main() {
  if (!fs.existsSync(RUNNER)) throw new Error(`FreeLang runner not found: ${RUNNER}`);
  const allFlTests = walk(TEST_ROOT)
    .filter((file) => file.endsWith('.fl') || file.endsWith('.flx'))
    .map((file) => path.relative(APP_ROOT, file).split(path.sep).join('/'))
    .sort();
  const exclusions = allFlTests.filter((file) => EXCLUDED_FL_TESTS.has(file));
  const flTests = orderedFlTests(allFlTests.filter((file) => !EXCLUDED_FL_TESTS.has(file)));
  const jsTests = JS_TESTS.filter((file) => fs.existsSync(path.join(APP_ROOT, file)));
  if (flTests.length !== EXPECTED_TESTS.freelang || jsTests.length !== EXPECTED_TESTS.js) {
    throw new Error(`test inventory mismatch for ${ERP2_APP_MODE ? 'external ERP2' : 'language'} app: FreeLang=${flTests.length}/${EXPECTED_TESTS.freelang}, JS=${jsTests.length}/${EXPECTED_TESTS.js}`);
  }

  const closedPort = await getClosedPort();
  const baseEnv = {
    ...process.env,
    FL_HTTP_ALLOW: '127.0.0.1,localhost',
    AFLDB_URL: `http://127.0.0.1:${closedPort}`,
    MESSAGE_MODE: 'mock',
    RESEND_API_KEY: 'stage1-test-resend-key',
    RESEND_FROM: 'Stage1 Tests <stage1@example.test>',
    RESEND_API_URL: `http://127.0.0.1:${MOCK_PORT}/emails`,
    ECOUNT_MODE: 'test',
    ECOUNT_COM_CODE: 'STAGE1_TEST_COMPANY',
    ECOUNT_USER_ID: 'STAGE1_TEST_USER',
    ECOUNT_API_CERT_KEY: 'STAGE1_TEST_ONLY_NOT_VALID',
  };
  const dbPaths = new Map();
  const mock = await startMockServer();
  let frontServer = null;
  let serverState = { ready: false, reason: 'Front server was not started' };

  console.log(`RUNNER=${RUNNER}`);
  console.log(`DISCOVERED freelang=${flTests.length} js=${jsTests.length} excluded=${exclusions.length}`);
  for (const file of exclusions) console.log(`EXCLUDED ${file} — ${EXCLUDED_FL_TESTS.get(file)}`);
  console.log(`ENV mock_44091=${mock.server ? 'ready' : 'UNAVAILABLE'} AFLDB_URL=${baseEnv.AFLDB_URL}`);

  try {
    const serverDb = makeTempDb('front-server');
    frontServer = createManagedProcess(process.execPath, [RUNNER, 'run', 'server.fl'], {
      ...baseEnv,
      ERP2_DB_PATH: serverDb,
      PORT: String(FRONT_PORT),
    });

    for (const file of flTests) {
      if ((file === 'tests/erp2.http-large-body.fl' || file === 'tests/erp2.email-resend.fl') && !mock.server) {
        addResult(file, 'NOT_RUN', { reason: `mock server ${MOCK_PORT} unavailable: ${mock.error}` });
        continue;
      }
      if (file === 'tests/test_server.fl') {
        if (!serverState.ready) {
          serverState = await waitForFrontServer(frontServer);
          console.log(`PREREQ front_server=${serverState.ready ? 'ready' : 'UNAVAILABLE'} port=${FRONT_PORT} wait=${serverState.duration_ms}ms`);
        }
      }
      await runFlTest(file, baseEnv, dbPaths, serverState);
    }

    for (const file of jsTests) {
      if (file === 'tests/next90-app-matrix.js' && !serverState.ready) {
        addResult(file, 'NOT_RUN', { reason: serverState.reason || '40850 Front server unavailable' });
        continue;
      }
      await runJsTest(file, baseEnv, serverState);
    }
  } finally {
    await stopManaged(frontServer);
    if (mock.server) await new Promise((resolve) => mock.server.close(resolve));
    for (const file of tempDbPaths) {
      for (const suffix of ['', '-wal', '-shm']) fs.rmSync(`${file}${suffix}`, { force: true });
    }
    for (const directory of jsFixtureDirs) {
      if (!preexistingJsFixtures.has(directory)) fs.rmSync(path.join(APP_ROOT, directory), { recursive: true, force: true });
    }
  }

  const summary = {
    total: results.length,
    expected_total: EXPECTED_TESTS.freelang + EXPECTED_TESTS.js,
    pass: results.filter((item) => item.status === 'PASS').length,
    fail: results.filter((item) => item.status === 'FAIL').length,
    not_run: results.filter((item) => item.status === 'NOT_RUN').length,
    freelang_total: flTests.length,
    js_total: jsTests.length,
    excluded_fixture_count: exclusions.length,
    failed: results.filter((item) => item.status === 'FAIL').map((item) => item.name),
    not_run_files: results.filter((item) => item.status === 'NOT_RUN').map((item) => ({ name: item.name, reason: item.reason })),
  };
  console.log(`SUMMARY ${JSON.stringify(summary)}`);
  if (summary.fail > 0 || summary.not_run > 0 || summary.total !== summary.expected_total) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`STAGE1_TEST_RUNNER=FAIL ${error.stack || error}`);
  process.exitCode = 1;
});
