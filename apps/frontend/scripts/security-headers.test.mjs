import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { headers, inlineScriptHashes, nginxConf, originOf } from './security-headers.mjs';

const TEMPLATE = JSON.parse(readFileSync(new URL('../security-headers.json', import.meta.url)));

test('hashes every inline script, and no script with src', () => {
  const body = "(() => { console.log('x'); })();\n";
  const html = `<head><script src="main.js" type="module"></script></head><body><script>${body}</script></body>`;
  const expected = `'sha256-${createHash('sha256').update(body).digest('base64')}'`;
  assert.deepEqual(inlineScriptHashes(html), [expected]);
});

test('fills the placeholders, and keeps every directive of the file', () => {
  const list = headers(TEMPLATE, {
    'inline-script-hashes': ["'sha256-abc='"],
    'identity-provider': ['https://idp.example.com'],
  });
  const csp = list['Content-Security-Policy'];
  assert.match(csp, /(^|; )script-src 'self' 'sha256-abc='(;|$)/);
  assert.match(csp, /(^|; )connect-src 'self' https:\/\/idp\.example\.com(;|$)/);
  assert.match(csp, /(^|; )frame-ancestors 'none'(;|$)/);
  assert.match(csp, /(^|; )object-src 'none'(;|$)/);
  assert.match(csp, /(^|; )base-uri 'self'(;|$)/);
  assert.doesNotMatch(csp, /\{/);
  assert.equal(list['X-Content-Type-Options'], 'nosniff');
});

test('refuses a placeholder without a value', () => {
  assert.throws(() => headers(TEMPLATE, { 'inline-script-hashes': [] }), /identity-provider/);
});

test('takes only the origin of the identity provider, and only https outside localhost', () => {
  assert.equal(originOf('https://idp.example.com/realms/x'), 'https://idp.example.com');
  assert.equal(originOf('http://localhost:8180/realms/timeledger'), 'http://localhost:8180');
  assert.throws(() => originOf('http://idp.example.com/realms/x'), /https/);
});

test('writes nginx lines that apply to every answer', () => {
  assert.equal(nginxConf({ 'X-A': 'b c' }), 'add_header X-A "b c" always;\n');
  assert.throws(() => nginxConf({ 'X-A': 'b"c' }), /escaped/);
});
