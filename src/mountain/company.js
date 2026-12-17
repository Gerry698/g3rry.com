// Other climbers: the page tells the climbers Worker (climbers/, g3rry.com/api/climbers) which camp it rests at, and
// hears how many rest at each, and how long ago each camp was last left (for an hour: WARM). The renderer lights a
// faint lantern at a camp for each of the others (up to COMPANY), and an ember where someone has been and gone.
// Only a camp's number is ever sent, or null on the way between camps; the connection closes while the page is hidden
// and opens again when it is back. If it cannot be had (a local copy, an outage) the mountain simply stays empty.

export const COMPANY = 6;
export const WARM = 3600;  // seconds a camp stays warm after it is left (climbers/src/trail.js)
const GIVE_UP = 5;  // failures in a row, without ever joining, before the page stops trying

export function joinTrail(onHere) {
  let socket = null, at = null, failures = 0, retry = 0, joined = false, started = false;
  const url = new URL('/api/climbers', location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';

  function open() {
    if (socket || document.hidden || !started || (!joined && failures >= GIVE_UP)) return;
    try { socket = new WebSocket(url); } catch { return; }
    // Each connection keeps its own keep-alive: a page hidden and shown again at once opens the next before the last
    // has closed, and the closing one must not stop its successor's.
    const own = socket;
    let ping = 0;
    own.addEventListener('open', () => {
      joined = true; failures = 0;
      send();
      ping = setInterval(() => { if (own.readyState === 1) own.send('ping'); }, 45e3);
    });
    own.addEventListener('message', event => {
      if (event.data === 'pong') return;
      try { const data = JSON.parse(event.data); if (data && typeof data.here === 'object') onHere(data.here, data.warm && typeof data.warm === 'object' ? data.warm : {}); } catch { /* not ours */ }
    });
    own.addEventListener('close', () => {
      clearInterval(ping);
      // One the page has already replaced has nothing more to say: the counts are its successor's now.
      if (socket && socket !== own) return;
      socket = null;
      onHere({}, {});
      if (document.hidden) return;
      failures++;
      clearTimeout(retry);
      retry = setTimeout(open, Math.min(60e3, 2e3 * 2 ** Math.min(failures, 5)));
    });
  }
  function send() { if (socket?.readyState === 1) socket.send(JSON.stringify({ at })); }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearTimeout(retry); socket?.close(1000); socket = null; }
    else open();
  });
  return {
    start() { started = true; open(); },
    // The camp the visitor rests at now (a number from 0), or null.
    at(index) {
      if (index === at) return;
      at = index;
      send();
    }
  };
}
