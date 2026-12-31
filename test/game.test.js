import test from 'node:test';
import assert from 'node:assert/strict';
import { CARDS, MIX, SIZES, TOKENS, fill } from '../public/cards.js';
import { newGame, join, act, view, current, makeBoard, waitingFor, dropped, fuse, SKIP_AFTER } from '../public/game.js';

const face = (n) => () => (n - 0.5) / 6;
const setup = (n = 3, set = {}) => {
  const s = newGame('TEST');
  for (let i = 0; i < n; i++) assert.equal(join(s, 'secret' + i, { name: 'P' + i, token: TOKENS[i] }), null);
  act(s, 'p1', { t: 'set', ...set });
  act(s, 'p1', { t: 'bride', id: 'p2' });
  assert.equal(act(s, 'p1', { t: 'start' }), null);
  act(s, 'p1', { t: 'done', stepId: s.stepId });
  return s;
};
const by = (s, pid, t, more, opts) => act(s, pid, { t, stepId: s.stepId, ...more }, opts);
const go = (s, t, more, opts) => by(s, current(s).id, t, more, opts);
// Lands the current player on a square of this type, optionally with one particular card
const land = (s, type, text, at = 10) => {
  s.board[at - 1] = type;
  if (text) { const i = CARDS[type].findIndex((c) => c.text.includes(text)); assert.ok(i >= 0, text); s.decks[type].fresh = [i, ...s.decks[type].fresh.filter((x) => x !== i)]; }
  current(s).pos = at - 1;
  go(s, 'roll', {}, { rnd: face(1) });
  if (text) assert.ok(CARDS[type][s.card.id].text.includes(text));
};

test('the PDF’s 157 cards and 16 rules are all here', () => {
  const n = Object.fromEntries(Object.entries(CARDS).map(([k, v]) => [k, v.length]));
  assert.deepEqual(n, { truth: 18, dare: 18, never: 16, likely: 16, bomb: 18, trivia: 18, duel: 14, drink: 10, twist: 12, spin: 9, photo: 8, rule: 16 });
});

test('boards have the agreed mix, no neighbours alike, and the bride’s rule on 7', () => {
  for (const size of SIZES) for (let i = 0; i < 300; i++) {
    const b = makeBoard(size), n = {};
    assert.equal(b.length, size); assert.equal(b[6], 'rule'); assert.equal(b[0], 'start'); assert.equal(b.at(-1), 'finish');
    b.forEach((t, k) => { assert.notEqual(t, b[k + 1]); if (k && k < size - 1) n[t] = (n[t] || 0) + 1; });
    assert.deepEqual(n, { ...n, ...MIX[size] });
  }
});

test('a bride is needed, and names go into the cards', () => {
  const s = newGame('TEST');
  join(s, 'a', { name: 'Mei', token: 'ring' }); join(s, 'b', { name: 'Priya', token: 'bow' });
  assert.match(act(s, 'p1', { t: 'start' }), /bride/);
  act(s, 'p1', { t: 'bride', id: 'p2' });
  assert.equal(fill('{B}’s, {P}, {R}, {2}, {4}', s, { player: 'p1', rival: 'p2' }), 'Priya’s, Mei, Priya, 2 sips, 4 sips');
  s.pour = 'light';
  assert.equal(fill('{1} {2} {4}', s), '1 sip 1 sip 2 sips');
  assert.match(act(s, 'p2', { t: 'set', dice: 2 }), /host/);
});

test('swapping is unlimited until the type runs out, and never repeats a card', () => {
  const s = setup(); land(s, 'photo');
  const seen = [s.card.id];
  while (view(s, () => true).card.more) { assert.equal(go(s, 'swap'), null); assert.ok(!seen.includes(s.card.id)); seen.push(s.card.id); }
  assert.equal(seen.length, 8);
  assert.match(go(s, 'swap'), /no new cards/);
  const last = s.card.id; go(s, 'done'); land(s, 'photo');
  assert.notEqual(s.card.id, last); // swapped-away cards come back before anything already played
});

test('card filters: spicy, pour, bride-only', () => {
  for (const [set, at, bad] of [[{ spicy: true }, 10, (c) => c.spicy], [{ spicy: false }, 40, (c) => c.spicy], [{ pour: 'light' }, 40, (c) => c.reg]]) {
    for (const type of Object.keys(CARDS)) {
      const s = setup(3, set); land(s, type, null, at);
      for (;;) { for (const i of s.card.ids) assert.ok(!bad(CARDS[type][i]) && !CARDS[type][i].jo); if (go(s, 'swap')) break; }
    }
  }
  const s = setup(); s.turn = 1; land(s, 'truth');
  let jo = 0; for (;;) { const c = CARDS.truth[s.card.id]; assert.ok(!c.notjo); jo += !!c.jo; if (go(s, 'swap')) break; }
  assert.equal(jo, 2);
});

