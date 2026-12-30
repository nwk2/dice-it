// Pure game rules. No network or storage here, so it can be tested on its own.
import { TILES, LAST, TOKENS, MAX_PLAYERS } from '../public/tiles.js';

export const newGame = (code, dice = 1) => ({
  code, phase: 'lobby', dice: dice === 2 ? 2 : 1, hostId: null, brideId: null, players: [],
  turn: 0, step: null, stepId: 0, event: null, tile: null, tileRoll: null, timer: null, rules: [], winner: null, nextId: 1,
});

const clean = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const find = (s, id) => s.players.find((p) => p.id === id);
export const current = (s) => s.players[s.turn];

function step(s, name, tile = null) {
  Object.assign(s, { step: name, tile, tileRoll: null, timer: null, stepId: s.stepId + 1 });
}
const playing = (s) => s.players.some((p) => !p.place);
// Moves on to the next player who hasn't finished. With "stay", the current seat is tried first.
function nextTurn(s, stay = false) {
  if (!playing(s)) return finish(s);
  if (!stay) s.turn = (s.turn + 1) % s.players.length;
  while (current(s).place) s.turn = (s.turn + 1) % s.players.length;
  step(s, 'roll');
}
// The game is over: the last square's card stays up for the bride's final toast
function finish(s) {
  s.phase = 'done';
  step(s, 'tile', LAST);
}
function move(s, p, n, dice = null) {
  const to = Math.min(LAST, p.pos + n);
  const path = [];
  for (let k = p.pos + 1; k <= to; k++) path.push(k);
  p.pos = to;
  step(s, 'tile', to);
  s.event = { id: s.stepId, pid: p.id, dice, path };
  if (to === LAST) {
    p.place = 1 + Math.max(0, ...s.players.map((x) => x.place || 0));
    s.winner ??= p.id;
    if (!playing(s)) s.phase = 'done';
  }
}

export function join(s, secret, msg) {
  if (s.players.some((p) => p.secret === secret)) return 'You are already in this game.';
  if (s.players.length >= MAX_PLAYERS) return `This game is full (${MAX_PLAYERS} players).`;
  if (s.phase === 'done') return 'This game has finished. Ask the host to start a new one.';
  const name = clean(msg.name, 14);
  if (!name) return 'Type your name to join.';
  if (s.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) return 'Someone already has that name. Add an initial.';
  if (!TOKENS.includes(msg.token)) return 'Pick a token to join.';
  if (s.players.some((p) => p.token === msg.token)) return 'Someone just took that token. Pick another.';
  const p = { id: 'p' + s.nextId++, secret, name, token: msg.token, pos: 1, sentBack: false, place: null };
  s.players.push(p);
  s.hostId ??= p.id;
  return null;
}

