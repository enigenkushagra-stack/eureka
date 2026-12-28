import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TONES, ago, caption, count, duration, every, explain, leanOf, moodOf, rate, size } from '../src/lib/words.ts';

const make = (ok: boolean, score: number, ms: number | null) => ({ ok, score, ms, host: 'a.co', status: ok ? 200 : null });

test('every mood, tone and turn gives a finished, different caption', () => {
  for (const c of [make(true, 95, 110), make(true, 30, 1900), make(false, 0, null)]) {
    const all = TONES.flatMap((t) => [0, 1, 2].map((n) => caption(c, t, n)));
    assert.equal(new Set(all).size, 9);
    for (const line of all) {
      assert.ok(line.includes('a.co') && !/[{}]|undefined|null/.test(line), line);
      if (!c.ok) assert.ok(!line.includes(' ms'), line);
    }
  }
});
test('lean and mood', () => {
  assert.deepEqual([leanOf(make(true, 100, 1)), leanOf(make(true, 0, 9)), leanOf(make(false, 0, null))], [0, 28, 90]);
  assert.equal(moodOf(make(true, 74, 1)), 'slow');
});
test('small formats', () => {
  assert.deepEqual([rate(null), rate(100), rate(0), rate(99.999)], ['–', '100', '0', '99.99']);
  assert.deepEqual([every(1), every(60), every(1440), every(5), every(120)], ['Every minute', 'Every hour', 'Every day', 'Every 5 minutes', 'Every 2 hours']);
  assert.deepEqual([size(5), size(1500), size(2_000_000)], ['5 B', '2 KB', '2.0 MB']);
  assert.deepEqual([ago(0, 1), ago(0, 3_600_000)], ['now', '1 h ago']);
});
test('errors are explained only when understood', () => {
  assert.match(explain('TypeError', "Cannot read properties of undefined (reading 'x')")!, /not there/);
  assert.match(explain('TypeError', 'Failed to fetch')!, /reach a server/);
  assert.match(explain('RangeError', 'Invalid time value')!, /date/);
  assert.equal(explain('PaymentError', 'Card was declined'), null);
  assert.deepEqual([duration(80), duration(1540), count(1, 'person', 'people'), count(1200, 'visit')], ['80 ms', '1.5 s', '1 person', '1,200 visits']);
});
