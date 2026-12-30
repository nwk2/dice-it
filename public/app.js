import { TILES, LAST, TOKENS } from './tiles.js';
import { doodle, tokenHTML } from './art.js';
import qrcode from './qrcode.js';

const $ = (q, el = document) => el.querySelector(q);
const app = $('#app'), card = $('#card'), sheet = $('#sheet'), diceEl = $('#dice'), toastEl = $('#toast');
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode: game still works until the tab closes */ } },
};
const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
const secret = store.get('dice-it-key') || newKey();
store.set('dice-it-key', secret);

let S = null, me = null, code = null, ws = null, watching = false, clock = 0;
let busy = false, waiting = null, lastEvent = 0, whole = false, screen = '', cardKey = '', sheetName = '';
let shown = {}; // where each token is drawn right now
let joinPick = null;

/* ---------- Connection ---------- */
let retry = 0, lastHeard = 0, retryTimer;
function connect() {
  clearTimeout(retryTimer);
  if (ws) { ws.onclose = null; ws.close(); }
  const sock = ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/ws/${code}`);
  lastHeard = Date.now();
  sock.onopen = () => { retry = 0; send({ t: 'hello', secret }); };
  sock.onmessage = (e) => {
    lastHeard = Date.now();
    if (e.data === 'pong') return;
    const m = JSON.parse(e.data);
    if (m.t === 'error') return toast(m.error);
    if (m.t === 'state') { if (toastEl.dataset.net) toast(''); clock = m.now - Date.now(); receive(m); }
  };
  sock.onclose = (e) => {
    if (e.code === 4004) return leave('That game doesn’t exist any more. Check the code, or create a new game.');
    if (S) toast('Reconnecting…', true);
    retryTimer = setTimeout(connect, Math.min(5000, 400 * 2 ** retry++));
  };
}
const send = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); else toast('Reconnecting…', true); };
const act = (t, more) => send({ t, stepId: S.stepId, ...more });
setInterval(() => {
  if (!code || document.hidden) return;
  if (Date.now() - lastHeard > 32000) return connect();
  if (ws?.readyState === 1) ws.send('ping');
}, 12000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !code) return;
  keepAwake();
  if (ws?.readyState !== 1 || Date.now() - lastHeard > 15000) connect();
});
async function keepAwake() { try { await navigator.wakeLock?.request('screen'); } catch { /* not allowed right now */ } }

function enter(c) {
  code = c; watching = false; S = null; lastEvent = 0;
  history.replaceState(null, '', `/?g=${c}`);
  connect(); render();
}
function leave(msg) {
  code = null; S = null; me = null; clearTimeout(retryTimer);
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
  history.replaceState(null, '', '/');
  closeAll(); render(); if (msg) toast(msg);
}

/* ---------- State and animation ---------- */
function receive(m) {
  if (busy) { waiting = m; return; }
  apply(m);
}
async function apply(m) {
  const before = S;
  S = m.game; me = S.players.find((p) => p.id === m.me) || null;
  const ev = S.event;
  const fresh = ev && before && ev.id > lastEvent && ev.id === S.stepId && shown[ev.pid];
  lastEvent = ev?.id ?? 0;
  if (fresh && screen === 'game' && !document.hidden) {
    busy = true;
    closeCard(); drawDock(true);
    try { await play(ev); } catch (e) { console.error(e); }
    busy = false;
    if (waiting) { const w = waiting; waiting = null; return apply(w); }
  }
  render();
  const home = (g) => g?.players.filter((p) => p.place).length || 0;
  if (before?.phase === 'play' && (home(S) > home(before) || S.phase === 'done')) confetti();
  if (S.phase === 'play' && myTurn() && S.step === 'roll' && before?.stepId !== S.stepId) navigator.vibrate?.(120);
}
const nth = (n) => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');
const standings = () => [...S.players].sort((a, b) => (a.place || 99) - (b.place || 99) || b.pos - a.pos);
const cur = () => S.players[S.turn];
const player = (id) => S?.players.find((p) => p.id === id);
const index = (p) => TOKENS.indexOf(p.token);
const myTurn = () => S?.phase === 'play' && me && cur()?.id === me.id;
const isHost = () => me && (me.id === S.hostId || !player(S.hostId)?.online);
const token = (p, cls) => tokenHTML(p.token, index(p), cls);
const title = () => { const b = player(S?.brideId); return b ? `${b.name}’s last night out` : 'Bride’s last night out'; };

const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
const FACES = { 1: [0, 0], 2: [0, 90], 3: [90, 0], 4: [-90, 0], 5: [0, -90], 6: [0, 180] };
async function rollDice(values) {
  if (sheet.open) sheet.close();
  diceEl.innerHTML = values.map(() => `<div class="die">${Object.entries(FACES).map(([n, [x, y]]) =>
    `<div style="transform:rotateX(${x}deg) rotateY(${y}deg) translateZ(46px)">${PIPS[n].map((c) => `<i style="grid-area:${Math.ceil(c / 3)}/${(c - 1) % 3 + 1}"></i>`).join('')}</div>`).join('')}</div>`).join('');
  diceEl.classList.add('on');
  diceEl.offsetWidth;
  [...diceEl.children].forEach((d, i) => {
    const [x, y] = FACES[values[i]];
    // Undo the face's own rotation, plus a few full spins
    d.style.transform = `rotateY(${-y + 720}deg) rotateX(${-x + 1080 - i * 360}deg)`;
  });
  await wait(calm ? 100 : 1100);
  diceEl.insertAdjacentHTML('beforeend', `<div class="sum big">${values.reduce((a, b) => a + b)}</div>`);
  await wait(800);
  diceEl.classList.remove('on');
}
async function play(ev) {
  look(shown[ev.pid], true);
  if (ev.dice) await rollDice(ev.dice);
  const el = $(`[data-pawn="${ev.pid}"]`);
  for (const k of ev.path) {
    shown[ev.pid] = k;
    placePawns();
    look(k);
    if (el) { el.classList.remove('hop'); el.offsetWidth; el.classList.add('hop'); }
    await wait(calm ? 60 : 270);
  }
  el?.classList.remove('hop');
  await wait(300);
}

/* ---------- Screens ---------- */
function render() {
  const want = !code ? 'home' : !S ? 'loading' : S.phase !== 'lobby' && (me || watching) ? 'game' : me || watching ? 'lobby' : 'join';
  const changed = want !== screen;
  screen = want;
  if (want !== 'game') { closeCard(); }
  document.title = title();
  if (want === 'home') home();
  else if (want === 'loading') app.innerHTML = '<div class="page"><div class="col"><p>Finding the game…</p></div></div>';
  else if (want === 'join') { if (changed) joinScreen(); drawPick(); }
  else if (want === 'lobby') lobby();
  else { if (changed || !$('.board')) gameScreen(); drawGame(); }
  if (sheet.open) openSheet(sheetName);
  if (want === 'game' && changed) keepAwake();
}

const POSTER = ['cheers', 'ring', 'shots', 'dice', 'crown', 'note', 'mic', 'heart', 'camera', 'pizza', 'star', 'waves', 'glass', 'flame', 'cake', 'speech'];
function home() {
  app.innerHTML = `<div class="page"><div class="col">
    <div class="poster">${POSTER.map((d, i) => `<i class="s${(i * 3) % 5}">${doodle(d)}</i>`).join('')}<div><h1>Bride’s<br>last night<br>out</h1></div></div>
    <button class="btn hot" id="create">Create a game</button>
    <form id="joincode"><label for="code">Got a code? Join a game</label>
      <div class="row"><input type="text" id="code" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD"><button class="btn">Join</button></div></form>
  </div></div>`;
  $('#create').onclick = async (e) => {
    e.target.disabled = true;
    try {
      const r = await fetch('/api/create', { method: 'POST', body: '{"dice":1}' }).then((x) => x.json());
      if (!r.code) throw 0;
      enter(r.code);
    } catch { e.target.disabled = false; toast('Couldn’t create a game. Check your signal and try again.'); }
  };
  $('#joincode').onsubmit = (e) => {
    e.preventDefault();
    const c = $('#code').value.trim().toUpperCase();
    if (/^[A-Z]{4}$/.test(c)) enter(c); else toast('Game codes are 4 letters.');
  };
}

function joinScreen() {
  joinPick = null;
  app.innerHTML = `<div class="page"><form class="col" id="joinform">
    <h1 style="font-size:44px">Join game ${esc(code)}</h1>
    <div><label for="name">Your name</label><input type="text" id="name" maxlength="14" autocomplete="off" value="${esc(store.get('dice-it-name') || '')}"></div>
    <div><p style="margin-bottom:6px">Pick your token</p><div class="pick" id="pick"></div></div>
    <button class="btn hot">Join the game</button>
    <button type="button" class="link" id="watch">Just show the board on this screen</button>
  </form></div>`;
  $('#joinform').onsubmit = (e) => {
    e.preventDefault();
    const name = $('#name').value.trim();
    store.set('dice-it-name', name);
    send({ t: 'join', name, token: joinPick });
  };
  $('#watch').onclick = () => { watching = true; render(); };
}
function drawPick() {
  const taken = new Set(S.players.map((p) => p.token));
  if (!joinPick || taken.has(joinPick)) joinPick = TOKENS.find((t) => !taken.has(t)) ?? null;
  $('#pick').innerHTML = TOKENS.map((t, i) => `<button type="button" data-t="${t}" aria-label="${t}" aria-pressed="${t === joinPick}" ${taken.has(t) ? 'disabled' : ''}>${tokenHTML(t, i)}</button>`).join('');
  $('#pick').onclick = (e) => { const b = e.target.closest('button'); if (b) { joinPick = b.dataset.t; drawPick(); } };
}

const link = () => `${location.origin}/?g=${code}`;
let qrFor = '', qrSvg = '';
function invite() {
  if (qrFor !== code) { const q = qrcode(0, 'M'); q.addData(link()); q.make(); qrSvg = q.createSvgTag({ cellSize: 4, margin: 8, scalable: true }); qrFor = code; }
  return `<div class="invite"><div role="img" aria-label="QR code to join">${qrSvg}</div><div><p>Scan, or enter this code</p><div class="big">${esc(code)}</div><button class="btn" data-do="share">Share link</button></div></div>`;
}
const folk = (extra) => `<ul class="folk">${S.players.map((p) => `<li class="${p.online ? '' : 'off'}">${token(p)}<span>${esc(p.name)}${p === me ? ' (you)' : ''}<small>${[p.id === S.hostId ? 'Host' : '', p.online ? '' : 'Away'].filter(Boolean).join(', ')}</small></span>${extra(p)}</li>`).join('')}</ul>`;
const brideTag = (p, host) => (p.id === S.brideId ? '<b class="bride">Bride</b>' : host ? `<button class="btn" data-do="bride" data-id="${p.id}">Make bride</button>` : '');
const diceSeg = (on) => `<div class="seg">${[[1, 'One die', 'Longer game, more squares'], [2, 'Two dice', 'About half as long']].map(([n, a, b]) =>
  `<button class="btn" data-do="dice" data-n="${n}" aria-pressed="${S.dice === n}" ${on ? '' : 'disabled'}>${a}<small>${b}</small></button>`).join('')}</div>`;

function lobby() {
  const top = $('.page')?.scrollTop || 0, host = isHost(), n = S.players.length;
  const why = n < 2 ? 'Waiting for one more player' : '';
  app.innerHTML = `<div class="page"><div class="col">
    <h1 style="font-size:44px;overflow-wrap:anywhere">${esc(title())}</h1>
    ${invite()}
    <div><p style="margin-bottom:6px">${host ? 'How many dice?' : 'Dice (the host chooses)'}</p>${diceSeg(host)}</div>
    <div><p>${n} ${n === 1 ? 'player' : 'players'}${host && !S.brideId ? '. Who’s the bride?' : ''}</p>
    ${folk((p) => brideTag(p, host) + (host && p !== me ? `<button class="link" data-do="remove" data-id="${p.id}" aria-label="Remove ${esc(p.name)}">Remove</button>` : ''))}</div>
    ${host ? `<button class="btn hot" data-do="${S.brideId ? 'start' : 'askstart'}" ${why ? 'disabled' : ''}>${why || 'Start the game'}</button>` : `<p style="text-align:center">${me ? 'You’re in. The' : 'The'} host will start the game.</p>`}
  </div></div>`;
  $('.page').scrollTop = top;
}

/* ---------- Board ---------- */
const parts = (t) => { const i = t.text.indexOf(' — '); return i < 0 ? [t.text] : [t.text.slice(0, i), t.text.slice(i + 3)]; };
const shade = (n) => 's' + [0, 1, 2, 3, 4][(n * 3 + Math.floor(n / 5)) % 5];
let G = {}; // current board geometry
function gameScreen() {
  shown = {};
  app.innerHTML = `<div class="game"><header class="top"><h1></h1><button class="btn" data-do="zoom"></button><button class="btn" data-do="rules"></button><button class="btn" data-do="menu">Menu</button></header>
    <div class="scroll" tabindex="-1"><div class="board">${TILES.map((t) => { const [a, b] = parts(t);
      return `<button class="sq ${shade(t.n)}" data-n="${t.n}" aria-label="Square ${t.n}: ${esc(t.text)}"><em>${t.n}</em>${doodle(t.icon)}<span>${b ? `<b>${esc(a)}</b>${esc(b)}` : esc(a)}</span></button>`; }).join('')}<div class="hub">${doodle('ring')}<b></b></div></div></div>
    <nav class="crew" aria-label="Find a player"></nav><footer class="dock"></footer></div>`;
  layout();
  sizes.disconnect(); sizes.observe($('.scroll'));
}
const sizes = new ResizeObserver(() => { if ($('.board')) { layout(); placePawns(); look(shown[cur()?.id] || 1, true); } });
// The path winds inwards from the bottom-left corner. Everything is measured in squares.
// Rings sit 1.28 apart, so squares along each side stretch or shrink a touch to fit between corners.
const RING = 1.28;
function spiral(W, H) {
  const out = [{ x: 0, y: H - 1, w: 1, h: 1, dir: 'r' }];
  const dirs = ['r', 'u', 'l', 'd'], step = { r: [1, 0], u: [0, -1], l: [-1, 0], d: [0, 1] };
  let { x, y } = out[0];
  for (let leg = 0; out.length < LAST; leg++) {
    const dir = dirs[leg % 4], [dx, dy] = step[dir];
    const len = (leg % 2 ? H : W) - 1 - Math.max(0, Math.floor((leg - 1) / 2)) * RING;
    const n = Math.round(len), side = (len - 1) / (n - 1);
    out.at(-1).dir = dir;
    for (let k = 1; k <= n && out.length < LAST; k++) {
      const s = k === n ? 1 : side, off = k === n ? len : 1 + (k - 1) * side;
      // "off" is the near edge measured from the corner; going up or left the box starts at its far edge
      const at = dx + dy > 0 ? off : -(off + s - 1);
      out.push({ x: x + (dx ? at : 0), y: y + (dy ? at : 0), w: dx ? s : 1, h: dy ? s : 1, dir });
    }
    x += dx * len; y += dy * len;
  }
  return out;
}
const TALL = { W: 8, H: 11, path: spiral(8, 11), hub: [2.56, 2.56, 2.88, 4.6] };
const WIDE = { W: 11, H: 8, path: spiral(11, 8), hub: [2.56, 2.56, 5.88, 1.6] };
function layout() {
  const box = $('.scroll'), board = $('.board'), W = box.clientWidth, H = box.clientHeight;
  if (!W) return;
  const shape = W > H * 1.15 ? WIDE : TALL, pad = whole ? 8 : 24;
  const sz = whole ? Math.min((W - pad * 2) / shape.W, (H - pad * 2) / shape.H) : Math.max(114, Math.min(170, W / 3.2, H / 2.6));
  G = { sz, at: shape.path.map((q) => ({ x: pad + q.x * sz, y: pad + q.y * sz, w: q.w * sz, h: q.h * sz })) };
  const bw = shape.W * sz + pad * 2, bh = shape.H * sz + pad * 2;
  board.style.cssText = `width:${bw}px;height:${bh}px;margin:${Math.max(0, (H - bh) / 2)}px auto;--sz:${sz}px;--fs:${Math.max(13, Math.min(20, sz / 8.5))}px;--t:${whole ? Math.min(34, sz * 0.62) : Math.min(52, sz * 0.36)}px`;
  board.classList.toggle('mini', whole);
  const put = (el, { x, y, w, h }) => { el.style.width = w + 'px'; el.style.height = h + 'px'; el.style.transform = `translate(${x}px,${y}px)`; };
  for (const el of board.querySelectorAll('.sq')) { put(el, at(el.dataset.n)); el.dataset.from = shape.path[el.dataset.n - 2]?.dir ?? ''; }
  const [x, y, w, h] = shape.hub;
  put($('.hub', board), { x: pad + x * sz, y: pad + y * sz, w: w * sz, h: h * sz });
  $('.hub', board).classList.toggle('flat', shape === WIDE);
}
const at = (n) => G.at[n - 1];
function look(n, jump) {
  if (whole || !n) return;
  // Aim one square ahead, so the token stays in view along with what's coming up
  const box = $('.scroll'), board = $('.board'), q = at(Math.min(LAST, n + 1));
  box.scrollTo({
    left: board.offsetLeft + q.x + q.w / 2 - box.clientWidth / 2,
    top: board.offsetTop + q.y + q.h / 2 - box.clientHeight / 2,
    behavior: jump || calm ? 'instant' : 'smooth',
  });
}
function placePawns() {
  const board = $('.board'); if (!board || !G.sz) return;
  const groups = {};
  for (const p of S.players) (groups[shown[p.id]] ??= []).push(p);
  for (const p of S.players) {
    let el = $(`[data-pawn="${p.id}"]`, board);
    if (!el) { el = document.createElement('div'); el.className = 'pawn'; el.dataset.pawn = p.id; el.innerHTML = `${token(p)}<i>${esc(p.name)}</i>`; board.append(el); }
    const g = groups[shown[p.id]], k = g.indexOf(p), q = at(shown[p.id]);
    // Spread tokens that share a square: one sits low in the middle, more fan out in rows
    const per = Math.min(4, g.length), row = Math.floor(k / 4), inRow = Math.min(4, g.length - row * 4);
    const px = g.length === 1 ? 0.5 : (0.5 + (k % 4)) / Math.max(per > 2 ? inRow : 2, inRow);
    el.style.transform = `translate(${q.x + q.w * px}px,${q.y + q.h * (0.8 - row * 0.3)}px)`;
    el.classList.toggle('now', S.phase === 'play' && p === cur());
  }
  for (const el of board.querySelectorAll('.pawn')) if (!player(el.dataset.pawn)) el.remove();
}
function drawGame() {
  const moved = S.players.some((p) => shown[p.id] !== p.pos);
  const turnKey = S.turn + ':' + S.step;
  for (const p of S.players) shown[p.id] = p.pos;
  $('.top h1').textContent = $('.hub b').textContent = title();
  $('[data-do=zoom]').textContent = whole ? 'Zoom in' : 'Whole board';
  $('[data-do=rules]').textContent = `Rules ${S.rules.length || ''}`;
  placePawns();
  const focus = S.phase === 'done' ? player(S.winner) : cur();
  for (const el of app.querySelectorAll('.sq')) el.classList.toggle('here', +el.dataset.n === focus?.pos);
  if (moved || drawGame.key !== turnKey) look(focus?.pos);
  drawGame.key = turnKey;
  drawCrew(); drawDock(); drawCard();
}
function drawCrew() {
  const el = $('.crew'), x = el.scrollLeft, c = S.phase === 'play' ? cur() : null;
  el.innerHTML = S.players.map((p) => `<button data-do="find" data-id="${p.id}" class="${p === c ? 'on' : ''}" aria-label="Find ${esc(p.name)}, ${p.place ? `finished ${nth(p.place)}` : `on square ${p.pos}`}">${token(p)}<span>${esc(p.name)}</span><b>${p.place ? nth(p.place) : p.pos}</b></button>`).join('');
  el.scrollLeft = x;
  if (drawCrew.at !== c?.id) { // slide the row along when the turn changes
    const b = $('.on', el);
    if (b) el.scrollTo({ left: b.offsetLeft - (el.clientWidth - b.offsetWidth) / 2, behavior: calm ? 'instant' : 'smooth' });
  }
  drawCrew.at = c?.id;
}
function setWhole(on) {
  whole = on;
  layout(); placePawns();
  $('[data-do=zoom]').textContent = whole ? 'Zoom in' : 'Whole board';
}
function drawDock(rolling) {
  const el = $('.dock'); if (!el) return;
  if (S.phase === 'done' && !rolling) {
    const w = player(S.winner);
    el.innerHTML = `<p><b class="big">${w ? `${esc(w.name)} wins!` : 'That’s the game!'}</b>${isHost() ? '' : 'The host can start another game.'}</p>${isHost() ? '<button class="btn hot" data-do="again">Play again</button>' : ''}`;
    return;
  }
  const c = cur(); if (!c) return;
  const mine = myTurn(), ready = S.step === 'roll' && !rolling;
  const sub = mine ? (ready ? `${TILES[c.pos - 1].n} of ${LAST}. Tap to roll.` : 'Do what your square says.') : c.online ? (ready ? 'is about to roll' : 'is taking a turn') : 'is away';
  const canSkip = !mine && me && !rolling && !c.online;
  el.innerHTML = `${token(c)}<p><b class="big">${mine ? 'Your turn' : esc(c.name)}</b>${sub}</p>${mine && ready ? `<button class="btn hot" data-do="roll">Roll ${S.dice === 2 ? 'the dice' : 'the die'}</button>` : canSkip ? '<button class="btn" data-do="skip">Skip</button>' : ''}`;
}

/* ---------- Square card ---------- */
const drinky = (t) => /drink|shot|chug/i.test(t.text) && !/no drink/i.test(t.text);
const face = (t, inner) => { const [a, b] = parts(t); return `<div class="face ${shade(t.n)}">${doodle(t.icon)}<h2 tabindex="-1" autofocus>${esc(a)}</h2>${b ? `<p class="sub">${esc(b)}</p>` : ''}${inner}</div>`; };
function drawCard() {
  if (!S.tile || !(S.step === 'tile' || S.step === 'start')) return closeCard();
  const t = TILES[S.tile - 1], fin = S.phase === 'done', p = fin ? player(S.winner) : cur();
  if (!p && !fin) return closeCard();
  const home = !fin && S.tile === LAST; // finished, while others are still playing
  const mine = myTurn(), bride = me && me.id === S.brideId;
  const key = [S.stepId, S.tileRoll, S.timer?.at, S.rules.length, mine, p?.online, S.brideId, isHost()].join();
  if (key === cardKey) return;
  if (fin && drawCard.closed === S.stepId) return;
  const typed = $('#rule')?.value;
  cardKey = key;
  const go = S.step === 'start' ? 'Let’s play' : t.do === 'forward' ? 'Move 6 spaces' : t.do === 'again' ? 'Roll again' : t.do === 'back' && !p.sentBack ? 'Go back to start' : 'Done';
  const notes = [];
  if (home) notes.push('Everyone else plays on. The bride’s final toast comes when they’re all in.');
  if (S.step === 'tile' && t.bride && p.id === S.brideId) notes.push(mine ? 'You’re the bride, so pick someone else to do this one.' : 'The bride picks someone else to do this one.');
  if (t.do === 'back' && p.sentBack) notes.push(`${mine ? 'You’ve' : esc(p.name) + ' has'} already been sent back once, so stay put.`);
  if (t.hint) notes.push(t.hint);
  let mid = fin ? `<ol class="places">${standings().map((x) => `<li>${token(x)}<span>${esc(x.name)}</span><b>${x.place ? nth(x.place) : `on ${x.pos}`}</b></li>`).join('')}</ol>` : '';
  if (S.tileRoll) mid += `<p class="sub">${esc(p.name)} rolled</p><p class="big count">${S.tileRoll}</p>`;
  else if (t.do === 'roll' && mine) mid += '<button class="btn hot" data-do="tileRoll">Roll for drinks</button>';
  if (t.secs && !fin) mid += (S.timer ? '<p class="big count" id="count"></p>' : '') + (mine ? `<button class="btn ${S.timer ? '' : 'hot'}" data-do="timer">${S.timer ? 'Restart' : 'Start'} the ${t.secs}-second timer</button>` : '');
  if (t.do === 'spin' && !fin) {
    if (spin.step !== S.stepId) spin = { step: S.stepId, angle: 0, state: '' };
    mid += mine
      ? `<p class="note" id="spinsay" aria-live="polite">${spinSay()}</p><button class="bottle" data-do="spin" aria-label="Spin the bottle" style="--a:${spin.angle}deg">${BOTTLE}</button>`
      : `<p class="note">Gather round ${esc(p.name)}’s phone. The bottle spins there.</p>`;
  }
  if (t.do === 'rule') {
    if (S.rules.length) mid += `<p class="note">Latest rule: ${esc(S.rules.at(-1).text)}</p>`;
    if (mine || bride) mid += '<form id="ruleform"><label for="rule">Write the rule so everyone can see it</label><div class="row"><input type="text" id="rule" maxlength="90" autocomplete="off"><button class="btn" style="width:auto">Add</button></div></form>';
  }
  const hot = (t.do === 'roll' && !S.tileRoll) || (t.secs && !S.timer) || (t.do === 'spin' && spin.state !== 'done') ? '' : 'hot';
  const foot = fin ? '<button class="btn hot" data-do="closecard">See the board</button>'
    : mine ? `<button class="btn ${hot}" data-do="done">${go}</button>`
    : `<p>${p.online ? `Waiting for ${esc(p.name)} to finish` : `${esc(p.name)} is away`}</p>${me && !p.online ? `<button class="btn" data-do="skip">Skip ${esc(p.name)}’s turn</button>` : ''}`;
  const top = S.step === 'start' ? '<div class="who">Everyone, before the first roll</div>' : fin ? `<div class="who">${p ? `${token(p)}<span>${esc(p.name)} wins!</span>` : 'That’s the game!'}</div>` : home ? `<div class="who">${token(p)}<span>${mine ? 'You’ve' : `${esc(p.name)} has`} made it!</span></div>` : `<div class="who">${token(p)}<span>${mine ? `You landed on ${t.n}` : `${esc(p.name)} landed on ${t.n}`}</span></div>`;
  card.innerHTML = face(home ? { ...t, text: `${nth(p.place)} place!`, icon: p.place === 1 ? 'crown' : 'star' } : t, notes.map((n) => `<p class="note">${n}</p>`).join('') + mid + (drinky(t) && !home ? '<p>Not drinking? Water counts.</p>' : '') + foot + (isHost() && !fin ? '<button class="link" data-do="menu">Menu</button>' : '')).replace(/(<div class="face[^>]*>)/, `$1${top}`);
  if (typed && $('#rule')) $('#rule').value = typed === S.rules.at(-1)?.text ? '' : typed;
  $('#ruleform')?.addEventListener('submit', (e) => { e.preventDefault(); act('rule', { text: $('#rule').value }); });
  if (!card.open) { if (sheet.open) sheet.close(); card.showModal(); }
  tick();
}
/* The bottle spins only on the phone in the middle, since where it points depends on that phone */
const BOTTLE = '<svg viewBox="0 0 200 200" aria-hidden="true"><g stroke="currentColor" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"><path fill="#8ff0d0" d="M88 40h24v32c0 14 16 18 16 38v66c0 8-5 12-12 12H84c-7 0-12-4-12-12v-66c0-20 16-24 16-38z"/><path fill="#fff27a" d="M85 14h30v26H85z"/><path fill="#fff4f8" d="M72 118h56v42H72z"/><path fill="#f2437f" d="M100 151c-22-14-12-26 0-17 12-9 22 3 0 17z"/><path fill="none" d="M96 52v20M83 176h12"/></g></svg>';
let spin = { step: 0, angle: 0, state: '' };
const spinSay = () => (spin.state === 'done' ? 'Whoever it points to drinks!' : spin.state === 'going' ? 'Round and round…' : 'Put the phone in the middle and tap the bottle.');
async function spinBottle(b) {
  if (spin.state === 'going') return;
  const mine = spin;
  mine.state = 'going';
  mine.angle += 1440 + Math.random() * 1080;
  b.style.setProperty('--a', mine.angle + 'deg');
  $('#spinsay').textContent = spinSay();
  await wait(calm ? 50 : 4200);
  mine.state = 'done';
  if (spin !== mine || !$('#spinsay')) return;
  navigator.vibrate?.(200);
  $('#spinsay').textContent = spinSay();
  $('#card [data-do=done]')?.classList.add('hot');
}
function closeCard() { cardKey = ''; if (card.open) card.close(); }
function closeAll() { closeCard(); if (sheet.open) sheet.close(); }
card.addEventListener('cancel', (e) => { if (!card.dataset.peek) e.preventDefault(); });
card.addEventListener('close', () => { delete card.dataset.peek; });
function tick() {
  const el = $('#count'); if (!el || !S?.timer) return;
  const left = Math.ceil(S.timer.secs - (Date.now() + clock - S.timer.at) / 1000);
  const text = left > 0 ? String(Math.min(left, S.timer.secs)) : 'Time!';
  if (el.textContent !== text) { if (text === 'Time!' && el.textContent) navigator.vibrate?.(300); el.textContent = text; }
}
setInterval(tick, 100);

function confetti() {
  if (calm) return;
  const bits = Array.from({ length: 70 }, (_, i) => `<b class="confetti s${i % 5}" style="left:${Math.random() * 100}%;--dx:${Math.random() * 120 - 60}px;animation-duration:${2 + Math.random() * 2.5}s;animation-delay:${Math.random()}s"></b>`).join('');
  const layer = document.createElement('div');
  layer.style.cssText = 'position:fixed;inset:0;overflow:hidden;pointer-events:none;border:0;padding:0;margin:0;width:100%;height:100%;background:none';
  layer.innerHTML = bits;
  layer.popover = 'manual'; // puts it above the open card
  document.body.append(layer); layer.showPopover?.();
  setTimeout(() => layer.remove(), 6000);
}

/* ---------- Sheets, toasts, buttons ---------- */
function openSheet(name) {
  sheetName = name;
  const host = isHost();
  const y = sheet.scrollTop;
  if (name === 'rules') sheet.innerHTML = `<h2>Rules so far</h2>${S.rules.length ? `<ul class="folk">${S.rules.map((r) => `<li><span></span><span>${esc(r.text)}<small>Added by ${esc(r.by)}</small></span>${host ? `<button class="link" data-do="unrule" data-id="${r.id}">Remove</button>` : ''}</li>`).join('')}</ul>` : '<p>None yet. Land on a “Make a rule” square to add one.</p>'}<button class="btn" data-do="closesheet">Close</button>`;
  else if (name === 'menu') sheet.innerHTML = `<h2>Players</h2>${folk((p) => brideTag(p, host) + (host && p !== me ? `<button class="link" data-do="askremove" data-id="${p.id}">Remove</button>` : ''))}
    <p>Late arrivals can still join:</p>${invite()}
    <div class="acts">${host && S.phase === 'play' && !myTurn() ? `<button class="btn" data-do="askskip">Skip ${esc(cur()?.name)}’s turn</button>` : ''}${host && S.phase === 'play' ? '<button class="btn" data-do="askend">End the game</button>' : ''}${host ? '<button class="btn" data-do="askagain">Restart the game</button>' : ''}${me ? '' : '<button class="btn" data-do="joinnow">Join as a player</button>'}<button class="btn" data-do="closesheet">Close</button></div>`;
  else if (name === 'nobride') sheet.innerHTML = '<h2>No bride chosen yet</h2><p>Start anyway? You can mark her later from Menu.</p><div class="acts"><button class="btn hot" data-do="start">Start anyway</button><button class="btn" data-do="closesheet">Go back</button></div>';
  else if (name === 'end') { if (S.phase !== 'play') return sheet.close(); sheet.innerHTML = '<h2>End the game now?</h2><p>Everyone sees the final places, then the bride makes her toast.</p><div class="acts"><button class="btn hot" data-do="end">End the game</button><button class="btn" data-do="closesheet">Keep playing</button></div>'; }
  else if (name === 'restart') sheet.innerHTML = '<h2>Restart the game?</h2><p>Everyone goes back to the lobby and the rules are cleared.</p><div class="acts"><button class="btn hot" data-do="again">Restart</button><button class="btn" data-do="closesheet">Keep playing</button></div>';
  else if (name.startsWith('skip:')) {
    const p = player(name.slice(5));
    if (!p || S.phase !== 'play' || p !== cur()) return sheet.close(); // their turn ended while this was open
    sheet.innerHTML = `<h2>Skip ${esc(p.name)}’s turn?</h2><p>Their token stays put and the next player goes.</p><div class="acts"><button class="btn hot" data-do="skip">Skip</button><button class="btn" data-do="closesheet">Keep waiting</button></div>`;
  } else if (name.startsWith('remove:')) {
    const p = player(name.slice(7)); if (!p) return sheet.close();
    sheet.innerHTML = `<h2>Remove ${esc(p.name)}?</h2><p>Their token leaves the board. They can join again from Start.</p><div class="acts"><button class="btn hot" data-do="remove" data-id="${p.id}">Remove</button><button class="btn" data-do="closesheet">Keep them</button></div>`;
  }
  if (!sheet.open) sheet.showModal(); else sheet.scrollTop = y;
}
sheet.addEventListener('click', (e) => { if (e.target === sheet && e.clientY < sheet.getBoundingClientRect().top) sheet.close(); });
let toastTimer;
function toast(msg, net) {
  clearTimeout(toastTimer);
  try { toastEl.hidePopover(); } catch { /* not open */ }
  toastEl.textContent = msg;
  if (net) toastEl.dataset.net = 1; else delete toastEl.dataset.net;
  if (!msg) return;
  toastEl.popover = 'manual'; try { toastEl.showPopover(); } catch { /* older browser: shown by CSS */ }
  if (!net) toastTimer = setTimeout(() => toast(''), 4000);
}
async function share() {
  try {
    if (navigator.share) return await navigator.share({ title: title(), url: link() });
    await navigator.clipboard.writeText(link()); toast('Link copied');
  } catch (e) { if (e.name !== 'AbortError') toast(link()); }
}
document.addEventListener('click', (e) => {
  const sq = e.target.closest('.sq');
  if (sq && !busy) {
    card.innerHTML = face(TILES[sq.dataset.n - 1], '<button class="btn" data-do="closecard">Back to the board</button>');
    card.dataset.peek = 1; card.showModal(); return;
  }
  const b = e.target.closest('[data-do]'); if (!b || !S) return;
  const id = b.dataset.id;
  switch (b.dataset.do) {
    case 'share': return share();
    case 'spin': return spinBottle(b);
    case 'dice': return act('dice', { dice: +b.dataset.n });
    case 'bride': return act('bride', { id });
    case 'remove': sheet.open && sheet.close(); return act('remove', { id });
    case 'askremove': return openSheet('remove:' + id);
    case 'unrule': return act('unrule', { id: +id });
    case 'askstart': return openSheet('nobride');
    case 'askskip': return cur() && openSheet('skip:' + cur().id);
    case 'askend': return openSheet('end');
    case 'end': sheet.close(); return act('end');
    case 'askagain': return openSheet('restart');
    case 'again': sheet.open && sheet.close(); return act('again');
    case 'skip': sheet.open && sheet.close(); return act('skip');
    case 'find': if (whole) setWhole(false); return look(shown[id]);
    case 'zoom': setWhole(!whole); return look((S.phase === 'done' ? player(S.winner) : cur())?.pos, true);
    case 'rules': case 'menu': return openSheet(b.dataset.do);
    case 'closesheet': return sheet.close();
    case 'joinnow': watching = false; sheet.close(); return render();
    case 'closecard': if (!card.dataset.peek) drawCard.closed = S.stepId; card.close(); return;
    default: b.disabled = true; setTimeout(() => { b.disabled = false; }, 1500); return act(b.dataset.do); // start, roll, tileRoll, timer, done
  }
});

const g = new URLSearchParams(location.search).get('g')?.toUpperCase();
if (/^[A-Z]{4}$/.test(g || '')) enter(g); else render();
