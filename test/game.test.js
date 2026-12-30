import test from 'node:test';
import assert from 'node:assert/strict';
import { TILES, TOKENS } from '../public/tiles.js';
import { newGame, join, act, view, current } from '../src/game.js';

const setup = (n = 3, dice = 1) => {
  const s = newGame('TEST', dice);
  for (let i = 0; i < n; i++) assert.equal(join(s, 'secret' + i, { name: 'P' + i, token: TOKENS[i] }), null);
  act(s, 'p1', { t: 'bride', id: 'p2' });
  assert.equal(act(s, 'p1', { t: 'start' }), null);
  act(s, 'p1', { t: 'done', stepId: s.stepId });
  return s;
};
const go = (s, t, rnd) => act(s, current(s).id, { t, stepId: s.stepId }, { rnd });
const sq = (text) => TILES.find((x) => x.text.startsWith(text)).n;
const face = (n) => () => (n - 0.5) / 6;
const place = (s, tile) => { current(s).pos = tile - 1; go(s, 'roll', face(1)); };

test('60 squares, with bride’s choice early', () => { assert.equal(TILES.length, 60); assert.equal(sq('Bride’s choice'), 7); });

test('needs two players', () => {
  const s = newGame('TEST');
  join(s, 'a', { name: 'A', token: 'ring' });
  assert.match(act(s, 'p1', { t: 'start' }), /2 players/);
  assert.match(join(s, 'b', { name: 'B', token: 'ring' }), /token/);
  assert.match(join(s, 'b', { name: 'a', token: 'bow' }), /name/);
  join(s, 'b', { name: 'B', token: 'bow' });
  assert.match(act(s, 'p2', { t: 'dice', dice: 2 }), /host/);
});

test('the bride can arrive late, and be marked or changed mid-game', () => {
  const s = newGame('TEST');
  join(s, 'a', { name: 'A', token: 'ring' }); join(s, 'b', { name: 'B', token: 'bow' });
  assert.equal(act(s, 'p1', { t: 'start' }), null);
  assert.equal(s.brideId, null);
  act(s, 'p1', { t: 'done', stepId: s.stepId });
  place(s, 4); go(s, 'done');
  assert.equal(join(s, 'c', { name: 'Late', token: 'star' }), null);
  assert.equal(s.players[2].pos, 1);
  assert.match(act(s, 'p2', { t: 'bride', id: 'p3' }), /host/);
  assert.match(act(s, 'p1', { t: 'bride', id: 'nope' }), /left/);
  const { stepId, turn } = s;
  assert.equal(act(s, 'p1', { t: 'bride', id: 'p3' }), null);
  assert.equal(s.brideId, 'p3');
  assert.deepEqual([s.stepId, s.turn], [stepId, turn]);
  assert.equal(act(s, 'p1', { t: 'bride', id: 'p2' }), null);
  assert.equal(s.brideId, 'p2');
});

test('one or two dice', () => {
  const a = setup(2, 1); go(a, 'roll', face(4)); assert.equal(a.players[0].pos, 5); assert.equal(a.event.dice.length, 1);
  const b = setup(2, 2); go(b, 'roll', face(4)); assert.equal(b.players[0].pos, 9); assert.equal(b.event.dice.length, 2);
});

test('only the current player acts, and double taps do nothing', () => {
  const s = setup();
  assert.match(act(s, 'p2', { t: 'roll', stepId: s.stepId }), /not your turn/);
  const id = s.stepId;
  act(s, 'p1', { t: 'roll', stepId: id }); const pos = s.players[0].pos;
  act(s, 'p1', { t: 'roll', stepId: id }); assert.equal(s.players[0].pos, pos);
});

test('forward 6 lands on Waterfall and plays it', () => {
  const s = setup(); place(s, sq('Move forward')); go(s, 'done');
  assert.equal(s.tile, sq('Waterfall')); assert.equal(s.step, 'tile'); assert.equal(s.turn, 0);
  go(s, 'done'); assert.equal(s.turn, 1);
});

test('roll again keeps the turn', () => {
  const s = setup(); place(s, sq('Roll again')); go(s, 'done');
  assert.equal(s.turn, 0); assert.equal(s.step, 'roll');
});

