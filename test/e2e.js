'use strict';
// Teste de ponta a ponta: 2 jogadores criam sala, escolhem campeões (1-1-2-2, com bots) e jogam uma partida curta.
const WebSocket = require('ws');
const { server } = require('../server/index');
const assert = require('assert');

function client(port, name) {
  const ws = new WebSocket('ws://localhost:' + port), log = [], waiters = [];
  const c = { ws, log, send: m => ws.send(JSON.stringify(m)) };
  ws.on('message', raw => { const m = JSON.parse(raw); log.push(m); waiters.slice().forEach(w => { if (w.p(m)) { waiters.splice(waiters.indexOf(w), 1); w.res(m); } }); });
  c.wait = (p, ms = 8000) => new Promise((res, rej) => { const hit = log.find(p); if (hit) return res(hit); const w = { p, res }; waiters.push(w); setTimeout(() => rej(new Error('tempo esgotado esperando mensagem')), ms); });
  c.open = new Promise(r => ws.on('open', r));
  c.name = name; return c;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  await new Promise(r => server.listen(0, r)); const port = server.address().port;
  const A = client(port, 'Alice'), B = client(port, 'Bruno<script>');
  await Promise.all([A.open, B.open]);
  A.send({ t: 'hello', name: 'Alice' }); B.send({ t: 'hello', name: 'Bruno<script>' });
  await A.wait(m => m.t === 'welcome'); await B.wait(m => m.t === 'welcome');

  A.send({ t: 'create' }); const room = await A.wait(m => m.t === 'room');
  assert.strictEqual(room.code.length, 4); assert.strictEqual(room.you.team, 'blue');
  B.send({ t: 'join', code: 'ZZZZ' }); assert.strictEqual((await B.wait(m => m.t === 'err')).msg, 'Sala não encontrada.');
  B.send({ t: 'join', code: room.code });
  const jb = await B.wait(m => m.t === 'room' && m.you.team); assert.strictEqual(jb.you.team, 'blue', 'amigos entram no mesmo time');
  B.send({ t: 'team', team: 'red' });
  const rb = await B.wait(m => m.t === 'room' && m.you.team === 'red');
  assert.strictEqual(rb.you.team, 'red'); assert.strictEqual(rb.slots.red[0].name, 'Brunoscript'); // nome sanitizado
  console.log('ok lobby: sala', room.code, '| Bruno entrou no azul e trocou para o vermelho (nome limpo:', rb.slots.red[0].name + ')');

  B.send({ t: 'start' }); await sleep(100); assert(!A.log.find(m => m.t === 'draft'), 'só o host pode iniciar');
  A.send({ t: 'start' });

  // seleção: vez da Alice (azul 0), depois do Bruno (vermelho 0), bots, bots, bots
  const dA = await A.wait(m => m.t === 'draft' && m.mine);
  assert.deepStrictEqual(dA.cur, { team: 'blue', idx: 0 });
  B.send({ t: 'lock', id: 'melee' }); await sleep(80);                       // fora da vez: ignorado
  assert(!A.log.find(m => m.t === 'draft' && m.picks.red[0]), 'pick fora da vez não pode valer');
  A.send({ t: 'sel', id: 'ranged' }); A.send({ t: 'lock', id: 'ranged' });
  const dB = await B.wait(m => m.t === 'draft' && m.mine);
  assert.deepStrictEqual(dB.picks.blue[0], 'ranged');
  B.send({ t: 'sel', id: 'mage' });                                           // não confirma: o tempo acaba e vale a prévia
  const match = await A.wait(m => m.t === 'match', 15000); await B.wait(m => m.t === 'match', 5000);
  const cls = id => match.slots.find(s => s.id === id).cls;
  assert.strictEqual(cls('b0'), 'ranged'); assert.strictEqual(cls('r0'), 'mage');
  for (const team of ['b', 'r']) assert.strictEqual(new Set([0, 1, 2].map(i => cls(team + i))).size, 3, 'sem repetir campeão no time ' + team);
  console.log('ok seleção:', match.slots.map(s => s.id + '=' + s.cls).join(' '), '| auto-pick por tempo esgotado funcionou');

  // partida: Alice manda andar; o servidor move e envia snapshots para os dois
  A.send({ t: 'move', x: -10, z: 5 }); A.send({ t: 'move', x: 'abc', z: null });  // o inválido é ignorado
  B.send({ t: 'move', x: 500, z: 500 });                                          // fora do mapa: limitado
  await sleep(3200);
  const last = c => c.log.filter(m => m.t === 'snap').pop().u.reduce((o, r) => (o[r[0]] = [r[1], r[2]], o), {});
  const sa = last(A), sb = last(B);
  assert(Math.hypot(sa.b0[0] + 10, sa.b0[1] - 5) < .1, 'b0 deve chegar em (-10,5): ' + sa.b0);
  assert(sb.r0[0] <= 38 + 1e-6 && sb.r0[1] <= 26 + 1e-6, 'r0 limitado aos limites do mapa: ' + sb.r0);
  assert.deepStrictEqual(sa, sb);
  const rate = A.log.filter(m => m.t === 'snap').length / 3.3;
  console.log('ok partida: b0 em', sa.b0, '| r0 em', sb.r0, '| ~' + Math.round(rate) + ' snapshots/s | ambos recebem o mesmo estado');
  console.log('TODOS OS TESTES PASSARAM'); process.exit(0);
})().catch(e => { console.error('FALHOU:', e.message); process.exit(1); });
