import { TYPES, CARDS, SHAPES, SIZES, TOKENS, fill, swapWith } from './cards.js';
import { doodle, tokenHTML } from './art.js';
import qrcode from './qrcode.js';
import { LocalSocket, savedGame, newLocalGame, startTv, stopTv } from './local.js';

const $ = (q, el = document) => el.querySelector(q);
const app = $('#app'), card = $('#card'), sheet = $('#sheet'), noticeEl = $('#notice'), diceEl = $('#dice'), toastEl = $('#toast');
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
let busy = false, waiting = null, lastEvent = 0, lastNotice = 0, lastFlash = 0, whole = false, screen = '', cardKey = '', sheetName = '';
let shown = {}; // where each token is drawn right now
let joinPick = null;
const ONE = 'ONE'; // the "code" for a game played on this one phone
// S.one: a one-phone game. S.tv: this screen is a TV showing one, so it only watches.
const inHand = () => !!S?.one && !S.tv;

/* ---------- Connection ---------- */
let retry = 0, lastHeard = 0, retryTimer;
function connect() {
  clearTimeout(retryTimer);
  if (ws) { ws.onclose = null; ws.close(); }
  const sock = ws = code === ONE ? new LocalSocket() : new WebSocket(`${location.origin.replace(/^http/, 'ws')}/ws/${code}`);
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

const setUrl = (path) => history.replaceState(null, '', path);
function enter(c) {
  code = c; watching = false; S = null; lastEvent = 0; whole = false;
  setUrl(c === ONE ? '/?one' : `/?g=${c}`);
  connect(); render();
}
function leave(msg) {
  code = null; S = null; me = null; clearTimeout(retryTimer);
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
  setUrl('/');
  closeAll(); render(); if (msg) toast(msg);
}

/* ---------- State and animation ---------- */
function receive(m) {
  if (S?.tv && noticeEl.open) closeNotice(); // the phone has moved on, so the TV does too
  if (busy) { waiting = m; return; }
  apply(m);
}
async function apply(m) {
  const before = S;
  S = m.game; me = S.players.find((p) => p.id === m.me) || null;
  const ev = S.event;
  const live = before && screen === 'game' && !document.hidden;
  const freshMove = ev && live && ev.id > lastEvent && ev.id === S.stepId && ev.moves.every((x) => shown[x.pid]);
  const news = S.notice && before && S.notice.id > lastNotice ? S.notice : null;
  const flash = S.flash && before && S.flash.id > lastFlash ? S.flash.text : '';
  lastEvent = ev?.id ?? 0; lastNotice = S.notice?.id ?? 0; lastFlash = S.flash?.id ?? 0;
  if ((freshMove || news) && live) {
    busy = true;
    try {
      if (news) { render(); await showNotice(news); }
      if (freshMove) { closeCard(); drawDock(true); await play(ev); }
    } catch (e) { console.error(e); }
    busy = false;
    if (flash) toast(flash);
    if (waiting) { const w = waiting; waiting = null; return apply(w); }
  } else if (flash) toast(flash);
  render();
  const home = (g) => g?.players.filter((p) => p.place).length || 0;
  if (before?.phase === 'play' && (home(S) > home(before) || S.phase === 'done')) confetti();
  if (S.phase === 'play' && myTurn() && S.step === 'roll' && before?.stepId !== S.stepId) navigator.vibrate?.(120);
  clearTimeout(awayTimer);
  const away = waitee();
  if (away && !away.online) awayTimer = setTimeout(render, Math.max(0, SKIP_AFTER - (Date.now() + clock - away.awayAt)) + 200);
}
let awayTimer;
const SKIP_AFTER = 20000;
const waitee = () => (S?.phase === 'play' ? player(S.waiting) : null);
const canSkip = () => { const w = waitee(); return !!(me && w && w !== me && !w.online && Date.now() + clock - w.awayAt >= SKIP_AFTER); };
// A new rule fills every screen, then clears itself
let closeNotice = () => {};
function showNotice(n) {
  if (sheet.open) sheet.close();
  noticeEl.innerHTML = `<div class="face s2">${doodle('scroll')}<h2 tabindex="-1" autofocus>New rule!</h2><p class="sub">${esc(n.text)}</p><p>Made by ${esc(n.by)}. It lasts two rounds.</p><button class="btn hot" data-notice>Got it</button></div>`;
  noticeEl.showModal(); navigator.vibrate?.(200);
  return new Promise((done) => {
    const t = setTimeout(() => closeNotice(), 8000);
    closeNotice = () => { clearTimeout(t); closeNotice = () => {}; if (noticeEl.open) noticeEl.close(); done(); };
  });
}
noticeEl.addEventListener('click', (e) => { if (e.target.closest('[data-notice]')) closeNotice(); });
noticeEl.addEventListener('close', () => closeNotice());
const nth = (n) => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');
const standings = () => [...S.players].sort((a, b) => (a.place || 99) - (b.place || 99) || b.pos - a.pos);
const cur = () => S.players[S.turn];
const player = (id) => S?.players.find((p) => p.id === id);
const index = (p) => TOKENS.indexOf(p.token);
const myTurn = () => S?.phase === 'play' && (inHand() || (me && cur()?.id === me.id));
const isHost = () => inHand() || (me && (me.id === S.hostId || !player(S.hostId)?.online));
const token = (p, cls) => tokenHTML(p.token, index(p), cls);
const title = () => { const b = player(S?.brideId); return b ? `${b.name}’s Dice-It` : 'Dice-It'; };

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
  const lead = ev.moves[0].pid;
  look(shown[lead], true);
  if (ev.dice) await rollDice(ev.dice);
  const steps = Math.max(...ev.moves.map((m) => m.path.length));
  for (let i = 0; i < steps; i++) {
    for (const m of ev.moves) {
      if (!m.path[i]) continue;
      shown[m.pid] = m.path[i];
      const el = $(`[data-pawn="${m.pid}"]`);
      if (el) { el.classList.remove('hop'); el.offsetWidth; el.classList.add('hop'); }
    }
    placePawns();
    look(shown[lead]);
    await wait(calm ? 60 : 270);
  }
  for (const el of app.querySelectorAll('.hop')) el.classList.remove('hop');
  await wait(300);
}

