// Online rooms. The server owns health, kills, score, flags and the clock; each browser owns its own movement and aim.
// Holdout's enemy waves are simulated in the room leader's browser and relayed like everything else.
'use strict';
const crypto = require('crypto');
const MODES = { ffa: [10, 20, 30], tdm: [15, 30, 75], dom: [50, 100, 150], survival: [0] };
const MAPS = ['harbour', 'yard'], MAX = 10, TICK = 50, GRACE = 60000, RESPAWN = 2700;
const now = () => performance.now();
const num = (v, a, b) => (typeof v === 'number' && isFinite(v) ? Math.min(b, Math.max(a, v)) : a);
const clean = (s, n) => String(s || '').replace(/[^\p{L}\p{N} _.\-!?',:()]/gu, '').replace(/\s+/g, ' ').trim().slice(0, n);

class Player {
  constructor(id, name) { this.id = id; this.name = name; this.team = 0; this.token = crypto.randomBytes(12).toString('hex'); this.ws = null; this.ready = false; this.gone = 0; this.ping = 0; this.reset(); }
  reset() { this.k = this.d = this.a = this.score = 0; this.hp = 0; this.alive = false; this.out = false; this.diedAt = -1e9; this.hurtAt = -1e9; this.prot = 0; this.dmg = {}; this.st = null; this.streak = 0; this.wep = 0; }
  send(o) { if (this.ws && this.ws.readyState === 1 && this.ws.bufferedAmount < 2e6) this.ws.send(typeof o === 'string' ? o : JSON.stringify(o)); }
}

class Room {
  constructor(code, drop) { this.code = code; this.drop = drop; this.players = new Map(); this.nid = 1; this.leader = 0; this.set = { mode: 'tdm', map: 'yard', limit: 15, mins: 10, diff: 1 }; this.phase = 'lobby'; this.emptyAt = 0; this.timer = setInterval(() => { try { this.tick(); } catch (e) { console.error(e); } }, TICK); this.last = now(); this.clear(); }
  clear() { this.score = [0, 0]; this.left = 0; this.flags = null; this.domT = 0; this.bots = []; this.rows = []; this.sv = [0, 0, 0]; this.lives = 0; this.sbT = 0; this.panes = new Set(); this.barrels = new Set(); }
  all(o, not) { const s = JSON.stringify(o); for (const p of this.players.values()) if (p.id !== not) p.send(s); }
  here() { return [...this.players.values()].filter(p => p.ws); }
  info() { return { t: 'room', code: this.code, leader: this.leader, phase: this.phase, set: this.set, players: [...this.players.values()].map(p => ({ id: p.id, name: p.name, team: p.team, on: !!p.ws, ready: p.ready })) }; }
  sync() { this.all(this.info()); }

  join(ws, m) {
    let p = m.token && [...this.players.values()].find(q => q.token === m.token), back = !!p;
    if (!p) {
      if (this.players.size >= MAX) return { err: 'That room is full (' + MAX + ' players).' };
      let name = clean(m.name, 14) || 'PLAYER', n = 2; const base = name; while ([...this.players.values()].some(q => q.name === name)) name = base.slice(0, 12) + ' ' + n++;
      p = new Player(this.nid++, name); const c = [0, 0]; for (const q of this.players.values()) c[q.team]++; p.team = c[1] < c[0] ? 1 : 0; this.players.set(p.id, p);
    } else if (p.ws && p.ws !== ws) { p.ws.room = null; p.ws.close(4001); }
    p.ws = ws; p.gone = 0; p.ready = this.phase !== 'load'; ws.room = this; ws.player = p; if (!this.players.has(this.leader) || !this.players.get(this.leader).ws && !this.players.get(this.leader).gone) this.leader = p.id;
    p.send({ t: 'you', id: p.id, token: p.token, code: this.code }); if (this.phase !== 'live') p.alive = false; this.sync();
    if (this.phase === 'load') p.send({ t: 'load', map: this.set.map });
    if (this.phase === 'live') { if (back && p.alive) { p.alive = false; p.diedAt = -1e9; this.all({ t: 'gone', id: p.id }, p.id); } this.all({ t: 'add', p: this.row(p) }, p.id); p.send(this.startMsg()); }
    return { p };
  }
  leave(p, really) {
    if (!p) return; p.ws = null; p.gone = now(); if (p.alive) p.alive = false; if (this.phase === 'live') this.all({ t: 'gone', id: p.id });
    if (really || this.phase === 'lobby') this.remove(p); else { if (this.phase === 'live' && this.leader === p.id) this.lead(); this.sync(); this.checkOut(); }
  }
  remove(p) { if (!this.players.delete(p.id)) return; if (this.leader === p.id) this.lead(); this.sync(); this.checkOut(); }
  lead() { const q = this.here()[0]; if (q) { this.leader = q.id; if (this.phase === 'live') { this.rows = []; this.bots = []; q.send({ t: 'sim' }); } } }
  row(p) { return { id: p.id, name: p.name, team: this.set.mode === 'survival' ? 0 : p.team, k: p.k, d: p.d, a: p.a, score: p.score, alive: p.alive, out: p.out, st: p.st, on: !!p.ws }; }
  startMsg() { return { t: 'start', set: this.set, leader: this.leader, pre: Math.max(0, (this.preEnd - now()) / 1000), left: this.left, score: this.score, seed: this.seed, players: [...this.players.values()].map(p => this.row(p)), bots: this.bots, sv: this.sv, lives: this.lives, panes: [...this.panes], barrels: [...this.barrels] }; }

  start() {
    if (this.phase === 'load' || this.phase === 'live') return; this.phase = 'load'; this.loadEnd = now() + GRACE; for (const p of this.players.values()) { p.reset(); p.ready = false; } this.clear(); this.sync(); this.all({ t: 'load', map: this.set.map });
  }
  begin() {
    this.phase = 'live'; this.preEnd = now() + 3600; this.left = this.set.mode === 'survival' ? 0 : this.set.mins * 60; this.seed = Math.random() * 1e9 | 0; this.lives = this.set.mode === 'survival' ? 1 + this.here().length : 0; this.last = now(); this.sync();
    if (!this.players.get(this.leader) || !this.players.get(this.leader).ws) { const q = this.here()[0]; if (q) this.leader = q.id; } this.all(this.startMsg());
  }
  end() { if (this.phase !== 'live') return; this.board(); this.snap(); this.phase = 'lobby'; this.all({ t: 'end' }); for (const p of [...this.players.values()]) if (!p.ws) this.players.delete(p.id); this.sync(); }
  board() { this.all({ t: 'sb', r: [...this.players.values()].map(p => [p.id, p.k, p.d, p.a, p.score, p.ping]) }); }
  snap() {
    const m = { t: 's', n: Math.round(now()), l: +this.left.toFixed(2), sc: this.score, p: [] }; for (const p of this.players.values()) if (p.alive && p.st) m.p.push([p.id, Math.ceil(p.hp), p.st]);
    if (this.flags) m.f = this.flags.map(f => [f.owner, +f.prog.toFixed(3), f.capTeam, f.contested ? 1 : 0]); if (this.set.mode === 'survival') { m.b = this.rows; m.sv = this.sv; m.lv = this.lives; } this.all(m);
  }

  tick() {
    const t = now(), dt = Math.min(0.5, (t - this.last) / 1000); this.last = t; const here = this.here();
    for (const p of [...this.players.values()]) if (!p.ws && p.gone && t - p.gone > GRACE) this.remove(p);
    if (!here.length) { if (!this.emptyAt) this.emptyAt = t; else if (t - this.emptyAt > GRACE) { clearInterval(this.timer); this.drop(this.code); } return; } this.emptyAt = 0;
    if (this.phase === 'load') { const wait = [...this.players.values()].some(p => !p.ready); if ((!wait || t > this.loadEnd) && here.length) this.begin(); return; }
    if (this.phase !== 'live') return; const live = t >= this.preEnd, sv = this.set.mode === 'survival';
    for (const p of this.players.values()) if (p.alive && p.hp < this.maxHp() && t - p.hurtAt > (sv ? 3800 : 4600)) { p.hp = Math.min(this.maxHp(), p.hp + 34 * dt); if (p.hp >= this.maxHp()) p.dmg = {}; }
    if (live && this.set.mode === 'dom' && this.flags) this.dom(dt);
    if (live && !sv) { this.left = Math.max(0, this.left - dt); const top = this.set.mode === 'ffa' ? Math.max(0, ...[...this.players.values()].map(p => p.k)) : Math.max(...this.score); if (this.left <= 0 || top >= this.set.limit) return this.end(); }
    this.snap(); if ((this.sbT -= dt) <= 0) { this.sbT = 1; this.board(); }
  }
  maxHp() { return this.set.mode === 'survival' ? 150 : 100; }
  dom(dt) {
    for (const f of this.flags) {
      const n = [0, 0], on = []; for (const p of this.players.values()) if (p.alive && p.st && Math.abs(p.st[1] - f.y) < 2.4 && Math.hypot(p.st[0] - f.x, p.st[2] - f.z) < f.r) { n[p.team]++; on.push(p); }
      f.contested = n[0] > 0 && n[1] > 0; const t = n[0] && !n[1] ? 0 : n[1] && !n[0] ? 1 : -1;
      if (t >= 0 && t !== f.owner) {
        if (f.capTeam !== t) { f.prog -= dt * 0.5; if (f.prog <= 0) { f.capTeam = t; f.prog = 0; } }
        else { f.prog += dt * (0.10 + 0.05 * Math.min(3, n[t])); if (f.prog >= 1) { const old = f.owner; f.owner = t; f.prog = 0; f.capTeam = -1; for (const p of on) { p.score += 150; p.send({ t: 'award', n: 150, s: old >= 0 ? 'POSITION TAKEN' : 'POSITION CAPTURED' }); } } }
      } else if (!f.contested) { f.prog = Math.max(0, f.prog - dt * (t < 0 ? 0.12 : 0.4)); if (!f.prog) f.capTeam = -1; }
    }
    this.domT += dt; if (this.domT >= 3) { this.domT -= 3; for (const f of this.flags) if (f.owner >= 0) this.score[f.owner] = Math.min(this.set.limit, this.score[f.owner] + 1); }
  }

  // ---------------------------------------------------------------- damage
  hurt(v, n, a, bot, i) { // a: attacking player or null, bot: id of an attacking wave enemy
    const t = now(); if (!v.alive || t < this.preEnd) return; if (a && a !== v && this.set.mode !== 'ffa' && (a.team === v.team || this.set.mode === 'survival')) return; if (v.prot > t) n *= 0.15;
    v.hp -= n; v.hurtAt = t; if (a && a !== v) v.dmg[a.id] = (v.dmg[a.id] || 0) + n; const by = bot || (a ? a.id : 0); v.send({ t: 'hurt', n, by, hp: Math.max(0, v.hp), i }); if (v.hp > 0) return;
    v.alive = false; v.hp = 0; v.d++; v.diedAt = t; const was = v.streak; v.streak = 0;
    if (a && a !== v) { a.k++; a.streak++; a.score += 100; if (this.set.mode === 'tdm') this.score[a.team]++; } else if (!bot && this.set.mode === 'tdm') this.score[1 - v.team]++;
    this.assists(v.dmg, a, v); v.dmg = {}; let back = true; if (this.set.mode === 'survival') { if (this.lives > 0) this.lives--; else { v.out = true; back = false; } }
    this.all({ t: 'kill', v: v.id, a: by, i, st: was, back }); this.checkOut();
  }
  assists(dmg, a, v) { if (this.set.mode === 'ffa') return; for (const id in dmg) { const q = this.players.get(+id); if (q && q !== a && q !== v && dmg[id] > 24) { q.a++; q.score += 25; q.send({ t: 'award', n: 25, s: 'ASSIST' }); } } }
  checkOut() { if (this.phase !== 'live' || this.set.mode !== 'survival') return; const h = this.here(); if (h.length && h.every(p => p.out)) setTimeout(() => this.end(), 1200); }
  info2(i) { i = i && typeof i === 'object' ? i : {}; const o = { zone: ['head', 'body', 'limb'].includes(i.zone) ? i.zone : null, wep: clean(i.wep, 12), explosive: !!i.explosive, melee: !!i.melee }; for (const k of ['x', 'y', 'z', 'dx', 'dy', 'dz', 'dist', 'power']) o[k] = num(i[k], k === 'power' ? 0 : -200, 200); return o; }

  // ---------------------------------------------------------------- messages
  msg(p, m) {
    const live = this.phase === 'live', lead = p.id === this.leader;
    switch (m.t) {
      case 'p': if (live && Array.isArray(m.s) && m.s.length === 13 && m.s.every(v => typeof v === 'number' && isFinite(v))) { p.st = m.s; p.ping = num(m.g, 0, 999) | 0; } break;
      case 'e': if (live && m.e) { delete m.t; const o = Object.assign({}, m, { t: 'e', f: p.id }); if (m.b && !lead) return; if (m.e === 'f' && !m.b) p.prot = 0; if (m.e === 'pane') this.panes.add(num(m.i, 0, 999) | 0); if (m.e === 'boom' && m.bar >= 0) this.barrels.add(num(m.bar, 0, 99) | 0); this.all(o, p.id); } break;
      case 'hit': {
        if (!live) return; const n = num(m.n, 0, 999), i = this.info2(m.i); if (n <= 0) return; let a = p, bot = 0; if (m.b) { if (!lead || !(m.b >= 5000)) return; a = null; bot = m.b | 0; } else if (m.env) a = null;
        if (m.v >= 5000) { const s = this.players.get(this.leader); if (s && !bot) s.send({ t: 'bhit', v: m.v, n, a: p.id, i }); return; }
        const v = this.players.get(m.v); if (!v || (!a && !bot && v !== p)) return; if (a && !p.alive && now() - p.diedAt > 9000) return; this.hurt(v, n, a, bot, i); break;
      }
      case 'bkill': {
        if (!live || !lead) return; const a = this.players.get(m.a); this.rows = this.rows.filter(r => r[0] !== m.v); if (a) { a.k++; a.streak++; a.score += 100; } this.score[0]++; const dmg = {}; for (const k in m.dmg || {}) if (this.players.has(+k)) dmg[k] = num(m.dmg[k], 0, 1e4); this.assists(dmg, a, null); this.all({ t: 'kill', v: m.v, a: a ? a.id : 0, i: this.info2(m.i), st: 0 }); break;
      }
      case 'spawn': {
        if (!live || p.alive || p.out || now() - p.diedAt < RESPAWN) return; p.alive = true; p.hp = this.maxHp(); p.dmg = {}; p.prot = Math.max(now(), this.preEnd) + 2200; p.wep = num(m.w, 0, 20) | 0; p.st = [num(m.x, -62, 62), num(m.y, -2, 30), num(m.z, -44, 44), num(m.yaw, -7, 7), 0, 0, 0, 0, 0, -1, -1, 0, p.wep]; this.all({ t: 'spawn', id: p.id, st: p.st, hp: p.hp }); break;
      }
      case 'bonus': if (live) p.score += num(m.n, 0, 1000) | 0; break;
      case 'bots': if (live && lead && Array.isArray(m.r) && m.r.length < 40) { this.rows = m.r; if (Array.isArray(m.sv)) this.sv = m.sv.slice(0, 3).map(v => num(v, 0, 999)); } break;
      case 'bros': if (live && lead && Array.isArray(m.r) && m.r.length < 80) { this.bots = m.r; this.all({ t: 'bros', r: m.r }, p.id); } break;
      case 'clear': if (live && lead) { const up = m.w % 3 === 0 && this.lives < 2 + this.here().length; if (up) this.lives++; for (const q of this.players.values()) { q.out = false; if (q.alive) q.hp = this.maxHp(); q.score += 250 + (m.w | 0) * 100; } this.all({ t: 'clear', w: m.w | 0, up }); } break;
      case 'flags': if (live && lead && !this.flags && this.set.mode === 'dom' && Array.isArray(m.r)) this.flags = m.r.slice(0, 3).map(f => ({ x: num(f[0], -62, 62), z: num(f[1], -44, 44), y: num(f[2], -2, 20), r: num(f[3], 2, 8), owner: -1, prog: 0, capTeam: -1, contested: false })); break;
      case 'ready': p.ready = true; if (this.phase === 'load') this.sync(); break;
      case 'chat': { const s = clean(m.s, 120); if (s && now() - (p.chatT || -1e9) > 400) { p.chatT = now(); this.all({ t: 'chat', id: p.id, name: p.name, s }); } break; }
      case 'team': if (this.phase === 'lobby' && (m.n === 0 || m.n === 1)) { p.team = m.n; this.sync(); } break;
      case 'name': if (this.phase === 'lobby') { const n = clean(m.s, 14); if (n && ![...this.players.values()].some(q => q !== p && q.name === n)) { p.name = n; this.sync(); } } break;
      case 'set': if (lead && this.phase === 'lobby' && m.o) { const s = this.set, o = m.o; if (MODES[o.mode] && o.mode !== s.mode) { s.mode = o.mode; s.limit = MODES[o.mode][o.mode === 'dom' ? 1 : 0]; } if (MAPS.includes(o.map)) s.map = o.map; if (MODES[s.mode].includes(o.limit)) s.limit = o.limit; if ([5, 10, 15].includes(o.mins)) s.mins = o.mins; if ([0, 1, 2, 3].includes(o.diff)) s.diff = o.diff; this.sync(); } break;
      case 'go': if (lead) this.start(); break;
    }
  }
}

function attach(server, WebSocketServer) {
  const rooms = new Map(), wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024, perMessageDeflate: { threshold: 700, zlibDeflateOptions: { level: 1 }, concurrencyLimit: 4 } });
  const code = () => { const A = 'ABCDEFGHJKMNPQRSTUVWXYZ'; let c; do { c = Array.from({ length: 4 }, () => A[crypto.randomInt(A.length)]).join(''); } while (rooms.has(c)); return c; };
  wss.on('connection', ws => {
    ws.ok = true; ws.room = null; ws.on('pong', () => { ws.ok = true; }); ws.on('error', () => {});
    ws.on('message', data => {
      let m; try { m = JSON.parse(data); } catch (e) { return; } if (!m || typeof m.t !== 'string') return;
      try {
        if (m.t === 'ping') return ws.send(JSON.stringify({ t: 'pong', c: m.c }));
        if (m.t === 'create' && !ws.room) { if (rooms.size >= 200) return ws.send('{"t":"err","s":"The server is full, try again later."}'); const c = code(), r = new Room(c, k => rooms.delete(k)); rooms.set(c, r); r.join(ws, m); return; }
        if (m.t === 'join' && !ws.room) { const r = rooms.get(String(m.code || '').toUpperCase()); if (!r) return ws.send(JSON.stringify({ t: 'err', gone: 1, s: 'No room with that code. It may have closed.' })); const q = r.join(ws, m); if (q.err) ws.send(JSON.stringify({ t: 'err', s: q.err })); return; }
        if (m.t === 'leave' && ws.room) { const r = ws.room; ws.room = null; r.leave(ws.player, true); return; }
        if (ws.room) ws.room.msg(ws.player, m);
      } catch (e) { console.error(e); }
    });
    ws.on('close', () => { if (ws.room && ws.player.ws === ws) ws.room.leave(ws.player); ws.room = null; });
  });
  const beat = setInterval(() => { for (const ws of wss.clients) { if (!ws.ok) { ws.terminate(); continue; } ws.ok = false; ws.ping(); } }, 12000); wss.on('close', () => clearInterval(beat));
  return { rooms, wss };
}
module.exports = { attach };
