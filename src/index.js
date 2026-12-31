import { DurableObject } from 'cloudflare:workers';
import { newGame, join, act, view, explode, dropped } from '../public/game.js';

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L or O, which are easy to misread
const KEEP_MS = 48 * 3600e3; // rooms are deleted 48 hours after the last person connects
const CODE = /^[A-Z]{4}$/;
const json = (data, status = 200) => Response.json(data, { status });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/api/create' && req.method === 'POST') {
      for (let i = 0; i < 8; i++) {
        const code = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => LETTERS[b % LETTERS.length]).join('');
        if (await env.ROOMS.getByName(code).create(code)) return json({ code });
      }
      return json({ error: 'Couldn’t create a game. Try again.' }, 503);
    }
    const m = url.pathname.match(/^\/ws\/([^/]+)$/);
    if (m) {
      const code = m[1].toUpperCase();
      if (!CODE.test(code)) return json({ error: 'Bad code' }, 400);
      if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'Expected a WebSocket' }, 426);
      return env.ROOMS.getByName(code).fetch(req);
    }
    return json({ error: 'Not found' }, 404);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.s = await ctx.storage.get('game');
      if (!this.s?.decks) this.s = undefined; // saved by an older version of the game: treat it as expired
    });
    // Answers keep-alive pings without waking the room up, which keeps usage low
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async create(code) {
    if (this.s) return false;
    this.s = newGame(code);
    this.s.expires = Date.now() + KEEP_MS;
    await this.save();
    return true;
  }

  async fetch() {
    const [client, server] = Object.values(new WebSocketPair());
    if (!this.s) {
      server.accept();
      server.close(4004, 'No such game');
    } else {
      this.ctx.acceptWebSocket(server);
      this.s.expires = Date.now() + KEEP_MS;
      await this.save();
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  // Saves the game and sets the one alarm: a lit bomb if there is one, otherwise the room's expiry
  async save() {
    await this.ctx.storage.put('game', this.s);
    await this.ctx.storage.setAlarm(this.s.card?.boomAt ?? this.s.expires);
  }

  online(except) {
    const ids = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      if (ws !== except && ws.readyState === 1) ids.add(ws.deserializeAttachment()?.pid);
    }
    return (id) => ids.has(id);
  }

  broadcast(except) {
    const online = this.online(except);
    const game = view(this.s, online);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const a = ws.deserializeAttachment();
      if (!a) continue;
      try { ws.send(JSON.stringify({ t: 'state', me: a.pid ?? null, now: Date.now(), game })); } catch { /* already gone */ }
    }
  }

  async webSocketMessage(ws, raw) {
    if (!this.s || typeof raw !== 'string' || raw.length > 2000) return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    const a = ws.deserializeAttachment();
    let error = null;

    if (msg.t === 'hello') {
      if (typeof msg.secret !== 'string' || msg.secret.length < 16 || msg.secret.length > 64) return;
      const p = this.s.players.find((x) => x.secret === msg.secret);
      ws.serializeAttachment({ secret: msg.secret, pid: p?.id });
      if (p?.awayAt) { p.awayAt = null; await this.save(); }
      return this.broadcast();
    }
    if (!a) return;
    if (msg.t === 'join') {
      error = join(this.s, a.secret, msg);
      if (!error) ws.serializeAttachment({ secret: a.secret, pid: this.s.players.at(-1).id });
    } else {
      error = act(this.s, a.pid, msg, { online: this.online() });
      if (!error && msg.t === 'remove') {
        for (const w of this.ctx.getWebSockets()) {
          const b = w.deserializeAttachment();
          if (b?.pid === msg.id) w.serializeAttachment({ secret: b.secret });
        }
      }
    }
    if (error) return ws.send(JSON.stringify({ t: 'error', error }));
    await this.save();
    this.broadcast();
  }

  async gone(ws) {
    if (!this.s) return;
    const pid = ws.deserializeAttachment()?.pid, online = this.online(ws);
    const p = this.s.players.find((x) => x.id === pid);
    if (p && !online(pid)) {
      p.awayAt = Date.now();
      dropped(this.s, pid, online);
      await this.save();
    }
    this.broadcast(ws);
  }
  async webSocketClose(ws) { await this.gone(ws); }
  async webSocketError(ws) { await this.gone(ws); }

  async alarm() {
    if (!this.s) return this.ctx.storage.deleteAll();
    if (Date.now() < this.s.expires) {
      if (this.s.card?.boomAt && Date.now() >= this.s.card.boomAt - 50) { explode(this.s); this.broadcast(); }
      return this.save();
    }
    for (const ws of this.ctx.getWebSockets()) ws.close(4004, 'Game expired');
    await this.ctx.storage.deleteAll();
    this.s = undefined;
  }
}
