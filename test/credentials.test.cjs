'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { scan, resolve } = require('../src/storage/credentials.cjs');

test('scan: provider-prefixed token is vaulted and referenced, not echoed', () => {
  const vault = new Map();
  const { text, findings } = scan('use key ghp_ABCDEF1234567890abcd to connect', (a, s) => vault.set(a, s));
  assert.ok(!text.includes('ghp_ABCDEF1234567890abcd'), 'raw secret must not remain');
  assert.match(text, /\[\[vault:chat-[a-f0-9]{16}\]\]/, 'reference must be present');
  assert.equal(findings.length, 1);
  assert.equal(vault.get(findings[0].alias), 'ghp_ABCDEF1234567890abcd');
});

test('scan: JWT is vaulted', () => {
  const vault = new Map();
  const jwt = 'ey' + 'a'.repeat(10) + '.' + 'b'.repeat(10) + '.' + 'c'.repeat(10);
  const { text, findings } = scan('token ' + jwt, (a, s) => vault.set(a, s));
  assert.ok(!text.includes(jwt));
  assert.equal(findings.length, 1);
  assert.equal(vault.get(findings[0].alias), jwt);
});

test('scan: key=value keeps the label, swaps the value', () => {
  const vault = new Map();
  const { text, findings } = scan('api_key=supersecretvalue123 done', (a, s) => vault.set(a, s));
  assert.ok(text.includes('api_key='), 'label preserved');
  assert.ok(!text.includes('supersecretvalue123'), 'value swapped');
  assert.equal(vault.get(findings[0].alias), 'supersecretvalue123');
});

test('scan: URL userinfo password is vaulted', () => {
  const vault = new Map();
  const { text, findings } = scan('connect https://user:hunter2pass@host.example/x', (a, s) => vault.set(a, s));
  assert.ok(!text.includes('hunter2pass'));
  assert.ok(text.includes('https://user:'), 'scheme+user preserved');
  assert.ok(text.includes('@host.example'), 'host preserved');
  assert.equal(vault.get(findings[0].alias), 'hunter2pass');
});

test('scan: query-param secret is vaulted', () => {
  const vault = new Map();
  const { text, findings } = scan('https://x.example/p?api_key=' + 'tokense' + 'cret999', (a, s) => vault.set(a, s));
  assert.ok(!text.includes('tokensecret999'));
  assert.ok(text.includes('?api_key='));
  assert.equal(vault.get(findings[0].alias), 'tokensecret999');
});

test('scan: benign text is untouched', () => {
  const { text, findings } = scan('hello world, no secrets here', () => {});
  assert.equal(text, 'hello world, no secrets here');
  assert.equal(findings.length, 0);
});

test('resolve: round-trips a scan back to the original secret', () => {
  const vault = new Map();
  const original = 'sk-ant-abc…w123';
  const { text } = scan('key ' + original, (a, s) => vault.set(a, s));
  const restored = resolve(text, (a) => vault.get(a));
  assert.equal(restored, 'key ' + original);
});

test('resolve: unknown alias is left as-is, never invented', () => {
  const out = resolve('use [[vault:chat-deadbeefdeadbeef]] now', (a) => null);
  assert.equal(out, 'use [[vault:chat-deadbeefdeadbeef]] now');
});

test('scan: multiple distinct secrets each get their own alias', () => {
  const vault = new Map();
  const { text, findings } = scan('a ghp_AAAAAAAA11111111 and b sk-BBBBBBBBBBBBBBBB', (a, s) => vault.set(a, s));
  assert.equal(findings.length, 2);
  assert.notEqual(findings[0].alias, findings[1].alias);
  assert.ok(!text.includes('ghp_AAAAAAAA11111111'));
  assert.ok(!text.includes('sk-BBBBBBBBBBBBBBBB'));
});