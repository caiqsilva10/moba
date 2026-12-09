'use strict';
// Servidor do MOBA: HTTP (serve o cliente) + WebSocket (lobby, seleção de campeões e partida).
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const { Sim } = require('./sim');

const PORT = process.env.PORT || 8080;
const CLIENT = path.join(__dirname, '..', 'client');
const FAST = !!process.env.FAST;                          // testes: bots escolhem rápido
const BOT_DELAY = FAST ? [30, 80] : [1500, 5000];         // ms que os bots demoram para escolher
const PICK_TIME = FAST ? 3000 : 30000;                    // 30 s por escolha
const HEROES = ['ranged', 'melee', 'mage'];               // Julião, Gigio, Cauê
const DORDER = [['blue', 0], ['red', 0], ['blue', 1], ['blue', 2], ['red', 1], ['red', 2]]; // 1-1-2-2
const VERSION = '0.3';
const TICK = 50;                                          // 20 atualizações por segundo

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let u = decodeURIComponent((req.url || '/').split('?')[0]); if (u === '/') u = '/index.html';
  const f = path.normalize(path.join(CLIENT, u));
  if (!f.startsWith(CLIENT)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404); return res.end('não encontrado'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(d);
  });
});
const wss = new WebSocketServer({ server, maxPayload: 4096 });

setInterval(() => wss.clients.forEach(ws => { if (ws.readyState === 1) ws.ping(); }), 25000).unref(); // mantém a conexão viva atrás de proxies (Render, Fly...)
const rooms = new Map(); let nextId = 1;
const send = (p, m) => { if (p.ws.readyState === 1) p.ws.send(JSON.stringify(m)); };
const cleanName = s => String(s || '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 16) || 'Jogador';
const newCode = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; let c; do { c = Array.from({ length: 4 }, () => A[Math.random() * A.length | 0]).join(''); } while (rooms.has(c)); return c; };
const humans = r => [...r.players.values()];
const at = (r, team, idx) => humans(r).find(p => p.team === team && p.idx === idx) || null;
const freeIdx = (r, team) => [0, 1, 2].find(i => !at(r, team, i));
const botName = (team, i) => 'Bot ' + (team === 'blue' ? 'Azul ' : 'Vermelho ') + (i + 1);
const slotId = (team, idx) => team[0] + idx;
const rnd = ([a, b]) => a + Math.random() * (b - a);

function place(r, p, team) {            // coloca o jogador numa vaga livre do time
  const i = freeIdx(r, team); if (i === undefined) return false;
  p.team = team; p.idx = i; return true;
}
function roomMsg(r, p) {
  const col = team => [0, 1, 2].map(i => { const q = at(r, team, i); return q ? { id: q.id, name: q.name } : null; });
  return { t: 'room', code: r.code, host: r.host, phase: r.phase, you: { team: p.team, idx: p.idx, id: p.id }, slots: { blue: col('blue'), red: col('red') } };
}
const pushRoom = r => humans(r).forEach(p => send(p, roomMsg(r, p)));

// ---------- seleção de campeões ----------
function names(r) { return { blue: [0, 1, 2].map(i => (at(r, 'blue', i) || {}).name || botName('blue', i)), red: [0, 1, 2].map(i => (at(r, 'red', i) || {}).name || botName('red', i)) }; }
function startDraft(r) {
  r.phase = 'draft';
  r.draft = { step: 0, picks: { blue: [null, null, null], red: [null, null, null] }, sel: new Map(), done: false, last: 0 };
  draftStep(r, 0);
  pushRoom(r);
}
function draftStep(r, s) {
  const d = r.draft; d.step = s; d.end = Date.now() + PICK_TIME; d.sel.clear();
  const [t, i] = DORDER[s]; d.cur = at(r, t, i);
  d.botAt = d.cur ? 0 : Date.now() + rnd(BOT_DELAY);
  sendDraft(r);
}
function sendDraft(r) {
  const d = r.draft, nm = names(r), c = DORDER[d.step];
  d.last = Date.now();
  humans(r).forEach(p => send(p, { t: 'draft', step: d.step, done: d.done, left: Math.max(0, d.end - Date.now()), picks: d.picks, names: nm,
    cur: d.done ? null : { team: c[0], idx: c[1] }, mine: !!(d.cur && d.cur.id === p.id), sel: d.sel.get(p.id) || null }));
}
const avail = (d, team, id) => HEROES.includes(id) && !d.picks[team].includes(id);
function pick(r, id) {
  const d = r.draft, [t, i] = DORDER[d.step]; d.picks[t][i] = id;
  if (d.step >= 5) { d.done = true; d.end = Date.now() + (FAST ? 200 : 3000); sendDraft(r); }
  else draftStep(r, d.step + 1);
}
function draftTick(r) {
  const d = r.draft, now = Date.now(); if (!d || r.phase !== 'draft') return;
  if (d.done) { if (now >= d.end) startMatch(r); return; }
  const [t] = DORDER[d.step], open = HEROES.filter(h => avail(d, t, h));
  if (d.cur) { if (now >= d.end) { pick(r, avail(d, t, d.sel.get(d.cur.id)) ? d.sel.get(d.cur.id) : open[Math.random() * open.length | 0]); return; } }
  else if (now >= d.botAt) { pick(r, open[Math.random() * open.length | 0]); return; }
  if (now - d.last > 1000) sendDraft(r);                  // reenvia o tempo restante a cada segundo
}

