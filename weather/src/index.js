// The valley's weather: what the sky is doing where the visitor is, now, for the mountain on the home page
// (src/mountain/weather.js shows it below the cloud deck).
//   GET /api/weather   { kind, intensity, rise, set, high, zone }, or { kind: null } when the place or the weather is
//                      unknown (high: how many degrees up the sun stands at noon there today)
// The place is the one Cloudflare's edge already reads from the visitor's address (request.cf: a city, not a street),
// rounded to a tenth of a degree, about 10 km. It goes to Open-Meteo (open-meteo.com, data under CC BY 4.0) and
// nowhere else; nothing about the visit is stored or logged. Open-Meteo's answer for each rounded place is cached at
// the edge for ten minutes, so neighbours share one request.
import { failure, json } from '../../guestbook/src/lib/http.js';

const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const FRESH = 600;  // seconds the weather of one place is reused, at the edge and in the browser

// WMO weather codes (the ones Open-Meteo reports) as the valley's six skies and how heavy each is (0 to 1).
const CODES = new Map([
  [0, ['clear', .5]], [1, ['clear', .5]], [2, ['cloud', .3]], [3, ['cloud', .85]],
  [45, ['fog', .65]], [48, ['fog', .85]],
  [51, ['rain', .2]], [53, ['rain', .3]], [55, ['rain', .42]], [56, ['rain', .3]], [57, ['rain', .45]],
  [61, ['rain', .45]], [63, ['rain', .65]], [65, ['rain', .9]], [66, ['rain', .5]], [67, ['rain', .85]],
  [71, ['snow', .35]], [73, ['snow', .6]], [75, ['snow', .9]], [77, ['snow', .3]],
  [80, ['rain', .5]], [81, ['rain', .7]], [82, ['rain', 1]], [85, ['snow', .6]], [86, ['snow', .9]],
  [95, ['storm', .65]], [96, ['storm', .85]], [99, ['storm', 1]]
]);

// "2026-12-16T07:02" in the place's own time, as an hour of its day (7.033...).
const hourOf = text => {
  const match = /T(\d{2}):(\d{2})/.exec(text || '');
  return match ? +match[1] + +match[2] / 60 : null;
};

// Open-Meteo's answer as the valley's: the sky now, and the day's sunrise and sunset in the place's own hours (left
// out where the sun does not rise or set that day).
export function readWeather(data) {
  const sky = CODES.get(data?.current?.weather_code);
  if (!sky) return { kind: null };
  let [kind, intensity] = sky;
  // Cloud cover refines how heavy a cloudy sky is.
  const cover = data.current.cloud_cover;
  if (kind === 'cloud' && Number.isFinite(cover)) intensity = Math.min(1, Math.max(.15, (cover - 20) / 80));
  const rise = hourOf(data.daily?.sunrise?.[0]), set = hourOf(data.daily?.sunset?.[0]);
  const day = rise !== null && set !== null && set - rise > 1 && set - rise < 23 ? { rise: round(rise), set: round(set) } : {};
  const high = day.rise === undefined ? null : noonHeight(data.latitude, data.daily.sunrise[0]);
  return { kind, intensity, ...day, ...(high === null ? {} : { high }), zone: typeof data.timezone === 'string' ? data.timezone : null };
}
// How high the sun stands at noon, in whole degrees, at a latitude on a date ("2026-12-16..."): a quarter turn less
// the distance between the latitude and the sun's own (its declination, from the day of the year).
export function noonHeight(latitude, date) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date || '');
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !match) return null;
  const day = (Date.UTC(+match[1], +match[2] - 1, +match[3]) - Date.UTC(+match[1], 0, 1)) / 864e5 + 1;
  const declination = -23.44 * Math.cos(2 * Math.PI * (day + 10) / 365);
  return Math.round(Math.max(0, 90 - Math.abs(latitude - declination)));
}
const round = value => Math.round(value * 1000) / 1000;

// The place to ask about: the edge's reading of the address, to a tenth of a degree.
export function placeOf(cf) {
  const lat = Number(cf?.latitude), lon = Number(cf?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat: lat.toFixed(1), lon: lon.toFixed(1) };
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/weather') return failure(404, 'not_found');
    if (request.method !== 'GET' && request.method !== 'HEAD') return failure(405, 'method_not_allowed', { Allow: 'GET, HEAD' });
    const place = placeOf(request.cf);
    if (!place) return json({ kind: null });
    const query = new URLSearchParams({
      latitude: place.lat, longitude: place.lon, current: 'weather_code,cloud_cover', daily: 'sunrise,sunset',
      timezone: 'auto', forecast_days: '1'
    });
    try {
      const response = await fetch(FORECAST + '?' + query, { cf: { cacheTtl: FRESH, cacheEverything: true }, signal: AbortSignal.timeout(4000) });
      if (!response.ok) return json({ kind: null });
      return json(readWeather(await response.json()), 200, { 'Cache-Control': 'private, max-age=' + FRESH });
    } catch {
      return json({ kind: null });
    }
  }
};