test('back to start works once per player', () => {
  const s = setup(), back = sq('Back to start'); place(s, back); go(s, 'done');
  assert.equal(s.players[0].pos, 1); assert.equal(s.turn, 1);
  s.turn = 0; s.step = 'roll'; place(s, back); go(s, 'done');
  assert.equal(s.players[0].pos, back);
});

test('drink what you roll uses one die even in a two-dice game', () => {
  const s = setup(2, 2); s.players[0].pos = sq('Drink what') - 2; go(s, 'roll', face(1)); assert.equal(s.tile, sq('Drink what'));
  go(s, 'tileRoll', face(6)); assert.equal(s.tileRoll, 6);
});

test('the spinner square ends the turn like any other', () => {
  const s = setup(); place(s, sq('Spinner')); go(s, 'done'); assert.equal(s.turn, 1); assert.equal(s.step, 'roll');
});

test('rules', () => {
  const s = setup(); assert.ok(act(s, 'p1', { t: 'rule', text: 'x' }));
  place(s, sq('Bride’s choice')); assert.equal(act(s, 'p1', { t: 'rule', text: 'No names' }), null);
  assert.match(act(s, 'p3', { t: 'rule', text: 'x' }), /Only/);
  assert.equal(act(s, 'p2', { t: 'rule', text: 'bride may' }), null);
  assert.equal(s.rules.length, 2);
});

test('everyone plays on until the last player finishes', () => {
  const s = setup(); s.players[0].pos = 58; go(s, 'roll', face(6)); // overshooting still finishes
  assert.equal(s.players[0].pos, 60); assert.equal(s.phase, 'play'); assert.equal(s.winner, 'p1');
  go(s, 'done'); assert.equal(current(s).id, 'p2');
  place(s, 4); go(s, 'done'); place(s, 60); assert.equal(s.players[2].place, 2); go(s, 'done');
  assert.equal(current(s).id, 'p2');
  place(s, 5); go(s, 'done'); assert.equal(current(s).id, 'p2'); // the only one left
  place(s, 60); assert.equal(s.phase, 'done'); assert.equal(s.tile, 60);
  assert.deepEqual(s.players.map((p) => p.place), [1, 3, 2]); assert.equal(s.winner, 'p1');
});

test('the host can end early, and the game ends if the last ones playing leave', () => {
  const a = setup();
  assert.match(act(a, 'p2', { t: 'end' }), /host/);
  assert.equal(act(a, 'p1', { t: 'end' }), null);
  assert.equal(a.phase, 'done'); assert.equal(a.winner, null); assert.equal(a.tile, 60);
  for (const turn of [0, 1, 2]) {
    const s = setup(); s.players[0].place = 1; s.players[2].place = 2; s.turn = turn;
    act(s, 'p1', { t: 'remove', id: 'p2' }); assert.equal(s.phase, 'done');
  }
  const s = setup(); s.players[1].place = 1; act(s, 'p1', { t: 'remove', id: 'p1' });
  assert.equal(current(s).id, 'p3');
});

test('skipping and standing in for a missing host', () => {
  const s = setup(); s.turn = 1;
  assert.match(act(s, 'p3', { t: 'skip', stepId: s.stepId }), /host/);
  assert.equal(act(s, 'p3', { t: 'skip', stepId: s.stepId }, { online: (id) => id !== 'p2' }), null);
  assert.equal(s.turn, 2);
  assert.equal(act(s, 'p3', { t: 'again' }, { online: (id) => id !== 'p1' }), null);
});

test('removing players keeps turn order sound', () => {
  for (const [turn, gone, expect] of [[1, 'p1', 'p2'], [1, 'p2', 'p3'], [2, 'p3', 'p1'], [0, 'p3', 'p1']]) {
    const s = setup(); s.turn = turn; act(s, 'p1', { t: 'remove', id: gone });
    assert.equal(current(s).id, expect);
  }
});

test('private keys never leave the server', () => assert.ok(!JSON.stringify(view(setup(), () => true)).includes('secret')));

test('2,000 random games all finish', () => {
  for (const dice of [1, 2]) {
    let turns = 0;
    for (let g = 0; g < 1000; g++) {
      const s = setup(6, dice);
      for (let i = 0; s.phase === 'play'; i++) {
        assert.ok(i < 5000);
        if (s.step === 'roll') turns++;
        go(s, s.step === 'roll' ? 'roll' : 'done');
      }
    }
    console.log(`${dice} dice, 6 players: about ${Math.round(turns / 1000)} rolls a game`);
  }
});
