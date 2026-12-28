import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as L from '../src/logic.mjs';

test('crash-free rate', () => {
  assert.equal(L.crashFree(0, 0), null);
  assert.equal(L.crashFree(200, 1), 99.5);
  assert.equal(L.crashFree(5, 9), 0);
  assert.equal(L.formatRate(L.crashFree(1_000_000, 1)), '99.99');
  assert.equal(L.formatRate(100), '100');
});

test('grouping precedence', () => {
  const frames = [{ file: 'https://a.co/app.3f9ac21b.js', function: 'pay' }];
  assert.equal(L.groupingKey({ fingerprint: ['x'], frames, type: 'E' }).by, 'fingerprint');
  assert.equal(L.groupingKey({ frames, type: 'E' }).by, 'stack');
  assert.equal(L.groupingKey({ type: 'E', message: 'm' }).by, 'exception');
  assert.equal(L.groupingKey({ message: 'm' }).by, 'message');
});

test('grouping ignores what varies and keeps what matters', () => {
  const key = (e) => L.groupingKey(e).key;
  const at = (file, fn = 'pay') => ({ type: 'E', frames: [{ file, function: fn }] });
  assert.equal(key(at('/app.3f9ac21b.js')), key(at('/app.77e0d1c4.js')));
  assert.notEqual(key(at('/app.js')), key(at('/app.js', 'refund')));
  assert.equal(key({ message: 'User 12 missing' }), key({ message: 'User 9041 missing' }));
  const lib = (f) => ({ type: 'E', frames: [{ file: 'a.js', function: 'x' }, { file: f, function: 'y', inApp: false }] });
  assert.equal(key(lib('lib1.js')), key(lib('lib2.js')));
});

test('priority', () => {
  assert.deepEqual(['fatal', 'error', 'warning', 'info', 'debug'].map(L.initialPriority), ['high', 'high', 'medium', 'low', 'low']);
  assert.equal(L.raisePriority('low'), 'medium');
  assert.equal(L.raisePriority('high'), 'high');
});

test('escalation limit follows the published formula', () => {
  // Steady 10/hour: spike = 10 + 5*10 = 60, bursty = 10*5 = 50.
  assert.equal(L.escalationLimit(new Array(168).fill(10), 8 * L.DAY), 60);
  assert.equal(L.escalationLimit([1, 4, 2], L.DAY), 40);
  assert.equal(L.escalationLimit(new Array(168).fill(0), 8 * L.DAY), 10);
});

test('labels settle after seven days', () => {
  const base = { status: 'open', first_seen: 0, flag: null };
  assert.equal(L.issueLabel(base, 6 * L.DAY), 'new');
  assert.equal(L.issueLabel(base, 7 * L.DAY), 'ongoing');
  const back = { ...base, flag: 'regressed', flagged_at: 20 * L.DAY };
  assert.equal(L.issueLabel(back, 21 * L.DAY), 'regressed');
  assert.equal(L.issueLabel(back, 28 * L.DAY), 'ongoing');
});

test('apdex, percentile and speed score', () => {
  assert.equal(L.apdex([100, 300, 2000], 200), 0.5);
  assert.equal(L.apdex([], 200), null);
  assert.equal(L.percentile([5, 1, 3], 50), 3);
  assert.equal(L.speedScore(200), 90);
  assert.equal(L.speedScore(800), 50);
  assert.ok(L.speedScore(20_000) < 2);
});

test('addresses people type', () => {
  assert.equal(L.parseTarget(' Example.com ').url.href, 'https://example.com/');
  assert.equal(L.parseTarget('http://a.co/x?y=1#z').url.href, 'http://a.co/x?y=1');
  for (const bad of ['', '   ', 'hello', 'a b.com', 'ftp://a.co', 'javascript://a.co', 'https://u:p@a.co', 'https://', `${'a'.repeat(2100)}.com`]) {
    assert.ok(L.parseTarget(bad).error, bad);
  }
});

test('private networks are refused', () => {
  for (const ip of ['127.0.0.1', '10.1.1.1', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1']) {
    assert.equal(L.isPublicAddress(ip), false, ip);
  }
  for (const ip of ['1.1.1.1', '172.32.0.1', '2606:4700::1111']) assert.equal(L.isPublicAddress(ip), true, ip);
});
