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
export function newLocalGame() { game = Object.assign(newGame('ONE'), { one: true }); save(); }
export function putLocalGame(s) { game = s; save(); }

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
  close() { this.readyState = 3; if (live === this) { live = null; clearTimeout(fuse); } }
  emit(data) { this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) }); }
  push() {
    clearTimeout(fuse);
    if (game.card?.boomAt) fuse = setTimeout(() => { explode(game); save(); live?.push(); }, Math.max(0, game.card.boomAt - Date.now()));
    this.emit({ t: 'state', me: game.phase === 'lobby' ? null : waitingFor(game, here), now: Date.now(), game: view(game, here) });
  }
  send(raw) {
    if (raw === 'ping') return this.emit('pong');
    savedGame();
    if (!game) return this.onclose?.({ code: 4004 });
    const m = JSON.parse(raw);
    if (m.t === 'hello') return this.push();
    // Work out who is acting: the phone goes round, so it's whoever the game is waiting for
    const HOST = ['set', 'bride', 'start', 'remove', 'unrule', 'end', 'again', 'skip'];
    const error = m.t === 'join' ? join(game, crypto.randomUUID?.() ?? String(Math.random()), m)
      : act(game, HOST.includes(m.t) ? game.hostId : m.t === 'throw' ? m.from : m.t === 'done' ? game.players[game.turn]?.id : waitingFor(game, here), m, { online: here });
    if (error) return this.emit({ t: 'error', error });
    save();
    this.push();
  }
}