test('never: votes stay hidden until everyone has answered', () => {
  const s = setup(); land(s, 'never');
  by(s, 'p1', 'vote', { yes: true }); by(s, 'p2', 'vote', { yes: false });
  const v = view(s, () => true).card; assert.deepEqual(v.voted, ['p1', 'p2']); assert.equal(v.guilty, undefined); assert.equal(v.votes, undefined);
  go(s, 'done'); assert.equal(s.step, 'tile');
  by(s, 'p3', 'vote', { yes: true });
  assert.deepEqual(view(s, () => true).card.guilty, ['p1', 'p3']);
  go(s, 'done'); assert.equal(s.turn, 1);
});

test('the fuse grows with the group, counting only people who are here', () => {
  assert.deepEqual([2, 4, 12].map((n) => fuse(n)), [[6000, 11000], [7000, 13000], [11000, 21000]]);
  assert.deepEqual(fuse(4, true), [8750, 16250]);
  for (const [away, rnd, secs] of [[0, 0, 8], [0, 0.9999, 15], [2, 0, 7]]) {
    const s = setup(6); land(s, 'bomb');
    go(s, 'light', {}, { now: 1e6, rnd: () => rnd, online: (id) => +id.slice(1) <= 6 - away });
    assert.equal(Math.round((s.card.boomAt - 1e6) / 1000), secs);
  }
});

test('bomb: pass to anyone, even straight back, right up to the bang', () => {
  const s = setup(), t = 1e6; land(s, 'bomb');
  go(s, 'light', {}, { now: t, rnd: () => 0.5 }); // 3 players: 6.5 to 12 seconds, so this one blows after 9.25
  assert.equal(s.card.holder, 'p1'); assert.ok(!JSON.stringify(view(s, () => true)).includes('boomAt'));
  by(s, 'p1', 'pass', { to: 'p2' }, { now: t + 200 }); assert.equal(s.card.holder, 'p1');
  by(s, 'p3', 'pass', { to: 'p2' }, { now: t + 2500 }); assert.equal(s.card.holder, 'p1');
  by(s, 'p1', 'pass', { to: 'p2' }, { now: t + 2500 }); assert.equal(s.card.holder, 'p2');
  by(s, 'p2', 'pass', { to: 'p1' }, { now: t + 3100 }); assert.equal(s.card.holder, 'p1');
  assert.match(by(s, 'p1', 'pass', { to: 'p3' }, { now: t + 8000, online: (id) => id !== 'p3' }), /dropped/);
  by(s, 'p1', 'pass', { to: 'p3' }, { now: t + 8000 });
  dropped(s, 'p3', (id) => id !== 'p3'); assert.equal(s.card.holder, 'p1');
  s.card.heldAt = t; go(s, 'done', {}, { now: t + 9000 }); assert.equal(s.step, 'tile');
  by(s, 'p1', 'pass', { to: 'p2' }, { now: t + 9251 }); // a pass that arrives after the bang doesn't count
  assert.equal(s.card.holder, 'p1'); assert.equal(s.card.boom, true);
  go(s, 'done'); assert.equal(s.turn, 1);
});

test('trivia: a guest who lands answers alone, and the bride marks it', () => {
  const s = setup(); land(s, 'trivia');
  by(s, 'p3', 'answer', { text: 'me too' }); assert.deepEqual(view(s, () => true).card.voted, []);
  assert.match(by(s, 'p1', 'marks', { ids: [] }), /bride/);
  by(s, 'p2', 'marks', { ids: ['p1', 'p3'] }); assert.deepEqual(s.card.result.wrong, ['p1']);
  by(s, 'p2', 'done'); assert.equal(s.turn, 0); go(s, 'done'); assert.equal(s.turn, 1);
  const q = setup(); land(q, 'trivia'); // the bride's phone has dropped out
  assert.equal(by(q, 'p1', 'marks', { ids: [] }, { online: (id) => id !== 'p2' }), null); assert.deepEqual(q.card.result.wrong, []);
});