/* ---------- Screens ---------- */
function render() {
  const inside = me || watching || S?.one;
  const want = !code ? 'home' : !S ? 'loading' : S.phase !== 'lobby' && inside ? 'game' : inside ? 'lobby' : 'join';
  const changed = want !== screen;
  screen = want;
  if (changed && want === 'game' && S.tv) whole = true;
  document.body.classList.toggle('tv', !!(S?.tv || (watching && !me)));
  if (want !== 'game') { closeCard(); }
  document.title = title();
  if (want === 'home') home();
  else if (want === 'loading') app.innerHTML = '<div class="page"><div class="col"><p>Finding the game…</p></div></div>';
  else if (want === 'join') { if (changed) joinScreen(); drawPick(); }
  else if (want === 'lobby') lobby();
  else { if (changed || !$('.board') || boardKey !== S.board.join()) gameScreen(); drawGame(); }
  if (sheet.open) openSheet(sheetName);
  if (want === 'game' && changed) keepAwake();
}

const POSTER = ['cheers', 'ring', 'shots', 'dice', 'crown', 'note', 'mic', 'heart', 'camera', 'pizza', 'star', 'waves', 'glass', 'flame', 'cake', 'speech'];
function home() {
  app.innerHTML = `<div class="page"><div class="col">
    <div class="poster">${POSTER.map((d, i) => `<i class="s${(i * 3) % 5}">${doodle(d)}</i>`).join('')}<div><h1>Dice-<br>It</h1></div></div>
    <button class="btn hot" id="create">Create a game</button>
    <form id="joincode"><label for="code">Got a code? Join a game</label>
      <div class="row"><input type="text" id="code" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD"><button class="btn">Join</button></div></form>
  </div></div>`;
  $('#create').onclick = choose;
  $('#joincode').onsubmit = (e) => {
    e.preventDefault();
    const c = $('#code').value.trim().toUpperCase();
    if (/^[A-Z]{4}$/.test(c)) enter(c); else toast('Game codes are 4 letters.');
  };
}

function choose() {
  const old = savedGame();
  app.innerHTML = `<div class="page"><div class="col">
    <h1 style="font-size:44px">How are you playing?</h1>
    <button class="btn way" id="own">${doodle('phones')}<span><b>Everyone on their own phone</b>Friends join with a code. Answers stay secret.</span></button>
    <button class="btn way" id="one">${doodle('phone')}<span><b>One phone, passed around</b>${old ? 'This replaces your saved game.' : 'Add everyone here. It keeps going if your signal drops.'}</span></button>
    ${old ? '<button class="btn" id="resume">Carry on your saved game</button>' : ''}
    <button class="link" id="back">Back</button>
  </div></div>`;
  $('#own').onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try {
      const r = await fetch('/api/create', { method: 'POST' }).then((x) => x.json());
      if (!r.code) throw 0;
      enter(r.code);
    } catch { b.disabled = false; toast('Couldn’t create a game. Check your signal and try again.'); }
  };
  $('#one').onclick = () => { newLocalGame(); enter(ONE); };
  if (old) $('#resume').onclick = () => enter(ONE);
  $('#back').onclick = home;
}

