import assert from 'node:assert/strict';
import test from 'node:test';
import worker, { noonHeight, placeOf, readWeather } from '../src/index.js';

const answer = (code, extra = {}) => ({
  timezone: 'America/Los_Angeles',
  current: { weather_code: code, cloud_cover: 50, ...extra },
  daily: { sunrise: ['2026-12-16T07:02'], sunset: ['2026-12-16T16:51'] }
});

test('weather codes become the valley skies', () => {
  assert.equal(readWeather(answer(0)).kind, 'clear');
  assert.equal(readWeather(answer(3)).kind, 'cloud');
  assert.equal(readWeather(answer(45)).kind, 'fog');
  assert.equal(readWeather(answer(53)).kind, 'rain');
  assert.equal(readWeather(answer(82)).kind, 'rain');
  assert.equal(readWeather(answer(75)).kind, 'snow');
  assert.equal(readWeather(answer(99)).kind, 'storm');
  assert.equal(readWeather(answer(42)).kind, null);
  assert.equal(readWeather(null).kind, null);
});

test('heavier codes are heavier, cloud follows the cover', () => {
  assert.ok(readWeather(answer(61)).intensity < readWeather(answer(65)).intensity);
  assert.ok(readWeather(answer(3, { cloud_cover: 30 })).intensity < readWeather(answer(3, { cloud_cover: 100 })).intensity);
  for (const code of [0, 2, 3, 45, 51, 65, 75, 82, 99]) {
    const { intensity } = readWeather(answer(code, { cloud_cover: code === 2 ? 0 : 100 }));
    assert.ok(intensity >= .15 && intensity <= 1, code + ': ' + intensity);
  }
});

test('the day keeps its sunrise and sunset in local hours, except under the midnight sun', () => {
  const day = readWeather(answer(0));
  assert.ok(Math.abs(day.rise - (7 + 2 / 60)) < .001);
  assert.ok(Math.abs(day.set - (16 + 51 / 60)) < .001);
  assert.equal(day.zone, 'America/Los_Angeles');
  const polar = readWeather({ ...answer(0), daily: { sunrise: ['2026-12-16T00:00'], sunset: ['2026-12-16T23:59'] } });
  assert.equal(polar.rise, undefined);
  assert.equal(polar.high, undefined);
});

test('the noon sun stands as high as the latitude and the season put it', () => {
  // Santa Barbara's latitude: low in December, high in June; the equator at an equinox has it overhead.
  assert.ok(Math.abs(noonHeight(34.4, '2026-12-21') - 32) <= 1);
  assert.ok(Math.abs(noonHeight(34.4, '2026-06-21') - 79) <= 1);
  assert.ok(noonHeight(0, '2026-03-21') >= 88);
  assert.ok(Math.abs(noonHeight(-33.9, '2026-12-21') - 80) <= 1);
  assert.equal(noonHeight(80, '2026-12-21'), 0);
  assert.equal(noonHeight(undefined, '2026-12-21'), null);
  assert.equal(noonHeight(34.4, 'soon'), null);
  assert.ok(Math.abs(readWeather({ ...answer(0), latitude: 34.4 }).high - 33) <= 1);
  assert.equal(readWeather(answer(0)).high, undefined);
});

test('the place is rounded to a tenth of a degree, and only a real one counts', () => {
  assert.deepEqual(placeOf({ latitude: '34.41390', longitude: '-119.84890' }), { lat: '34.4', lon: '-119.8' });
  assert.equal(placeOf({}), null);
  assert.equal(placeOf({ latitude: '91', longitude: '0' }), null);
  assert.equal(placeOf(undefined), null);
});

test('the Worker asks Open-Meteo about the rounded place only, and stores nothing', async () => {
  const asked = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => { asked.push({ url: String(url), init }); return new Response(JSON.stringify(answer(63))); };
  try {
    const request = new Request('https://g3rry.com/api/weather', { headers: { 'CF-Connecting-IP': '203.0.113.9' } });
    Object.defineProperty(request, 'cf', { value: { latitude: '34.41390', longitude: '-119.84890', city: 'Goleta' } });
    const response = await worker.fetch(request);
    const body = await response.json();
    assert.equal(body.kind, 'rain');
    assert.match(response.headers.get('Cache-Control'), /^private/);
    assert.equal(asked.length, 1);
    const url = new URL(asked[0].url);
    assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast');
    assert.equal(url.searchParams.get('latitude'), '34.4');
    assert.equal(url.searchParams.get('longitude'), '-119.8');
    // Nothing that names the visitor leaves the Worker: no address, no city, no headers.
    assert.doesNotMatch(asked[0].url, /203\.0\.113|Goleta/);
    assert.equal(asked[0].init.headers, undefined);
  } finally {
    globalThis.fetch = original;
  }
});

test('an unknown place or a failed forecast answers with no weather, never an error page', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('offline'); };
  try {
    const nowhere = await worker.fetch(new Request('https://g3rry.com/api/weather'));
    assert.deepEqual(await nowhere.json(), { kind: null });
    const request = new Request('https://g3rry.com/api/weather');
    Object.defineProperty(request, 'cf', { value: { latitude: '34.4', longitude: '-119.8' } });
    assert.deepEqual(await (await worker.fetch(request)).json(), { kind: null });
    assert.equal((await worker.fetch(new Request('https://g3rry.com/api/weather', { method: 'POST' }))).status, 405);
    assert.equal((await worker.fetch(new Request('https://g3rry.com/api/weatherx'))).status, 404);
  } finally {
    globalThis.fetch = original;
  }
});