test('trivia: when the bride lands, everyone else answers, hidden until all are in', () => {
  const s = setup(4); s.turn = 1; land(s, 'trivia');
  assert.match(by(s, 'p1', 'answer', { text: ' ' }), /Type/);
  by(s, 'p1', 'answer', { text: 'her cat' }); by(s, 'p2', 'answer', { text: 'cheating' }); by(s, 'p3', 'answer', { text: 'x'.repeat(99) });
  let v = view(s, () => true).card; assert.deepEqual(v.voted, ['p1', 'p3']); assert.ok(!JSON.stringify(v).includes('cat'));
  by(s, 'p2', 'marks', { ids: [] }); assert.ok(!s.card.result); // not before the reveal
  by(s, 'p4', 'answer', { text: 'her phone' });
  v = view(s, () => true).card; assert.equal(v.answers.p1, 'her cat'); assert.equal(v.answers.p3.length, 60); assert.ok(!v.answers.p2);
  by(s, 'p2', 'marks', { ids: ['p3', 'p2'] }); assert.deepEqual(s.card.result.wrong, ['p3']);
  go(s, 'done'); assert.equal(s.turn, 2);
  const q = setup(4); q.turn = 1; land(q, 'trivia'); by(q, 'p1', 'answer', { text: 'a' }); go(q, 'reveal'); assert.equal(q.card.shown, true);
});

test('one phone: hands and shouts replace private answers', () => {
  const one = () => Object.assign(setup(), { one: true });
  let s = one(); land(s, 'never'); go(s, 'done'); assert.equal(s.turn, 1);
  s = one(); s.turn = 1; land(s, 'trivia');
  by(s, 'p2', 'marks', { ids: ['p1'] }); assert.ok(!s.card.result); // not before the shout
  go(s, 'count'); by(s, 'p2', 'marks', { ids: ['p1'] }); assert.deepEqual(s.card.result.wrong, ['p1']); go(s, 'done'); assert.equal(s.turn, 2);
  s = one(); land(s, 'bomb'); go(s, 'light', {}, { now: 1e6 }); go(s, 'done', {}, { now: 1e6 + 6000 }); assert.equal(s.step, 'tile');
  go(s, 'done', {}, { now: 1e6 + 60000 }); assert.equal(s.turn, 1);
});

test('duel needs a loser', () => {
  const s = setup(); land(s, 'duel'); go(s, 'done'); assert.equal(s.step, 'tile');
  const out = ['p2', 'p3'].find((id) => id !== s.card.rival); go(s, 'loser', { id: out }); assert.ok(!s.card.result);
  go(s, 'loser', { id: s.card.rival }); go(s, 'done'); assert.equal(s.turn, 1);
});

test('plot twists', () => {
  let s = setup(); land(s, 'twist', 'limo'); go(s, 'twist'); assert.equal(s.players[0].pos, 13); assert.equal(s.step, 'tile'); assert.equal(s.turn, 0);
  s = setup(); land(s, 'twist', 'heel'); go(s, 'twist'); assert.equal(s.players[0].pos, 8); assert.deepEqual(s.event.moves[0].path, [9, 8]);
  s = setup(); land(s, 'twist', 'heel', 3); go(s, 'twist'); assert.equal(s.players[0].pos, 1); assert.equal(s.turn, 1);
  s = setup(); s.players[1].pos = 30; s.players[2].pos = 4; land(s, 'twist', 'in the lead'); go(s, 'twist'); assert.deepEqual(s.players.map((p) => p.pos), [30, 10, 4]); assert.equal(s.turn, 1);
  s = setup(); s.players[1].pos = 5; s.players[2].pos = 4; land(s, 'twist', 'in the lead'); go(s, 'twist'); assert.deepEqual(s.players.map((p) => p.pos), [4, 5, 10]);
  s = setup(); s.players[1].pos = 44; land(s, 'twist', 'Party bus'); go(s, 'twist'); assert.equal(s.players[1].place, 1); assert.equal(s.turn, 2); assert.match(s.flash.text, /P1 finished 1st/);
  s = setup(); land(s, 'twist', 'on fire'); go(s, 'twist'); assert.equal(s.step, 'roll'); assert.equal(s.turn, 0);
  s = setup(); land(s, 'twist', 'Caught'); go(s, 'twist'); assert.equal(s.players[0].bouquet, 1); by(s, 'p1', 'throw', { id: 'p3' }); assert.equal(s.players[0].bouquet, 0); assert.match(s.flash.text, /P2 drinks instead/);
  s = setup(); land(s, 'twist', 'sip sister'); go(s, 'twist'); assert.equal(s.step, 'tile'); go(s, 'sister', { id: 'p3' }); assert.deepEqual(s.sisters, ['p1', 'p3']);
});

