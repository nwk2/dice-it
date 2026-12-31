// Pure game rules. No network or storage here, so it can be tested on its own.
import { CARDS, TYPES, MIX, SIZES, BRIDE_RULE, TOKENS, MAX_PLAYERS, fill, swapWith } from './cards.js';

export const SKIP_AFTER = 20000; // how long someone must be away before others can skip them
export const HOLD = 500; // guards against a double tap passing the bomb straight on

export const newGame = (code) => ({
  code, phase: 'lobby', dice: 1, size: 45, pour: 'regular', spicy: true,
  hostId: null, brideId: null, players: [], board: [], decks: {},
  turn: 0, step: null, stepId: 0, event: null, tile: null, card: null, timer: null,
  rules: [], sisters: null, winner: null, notice: null, flash: null, nextId: 1,
});

// Shortest and longest fuse in ms: 7 to 13 seconds for 4 people. It grows with the group, and passing one phone by hand gets a quarter longer.
export function fuse(people, one) {
  const k = one ? 1250 : 1000;
  return [(5 + people / 2) * k, (9 + people) * k];
}

const clean = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const find = (s, id) => s.players.find((p) => p.id === id);
const nth = (n) => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');
export const current = (s) => s.players[s.turn];
const playing = (s) => s.players.filter((p) => !p.place);
let said = []; // short messages collected during one action, shown on every phone
const say = (text) => said.push(text);

/* ---------- Board and decks ---------- */
function shuffle(list, rnd) {
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}
export function makeBoard(size, rnd = Math.random) {
  for (;;) {
    const left = { ...MIX[size], rule: MIX[size].rule - 1 };
    const board = ['start'];
    while (board.length < size - 1) {
      if (board.length === BRIDE_RULE - 1) { board.push('rule'); continue; }
      const last = board.at(-1), next = board.length === BRIDE_RULE - 2 ? 'rule' : null;
      const open = Object.keys(left).filter((t) => left[t] && t !== last && t !== next);
      if (!open.length) break;
      // Favour whatever has most left, so the end of the board isn't all one type
      let pick = rnd() * open.reduce((sum, t) => sum + left[t], 0);
      const type = open.find((t) => (pick -= left[t]) < 0) ?? open[0];
      left[type]--; board.push(type);
    }
    if (board.length === size - 1) return [...board, 'finish'];
  }
}
const newDecks = (rnd) => Object.fromEntries(Object.entries(CARDS).map(([t, list]) => [t, { fresh: shuffle(list.map((_, i) => i), rnd), swapped: [] }]));

// Can this card come up for this player, on this square?
function fits(s, p, type, i) {
  const c = CARDS[type][i], bride = p.id === s.brideId;
  return !(c.spicy && !(s.spicy && p.pos > s.size / 2)) && !(c.reg && s.pour === 'light')
    && !(c.jo && !bride) && !(c.notjo && bride)
    && !(c.rival && s.players.length < 2) && !(c.race && playing(s).length < 2);
}
const fresh = (s, p, type) => s.decks[type].fresh.filter((i) => fits(s, p, type, i));
function draw(s, p, rnd) {
  const type = s.board[p.pos - 1], deck = s.decks[type], want = type === 'rule' ? 3 : 1;
  let pool = fresh(s, p, type);
  if (!pool.length) {
    // Nothing new left: bring back cards that were swapped away unplayed, then the played ones
    deck.fresh = deck.swapped; deck.swapped = [];
    pool = fresh(s, p, type);
    if (!pool.length) { deck.fresh = shuffle(CARDS[type].map((_, i) => i), rnd); pool = fresh(s, p, type); }
  }
  const ids = pool.slice(0, want);
  deck.fresh = deck.fresh.filter((i) => !ids.includes(i));
  const def = CARDS[type][ids[0]];
  const near = (def.race ? playing(s) : s.players).filter((x) => x.id !== p.id);
  s.card = { type, id: ids[0], ids, rival: def.rival && near.length ? near[Math.floor(rnd() * near.length)].id : null, bride: type === 'rule' && p.pos === BRIDE_RULE };
}

