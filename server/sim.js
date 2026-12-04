'use strict';
// Simulação autoritativa da partida. Etapa 1: heróis andando pelo mapa.
// As próximas etapas portam para cá: ataques, habilidades, minions, torres, níveis e visão.
const BW = 40, BH = 28;                                   // metade da largura/altura da arena (igual ao cliente)
const SPEED = { ranged: 8.5, melee: 9, mage: 8.5 };       // unidades por segundo
const spawn = (team, i) => ({ x: team === 'blue' ? -28 : 28, z: (i - 1) * 5 });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

class Sim {
  constructor(slots) {
    this.n = 0;
    this.units = slots.map(s => ({
      id: s.id, team: s.team, idx: s.idx, cls: s.cls, human: s.human,
      ...spawn(s.team, s.idx), dest: null, speed: SPEED[s.cls] || 8.5, hp: 100, max: 100
    }));
    this.byId = new Map(this.units.map(u => [u.id, u]));
  }
  // comandos vindos dos jogadores (sempre validados aqui: o cliente nunca é confiável)
  input(id, c) {
    const u = this.byId.get(id); if (!u || !c) return;
    if (c.t === 'move' && Number.isFinite(c.x) && Number.isFinite(c.z))
      u.dest = { x: clamp(c.x, -BW + 2, BW - 2), z: clamp(c.z, -BH + 2, BH - 2) };
  }
  step(dt) {
    for (const u of this.units) {
      if (!u.dest) continue;
      const dx = u.dest.x - u.x, dz = u.dest.z - u.z, d = Math.hypot(dx, dz), st = u.speed * dt;
      if (d <= st) { u.x = u.dest.x; u.z = u.dest.z; u.dest = null; }
      else { u.x += dx / d * st; u.z += dz / d * st; }
    }
  }
  snapshot() {
    return { t: 'snap', n: ++this.n, u: this.units.map(u => [u.id, +u.x.toFixed(2), +u.z.toFixed(2)]) };
  }
}
module.exports = { Sim, BW, BH };
