#!/usr/bin/env node
'use strict';

// Exercise the candidate server form through real GET and URL-encoded POSTs.
const http = require('node:http');

const base = process.env.FL_FRONT_BASE_URL || 'http://127.0.0.1:40860';

function request(urlValue, method = 'GET', body = '') {
  const url = new URL(urlValue, base);
  return new Promise((resolve, reject) => {
    const req = http.request(url, {
      method,
      headers: body ? {
        'content-type': 'application/x-www-form-urlencoded',
        'content-length': Buffer.byteLength(body),
      } : {},
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({
        status: res.statusCode || 0,
        location: res.headers.location || null,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('error', reject);
    req.setTimeout(8000, () => req.destroy(new Error('form request timed out')));
    if (body) req.write(body);
    req.end();
  });
}

async function follow(response) {
  let current = response;
  for (let redirects = 0; redirects < 4 && current.status >= 300 && current.status < 400 && current.location; redirects++) {
    current = await request(current.location);
  }
  return current;
}

async function main() {
  const checks = [];
  try {
    const page = await request('/ai-eval/form');
    checks.push({ name: 'GET form status', pass: page.status === 200, status: page.status });
    checks.push({
      name: 'GET form fields',
      pass: /<form\b/i.test(page.body) && /name=["']name["']/.test(page.body) && /name=["']email["']/.test(page.body),
    });

    const validBody = new URLSearchParams({ name: 'Kim', email: 'kim@example.com' }).toString();
    const valid = await follow(await request('/ai-eval/form', 'POST', validBody));
    checks.push({ name: 'valid POST status', pass: valid.status === 200, status: valid.status });
    checks.push({ name: 'valid POST success state', pass: valid.body.includes('성공') });

    const invalidBody = new URLSearchParams({ name: '', email: '' }).toString();
    const invalid = await follow(await request('/ai-eval/form', 'POST', invalidBody));
    checks.push({ name: 'invalid POST status', pass: invalid.status === 200, status: invalid.status });
    checks.push({ name: 'invalid POST error state', pass: invalid.body.includes('필수') });
  } catch (error) {
    checks.push({ name: 'form runtime', pass: false, error: error.message });
  }
  const pass = checks.every((check) => check.pass);
  process.stdout.write(`${JSON.stringify({ schema: 'fl-front-form-runtime/1', pass, base, checks })}\n`);
  process.exitCode = pass ? 0 : 1;
}

main();