/* ---------- Turns ---------- */
function step(s, name, tile = null) {
  Object.assign(s, { step: name, tile, card: null, timer: null, stepId: s.stepId + 1 });
}
const emit = (s, moves, dice = null) => { s.event = { id: s.stepId, dice, moves }; };
// Moves on to the next player who hasn't finished. With "stay", the current seat is tried first.
function nextTurn(s, stay = false) {
  if (!playing(s).length) return finish(s);
  for (const r of s.rules) r.turns--;
  for (const r of s.rules) if (r.turns <= 0) say(`Rule over: ${r.text}`);
  s.rules = s.rules.filter((r) => r.turns > 0);
  if (!stay) s.turn = (s.turn + 1) % s.players.length;
  while (current(s).place) s.turn = (s.turn + 1) % s.players.length;
  step(s, 'roll');
}
// The game is over: the last card stays up for the bride's final toast
function finish(s) {
  s.phase = 'done';
  step(s, 'tile', s.size);
}
// Puts a player on a square and returns the squares passed through on the way
function shift(s, p, to) {
  to = Math.max(1, Math.min(s.size, to));
  const path = [], dir = Math.sign(to - p.pos);
  for (let k = p.pos; k !== to;) path.push(k += dir);
  p.pos = to;
  if (to === s.size && !p.place) {
    p.place = 1 + Math.max(0, ...s.players.map((x) => x.place || 0));
    s.winner ??= p.id;
  }
  return path;
}
function go(s, p, by, dice, rnd) {
  const path = shift(s, p, p.pos + by);
  if (p.pos === 1) nextTurn(s);
  else {
    step(s, 'tile', p.pos);
    if (!p.place) draw(s, p, rnd);
    else if (!playing(s).length) s.phase = 'done';
  }
  emit(s, [{ pid: p.id, path }], dice);
}
function twist(s, p, rnd) {
  const def = CARDS.twist[s.card.id], kind = def.do || '';
  if (/^(forward|back)/.test(kind)) return go(s, p, (kind[0] === 'b' ? -1 : 1) * +kind.at(-1), null, rnd);
  if (kind === 'again') return step(s, 'roll');
  const moves = [];
  if (kind === 'swap' || kind === 'lead') {
    const o = swapWith(s, p, def);
    if (o) {
      [p.pos, o.pos] = [o.pos, p.pos];
      moves.push({ pid: p.id, path: [p.pos] }, { pid: o.id, path: [o.pos] });
      say(`${p.name} and ${o.name} swapped places.`);
    }
  }
  if (kind === 'bus') {
    for (const o of playing(s)) if (o !== p) {
      moves.push({ pid: o.id, path: shift(s, o, o.pos + 1) });
      if (o.place) say(`${o.name} finished ${nth(o.place)}!`);
    }
  }
  if (kind === 'bouquet') { p.bouquet = (p.bouquet || 0) + 1; say(`${p.name} has the bouquet.`); }
  nextTurn(s);
  if (moves.length) emit(s, moves);
}

/* ---------- Who we're waiting for ---------- */
// Trivia: a guest who lands answers alone, out loud. If the bride lands, everyone else sends in an answer.
const alone = (s) => current(s)?.id !== s.brideId;
const guests = (s) => s.players.filter((p) => p.id !== s.brideId);
// The bride writes on her own square and marks the trivia. Everything else is up to whoever landed.
export function waitingFor(s, online = () => true) {
  const cur = current(s), c = s.card;
  if (!c || s.phase !== 'play') return cur?.id;
  if (c.type === 'rule' && c.bride && find(s, s.brideId)) return s.brideId;
  if (c.type === 'trivia' && !c.result && find(s, s.brideId) && online(s.brideId)) return s.brideId;
  return cur?.id;
}
const NEEDS = { never: 'shown', likely: 'at', bomb: 'boom', trivia: 'result', duel: 'result', rule: 'never done by hand', twist: 'never done by hand' };
const canFinish = (s, c) => !NEEDS[c.type] || !!c[NEEDS[c.type]] || (s.one && c.type === 'never'); // one phone: a show of hands
const started = (c) => c.at || c.shown || c.boom || c.result || c.busy;