// One phone: add people by name, in the order they're sitting
const addForm = () => `<form id="addform"><label for="addname">Add a player</label><div class="row"><input type="text" id="addname" maxlength="14" autocomplete="off" placeholder="Name"><button class="btn hot">Add</button></div><div class="pick" id="pick" aria-label="Pick a token"></div></form>`;
let added = false;
function bindAdd(keep) {
  const input = $('#addname');
  input.value = added ? '' : keep ?? '';
  if (added) input.focus();
  added = false;
  drawPick();
  $('#addform').onsubmit = (e) => {
    e.preventDefault();
    if (S.players.length >= TOKENS.length) return toast(`That’s everyone: ${TOKENS.length} players is the most.`);
    added = true;
    if (sheet.open) sheet.close();
    send({ t: 'join', name: input.value.trim(), token: joinPick });
    added = false;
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
const folk = (extra) => `<ul class="folk">${S.players.map((p) => `<li class="${p.online ? '' : 'off'}">${token(p)}<span>${esc(p.name)}${p === me && !S.one ? ' (you)' : ''}<small>${[p.id === S.hostId && !S.one ? 'Host' : '', p.online ? '' : 'Away'].filter(Boolean).join(', ')}</small></span>${extra(p)}</li>`).join('')}</ul>`;
const brideTag = (p, host) => (p.id === S.brideId ? '<b class="bride">Bride</b>' : host ? `<button class="btn" data-do="bride" data-id="${p.id}">Make bride</button>` : '');
const seg = (label, key, options, on) => `<div><p class="opt">${label}</p><div class="seg n${options.length}">${options.map(([v, a, b]) =>
  `<button class="btn" data-do="set" data-k="${key}" data-v="${v}" aria-pressed="${String(S[key]) === String(v)}" ${on ? '' : 'disabled'}>${a}${b ? `<small>${b}</small>` : ''}</button>`).join('')}</div></div>`;
// Rough number of turns for everyone to finish
const turns = () => Math.round((S.players.length * ((S.size - 1) / (3.5 * S.dice) + 0.5)) / 5) * 5;
const tvButton = () => (!inHand() ? '' : `<button class="btn" data-do="tv">${!S.cast ? 'Show the board on a TV' : S.cast.tvs ? 'TV connected' : `TV code: ${esc(S.cast.code)}`}</button>`);
async function openTvSheet() {
  if (!S.cast) {
    try { await startTv(); } catch { return toast('Couldn’t set up the TV. That part needs signal.'); }
  }
  openSheet('tv');
}
function lobby() {
  const top = $('.page')?.scrollTop || 0, host = isHost(), n = S.players.length, keep = $('#addname')?.value;
  const why = n < 2 ? (S.one ? 'Add at least 2 players' : 'Waiting for one more player') : !player(S.brideId) ? 'Choose the bride to start' : '';
  app.innerHTML = `<div class="page"><div class="col">
    <h1 style="font-size:44px;overflow-wrap:anywhere">${esc(title())}</h1>
    ${S.tv ? '' : S.one ? `<p>Add everyone in the order they’re sitting. The phone goes round that way.</p>${addForm()}` : invite()}
    <div><p>${n} ${n === 1 ? 'player' : 'players'}${host && !S.brideId ? '. Who’s the bride?' : ''}</p>
    ${folk((p) => brideTag(p, host) + (host && p !== me ? `<button class="link" data-do="remove" data-id="${p.id}" aria-label="Remove ${esc(p.name)}">Remove</button>` : ''))}</div>
    ${host ? '' : '<p>The host chooses these:</p>'}
    ${tvButton()}
    ${seg('How many squares?', 'size', SIZES.map((z, i) => [z, z, ['Short', 'Medium', 'Long'][i]]), host)}
    ${seg('How many dice?', 'dice', [[1, 'One die'], [2, 'Two dice']], host)}
    ${seg('How many sips?', 'pour', [['regular', 'Regular', 'Mostly 2 sips'], ['light', 'Light', 'Mostly 1 sip']], host)}
    ${seg('Spicy cards?', 'spicy', [[true, 'Yes', 'In the second half'], [false, 'No']], host)}
    <p>That’s about ${turns()} turns before everyone’s home.</p>
    ${host ? `<button class="btn hot" data-do="start" ${why ? 'disabled' : ''}>${why || 'Start the game'}</button>` : `<p style="text-align:center">${me ? 'You’re in. The' : 'The'} host will start the game.</p>`}
  </div></div>`;
  if (inHand()) bindAdd(keep);
  $('.page').scrollTop = top;
}

/* ---------- Board ---------- */
const typeAt = (n) => TYPES[S.board[n - 1]];
let G = {}; // current board geometry
function gameScreen() {
  shown = {};
  app.innerHTML = `<div class="game"><header class="top"><h1></h1><button class="btn" data-do="zoom"></button><button class="btn" data-do="rules"></button><button class="btn" data-do="menu">Menu</button></header>
    <div class="scroll" tabindex="-1"><div class="board">${S.board.map((type, i) => { const t = TYPES[type], n = i + 1, crown = n === 7 && type === 'rule';
      return `<button class="sq s${t.shade}" data-n="${n}" aria-label="Square ${n}: ${t.title}"><em>${n}</em>${doodle(crown ? 'crown' : t.icon)}<b>${t.name}</b></button>`; }).join('')}<div class="hub">${doodle('ring')}<b></b></div></div></div>
    <nav class="crew" aria-label="Find a player"></nav><footer class="dock"></footer></div>`;
  boardKey = S.board.join();
  layout();
  sizes.disconnect(); sizes.observe($('.scroll'));
}
let boardKey = '';
const sizes = new ResizeObserver(() => { if ($('.board')) { layout(); placePawns(); look(shown[cur()?.id] || 1, true); } });
// The path winds inwards from the bottom-left corner. Everything is measured in squares.
// Rings sit 1.28 apart, so squares along each side stretch or shrink a touch to fit between corners.
const RING = 1.28;
function spiral(W, H, count) {
  const out = [{ x: 0, y: H - 1, w: 1, h: 1, dir: 'r' }];
  const dirs = ['r', 'u', 'l', 'd'], step = { r: [1, 0], u: [0, -1], l: [-1, 0], d: [0, 1] };
  let { x, y } = out[0];
  for (let leg = 0; out.length < count; leg++) {
    const dir = dirs[leg % 4], [dx, dy] = step[dir];
    const len = (leg % 2 ? H : W) - 1 - Math.max(0, Math.floor((leg - 1) / 2)) * RING;
    const n = Math.round(len), side = (len - 1) / Math.max(1, n - 1);
    out.at(-1).dir = dir;
    for (let k = 1; k <= n && out.length < count; k++) {
      const s = k === n ? 1 : side, off = k === n ? len : 1 + (k - 1) * side;
      // "off" is the near edge measured from the corner; going up or left the box starts at its far edge
      const at = dx + dy > 0 ? off : -(off + s - 1);
      out.push({ x: x + (dx ? at : 0), y: y + (dy ? at : 0), w: dx ? s : 1, h: dy ? s : 1, dir });
    }
    x += dx * len; y += dy * len;
  }
  return out;
}
function layout() {
  const box = $('.scroll'), board = $('.board'), W = box.clientWidth, H = box.clientHeight;
  if (!W) return;
  const wide = W > H * 1.15, [cols, rows, ...hub] = SHAPES[S.size][wide ? 'wide' : 'tall'];
  const path = spiral(cols, rows, S.size), pad = whole ? 8 : 24;
  const sz = whole ? Math.min((W - pad * 2) / cols, (H - pad * 2) / rows) : Math.max(92, Math.min(150, W / 4, H / 3.2));
  G = { sz, at: path.map((q) => ({ x: pad + q.x * sz, y: pad + q.y * sz, w: q.w * sz, h: q.h * sz })) };
  const bw = cols * sz + pad * 2, bh = rows * sz + pad * 2;
  board.style.cssText = `width:${bw}px;height:${bh}px;margin:${Math.max(0, (H - bh) / 2)}px auto;--sz:${sz}px;--fs:${Math.max(20, Math.min(32, sz / 4.6))}px;--t:${whole ? Math.min(34, sz * 0.62) : Math.min(52, sz * 0.36)}px`;
  board.classList.toggle('mini', whole);
  const put = (el, { x, y, w, h }) => { el.style.width = w + 'px'; el.style.height = h + 'px'; el.style.transform = `translate(${x}px,${y}px)`; };
  for (const el of board.querySelectorAll('.sq')) { put(el, at(el.dataset.n)); el.dataset.from = path[el.dataset.n - 2]?.dir ?? ''; }
  const [x, y, w, h] = hub;
  put($('.hub', board), { x: pad + x * sz, y: pad + y * sz, w: w * sz, h: h * sz });
  $('.hub', board).classList.toggle('flat', wide);
}
const at = (n) => G.at[n - 1];
function look(n, jump) {
  if (whole || !n) return;
  // Aim one square ahead, so the token stays in view along with what's coming up
  const box = $('.scroll'), board = $('.board'), q = at(Math.min(S.size, n + 1));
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
const bouquets = () => S.players.filter((p) => p.bouquet && (inHand() || p === me));
const badges = (p) => (p.bouquet ? `<i title="Has the bouquet">${doodle('bouquet')}</i>` : '') + (S.sisters?.includes(p.id) ? `<i title="Sip sister">${doodle('sisters')}</i>` : '');
function drawCrew() {
  const el = $('.crew'), x = el.scrollLeft, c = S.phase === 'play' ? cur() : null;
  el.innerHTML = S.players.map((p) => `<button data-do="find" data-id="${p.id}" class="${p === c ? 'on' : ''}" aria-label="Find ${esc(p.name)}, ${p.place ? `finished ${nth(p.place)}` : `on square ${p.pos}`}">${token(p)}<span>${esc(p.name)}</span>${badges(p)}<b>${p.place ? nth(p.place) : p.pos}</b></button>`).join('');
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
  const sub = mine ? (ready ? `${c.pos} of ${S.size}. Tap to roll.` : 'Do what your card says.') : c.online ? (ready ? 'is about to roll' : 'is taking a turn') : 'is away';
  const skip = !rolling && canSkip();
  el.innerHTML = `${token(c)}<p><b class="big">${mine && !S.one ? 'Your turn' : esc(c.name)}</b>${sub}</p>${mine && ready ? `<button class="btn hot" data-do="roll">Roll ${S.dice === 2 ? 'the dice' : 'the die'}</button>` : skip ? '<button class="btn" data-do="skip">Skip</button>' : bouquets().length ? '<button class="btn" data-do="bouquet">Throw bouquet</button>' : ''}`;
}

/* ---------- Cards ---------- */
const name = (id) => esc(player(id)?.name ?? 'Someone');
const names = (ids) => { const a = ids.map(name); return a.length < 2 ? a[0] : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`; };
const btn = (what, label, cls = 'hot', extra = '') => `<button class="btn ${cls}" data-do="${what}" ${extra}>${label}</button>`;
const face = (shade, icon, title, sub, inner, top = '') => `<div class="face s${shade}">${top}${icon ? doodle(icon) : ''}<h2 tabindex="-1" autofocus>${title}</h2>${sub ? `<p class="sub">${sub}</p>` : ''}${inner}</div>`;
let local = { step: 0 }; // what this phone has picked on the current card: a vote, wrong answers, a rule
const elapsed = () => (S.card?.at ? Date.now() + clock - S.card.at : 0);

// Each type returns what goes under the card text: { mid, foot }. "foot" is the way out, for whoever controls it.
const PLAY = {
  truth: (c) => ({ foot: c.mine ? `<div class="two">${btn('done', 'Answered')}${btn('sips', 'Took the sips', '')}</div>` : '' }),
  dare: (c) => ({ foot: c.mine ? `<div class="two">${btn('done', 'Did it')}${btn('sips', 'Took the sips', '')}</div>` : '' }),
  never(c) {
    if (S.one) return { mid: '<p class="note">Show of hands! Anyone who has, drinks.</p>', foot: btn('done', 'Done') };
    if (c.shown) return { mid: `<p class="result">${c.guilty.length ? `${names(c.guilty)} ${c.guilty.length > 1 ? 'have' : 'has'}. Drink ${c.one}!` : 'Nobody has. Very innocent.'}</p>`, foot: c.mine ? btn('done', 'Done') : '' };
    const v = c.voted.includes(me?.id) ? local.vote : null, on = S.players.filter((p) => p.online || c.voted.includes(p.id)).length;
    return {
      mid: (me ? `<div class="two">${btn('vote', 'I have', v === true ? 'hot' : '', 'data-v="1"')}${btn('vote', 'Never', v === false ? 'hot' : '', 'data-v=""')}</div>` : '') + `<p>${c.voted.length} of ${on} answered. Shown once everyone has.</p>`,
      foot: c.mine && c.voted.length ? btn('reveal', 'Show answers now', '') : '',
    };
  },
  likely(c) {
    if (!c.at) return { mid: c.mine ? btn('count', 'Count us in') : '<p>Get your pointing finger ready.</p>' };
    return { mid: `<p class="big count" id="count">${elapsed() > 3000 ? 'Point!' : ''}</p>`, foot: c.mine && elapsed() > 3000 ? btn('done', 'Done') : '' };
  },
  bomb(c) {
    if (S.one && c.boom) return { mid: `<p class="big count boom">Pffffft!</p><p class="result">Whoever’s holding ${S.tv ? 'the' : 'this'} phone takes ${c.two}!</p>`, foot: btn('done', 'Done') };
    if (S.one && c.lit) return { mid: `<div class="fuse">${doodle('bomb')}</div><p class="result">Say one, then pass the phone!</p>` };
    if (c.boom) return { mid: `<p class="big count boom">Pffffft!</p><p class="result">${c.holder === me?.id ? 'It blew up on you' : `It blew up on ${name(c.holder)}`}. Take ${c.two}!</p>`, foot: c.mine ? btn('done', 'Done') : '' };
    if (!c.lit) return { mid: c.mine ? btn('light', 'Light the fuse') : `<p>The bomb starts with ${name(cur().id)}.</p>` };
    if (c.holder !== me?.id) return { mid: `<div class="fuse small">${doodle('bomb')}</div><p class="result">${name(c.holder)} has the bomb!</p>` };
    return { mid: `<div class="fuse">${doodle('bomb')}</div><p class="note">You’ve got it! Say one, then pass it to:</p><div class="chips">${S.players.filter((p) => p !== me && p.online).map((p) => `<button data-do="pass" data-id="${p.id}">${token(p)}<span>${esc(p.name)}</span></button>`).join('')}</div>` };
  },
  trivia(c) {
    const lander = cur(), solo = lander.id !== S.brideId, bride = name(S.brideId), marker = S.waiting === me?.id;
    if (solo) {
      const mineToSay = me?.id === lander.id && !S.one;
      if (c.result) {
        const wrong = c.result.wrong.length > 0;
        const say = mineToSay ? (wrong ? `Wrong! Drink ${c.one}.` : `Right! ${bride} drinks.`)
          : wrong ? `${name(lander.id)} got it wrong. Drink ${c.one}!` : `${name(lander.id)} got it right. ${me?.id === S.brideId && !S.one ? 'You drink' : `${bride} drinks`}!`;
        return { mid: `<div class="verdict">${doodle(wrong ? 'cross' : 'tick')}</div><p class="result">${say}</p>`, foot: c.mine ? btn('done', 'Done') : '' };
      }
      if (marker) return {
        mid: `<p class="note">${S.one ? `${name(lander.id)} answers out loud, then ${bride} decides:` : mineToSay ? 'The bride’s phone is away, so mark yourself. Be honest!' : `Read it out, let ${name(lander.id)} answer, then tap:`}</p><div class="two">${btn('right', 'Right')}${btn('wrongone', 'Wrong', '')}</div>`,
      };
      return { mid: `<p class="note">${mineToSay ? `Say your answer out loud. ${bride} marks it.` : `Only ${name(lander.id)} answers this one.`}</p>` };
    }
    // The bride landed, so everyone else answers
    const guests = S.players.filter((p) => p.id !== S.brideId), isBride = me?.id === S.brideId;
    if (S.one) {
      if (c.result) return { mid: `<p class="result">${c.result.wrong.length ? `${names(c.result.wrong)} got it wrong. Drink ${c.one}!` : `All correct! ${bride} drinks.`}</p>`, foot: btn('done', 'Done') };
      if (!c.at) return { mid: '<p class="note">Everyone, think of an answer. On three, shout it out!</p>' + btn('count', 'Count us in') };
      if (elapsed() <= 3000) return { mid: '<p class="big count" id="count"></p>' };
      const w = local.wrong ??= new Set();
      return {
        mid: `<p class="note">${bride} gives the real answer${S.tv ? '.' : '. Tap who got it wrong:'}</p><div class="chips">${guests.map((p) => `<button data-do="wrong" data-id="${p.id}" aria-pressed="${w.has(p.id)}">${token(p)}<span>${esc(p.name)}</span></button>`).join('')}</div>`,
        foot: btn('marks', w.size ? `${w.size} got it wrong` : 'Everyone got it right'),
      };
    }
    if (!c.shown) {
      const on = guests.filter((p) => p.online || c.voted.includes(p.id)).length, sent = c.voted.includes(me?.id) && !local.editing;
      const count = `<p>${c.voted.length} of ${on} answered</p>`;
      if (isBride) return { mid: '<p class="note">Read it out, then let everyone answer.</p>' + count, foot: c.voted.length ? btn('reveal', 'Show answers now', '') : '' };
      if (!me) return { mid: count };
      if (sent) return { mid: `<p class="note">Your answer is in${local.answer ? `: ${esc(local.answer)}` : ''}</p><button class="link" data-do="editanswer">Change it</button>${count}` };
      const ask = c.def.pick ? `<div class="two">${[bride, 'Her other half'].map((x) => btn('pickanswer', x, '', `data-v="${x}"`)).join('')}</div>`
        : `<form id="answerform"><label for="answer">${c.def.long ? 'Sum it up in a few words' : 'Your answer'}</label><input type="text" id="answer" maxlength="60" autocomplete="off"><button class="btn hot">Send it</button></form>`;
      return { mid: ask + count };
    }
    const list = guests.filter((p) => p.online || c.answers[p.id]), marking = !c.result && isBride;
    // Anyone who didn't answer starts off marked wrong. The bride can change that.
    const w = c.result ? new Set(c.result.wrong) : (local.wrong ??= new Set(list.filter((p) => !c.answers[p.id]).map((p) => p.id)));
    const rows = `<div class="answers">${list.map((p) => {
      const inner = `${token(p)}<span><small>${esc(p.name)}</small>${c.answers[p.id] ? esc(c.answers[p.id]) : 'No answer'}</span>${marking || c.result ? doodle(w.has(p.id) ? 'cross' : 'tick') : ''}`;
      return marking ? `<button data-do="wrong" data-id="${p.id}" aria-pressed="${w.has(p.id)}">${inner}</button>` : `<div class="${c.result && w.has(p.id) ? 'no' : ''}">${inner}</div>`;
    }).join('')}</div>`;
    if (marking) return { mid: '<p class="note">Say the real answer, then tap who got it wrong.</p>' + rows, foot: btn('marks', w.size ? `${w.size} got it wrong` : 'Everyone got it right') };
    if (!c.result) return { mid: rows + `<p>${bride} is marking…</p>` };
    const say = isBride ? (w.size ? `${w.size} got it wrong` : 'All correct! You drink.') : !me || !list.includes(me) ? (w.size ? `${names([...w])} got it wrong` : `All correct! ${bride} drinks.`)
      : w.has(me.id) ? `Wrong! Drink ${c.one}.` : w.size ? 'You got it right!' : `All correct! ${bride} drinks.`;
    return { mid: `<p class="result">${say}</p>` + rows, foot: c.mine ? btn('done', 'Done') : '' };
  },
  duel(c) {
    if (c.result) return { mid: `<p class="result">${name(c.result.loser)} lost. Take ${c.two}!</p>`, foot: c.mine ? btn('done', 'Done') : '' };
    const a = cur(), b = player(c.rival);
    return {
      mid: `<div class="versus">${[a, b].map((p) => (p ? `<div>${token(p)}<b>${esc(p.name)}</b></div>` : '')).join('<i>against</i>')}</div>`,
      foot: c.mine ? `<p>Who lost?</p><div class="two">${[a, b].filter(Boolean).map((p) => btn('loser', esc(p.name), '', `data-id="${p.id}"`)).join('')}</div>` : '',
    };
  },
  drink: (c) => ({ foot: c.mine ? btn('done', 'Done') : '' }),
  photo: (c) => ({ foot: c.mine ? btn('done', 'Got the shot') : '' }),
  twist(c) {
    const kind = c.def.do || '';
    if (kind === 'sister') return c.mine ? { mid: `<p class="note">Who’s your sip sister?</p><div class="chips">${S.players.filter((p) => p !== me).map((p) => `<button data-do="sister" data-id="${p.id}">${token(p)}<span>${esc(p.name)}</span></button>`).join('')}</div>` } : {};
    const o = /swap|lead/.test(kind) ? swapWith(S, cur(), c.def) : null;
    const label = { forward3: 'Move forward 3', forward1: 'Move forward 1', back2: 'Go back 2', swap: `Swap with ${name(o?.id)}`, lead: `Swap with ${name(o?.id)}`, bouquet: 'Take the bouquet', bus: 'All aboard', again: 'Roll again' }[kind] || 'Done';
    return { mid: o && !c.mine ? `<p class="note">${name(cur().id)} swaps with ${name(o.id)}.</p>` : '', foot: c.mine ? btn('twist', label) : '' };
  },
  spin(c) {
    if (!c.mine) return { mid: `<p class="note">Gather round ${S.tv ? 'the' : `${name(cur().id)}’s`} phone. The bottle spins there.</p>` };
    if (spin.step !== S.stepId) spin = { step: S.stepId, angle: 0, state: '' };
    return {
      mid: `<p class="note" id="spinsay" aria-live="polite">${spinSay()}</p><button class="bottle" data-do="spin" aria-label="Spin the bottle" style="--a:${spin.angle}deg">${BOTTLE}</button>`,
      foot: btn('done', 'Done', spin.state === 'done' ? 'hot' : ''),
    };
  },
  rule(c) {
    if (S.waiting !== me?.id) return { mid: `<p class="note">Waiting for ${name(S.waiting)} to make a rule.</p>` };
    const pick = local.rule;
    return {
      mid: `<div class="opts" role="radiogroup" aria-label="Rules to pick from">${c.ids.map((id) => `<button role="radio" data-do="pickrule" data-id="${id}" aria-checked="${pick === id}">${esc(fill(CARDS.rule[id].text, S, { player: me.id }))}</button>`).join('')}</div>
        <form id="ruleform"><label for="rule">Or write your own</label><input type="text" id="rule" maxlength="90" autocomplete="off"></form>`,
      foot: btn('addrule', 'Add the rule', 'hot'),
    };
  },
};
// One phone: does it need to change hands before anything else happens?
const nextHands = () => {
  if (!S.one || S.phase !== 'play') return null;
  const wants = S.step === 'roll' || (S.step === 'tile' && S.card?.type === 'rule') ? S.waiting : null;
  return wants && wants !== S.holder ? player(wants) : null;
};
function drawCard() {
  const next = nextHands();
  if (next) {
    const key = `pass ${S.stepId} ${next.id}`;
    if (key === cardKey) return;
    cardKey = key;
    card.innerHTML = `<div class="face s2 hand">${token(next)}<h2 tabindex="-1" autofocus>Pass to ${esc(next.name)}</h2>${S.step === 'tile' ? '<p class="sub">It’s the bride’s turn to make a rule.</p>' : ''}${btn('got', `I’m ${esc(next.name)}`)}<button class="link" data-do="skip">Not here? Skip this turn</button></div>`;
    if (S.tv) for (const b of card.querySelectorAll('button')) b.remove();
    if (!card.open) { if (sheet.open) sheet.close(); card.showModal(); }
    return;
  }
  if (!S.tile || !(S.step === 'tile' || S.step === 'start')) return closeCard();
  const fin = S.phase === 'done', p = fin ? player(S.winner) : cur();
  if (!p && !fin) return closeCard();
  if (fin && drawCard.closed === S.stepId) return;
  const mine = myTurn(), you = mine && !S.one, raw = S.card;
  const ticking = raw?.at && (raw.type === 'likely' || raw.type === 'trivia') && elapsed() > 3000;
  const key = JSON.stringify([S.stepId, raw, S.timer?.at, mine, S.waiting, S.brideId, isHost(), canSkip(), bouquets().map((x) => x.id), ticking, S.players.map((x) => [x.id, x.online])]);
  if (local.step !== S.stepId) local = { step: S.stepId };
  if (key === cardKey) return;
  const typed = $('#rule')?.value, answer = $('#answer')?.value, focus = document.activeElement?.id;
  cardKey = key;
  const extras = (foot) => (foot || '')
    + (canSkip() && !fin ? `<button class="btn" data-do="skip">${name(S.waiting)} is away. Skip this turn</button>` : '')
    + (bouquets().length && !fin && !(S.one && raw?.lit) ? `<button class="btn" data-do="bouquet">Throw ${S.one ? 'a' : 'your'} bouquet</button>` : '')
    + (isHost() && !fin && !(S.one && raw?.lit) ? '<button class="link" data-do="menu">Menu</button>' : '');
  const who = (x, text) => `<div class="who">${x ? token(x) : ''}<span>${text}</span></div>`;
  let html;
  if (fin) {
    const list = `<ol class="places">${standings().map((x) => `<li>${token(x)}<span>${esc(x.name)}</span><b>${x.place ? nth(x.place) : `on ${x.pos}`}</b></li>`).join('')}</ol>`;
    html = face(2, 'cheers', 'Finish', 'The bride makes the final toast, and everyone drinks.', list + btn('closecard', 'See the board'), who(p, p ? `${esc(p.name)} wins!` : 'That’s the game!'));
  } else if (S.step === 'start') {
    html = face(3, 'cheers', 'Start', 'Everyone drinks, and the bride makes a toast.', extras(mine ? btn('done', 'Let’s play') : `<p>Waiting for ${esc(p.name)} to start</p>`), who(null, 'Everyone, before the first roll'));
  } else if (!raw) {
    html = face(2, p.place === 1 ? 'crown' : 'star', `${nth(p.place)} place!`, '', '<p class="note">Everyone else plays on. The bride’s final toast comes when they’re all in.</p>' + extras(mine ? btn('done', 'Done') : `<p>Waiting for ${esc(p.name)}</p>`), who(p, you ? 'You’ve made it!' : `${esc(p.name)} has made it!`));
  } else {
    const t = TYPES[raw.type], def = CARDS[raw.type][raw.id], say = (text) => esc(fill(text, S, { player: p.id, rival: raw.rival }));
    const c = { ...raw, def, mine, one: say('{1}'), two: say('{2}') };
    const { mid = '', foot = '' } = PLAY[raw.type](c);
    const quiet = raw.lit || raw.boom; // keep the bomb screen clear
    const timer = def.secs ? (S.timer ? '<p class="big count" id="count"></p>' : '') + (mine ? btn('timer', `${S.timer ? 'Restart' : 'Start'} the ${def.secs}-second timer`, '') : '') : '';
    const swap = raw.type !== 'rule' ? mine : S.waiting === me?.id;
    const swapper = !swap || quiet || raw.at || raw.shown || raw.result ? '' : raw.more ? `<button class="link" data-do="swap">${raw.type === 'rule' ? 'Show me three others' : 'Swap this card'}</button>` : `<p>No new ${t.name.toLowerCase()} cards left to swap.</p>`;
    const wait = !foot && !mine && !quiet && S.waiting !== me?.id && raw.type !== 'rule' && raw.type !== 'trivia' ? `<p>${name(cur().id)}’s turn</p>` : '';
    const title = raw.bride ? 'Bride’s choice' : t.title;
    html = face(t.shade, raw.type === 'spin' || quiet || (raw.type === 'rule' && S.waiting === me?.id) || (raw.type === 'trivia' && (raw.result || p.id === S.brideId)) ? '' : raw.bride ? 'crown' : t.icon, title, raw.type === 'rule' ? '' : say(def.text),
      (quiet || (raw.type === 'spin' && mine) ? '' : `<p class="how">${say(raw.type === 'drink' && S.pour === 'light' ? 'Light pour: small sips.' : raw.type !== 'trivia' ? t.how : p.id === S.brideId ? 'Wrong answers take {1}. All correct? {B} drinks.' : 'Wrong? Take {1}. Right? {B} drinks.')}</p>`) + timer + mid + extras(foot + swapper + wait),
      who(p, you ? `You landed on ${S.tile}` : `${esc(p.name)} landed on ${S.tile}`));
  }
  const y = card.scrollTop;
  card.innerHTML = html;
  if (S.tv) for (const b of card.querySelectorAll('button')) b.remove(); // a TV only shows
  if ($('#rule')) {
    if (typed) $('#rule').value = typed;
    if (focus === 'rule') $('#rule').focus();
    $('#rule').oninput = () => { local.rule = null; for (const b of card.querySelectorAll('[role=radio]')) b.setAttribute('aria-checked', false); };
    $('#ruleform').onsubmit = (e) => { e.preventDefault(); addRule(); };
  }
  if ($('#answer')) {
    $('#answer').value = answer ?? local.answer ?? '';
    if (focus === 'answer') $('#answer').focus();
    $('#answerform').onsubmit = (e) => { e.preventDefault(); sendAnswer($('#answer').value.trim()); };
  }
  if (raw?.type === 'trivia' && raw.result?.wrong.includes(me?.id) && !S.one && !local.buzzed) { local.buzzed = true; navigator.vibrate?.(300); }
  if (!card.open) { if (sheet.open) sheet.close(); card.showModal(); } else card.scrollTop = y;
  bombSound(); tick();
}
function addRule() {
  const text = $('#rule').value.trim();
  if (local.rule == null && !text) return toast('Pick a rule, or write your own.');
  act('rule', local.rule != null ? { id: local.rule } : { text });
}
function sendAnswer(text) {
  if (!text) return toast('Type an answer first.');
  local.answer = text; local.editing = false;
  act('answer', { text }); redraw();
}
const redraw = () => { cardKey = ''; drawCard(); };

/* The ticking and the raspberry play only on the phone holding the bomb. It has to be tapped first, which joining or rolling does. */
let audio = null, ticker = null, boomed = 0;
document.addEventListener('pointerdown', () => { try { audio ??= new AudioContext(); if (audio.state === 'suspended') audio.resume(); } catch { /* no sound here */ } });
function tickSound(ctx) {
  const t = ctx.currentTime, g = ctx.createGain(), o = ctx.createOscillator();
  o.type = 'square'; o.frequency.value = 1100; o.connect(g); g.connect(ctx.destination);
  g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  o.start(t); o.stop(t + 0.06);
}
// A blown raspberry: a low buzz with loose, flapping lips on top, sagging in pitch and sputtering out
export function raspberry(ctx, secs = 1.5) {
  const t = ctx.currentTime, rate = ctx.sampleRate, n = Math.floor(rate * secs);
  const b = ctx.createBuffer(1, n, rate), d = b.getChannelData(0);
  let phase = 0, flutter = 1, air = 0;
  for (let i = 0; i < n; i++) {
    const x = i / n;
    const hz = 95 - 45 * x + 12 * Math.sin(x * 40) + (x > 0.7 ? 14 * Math.sin(x * 130) : 0);
    phase += hz / rate;
    if (phase >= 1) { phase -= 1; flutter = 0.55 + Math.random() * 0.45; if (x > 0.75 && Math.random() < 0.35) flutter = 0.1; }
    const flap = Math.max(0, 1 - phase * 2.6) ** 1.5; // lips snap open, then close
    air = air * 0.6 + (Math.random() * 2 - 1) * 0.4;
    d[i] = Math.tanh((flap * 1.5 - 0.35 + air * flap * 1.8) * flutter) * Math.min(1, x * 40) * Math.min(1, (1 - x) * 5);
  }
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = b; f.type = 'peaking'; f.frequency.value = 650; f.gain.value = 9; f.Q.value = 0.8; g.gain.value = 0.42;
  src.connect(f); f.connect(g); g.connect(ctx.destination); src.start(t);
}
const noise = (make) => { if (audio?.state === 'running') make(audio); };
function bombSound() {
  const c = S?.card, holding = c?.lit && (inHand() || c.holder === me?.id);
  if (c?.boom && boomed !== S.stepId) { boomed = S.stepId; if (inHand() || c.holder === me?.id) { noise(raspberry); navigator.vibrate?.([300, 80, 300]); } }
  if (!holding) { clearTimeout(ticker); ticker = null; return; }
  if (ticker) return;
  const beat = () => {
    if (!(S?.card?.lit && (inHand() || S.card.holder === me?.id))) { ticker = null; return; }
    noise(tickSound);
    ticker = setTimeout(beat, Math.max(140, 600 - 460 * elapsed() / (S.card.longest || 20000))); // paced by the longest possible fuse, so it doesn't give away this one
  };
  beat();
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
function closeCard() { cardKey = ''; clearTimeout(ticker); ticker = null; if (card.open) card.close(); }
function closeAll() { closeCard(); closeNotice(); if (sheet.open) sheet.close(); }
card.addEventListener('cancel', (e) => { if (!card.dataset.peek) e.preventDefault(); });
card.addEventListener('close', () => { delete card.dataset.peek; });
function tick() {
  const el = $('#count'); if (!el || !S) return;
  let text;
  if (S.card?.at && (S.card.type === 'likely' || S.card.type === 'trivia')) {
    const n = 3 - Math.floor(Math.max(0, elapsed()) / 1000);
    text = n > 0 ? String(n) : S.card.type === 'trivia' ? 'Shout!' : 'Point!';
    if (n <= 0 && el.textContent !== text) { navigator.vibrate?.(200); el.textContent = text; return redraw(); }
  } else {
    if (!S.timer) return;
    const left = Math.ceil(S.timer.secs - (Date.now() + clock - S.timer.at) / 1000);
    text = left > 0 ? String(Math.min(left, S.timer.secs)) : 'Time!';
    if (text === 'Time!' && el.textContent && el.textContent !== text) navigator.vibrate?.(300);
  }
  if (el.textContent !== text) el.textContent = text;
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
function openSheet(which) {
  sheetName = which;
  const host = isHost();
  const y = sheet.scrollTop;
  if (which === 'rules') sheet.innerHTML = `<h2>House rules</h2>${S.rules.length ? `<ul class="folk">${S.rules.map((r) => `<li><span></span><span>${esc(r.text)}<small>By ${esc(r.by)}. ${r.turns} ${r.turns === 1 ? 'turn' : 'turns'} left</small></span>${host ? `<button class="link" data-do="unrule" data-id="${r.id}">Remove</button>` : ''}</li>`).join('')}</ul>` : '<p>None right now. Land on a Rule square to make one.</p>'}<button class="btn" data-do="closesheet">Close</button>`;
  else if (which === 'menu') sheet.innerHTML = `<h2>Players</h2>${folk((p) => brideTag(p, host) + (host && p !== me ? `<button class="link" data-do="askremove" data-id="${p.id}">Remove</button>` : ''))}
    ${!S.one ? `<p>Late arrivals can still join:</p>${invite()}` : inHand() ? `<div class="acts" style="margin-bottom:10px">${S.phase === 'play' ? '<button class="btn" data-do="add">Add a player</button>' : ''}${tvButton()}</div>` : ''}
    <div class="acts">${host && S.phase === 'play' && (inHand() || S.waiting !== me?.id) ? `<button class="btn" data-do="askskip">Skip ${esc(cur()?.name)}’s turn</button>` : ''}${host && S.phase === 'play' ? '<button class="btn" data-do="askend">End the game</button>' : ''}${host ? '<button class="btn" data-do="askagain">Restart the game</button>' : ''}${inHand() ? '<button class="btn" data-do="leave">Leave for now (it’s saved)</button>' : S.tv ? '<button class="btn" data-do="leave">Stop watching</button>' : ''}${me || S.one ? '' : '<button class="btn" data-do="joinnow">Join as a player</button>'}<button class="btn" data-do="closesheet">Close</button></div>`;
  else if (which === 'bouquet') {
    if (!bouquets().length) return sheet.close();
    sheet.innerHTML = bouquets().map((from) => `<h2>Throw ${S.one ? `${esc(from.name)}’s` : 'your'} bouquet</h2><p>Been told to drink? Whoever catches it drinks instead.</p><div class="chips">${S.players.filter((p) => p !== from).map((p) => `<button data-do="throw" data-id="${p.id}" data-from="${from.id}">${token(p)}<span>${esc(p.name)}</span></button>`).join('')}</div>`).join('') + '<button class="btn" data-do="closesheet">Keep it</button>';
  }
  else if (which === 'tv') {
    if (!S.cast) return sheet.close();
    sheet.innerHTML = `<h2>${S.cast.tvs ? 'Your TV is connected' : 'Show the board on a TV'}</h2>${S.cast.tvs ? '<p>Keep playing on this phone. The TV follows along.</p>' : `<ol class="steps"><li>Open the web browser on the TV, or on a laptop plugged into it.</li><li>Go to <b>${esc(location.host)}</b></li><li>Enter this code:</li></ol>`}<p class="big tvcode">${esc(S.cast.code)}</p><p>If your signal drops, keep playing. The TV catches up when it’s back.</p><div class="acts"><button class="btn" data-do="stoptv">Stop showing on the TV</button><button class="btn hot" data-do="closesheet">Back to the game</button></div>`;
  }
  else if (which === 'add') { sheet.innerHTML = `<h2>Add a player</h2><p>They begin at Start and go last in the round.</p>${addForm()}<button class="btn" data-do="closesheet">Cancel</button>`; bindAdd(); }
  else if (which === 'end') { if (S.phase !== 'play') return sheet.close(); sheet.innerHTML = '<h2>End the game now?</h2><p>Everyone sees the final places, then the bride makes her toast.</p><div class="acts"><button class="btn hot" data-do="end">End the game</button><button class="btn" data-do="closesheet">Keep playing</button></div>'; }
  else if (which === 'restart') sheet.innerHTML = '<h2>Restart the game?</h2><p>Everyone goes back to the lobby and the rules are cleared.</p><div class="acts"><button class="btn hot" data-do="again">Restart</button><button class="btn" data-do="closesheet">Keep playing</button></div>';
  else if (which.startsWith('skip:')) {
    const p = player(which.slice(5));
    if (!p || S.phase !== 'play' || p !== cur()) return sheet.close(); // their turn ended while this was open
    sheet.innerHTML = `<h2>Skip ${esc(p.name)}’s turn?</h2><p>Their token stays put and the next player goes.</p><div class="acts"><button class="btn hot" data-do="skip">Skip</button><button class="btn" data-do="closesheet">Keep waiting</button></div>`;
  } else if (which.startsWith('remove:')) {
    const p = player(which.slice(7)); if (!p) return sheet.close();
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
    const n = +sq.dataset.n, t = typeAt(n), bride = n === 7 && S.board[6] === 'rule';
    card.innerHTML = face(t.shade, bride ? 'crown' : t.icon, bride ? 'Bride’s choice' : t.title, esc(fill(t.how, S)), `<p>${bride ? 'The bride makes this rule, whoever lands here.' : t === TYPES.start || t === TYPES.finish ? '' : 'The card is a surprise until someone lands here.'}</p>${btn('closecard', 'Back to the board', '')}`, `<div class="who">Square ${n}</div>`);
    card.dataset.peek = 1; card.showModal(); return;
  }
  const b = e.target.closest('[data-do]'); if (!b || !S) return;
  const id = b.dataset.id;
  switch (b.dataset.do) {
    case 'share': return share();
    case 'spin': return spinBottle(b);
    case 'set': { const v = b.dataset.v; return act('set', { [b.dataset.k]: v === 'true' ? true : v === 'false' ? false : +v || v }); }
    case 'bride': return act('bride', { id });
    case 'remove': sheet.open && sheet.close(); return act('remove', { id });
    case 'askremove': return openSheet('remove:' + id);
    case 'unrule': return act('unrule', { id: +id });
    case 'vote': local.vote = !!b.dataset.v; redraw(); return act('vote', { yes: local.vote });
    case 'wrong': { const w = local.wrong; if (!w.delete(id)) w.add(id); return redraw(); }
    case 'right': return act('marks', { ids: [] });
    case 'wrongone': return act('marks', { ids: [cur().id] });
    case 'pickanswer': return sendAnswer(b.dataset.v);
    case 'editanswer': local.editing = true; return redraw();
    case 'marks': return act('marks', { ids: [...local.wrong] });
    case 'pickrule': local.rule = +id; $('#rule').value = ''; return redraw();
    case 'addrule': return addRule();
    case 'sips': return act('done', { sips: true });
    case 'pass': return act('pass', { to: id });
    case 'loser': case 'sister': return act(b.dataset.do, { id });
    case 'bouquet': case 'add': return openSheet(b.dataset.do);
    case 'got': return act('got');
    case 'tv': return openTvSheet();
    case 'stoptv': sheet.close(); return stopTv();
    case 'leave': return leave();
    case 'throw': sheet.close(); return act('throw', { id, from: b.dataset.from });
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

const query = new URLSearchParams(location.search), g = query.get('g')?.toUpperCase();
if (query.has('one') && savedGame()) enter(ONE);
else if (/^[A-Z]{4}$/.test(g || '')) enter(g); else render();
