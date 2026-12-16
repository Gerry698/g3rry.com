import assert from 'node:assert/strict';
import test from 'node:test';
import { CAMPS, readMove, tally } from '../src/trail.js';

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