export function explode(s) {
  if (!s.card?.boomAt) return;
  Object.assign(s.card, { boom: true, boomAt: null });
}
// Someone's phone dropped out. If they held the bomb, it goes back to whoever passed it.
export function dropped(s, pid, online) {
  const c = s.card;
  if (!c?.boomAt || c.holder !== pid) return;
  const to = [c.from, current(s).id, ...s.players.map((p) => p.id)].find((id) => id && id !== pid && online(id));
  if (to) Object.assign(c, { holder: to, from: null, heldAt: Date.now() });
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
  const p = { id: 'p' + s.nextId++, secret, name, token: msg.token, pos: 1, place: null, bouquet: 0, awayAt: null };
  s.players.push(p);
  s.hostId ??= p.id;
  return null;
}

// Applies one action. Returns an error string, or null when it worked.
export function act(s, pid, msg, opts = {}) {
  said = [];
  const error = run(s, pid, msg, opts);
  if (!error && said.length) s.flash = { id: s.nextId++, text: said.join(' ') };
  return error;
}
function run(s, pid, msg, { online = () => true, rnd = Math.random, now = Date.now() }) {
  const me = find(s, pid);
  if (!me) return 'Join the game first.';
  const host = pid === s.hostId || !online(s.hostId); // anyone can stand in for a host who has dropped out
  const cur = current(s), c = s.card;
  const mine = s.phase === 'play' && cur?.id === pid;
  const stale = msg.stepId !== s.stepId; // guards against double taps
  if (c?.boomAt && now >= c.boomAt) explode(s);

  switch (msg.t) {
    /* Lobby */
    case 'set':
      if (!host || s.phase !== 'lobby') return 'Only the host can change this, before the game starts.';
      if (msg.dice === 1 || msg.dice === 2) s.dice = msg.dice;
      if (SIZES.includes(msg.size)) s.size = msg.size;
      if (msg.pour === 'regular' || msg.pour === 'light') s.pour = msg.pour;
      if (typeof msg.spicy === 'boolean') s.spicy = msg.spicy;
      return null;
    case 'bride':
      if (!host) return 'Only the host can choose the bride.';
      if (!find(s, msg.id)) return 'That player has left the game.';
      s.brideId = msg.id;
      return null;
    case 'start':
      if (!host || s.phase !== 'lobby') return 'Only the host can start the game.';
      if (s.players.length < 2) return 'You need at least 2 players.';
      if (!find(s, s.brideId)) return 'Choose the bride first.';
      reset(s);
      Object.assign(s, { phase: 'play', board: makeBoard(s.size, rnd), decks: newDecks(rnd) });
      step(s, 'start', 1);
      return null;

    /* Every turn */
    case 'roll': {
      if (!mine) return 'It’s not your turn.';
      if (stale || s.step !== 'roll') return null;
      const dice = Array.from({ length: s.dice }, () => 1 + Math.floor(rnd() * 6));
      go(s, me, dice.reduce((a, b) => a + b), dice, rnd);
      return null;
    }
    case 'done':
      if (!mine) return 'It’s not your turn.';
      if (stale) return null;
      if (s.step === 'start') { step(s, 'roll'); return null; }
      if (s.step !== 'tile' || (c && !canFinish(s, c))) return null;
      if (c && (c.type === 'truth' || c.type === 'dare')) say(msg.sips ? `${me.name} took the sips.` : c.type === 'dare' ? `${me.name} did the dare!` : `${me.name} answered.`);
      nextTurn(s);
      return null;
    case 'swap': {
      if (!mine && pid !== waitingFor(s, online)) return 'Only the player on this square can swap the card.';
      if (stale || !c || started(c)) return null;
      if (!fresh(s, cur, c.type).length) return 'There are no new cards of this type left.';
      const old = c.ids;
      draw(s, cur, rnd);
      s.decks[c.type].swapped.push(...old);
      s.timer = null;
      s.stepId++;
      return null;
    }
    case 'timer': {
      if (!mine) return 'It’s not your turn.';
      const secs = c && CARDS[c.type][c.id].secs;
      if (stale || !secs) return null;
      s.timer = { at: now, secs };
      return null;
    }

    /* Never have I ever */
    case 'vote':
      if (stale || c?.type !== 'never' || c.shown) return null;
      (c.votes ??= {})[pid] = !!msg.yes;
      if (s.players.every((p) => p.id in c.votes || !online(p.id))) c.shown = true;
      return null;
    case 'reveal':
      if (!mine) return 'It’s not your turn.';
      if (stale || !(c?.type === 'never' || (c?.type === 'trivia' && !alone(s)))) return null;
      c.shown = true;
      return null;

    /* Most likely to */
    case 'count':
      if (!mine) return 'It’s not your turn.';
      if (!stale && (c?.type === 'likely' || (s.one && c?.type === 'trivia' && !alone(s)))) c.at = now;
      return null;

    /* Time bomb */
    case 'light':
      if (!mine) return 'It’s not your turn.';
      if (stale || c?.type !== 'bomb' || c.at) return null;
      const [min, max] = fuse(s.players.filter((p) => online(p.id)).length, s.one);
      Object.assign(c, { at: now, boomAt: now + min + Math.floor(rnd() * (max - min)), longest: max, holder: pid, from: null, heldAt: now, passes: 0 });
      return null;
    case 'pass':
      if (stale || c?.type !== 'bomb' || !c.boomAt || c.holder !== pid) return null; // too late, or not holding it
      if (now - c.heldAt < HOLD) return null;
      if (msg.to === pid || !find(s, msg.to)) return null;
      if (!online(msg.to)) return 'They’ve dropped out. Pass it to someone else.';
      Object.assign(c, { holder: msg.to, from: pid, heldAt: now, passes: c.passes + 1 });
      return null;

    /* Trivia and duels */
    case 'answer': {
      if (stale || c?.type !== 'trivia' || alone(s) || c.shown || pid === s.brideId) return null;
      const text = clean(msg.text, 60);
      if (!text) return 'Type an answer first.';
      (c.answers ??= {})[pid] = text;
      if (guests(s).every((p) => p.id in c.answers || !online(p.id))) c.shown = true;
      return null;
    }
    case 'marks': {
      if (pid !== waitingFor(s, online)) return 'The bride marks the answers.';
      if (stale || c?.type !== 'trivia' || c.result || (!alone(s) && !c.shown && !(s.one && c.at))) return null;
      const marked = alone(s) ? [cur] : guests(s);
      c.result = { wrong: marked.filter((p) => Array.isArray(msg.ids) && msg.ids.includes(p.id)).map((p) => p.id) };
      return null;
    }
    case 'loser':
      if (!mine) return 'It’s not your turn.';
      if (stale || c?.type !== 'duel' || c.result || ![cur.id, c.rival].includes(msg.id)) return null;
      c.result = { loser: msg.id };
      return null;

    /* Plot twists */
    case 'twist':
      if (!mine) return 'It’s not your turn.';
      if (stale || c?.type !== 'twist' || CARDS.twist[c.id].do === 'sister') return null;
      twist(s, me, rnd);
      return null;
    case 'sister': {
      if (!mine) return 'It’s not your turn.';
      const o = find(s, msg.id);
      if (stale || c?.type !== 'twist' || CARDS.twist[c.id].do !== 'sister' || !o || o === me) return null;
      s.sisters = [pid, o.id];
      say(`${me.name} and ${o.name} are sip sisters.`);
      nextTurn(s);
      return null;
    }
    case 'throw': {
      const o = find(s, msg.id);
      if (!me.bouquet || !o || o === me) return null;
      me.bouquet--;
      say(`${me.name} threw the bouquet! ${o.name} drinks instead.`);
      return null;
    }

    /* House rules */
    case 'rule': {
      if (stale || c?.type !== 'rule') return null;
      if (pid !== waitingFor(s, online)) return c.bride ? 'The bride makes this rule.' : 'Only the player on this square can make the rule.';
      const text = c.ids.includes(msg.id) ? fill(CARDS.rule[msg.id].text, s, { player: pid }) : clean(msg.text, 90);
      if (!text) return 'Pick a rule, or write your own.';
      nextTurn(s);
      s.rules.push({ id: s.nextId, text, by: me.name, turns: playing(s).length * 2 });
      s.notice = { id: s.nextId++, text, by: me.name };
      return null;
    }
    case 'unrule':
      if (!host) return 'Only the host can remove a rule.';
      s.rules = s.rules.filter((r) => r.id !== msg.id);
      return null;

    /* Keeping things moving */
    case 'skip': {
      if (s.phase !== 'play' || stale) return null;
      const w = find(s, waitingFor(s, online));
      const gone = w && !online(w.id) && (!w.awayAt || now - w.awayAt >= SKIP_AFTER);
      if (!host && !gone) return 'You can skip someone once they’ve been away for 20 seconds.';
      nextTurn(s);
      return null;
    }
    case 'remove': {
      const i = s.players.findIndex((p) => p.id === msg.id);
      if (i < 0) return null;
      if (!host && msg.id !== pid) return 'Only the host can remove a player.';
      s.players.splice(i, 1);
      if (s.brideId === msg.id) s.brideId = null;
      if (s.hostId === msg.id) s.hostId = s.players[0]?.id ?? null;
      if (s.sisters?.includes(msg.id)) s.sisters = null;
      if (s.phase !== 'play') return null;
      if (!s.players.length) { s.phase = 'lobby'; step(s, null); return null; }
      if (i < s.turn) s.turn--;
      if (!playing(s).length) finish(s);
      else if (i === s.turn) { s.turn %= s.players.length; nextTurn(s, true); }
      else if (c && (c.rival === msg.id || c.holder === msg.id || c.result?.loser === msg.id)) nextTurn(s);
      else if (c?.result?.wrong) c.result.wrong = c.result.wrong.filter((id) => id !== msg.id);
      return null;
    }
    case 'end':
      if (!host || s.phase !== 'play') return 'Only the host can end the game.';
      s.event = null;
      finish(s);
      return null;
    case 'again':
      if (!host) return 'Only the host can start a new game.';
      reset(s);
      s.phase = 'lobby';
      step(s, null);
      return null;
  }
  return null;
}
function reset(s) {
  Object.assign(s, { event: null, winner: null, rules: [], sisters: null, notice: null, flash: null, turn: 0 });
  for (const p of s.players) Object.assign(p, { pos: 1, place: null, bouquet: 0 });
}

// What the phones are allowed to see. Private keys, the decks, unrevealed votes and the fuse all stay on the server.
export function view(s, online) {
  let card = s.card;
  if (card) {
    const { boomAt, votes = {}, answers = {}, ...rest } = card;
    card = { ...rest, lit: !!boomAt, voted: Object.keys(card.type === 'trivia' ? answers : votes), more: !started(card) && fresh(s, current(s), card.type).length > 0 };
    if (card.shown && card.type === 'trivia') card.answers = answers;
    else if (card.shown) card.guilty = card.voted.filter((id) => votes[id] && find(s, id));
  }
  return {
    ...s, nextId: undefined, decks: undefined, expires: undefined, card, waiting: waitingFor(s, online),
    players: s.players.map(({ secret, ...p }) => ({ ...p, online: online(p.id) })),
  };
}
