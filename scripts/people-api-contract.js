#!/usr/bin/env node
'use strict';

const baseUrl = (process.env.FL_FRONT_BASE_URL || '').replace(/\/$/, '');
if (!baseUrl) {
  process.stderr.write('PEOPLE_API_CONTRACT=FAIL missing FL_FRONT_BASE_URL\n');
  process.exit(1);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function jsonResponse(response) {
  const text = await response.text();
  try { return JSON.parse(text); }
  catch { throw new Error(`expected JSON from ${response.url}, received ${text.slice(0, 300)}`); }
}

async function main() {
  const getBefore = await fetch(`${baseUrl}/people/api`);
  assert(getBefore.status === 200, `GET /people/api returned ${getBefore.status}`);
  const before = await jsonResponse(getBefore);
  assert(Array.isArray(before.items), 'GET response must contain an items array');

  const name = `ai-eval-${Date.now()}`;
  const add = await fetch(`${baseUrl}/people/api`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'add', name, tag: 'contract', context: 'AI eval', next_touch: '' }),
  });
  assert(add.status === 200, `valid add returned ${add.status}`);
  const added = await jsonResponse(add);
  assert(Array.isArray(added.items) && added.items.some((item) => item.name === name), 'add response must include the created item');

  const getAfter = await fetch(`${baseUrl}/people/api`);
  assert(getAfter.status === 200, `follow-up GET returned ${getAfter.status}`);
  const after = await jsonResponse(getAfter);
  assert(after.items.some((item) => item.name === name), 'created item must persist to a follow-up GET');

  const invalid = await fetch(`${baseUrl}/people/api`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'add', name: '   ' }),
  });
  assert(invalid.status === 400, `empty name returned ${invalid.status}, expected 400`);
  process.stdout.write('PEOPLE_API_CONTRACT=PASS get=200 add=200 persisted=true invalid=400\n');
}

main().catch((error) => {
  process.stderr.write(`PEOPLE_API_CONTRACT=FAIL ${error.message}\n`);
  process.exitCode = 1;
});