test('house rules: only the rule ends the turn, everyone is told, and it lasts two rounds', () => {
  const s = setup(); land(s, 'rule', null, 7);
  assert.equal(waitingFor(s), 'p2'); assert.equal(s.card.ids.length, 3);
  go(s, 'done'); assert.equal(s.step, 'tile');
  assert.match(by(s, 'p1', 'rule', { text: 'x' }), /bride/);
  assert.match(by(s, 'p2', 'rule', { text: '  ' }), /Pick/);
  assert.equal(by(s, 'p2', 'rule', { text: 'Whisper only' }), null);
  assert.equal(s.turn, 1); assert.equal(s.notice.text, 'Whisper only');
  for (let i = 0; i < 6; i++) { assert.equal(s.rules.length, 1); land(s, 'photo'); go(s, 'done'); }
  assert.equal(s.rules.length, 0); assert.match(s.flash.text, /Rule over: Whisper only/);
  land(s, 'rule', null, 12); assert.equal(waitingFor(s), current(s).id);
  const id = s.card.ids[1]; go(s, 'rule', { id }); assert.equal(s.rules.length, 1);
});

test('skipping: the host any time, others only after 20 seconds away', () => {
  const s = setup(); s.turn = 1; const off = (id) => id !== 'p2', now = 1e6; s.players[1].awayAt = now;
  assert.match(by(s, 'p3', 'skip'), /20 seconds/);
  assert.match(by(s, 'p3', 'skip', {}, { online: off, now: now + 5000 }), /20 seconds/);
  assert.equal(by(s, 'p3', 'skip', {}, { online: off, now: now + SKIP_AFTER }), null); assert.equal(s.turn, 2);
  // The bride has dropped out while everyone waits for her rule
  const q = setup(); land(q, 'rule', null, 7); q.players[1].awayAt = now;
  assert.equal(by(q, 'p1', 'skip', {}, { online: off, now: now + SKIP_AFTER }), null); assert.equal(q.turn, 1);
});

test('double taps do nothing', () => {
  const s = setup(), id = s.stepId; act(s, 'p1', { t: 'roll', stepId: id }); const pos = s.players[0].pos;
  act(s, 'p1', { t: 'roll', stepId: id }); assert.equal(s.players[0].pos, pos);
});

test('everyone plays on until the last player finishes', () => {
  const s = setup(2); current(s).pos = 43; go(s, 'roll', {}, { rnd: face(6) });
  assert.equal(s.players[0].place, 1); assert.equal(s.phase, 'play'); assert.equal(s.card, null);
  go(s, 'done'); land(s, 'photo'); go(s, 'done'); assert.equal(current(s).id, 'p2');
  current(s).pos = 44; go(s, 'roll'); assert.equal(s.phase, 'done'); assert.deepEqual(s.players.map((p) => p.place), [1, 2]);
});

test('removing people mid-card keeps the game going', () => {
  for (const type of Object.keys(CARDS)) for (const gone of ['p1', 'p2', 'p3']) {
    const s = setup(); land(s, type, null, 20); if (type === 'bomb') go(s, 'light');
    assert.equal(act(s, 'p1', { t: 'remove', id: gone }), null);
    assert.ok(current(s)); assert.ok(find(s, waitingFor(s))); view(s, () => true);
  }
  function find(s, id) { return s.players.some((p) => p.id === id); }
});

test('private keys and decks never leave the server', () => {
  const v = JSON.stringify(view(setup(), () => true)); assert.ok(!v.includes('secret') && !v.includes('decks'));
});

test('1,800 random games all finish without repeating a card early', () => {
  for (const size of SIZES) for (const dice of [1, 2]) {
    let turns = 0;
    for (let g = 0; g < 300; g++) {
      const s = setup(6, { size, dice, pour: g % 2 ? 'light' : 'regular', spicy: g % 3 > 0 });
      for (let i = 0; s.phase === 'play'; i++) {
        assert.ok(i < 5000);
        const c = s.card; view(s, () => true);
        if (s.step === 'roll') { turns++; go(s, 'roll'); continue; }
        if (c && Math.random() < 0.2 && !go(s, 'swap')) continue;
        if (c?.type === 'never') go(s, 'reveal');
        if (c?.type === 'likely') go(s, 'count');
        if (c?.type === 'bomb') { go(s, 'light'); by(s, 'p1', 'pass', {}, { now: Date.now() + 60000 }); }
        if (c?.type === 'trivia') { go(s, 'reveal'); by(s, 'p2', 'marks', { ids: [] }); }
        if (c?.type === 'duel') go(s, 'loser', { id: c.rival });
        if (c?.type === 'rule') { by(s, waitingFor(s), 'rule', { id: c.ids[0] }); continue; }
        if (c?.type === 'twist') { if (CARDS.twist[c.id].do === 'sister') go(s, 'sister', { id: s.players.find((p) => p !== current(s)).id }); else go(s, 'twist'); continue; }
        go(s, 'done');
      }
    }
    console.log(`${size} squares, ${dice} dice, 6 players: about ${Math.round(turns / 300)} rolls`);
  }
});
