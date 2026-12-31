// One-phone games. Runs the same rules as the server, but in the page, and keeps the game on this phone.
// LocalSocket behaves like the WebSocket the app normally talks to, so the rest of the app doesn't care which it has.
import { newGame, join, act, view, waitingFor, explode } from './game.js';

const KEY = 'dice-it-one-phone';
let game = null, fuse = null, live = null;
const here = () => true; // everyone shares this phone, so nobody ever drops out

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(game)); } catch { /* storage is off: the game lasts until the page closes */ }
}
export function savedGame() {
  if (!game) {
    try { const s = JSON.parse(localStorage.getItem(KEY)); if (s?.one && s.decks) game = s; } catch { /* nothing usable saved */ }
  }
  return game?.players.length ? game : null;
}
export function newLocalGame() { closeTv(); game = Object.assign(newGame('ONE'), { one: true }); save(); }
export function putLocalGame(s) { closeTv(); game = s; save(); }

/* Showing the game on a TV: a live copy goes through a small room on the server. The game never waits for it. */
let tv = null, retry = null;
function openTv() {
  clearTimeout(retry);
  if (!game?.cast || !live || tv) return;
  const sock = tv = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/ws/${game.cast.code}`);
  sock.onopen = sendTv;
  sock.onmessage = (e) => {
    if (e.data === 'pong' || !game?.cast) return;
    const m = JSON.parse(e.data);
    if (m.t === 'tvs' && m.n !== game.cast.tvs) { game.cast.tvs = m.n; live?.push(false); }
  };
  sock.onclose = (e) => {
    if (tv === sock) tv = null;
    if (!game?.cast) return;
    game.cast.tvs = 0;
    if (e.code === 4004) { delete game.cast; save(); live?.push(false); } else retry = setTimeout(openTv, 4000);
  };
}
function sendTv() {
  if (tv?.readyState !== 1) return;
  tv.send(JSON.stringify({ t: 'cast', key: game.cast.key, now: Date.now(), game: { ...view(game, here), cast: undefined, tv: true } }));
}
function closeTv() { clearTimeout(retry); const t = tv; tv = null; if (t) { t.onclose = null; t.close(); } }
setInterval(() => { if (tv?.readyState === 1) tv.send('ping'); }, 12000);
export async function startTv() {
  if (!game.cast) {
    const r = await fetch('/api/create', { method: 'POST', body: '{"tv":true}' }).then((x) => x.json());
    if (!r.code || !r.key) throw new Error('No TV room');
    game.cast = { code: r.code, key: r.key, tvs: 0 };
    save();
  }
  openTv();
  live?.push(false);
}
export function stopTv() { closeTv(); delete game.cast; save(); live?.push(false); }

export class LocalSocket {
  constructor() {
    this.readyState = 0;
    live = this;
    setTimeout(() => {
      if (this.readyState) return;
      this.readyState = 1;
      this.onopen?.();
    });
  }
  close() { this.readyState = 3; if (live === this) { live = null; clearTimeout(fuse); closeTv(); } }
  emit(data) { this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) }); }
  push(toTv = true) {
    clearTimeout(fuse);
    if (game.card?.boomAt) fuse = setTimeout(() => { explode(game); save(); live?.push(); }, Math.max(0, game.card.boomAt - Date.now()));
    this.emit({ t: 'state', me: game.phase === 'lobby' ? null : waitingFor(game, here), now: Date.now(), game: view(game, here) });
    if (toTv) sendTv();
  }
  send(raw) {
    if (raw === 'ping') return this.emit('pong');
    savedGame();
    if (!game) return this.onclose?.({ code: 4004 });
    const m = JSON.parse(raw);
    if (m.t === 'hello') { this.push(); return openTv(); }
    if (m.t === 'got') { game.holder = waitingFor(game, here); save(); return this.push(); }
    if (m.t === 'start') game.holder = null;
    // Work out who is acting: the phone goes round, so it's whoever the game is waiting for
    const HOST = ['set', 'bride', 'start', 'remove', 'unrule', 'end', 'again', 'skip'];
    const error = m.t === 'join' ? join(game, crypto.randomUUID?.() ?? String(Math.random()), m)
      : act(game, HOST.includes(m.t) ? game.hostId : m.t === 'throw' ? m.from : m.t === 'done' ? game.players[game.turn]?.id : waitingFor(game, here), m, { online: here });
    if (error) return this.emit({ t: 'error', error });
    save();
    this.push();
  }
}
