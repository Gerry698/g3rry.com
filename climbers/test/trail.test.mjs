import assert from 'node:assert/strict';
import test from 'node:test';
import { CAMPS, DWELL, WARM, embers, leave, readMove, tally } from '../src/trail.js';

test('a move names a camp or nothing', () => {
  assert.equal(readMove('{"at":0}'), 0);
  assert.equal(readMove('{"at":6}'), 6);
  assert.equal(readMove('{"at":null}'), null);
  for (const text of ['{"at":-1}', '{"at":' + CAMPS + '}', '{"at":1.5}', '{"at":"2"}', '{}', '{"at":1,"who":"me"}', '[1]', 'null', 'ping', '{"at":' + '0'.repeat(80) + '}', 42])
    assert.equal(readMove(text), undefined, String(text));
});

test('the tally counts each camp and leaves out those on the way', () => {
  assert.deepEqual(tally([0, 0, 3, null, undefined, 6, 3, 3]), { 0: 2, 3: 3, 6: 1 });
  assert.deepEqual(tally([]), {});
});

test('a camp is left warm only by someone who rested there', () => {
  const left = {}, now = 1e12;
  assert.equal(leave(left, 2, now - DWELL, now), true);
  assert.equal(left[2], now);
  assert.equal(leave(left, 3, now - DWELL + 1, now), false);
  assert.equal(leave(left, null, now - 60000, now), false);
  assert.equal(leave(left, CAMPS, now - 60000, now), false);
  assert.equal(leave(left, 4, undefined, now), false);
  assert.deepEqual(Object.keys(left), ['2']);
});

test('a camp stays warm for an hour, then is forgotten', () => {
  const now = 1e12, left = { 1: now - 90500, 4: now - WARM * 1000 + 1000, 5: now - WARM * 1000, 6: now + 5000 };
  assert.deepEqual(embers(left, now), { 1: 90, 4: WARM - 1 });
  assert.deepEqual(Object.keys(left), ['1', '4']);
  assert.deepEqual(embers({}, now), {});
});