// Applies one action. Returns an error string, or null when it worked.
export function act(s, pid, msg, { online = () => true, rnd = Math.random, now = Date.now() } = {}) {
  const me = find(s, pid);
  if (!me) return 'Join the game first.';
  const host = pid === s.hostId || !online(s.hostId); // anyone can stand in for a host who has dropped out
  const cur = current(s);
  const mine = s.phase === 'play' && cur?.id === pid;
  const d6 = () => 1 + Math.floor(rnd() * 6);
  const stale = msg.stepId !== s.stepId; // guards against double taps

  switch (msg.t) {
    case 'dice':
      if (!host || s.phase !== 'lobby') return 'Only the host can change the dice, before the game starts.';
      s.dice = msg.dice === 2 ? 2 : 1;
      return null;
    case 'bride':
      if (!host) return 'Only the host can choose the bride.';
      if (!find(s, msg.id)) return 'That player has left the game.';
      s.brideId = msg.id;
      return null;
    case 'start':
      if (!host || s.phase !== 'lobby') return 'Only the host can start the game.';
      if (s.players.length < 2) return 'You need at least 2 players.';
      for (const p of s.players) Object.assign(p, { pos: 1, sentBack: false, place: null });
      Object.assign(s, { phase: 'play', turn: 0, rules: [], winner: null, event: null });
      step(s, 'start', 1);
      return null;
    case 'roll': {
      if (!mine) return 'It’s not your turn.';
      if (stale || s.step !== 'roll') return null;
      const dice = Array.from({ length: s.dice }, d6);
      move(s, me, dice.reduce((a, b) => a + b), dice);
      return null;
    }
    case 'tileRoll':
      if (!mine) return 'It’s not your turn.';
      if (stale || s.step !== 'tile' || TILES[s.tile - 1].do !== 'roll' || s.tileRoll) return null;
      s.tileRoll = d6();
      return null;
    case 'timer': {
      if (!mine) return 'It’s not your turn.';
      const secs = s.tile && TILES[s.tile - 1].secs;
      if (stale || !secs) return null;
      s.timer = { at: now, secs };
      return null;
    }
    case 'done': {
      if (!mine) return 'It’s not your turn.';
      if (stale) return null;
      if (s.step === 'start') { step(s, 'roll'); return null; }
      if (s.step !== 'tile') return null;
      const kind = TILES[s.tile - 1].do;
      if (kind === 'forward') move(s, me, 6);
      else if (kind === 'again') step(s, 'roll');
      else if (kind === 'back' && !me.sentBack) {
        me.sentBack = true;
        me.pos = 1;
        nextTurn(s);
        s.event = { id: s.stepId, pid, dice: null, path: [1] };
      } else nextTurn(s);
      return null;
    }
    case 'rule': {
      if (s.phase !== 'play' || s.step !== 'tile' || TILES[s.tile - 1].do !== 'rule') return 'Rules can be added when someone lands on a rule square.';
      if (!mine && pid !== s.brideId) return 'Only the player on this square can add a rule.';
      const text = clean(msg.text, 90);
      if (!text) return 'Type the rule first.';
      if (s.rules.length >= 40) return 'That’s plenty of rules. Remove one first.';
      s.rules.push({ id: s.nextId++, text, by: me.name });
      return null;
    }
    case 'unrule':
      if (!host) return 'Only the host can remove a rule.';
      s.rules = s.rules.filter((r) => r.id !== msg.id);
      return null;
    case 'skip':
      if (s.phase !== 'play' || stale) return null;
      if (!host && online(cur.id)) return 'Only the host can skip a player who is here.';
      nextTurn(s);
      return null;
    case 'remove': {
      const i = s.players.findIndex((p) => p.id === msg.id);
      if (i < 0) return null;
      if (!host && msg.id !== pid) return 'Only the host can remove a player.';
      s.players.splice(i, 1);
      if (s.brideId === msg.id) s.brideId = null;
      if (s.hostId === msg.id) s.hostId = s.players[0]?.id ?? null;
      if (s.phase === 'play') {
        if (!s.players.length) { s.phase = 'lobby'; step(s, null); }
        else if (i < s.turn) { s.turn--; if (!playing(s)) finish(s); }
        else if (i === s.turn) { s.turn %= s.players.length; nextTurn(s, true); }
        else if (!playing(s)) finish(s);
      }
      return null;
    }
    case 'end':
      if (!host || s.phase !== 'play') return 'Only the host can end the game.';
      s.event = null;
      finish(s);
      return null;
    case 'again':
      if (!host) return 'Only the host can start a new game.';
      Object.assign(s, { phase: 'lobby', event: null, winner: null, rules: [], turn: 0 });
      for (const p of s.players) Object.assign(p, { pos: 1, sentBack: false, place: null });
      step(s, null);
      return null;
  }
  return null;
}

// What the phones are allowed to see: everything except each player's private key.
export const view = (s, online) => ({
  ...s, nextId: undefined,
  players: s.players.map(({ secret, ...p }) => ({ ...p, online: online(p.id) })),
});