// ---------- partida ----------
function startMatch(r) {
  const d = r.draft, nm = names(r), slots = [];
  for (const team of ['blue', 'red']) for (let i = 0; i < 3; i++) {
    const p = at(r, team, i);
    slots.push({ id: slotId(team, i), team, idx: i, name: nm[team][i], human: !!p, cls: d.picks[team][i] });
  }
  r.phase = 'match'; r.sim = new Sim(slots);
  humans(r).forEach(p => send(p, { t: 'match', slots, tick: TICK, you: slotId(p.team, p.idx) }));
  let last = Date.now();
  r.loop = setInterval(() => {
    const now = Date.now(), dt = Math.min((now - last) / 1000, .1); last = now;
    r.sim.step(dt); const snap = JSON.stringify(r.sim.snapshot());
    humans(r).forEach(p => { if (p.ws.readyState === 1) p.ws.send(snap); });
  }, TICK);
}

function closeRoom(r) { clearInterval(r.loop); clearInterval(r.dtimer); rooms.delete(r.code); }
function leave(p) {
  const r = p.room; if (!r) return; p.room = null; r.players.delete(p.id);
  if (!r.players.size) return closeRoom(r);
  if (r.host === p.id) r.host = humans(r)[0].id;          // o host passa para outro jogador
  if (r.phase === 'lobby') pushRoom(r);
  else if (r.phase === 'draft') { const d = r.draft; if (d.cur && d.cur.id === p.id) { d.cur = null; d.botAt = Date.now() + 200; } pushRoom(r); }
}

// ---------- mensagens ----------
const handlers = {
  hello(p, m) { p.name = cleanName(m.name); send(p, { t: 'welcome', id: p.id, v: VERSION }); },
  create(p) {
    if (p.room) return; if (rooms.size >= 200) return send(p, { t: 'err', msg: 'Servidor cheio.' });
    const r = { code: newCode(), host: p.id, players: new Map(), phase: 'lobby' };
    rooms.set(r.code, r); r.players.set(p.id, p); p.room = r; place(r, p, 'blue'); pushRoom(r);
    r.dtimer = setInterval(() => draftTick(r), 100);
  },
  join(p, m) {
    if (p.room) return; const r = rooms.get(String(m.code || '').toUpperCase());
    if (!r) return send(p, { t: 'err', msg: 'Sala não encontrada.' });
    if (r.phase !== 'lobby') return send(p, { t: 'err', msg: 'A partida já começou.' });
    const team = humans(r).filter(q => q.team === 'blue').length < 3 ? 'blue' : 'red';   // amigos entram no mesmo time (dá para trocar no lobby)
    if (!place(r, p, team) && !place(r, p, team === 'blue' ? 'red' : 'blue')) return send(p, { t: 'err', msg: 'Sala cheia.' });
    r.players.set(p.id, p); p.room = r; pushRoom(r);
  },
  team(p, m) {
    const r = p.room; if (!r || r.phase !== 'lobby' || (m.team !== 'blue' && m.team !== 'red') || m.team === p.team) return;
    const old = { team: p.team, idx: p.idx };
    if (!place(r, p, m.team)) { p.team = old.team; p.idx = old.idx; return send(p, { t: 'err', msg: 'Esse time está cheio.' }); }
    pushRoom(r);
  },
  start(p) { const r = p.room; if (!r || r.host !== p.id || r.phase !== 'lobby') return; startDraft(r); },
  sel(p, m) { const r = p.room; if (!r || r.phase !== 'draft' || !r.draft.cur || r.draft.cur.id !== p.id) return; if (HEROES.includes(m.id)) { r.draft.sel.set(p.id, m.id); sendDraft(r); } },
  lock(p, m) {
    const r = p.room; if (!r || r.phase !== 'draft' || r.draft.done || !r.draft.cur || r.draft.cur.id !== p.id) return;
    if (avail(r.draft, p.team, m.id)) pick(r, m.id); else send(p, { t: 'err', msg: 'Campeão indisponível.' });
  },
  move(p, m) { const r = p.room; if (r && r.phase === 'match' && r.sim) r.sim.input(slotId(p.team, p.idx), { t: 'move', x: +m.x, z: +m.z }); },
  ping(p, m) { send(p, { t: 'pong', ts: m.ts }); },
  leave(p) { leave(p); }
};
wss.on('connection', ws => {
  const p = { id: 'p' + nextId++, ws, name: 'Jogador', room: null, team: null, idx: null, bucket: 60, ts: Date.now() };
  ws.on('message', raw => {
    const now = Date.now(); p.bucket = Math.min(60, p.bucket + (now - p.ts) / 1000 * 60); p.ts = now;   // limite de ~60 msgs/s
    if (--p.bucket < 0) return;
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    const h = m && handlers[m.t]; if (h) h(p, m);
  });
  ws.on('close', () => leave(p));
  ws.on('error', () => {});
});
if (require.main === module) server.listen(PORT, () => console.log('MOBA online em http://localhost:' + PORT));
module.exports = { server, wss };
