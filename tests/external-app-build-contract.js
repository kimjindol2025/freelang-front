#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'freelang-external-app-'));
let server = null;
let uploadedPath = '';

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port;
      probe.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

function get(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      res.once('end', () => resolve(res.statusCode));
    });
    req.setTimeout(500, () => req.destroy());
    req.once('error', () => resolve(0));
  });
}

async function waitReady(url, child) {
  const until = Date.now() + 8000;
  while (Date.now() < until) {
    if (child.exitCode != null) throw new Error(`fixture server exited (${child.exitCode})`);
    const status = await get(url);
    if (status === 200) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('fixture server did not become ready');
}

function runLanguageTest(file, baseUrl) {
  const result = cp.spawnSync(process.execPath, [path.join(ROOT, 'runtime/bootstrap.js'), 'run', file], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, FL_TEST_BASE_URL: baseUrl, FL_HTTP_ALLOW: '127.0.0.1,localhost' },
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    throw new Error(`${file} failed: ${result.error?.message || result.stderr || result.stdout}`);
  }
  return result.stdout || '';
}

async function main() {
  fs.mkdirSync(path.join(appDir, 'pages'), { recursive: true });
  fs.mkdirSync(path.join(appDir, 'public'), { recursive: true });
  fs.writeFileSync(path.join(appDir, 'pages', '_layout.flx'), [
    '(define GLOBAL-CSS "")',
    '(defn layout-html [title content req] (server-html content))',
  ].join('\n'));
  fs.writeFileSync(path.join(appDir, 'pages', 'external.flx'), [
    '(style external-card :bg "#f3f4f6" :p "12px")',
    '(defn render [req] (layout-html "External app" (h "main" {:class external-card} "built externally") req))',
  ].join('\n'));
  fs.mkdirSync(path.join(appDir, 'pages', 'contract'), { recursive: true });
  fs.writeFileSync(path.join(appDir, 'pages', 'contract', 'post.flx'), [
    '(defn render [req] (server-json {"ok" true}))',
    '(defn render_post [req] (server-json {"content" (get (get req "body") "content")}))',
  ].join('\n'));
  fs.writeFileSync(path.join(appDir, 'pages', 'contract', 'post-only.flx'), [
    '(defn render_post [req] (server-json {"content" (get (get req "body") "content")}))',
  ].join('\n'));
  fs.writeFileSync(path.join(appDir, 'pages', 'contract', 'multipart.flx'), [
    '(defn render [req] (server-json {"ok" true}))',
    '(defn render_post [req]',
    '  (let [fields (server-req-fields req) files (server-req-files req) file (first files)]',
    '    (server-json {"label" (get fields "label") "filename" (get file "originalname") "size" (get file "size") "path" (get file "path")})))',
  ].join('\n'));
  fs.writeFileSync(path.join(appDir, 'public', 'app.css'), '.external-app{color:rebeccapurple}');

  const build = cp.spawnSync(process.execPath, [path.join(ROOT, 'fl-front-build.js'), '--json'], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, FL_APP_DIR: appDir },
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.equal(build.error, undefined, build.error?.message);
  assert.equal(build.status, 0, build.stderr || build.stdout);
  const report = JSON.parse(build.stdout);
  assert.equal(report.summary.errors, 0, JSON.stringify(report.issues));
  assert.deepEqual(report.routes.map((route) => route.route).sort(), ['/contract/multipart', '/contract/post', '/contract/post-only', '/external']);
  assert.equal(fs.existsSync(path.join(appDir, '_app.fl')), true);
  assert.equal(fs.existsSync(path.join(appDir, 'AGENTS.md')), true);
  const generated = fs.readFileSync(path.join(appDir, '_app.fl'), 'utf8');
  assert.ok(generated.includes('built externally'), 'external page source missing from _app.fl');
  assert.ok(generated.includes('.external-app'), 'external public/app.css missing from _app.fl');
  assert.ok(generated.includes('rebeccapurple'), 'external public/app.css content missing from _app.fl');
  assert.ok(generated.includes('external-card'), 'external style DSL output missing from _app.fl');
  assert.equal(fs.readFileSync(path.join(appDir, 'public', 'app.css'), 'utf8'), '.external-app{color:rebeccapurple}');
  assert.match(fs.readFileSync(path.join(appDir, 'AGENTS.md'), 'utf8'), /\| `\/external` \| pages\/external\.flx \|/);

  const port = await freePort();
  fs.writeFileSync(path.join(appDir, 'server.fl'), [
    '(load "_app.fl")',
    `(server-start {:port ${port} :host "127.0.0.1"})`,
  ].join('\n'));
  server = spawn(process.execPath, [path.join(ROOT, 'runtime/bootstrap.js'), 'run', 'server.fl'], {
    cwd: appDir,
    env: { ...process.env, PORT: String(port), FL_HTTP_ALLOW: '127.0.0.1,localhost' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverOutput = '';
  server.stdout.on('data', (chunk) => { serverOutput += chunk.toString(); });
  server.stderr.on('data', (chunk) => { serverOutput += chunk.toString(); });
  const baseUrl = `http://127.0.0.1:${port}`;
  await waitReady(`${baseUrl}/external`, server);
  assert.equal(await get(`${baseUrl}/contract/post-only`), 404, 'GET was registered for POST-only route');
  runLanguageTest('tests/front-post.fl', baseUrl);
  const multipartOutput = runLanguageTest('tests/front-multipart.fl', baseUrl);
  uploadedPath = multipartOutput.match(/^UPLOAD_PATH=(.+)$/m)?.[1] || '';
  console.log('external-app-build-contract PASS (build + POST + multipart)');
}

main().catch((error) => {
  console.error(`external-app-build-contract FAIL: ${error.stack || error}`);
  process.exitCode = 1;
}).finally(async () => {
  if (server && server.exitCode == null) {
    await new Promise((resolve) => {
      const timer = setTimeout(() => { server.kill('SIGKILL'); resolve(); }, 2000);
      server.once('close', () => { clearTimeout(timer); resolve(); });
      server.kill('SIGTERM');
    });
  }
  if (uploadedPath) fs.rmSync(uploadedPath, { force: true });
  fs.rmSync(appDir, { recursive: true, force: true });
});
