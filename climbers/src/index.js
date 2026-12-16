// Other climbers: how many people are resting at each camp of the mountain on the home page, right now, and nothing
// else. The page lights a faint lantern at a camp for each of them (src/mountain/company.js).
//   GET /api/climbers   a WebSocket. The page sends {"at": n} (a camp's number from 0, or null on the way between
//                       them); the Worker sends {"here": {"2": 1, "5": 3}} whenever the counts change.
// No one is told apart: a connection carries only the camp it last named, held in memory while it is open, and is
// forgotten when it closes. Nothing is written to storage or logged. One Durable Object holds the whole mountain.
import { DurableObject } from 'cloudflare:workers';
import { failure } from '../../guestbook/src/lib/http.js';
import { ipKey } from '../../guestbook/src/lib/ip.js';
import { CROWD, SAYS, SETTLE, readMove, tally } from './trail.js';

export class Trail extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.timer = null;
    this.last = '';
    // A keep-alive from the page is answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch() {
    if (this.ctx.getWebSockets().length >= CROWD) return failure(503, 'crowded');
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ at: null, minute: 0, said: 0 });
    server.send(JSON.stringify({ here: this.counts() }));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket, message) {
    const state = socket.deserializeAttachment() || { at: null, minute: 0, said: 0 };
    const minute = Math.floor(Date.now() / 60000);
    if (minute !== state.minute) { state.minute = minute; state.said = 0; }
    if (++state.said > SAYS) { socket.close(1008, 'too many messages'); this.soon(); return; }
    const at = readMove(message);
    if (at !== undefined && at !== state.at) { state.at = at; this.soon(); }
    socket.serializeAttachment(state);
  }

  async webSocketClose(socket) {
    try { socket.close(1000, 'bye'); } catch { /* already closed */ }
    this.soon();
  }

  async webSocketError(socket) {
    try { socket.close(1011, 'error'); } catch { /* already closed */ }
    this.soon();
  }

  counts() {
    return tally(this.ctx.getWebSockets().map(socket => socket.deserializeAttachment()?.at));
  }

  // The counts go to everyone a moment after a change, once.
  soon() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const text = JSON.stringify({ here: this.counts() });
      if (text === this.last) return;
      this.last = text;
      for (const socket of this.ctx.getWebSockets()) {
        try { socket.send(text); } catch { /* closing */ }
      }
    }, SETTLE);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/climbers') return failure(404, 'not_found');
    if (request.method !== 'GET') return failure(405, 'method_not_allowed', { Allow: 'GET' });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return failure(426, 'upgrade_required', { Upgrade: 'websocket' });
    // Only the mountain's own page joins.
    if (request.headers.get('Origin') !== env.SITE_ORIGIN) return failure(403, 'forbidden');
    if (!env.JOIN_LIMIT) return failure(503, 'not_ready');
    const { success } = await env.JOIN_LIMIT.limit({ key: ipKey(request.headers.get('CF-Connecting-IP') || 'unknown') });
    if (!success) return failure(429, 'rate_limited');
    return env.TRAIL.get(env.TRAIL.idFromName('mountain')).fetch(request);
  }
};
