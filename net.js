// Online play: connection, lobby, chat and the soldiers other people control.
// Every browser sees itself as team 0 ("us"), so incoming teams are flipped where needed. The server (rooms.js) decides health, kills and score.
(function (BW) {
  'use strict';
  const U = BW.U, DELAY = 110, STATE_MS = 50, BOT = 5000;
  const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = s => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000, WL = Object.keys(BW.WEAPONS);
  const MODES = { ffa: ['Free for all', 'Everyone for themselves', [10, 20, 30], 'kills'], tdm: ['Team Deathmatch', 'Two teams, most kills wins', [15, 30, 75], 'kills'], dom: ['Domination', 'Hold A, B and C to score', [50, 100, 150], 'points'], survival: ['Holdout', 'Co-op against enemy waves', [0], ''] };
  const DIFF = ['Recruit', 'Regular', 'Hardened', 'Veteran'];

  // ------------------------------------------------------------------ a soldier driven by the network
  class Puppet {
    constructor(G, o) {
      Object.assign(this, { G, id: o.id, name: o.name, team: o.team, human: !!o.human, isPlayer: false, isBot: !o.human, puppet: true, kind: o.kind || 'normal', variant: o.variant || 0, maxHp: o.maxHp || 100, hp: 100, alive: false, hidden: true, wep: 'corvus', r: 0.33, h: 1.8, eye: 1.62, x: 0, y: -50, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, kills: 0, deaths: 0, assists: 0, score: 0, streak: 0, ping: 0, spawnProt: 0, lastShot: -99, blind: 0, grounded: true, dead: 0, buf: [], stepD: 0 });
      Object.assign(this, { byaw: 0, visY: 0, rcP: 0, ads: 0, face: 0, alert: 1, swapT: 0, reloading: false, relT: -1, airT: 0, throwT: -1, nadeKind: 'frag', meleeT: -1, turning: false, sprint: false, crouch: 0 });
      this.po = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, twist: 0, vx: 0, vz: 0, crouch: 0, aim: 0, reload: -1, air: false, sprint: false, throwP: -1, melee: 0 };
      this.body = new BW.Soldier(G.R.scene, this.team, this.variant); this.body.setGun(this.wep); this.body.group.visible = false;
    }
    hear() {} freeCover() {}
    hide() { if (this.body.rag) this.body.endRagdoll(); this.body.group.visible = false; this.alive = false; this.hidden = true; }
    dispose() { this.alive = false; this.body.dispose(); }
    push(t, s) { const b = this.buf; if (b.length && t <= b[b.length - 1].t) return; b.push({ t, s }); if (b.length > 40) b.shift(); }
    spawn(s) { if (this.body.rag) this.body.endRagdoll(); this.buf.length = 0; this.take(s, s, 0, 0); this.byaw = this.yaw; this.visY = this.y; this.stepD = 0; this.alive = true; this.hidden = false; this.streak = 0; this.blind = 0; this.dead = 0; this.dmgBy = null; this.body.group.visible = true; this.animate(0.016); }
    take(a, b, k, dt) {
      const px = this.x, pz = this.z, L = (i) => a[i] + (b[i] - a[i]) * k; this.x = L(0); this.y = L(1); this.z = L(2); this.yaw = a[3] + U.angDiff(a[3], b[3]) * k; this.pitch = L(4); this.vx = L(5); this.vz = L(6); this.crouch = L(7); const f = b[8] | 0; this.grounded = !(f & 1); this.airT = f & 1 ? this.airT + dt : 0; this.sprint = !!(f & 2); this.ads = f & 4 ? 1 : 0; this.face = this.sprint ? 0 : 1;
      this.reloading = b[9] >= 0; this.relT = b[9]; this.throwT = b[10]; this.meleeT = b[11] > 0 ? b[11] : -1; this.h = this.crouch > 0.5 ? 1.2 : 1.8; this.eye = this.crouch > 0.5 ? 1.06 : 1.62; const w = WL[b[12]]; const kn = !!(f & 8); if (w && w !== this.wep || kn !== !!this.knife) { this.wep = w || this.wep; this.knife = kn; if (kn) this.body.setKnife(); else this.body.setGun(this.wep); }
      if (dt && this.grounded && this.human) { this.stepD += Math.hypot(this.x - px, this.z - pz); const st = this.sprint ? 2.35 : this.crouch > 0.5 ? 1.25 : 1.75; if (this.stepD > st) { this.stepD = 0; const W = this.G.world; W.ground(this.x, this.z, 0.2, this.y + 0.3); const s = W.groundCol && W.groundCol.surf || 'concrete', kd = this.sprint ? 'run' : this.crouch > 0.5 ? 'crouch' : 'walk'; BW.A.step(s, this.x, this.y, this.z, false, kd); if (this.sprint) BW.FX.step(this.x, this.y, this.z, s, 0.6); if (kd !== 'crouch') this.G.noise(this.x, this.y + 0.3, this.z, this.sprint ? 15 : 9, this, 'step'); } }
    }
    update(dt) {
      if (!this.alive) { if (this.body.rag && !this.hidden) { this.body.updateRagdoll(dt, this.G.world); this.dead -= dt; if (this.dead < -9) this.hide(); } return; }
      this.blind = Math.max(0, this.blind - dt); this.spawnProt = Math.max(0, this.spawnProt - dt); const b = this.buf, t = BW.net.time() - DELAY; while (b.length > 2 && b[1].t <= t) b.shift();
      if (b.length === 1) this.take(b[0].s, b[0].s, 0, dt); else if (b.length) { const a = b[0], c = b[1]; this.take(a.s, c.s, U.clamp((t - a.t) / (c.t - a.t), 0, 1.25), dt); } this.animate(dt);
    }
    onHurt() {}
  }
  Puppet.prototype.animate = BW.Bot.prototype.animate; Puppet.prototype.onDeath = BW.Bot.prototype.onDeath;

  // ------------------------------------------------------------------ the match and the connection
  class Net {
    constructor(G, hud) {
      this.G = G; this.hud = hud; this.ws = null; this.live = false; this.sim = false; this.room = null; this.me = 0; this.open = false; this.off = null; this.ping = 0; this.lastState = 0; this.lastBots = 0; this.wasClosed = true; this.tries = 0; this.queue = []; this.typing = false; this.rosterSig = '';
      this._build(); setInterval(() => { if (this.ws && this.ws.readyState === 1) this.send({ t: 'ping', c: performance.now() }); }, 2000);
      // A hidden tab gets no animation frames. The leader's tab still has to run Holdout's waves, so a worker keeps time.
      try { const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),33)'], { type: 'text/javascript' }))); let last = performance.now(); w.onmessage = () => { const n = performance.now(), dt = Math.min(0.05, (n - last) / 1000); last = n; if (document.hidden && this.live) { try { this.G.update(dt); this.tick(); } catch (e) { console.error(e); } } }; } catch (e) { /* optional */ }
    }
    time() { return performance.now() + (this.off || 0); }
    send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
    ev(o) { o.t = 'e'; if (o.o) o.o = o.o.map(r3); if (o.d) o.d = o.d.map(v => Math.round(v * 1e5) / 1e5); this.send(o); }
    leader() { return !!this.room && this.room.leader === this.me; }
    squad() { return this.G.actors.filter(a => a.human).length; }
    rel(id, team) { if (id === this.me) return 0; const m = this.set.mode; return m === 'survival' ? 0 : m === 'ffa' ? 1 : team === this.team ? 0 : 1; }

    connect(first) {
      if (this.ws) { this.ws.onclose = null; this.ws.close(); } this.wasClosed = false; let ws; try { ws = this.ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws'); } catch (e) { return this.fail('Online play needs the game server. Start it with start.bat or "npm start".'); }
      ws.onopen = () => { this.send(first); }; ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (x) { return; } if (ws !== this.ws) return; try { this.on(m); } catch (x) { console.error(x.stack || x); } };
      ws.onclose = () => { if (ws !== this.ws) return; this.ws = null; const s = this.saved(); if (s && this.room) { this.status('Connection lost. Reconnecting\u2026'); if (this.live) this.hud.banner('RECONNECTING', 'Lost the server for a moment', '#ff4b3a', 3); this.retry(); } else this.fail(location.protocol === 'file:' ? 'Online play needs the game server, not the bare file. Use start.bat.' : 'Could not reach the game server. Try again in a moment.'); };
    }
    retry() { if (++this.tries > 12) { this.drop('Could not get back to the room. Join again with the same link.'); return; } setTimeout(() => { const s = this.saved(); if (!this.ws && s) this.connect({ t: 'join', code: s.code, token: s.token, name: this.name() }); }, Math.min(4000, 700 * this.tries)); }
    saved() { try { return JSON.parse(sessionStorage.getItem('bw_room')); } catch (e) { return null; } }
    save(o) { try { if (o) sessionStorage.setItem('bw_room', JSON.stringify(o)); else sessionStorage.removeItem('bw_room'); } catch (e) { /* private mode */ } }
    name() { return ($('#l-name').value || '').trim().slice(0, 14) || 'PLAYER'; }
    url(code) { const u = new URL(location.origin + location.pathname); if (code) u.searchParams.set('room', code); return u.href; }
    setUrl(code) { const u = new URL(this.url(code)); if (code) u.searchParams.set('map', BW.MAP); history.replaceState(null, '', u); }
    fail(s) { this.busy = false; this.status(s, true); this.paint(); }
    drop(s) { this.save(null); this.room = null; this.setUrl(''); if (this.ws) { this.ws.onclose = null; this.ws.close(); this.ws = null; } const was = this.live; this.offline(); if (was) this.G.quit(); this.show(); this.fail(s); }
    boot() { const q = new URLSearchParams(location.search).get('room'), s = this.saved(); if (!q) return; $('#l-code').value = q.toUpperCase().slice(0, 4); this.show(); if (s && s.code === q.toUpperCase()) { this.room = { code: s.code, players: [], set: {} }; this.status('Rejoining\u2026'); this.connect({ t: 'join', code: s.code, token: s.token, name: this.name() }); } else { this.paint(); this.status($('#l-name').value ? 'You\u2019re invited to room ' + q.toUpperCase() + '.' : 'Pick a name to join room ' + q.toUpperCase() + '.'); } }

    // ---------------------------------------------------------------- messages from the server
    on(m) {
      const G = this.G; switch (m.t) {
        case 'pong': this.ping = Math.round(performance.now() - m.c); break;
        case 'err': this.busy = false; if (m.gone && this.room) return this.drop('That room has closed.'); this.save(null); this.room = null; this.fail(m.s); break;
        case 'you': this.me = m.id; this.tries = 0; this.busy = false; this.save({ code: m.code, token: m.token }); this.setUrl(m.code); $('#l-code').value = m.code; this.status(''); break;
        case 'room': { const was = this.room && this.room.leader; this.room = m; if (this.live && was !== m.leader) this.sim = this.set.mode === 'survival' && this.leader(); this.paint(); if (G.state === 'over') this.endButtons(); break; }
        case 'load': if (m.map !== BW.MAP) { try { sessionStorage.setItem('bw_keep', '1'); } catch (e) { /* ignore */ } const u = new URL(this.url(this.room.code)); u.searchParams.set('map', m.map); this.ws.onclose = null; location.replace(u); return; } this.status('Waiting for everyone to load\u2026'); this.send({ t: 'ready' }); break;
        case 'start': this.start(m); break;
        case 's': if (this.live) this.snap(m); break;
        case 'spawn': if (this.live) this.spawned(m); break;
        case 'hurt': if (this.live) this.hurt(m); break;
        case 'kill': if (this.live) this.kill(m); break;
        case 'bhit': if (this.live && this.sim) { const t = G.actorById(m.v), a = G.actorById(m.a); if (t && a && !t.puppet) { this._claim = true; try { G.damage(t, m.n, a, m.i); } finally { this._claim = false; } } } break;
        case 'award': if (this.live) { G.player.score += m.n; BW.hud.popup(m.n, m.s); if (/^POS/.test(m.s)) BW.A.cue('capture'); } break;
        case 'sb': if (this.live) for (const r of m.r) { const a = G.actorById(r[0]); if (!a) continue; a.kills = r[1]; a.deaths = r[2]; a.assists = r[3]; a.ping = r[5]; if (a !== G.player) a.score = r[4]; } break;
        case 'add': if (this.live) { this.add(m.p); this.say(m.p.name + ' joined'); } break;
        case 'gone': if (this.live) { const a = G.actorById(m.id); if (a && a.puppet) { this.say(a.name + ' left'); this.remove(a); } } break;
        case 'sim': if (this.live && this.set.mode === 'survival') this.takeOver(); break;
        case 'bros': if (this.live) this.roster(m.r); break;
        case 'clear': if (this.live) this.waveClear(m); break;
        case 'e': if (this.live) this.remote(m); break;
        case 'end': if (this.live && !G.over) { G.left = Math.max(0, G.left); G._end(); } break;
        case 'chat': this.chat(m); break;
      }
    }

    // ---------------------------------------------------------------- match
    start(m) {
      const G = this.G, p = G.player, me = m.players.find(q => q.id === this.me); if (!me) return; BW.paused = false; this.closeChat(); this.set = m.set; this.team = me.team; this.off = null; this.live = false; const S = m.set, sv = S.mode === 'survival'; G._setup(S.mode, S.diff); G.mode = S.mode; G.nid = BOT; this.live = true; this.sim = sv && m.leader === this.me; this.rosterSig = '';
      G.attract = false; G.opt = { mode: S.mode, diff: S.diff, loadout: this.hud.setup.loadout }; p.id = this.me; p.name = me.name; p.team = 0; p.kills = me.k; p.deaths = me.d; p.assists = me.a; p.score = me.score; p.streak = 0; p.loadout = this.hud.setup.loadout; p.maxHp = sv ? 150 : 100; G.canBack = !me.out; G.lives = m.lives; G.stats = p.stats = { shots: 0, hits: 0, heads: 0, best: 0, taken: 0, t0: 0, xp: 0 }; G.medals = {}; G.multi = 0; G.multiT = -9; G.S.streaks.forEach(s => { s.have = 0; s.active = false; }); G.actors.push(p); this.rd = [];
      for (const q of m.players) if (q.id !== this.me && q.on) this.add(q); G.limit = S.limit; G.left = m.left; this.scores(m.score); G.names = ['VIPER', 'KESTREL', 'GRIMM', 'JACKAL', 'MORROW', 'TALON', 'CINDER', 'HAVOC', 'WRAITH', 'RIPTIDE', 'SABLE', 'ONYX'];
      for (const i of m.panes) { const c = this.pane(i); if (c) { c.broken = true; c.flags = 0; BW.breakPane(i); } } for (const i of m.barrels) { G.barrelHp[i] = -1e6; if (BW.breakBarrel) BW.breakBarrel(i); }
      if (sv) { G.wave = m.sv[0]; G.enemiesLeft = m.sv[1]; G.waveT = m.sv[0] ? m.sv[2] : 5; if (!this.sim) this.roster(m.bots); else if (m.sv[0]) this.takeOver(); }
      if (S.mode === 'dom' && this.leader()) this.send({ t: 'flags', r: G.flags.map(f => [f.x, f.z, f.y, f.r]) }); this.flagWas = G.flags.map(() => -1);
      G.state = m.pre > 0 ? 'pre' : 'live'; G.preT = m.pre; G.preN = Math.ceil(m.pre) + 1; G.playing = true; G.waitT = 0; this.hide(); BW.hud.reset(); BW.hud.show('game'); G.inp.capture(); BW.A.music('match'); BW.A.cue('spawn'); BW.hud.banner(BW.MODES[S.mode].name, sv ? 'Survive together' : S.mode === 'dom' ? 'Capture and hold A, B and C' : 'First ' + (S.mode === 'ffa' ? 'player' : 'team') + ' to ' + S.limit + ' eliminations', '#ffb545', 3.2);
      // everyone works out their own starting place from the same shuffled list
      p.alive = false; if (me.out) { this.hud.show('death'); return; } if (G.state === 'live') { const s = BW.pickSpawn(G, 0, p); if (s) this.spawn(s); return; }
      const side = sv ? 0 : me.team, ffa = S.mode === 'ffa', list = this.shuffle(G.L.spawns.filter(s => ffa || s.team === side), m.seed), order = m.players.filter(q => ffa || sv || q.team === side).map(q => q.id), s = this.spread(list, order.length)[order.indexOf(this.me)]; this.spawn({ x: s.x, y: G.world.ground(s.x, s.z, 0.3, 1.2), z: s.z, yaw: s.yaw });
    }
    shuffle(a, seed) { const r = U.rng(seed); a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = r() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; }
    // Starting places as far from each other as the list allows, so nobody opens a free-for-all next to an enemy.
    spread(list, n) { const out = [list[0]]; while (out.length < n && out.length < list.length) { let best = null, bd = -1; for (const s of list) { if (out.includes(s)) continue; const d = Math.min(...out.map(o => Math.hypot(o.x - s.x, o.z - s.z))); if (d > bd) { bd = d; best = s; } } out.push(best); } while (out.length < n) out.push(list[out.length % list.length]); return out; }
    pane(i) { const p = this.G.L.panes[i]; return p && (p.col || p); }
    add(q) { const G = this.G, old = G.actorById(q.id); if (old && old !== G.player) this.remove(old); const a = new Puppet(G, { id: q.id, name: q.name, human: true, team: this.rel(q.id, q.team), variant: q.id, maxHp: G.player.maxHp }); a.kills = q.k; a.deaths = q.d; a.assists = q.a; a.score = q.score; G.bots.push(a); G.actors.push(a); if (q.alive && q.st) a.spawn(q.st); return a; }
    remove(a) { const G = this.G; a.dispose(); for (const L of [G.bots, G.actors]) { const i = L.indexOf(a); if (i >= 0) L.splice(i, 1); } if (this.rd) this.rd = this.rd.filter(d => { if (d.p !== a) return true; this.endDrone(d); return false; }); if (G.lastKiller === a) G.lastKiller = null; }
    spawn(s) { const l = BW.LOADOUTS.find(q => q.id === this.G.player.loadout) || BW.LOADOUTS[0]; this.send({ t: 'spawn', x: s.x, y: s.y, z: s.z, yaw: U.angDiff(0, s.yaw), w: WL.indexOf(l.prim) }); }
    spawned(m) {
      const G = this.G; if (m.id === this.me) { const p = G.player, s = m.st; p.spawn({ x: s[0], y: s[1], z: s[2], yaw: s[3] }, p.loadout); p.hp = m.hp; if (this.hud.screen === 'death') BW.hud.show('game'); BW.A.cue('spawn'); G.R.lumReset = true; if (this.hud.screen === 'game' && !G.inp.on && !this.typing) G.inp.capture(); return; }
      const a = G.actorById(m.id); if (a) { a.spawn(m.st); a.hp = m.hp; a.spawnProt = 2.2; }
    }
    scores(sc) { const G = this.G, md = this.set.mode; if (md === 'ffa') { G.score[0] = G.player.kills; G.score[1] = Math.max(0, ...G.actors.filter(a => a !== G.player && a.human).map(a => a.kills)); } else if (md === 'survival') { G.score[0] = sc[0]; G.score[1] = 0; } else { G.score[0] = sc[this.team]; G.score[1] = sc[1 - this.team]; } }
    snap(m) {
      const G = this.G, now = performance.now(), o = m.n - now; if (this.off === null || o > this.off || Math.abs(o - this.off) > 600) this.off = o; else this.off += (o - this.off) * 0.004; // the fastest packet is the best clock; drift slowly otherwise
      this.scores(m.sc); if (!G.over) G.left = m.l; for (const r of m.p) { if (r[0] === this.me) { if (G.player.alive) G.player.hp = r[1]; continue; } const a = G.actorById(r[0]); if (a) { a.hp = r[1]; if (a.alive) a.push(m.n, r[2]); } }
      if (m.f) m.f.forEach((f, i) => { const g = G.flags[i]; if (!g) return; const flip = t => t < 0 ? -1 : t === this.team ? 0 : 1, own = flip(f[0]), ct = flip(f[2]); if (f[1] >= 0.03 && g.prog < 0.03 && own === 0 && ct === 1) { BW.A.cue('lost'); BW.A.say('They are taking ' + g.id + '.'); } if (own !== g.owner && own >= 0) { BW.A.cue(own === 0 ? 'capture' : 'lost'); BW.A.say(own === 0 ? 'We captured ' + g.id + '.' : 'We lost ' + g.id + '.'); BW.hud.banner(own === 0 ? 'POSITION SECURED' : 'POSITION LOST', 'Objective ' + g.id, own === 0 ? '#4fb4ff' : '#ff4b3a', 2); } g.owner = own; g.prog = f[1]; g.capTeam = ct; g.contested = !!f[3]; });
      if (m.sv) { G.lives = m.lv; if (!this.sim) { const [w, n, t] = m.sv; if (w > G.wave) { BW.A.cue('wave'); BW.A.say('Wave ' + w + '.'); BW.hud.banner('WAVE ' + w, w % 3 === 0 ? 'Heavy units inbound' : n + ' hostiles', '#ff4b3a', 3); } G.wave = w; G.enemiesLeft = n; G.waveT = t; const seen = new Set(); for (const r of m.b) { const a = G.actorById(r[0]); if (!a || !a.puppet) continue; seen.add(a); if (!a.alive) { if (a.killedAt && now - a.killedAt < 600) continue; a.spawn(r[1]); } a.push(m.n, r[1]); } for (const a of G.bots) if (a.isBot && a.alive && !seen.has(a)) a.hide(); } }
    }
    // Runs once per frame while a match is live.
    tick() {
      const G = this.G, p = G.player, now = performance.now(); this.drones(1 / 60); if (G.over) return;
      if (now - this.lastState > STATE_MS) { this.lastState = now; if (p.alive) this.send({ t: 'p', g: this.ping, s: [r2(p.x), r2(p.y), r2(p.z), r3(U.angDiff(0, p.yaw)), r3(p.pitch + p.rec), r2(p.vx), r2(p.vz), p.crouch || p.sliding > 0 ? 1 : 0, (p.grounded ? 0 : 1) | (p.sprinting ? 2 : 0) | (p.ads > 0.4 ? 4 : 0) | (p.knife ? 8 : 0), p.reloading ? r2(p.rl.kind === 'shell' ? 0.4 : U.clamp(p.rl.p, 0, 0.99)) : -1, p.throwT >= 0 ? r2(p.throwT) : p.cook ? 0 : -1, p.meleeT > 0 ? r2(U.clamp(1 - p.meleeT, 0.01, 0.99)) : 0, WL.indexOf(p.wep)] }); }
      if (this.sim && now - this.lastBots > 66) {
        this.lastBots = now; const L = G.bots.filter(b => !b.puppet), sig = L.map(b => b.id).join(); if (sig !== this.rosterSig) { this.rosterSig = sig; this.send({ t: 'bros', r: L.map(b => [b.id, b.name, b.variant, b.kind, b.maxHp]) }); }
        this.send({ t: 'bots', sv: [G.wave | 0, G.enemiesLeft | 0, r2(Math.max(0, G.waveT))], r: L.filter(b => b.alive).map(b => [b.id, [r2(b.x), r2(b.y), r2(b.z), r3(U.angDiff(0, b.yaw)), r3(b.pitch), r2(b.vx), r2(b.vz), r2(b.crouch), (b.grounded ? 0 : 1) | (b.sprint ? 2 : 0) | (b.ads || b.face === 1 ? 4 : 0), b.reloading ? r2(U.clamp(b.relT, 0, 0.99)) : -1, b.throwT >= 0 ? r2(b.throwT) : -1, b.meleeT >= 0 ? r2(b.meleeT) : 0, WL.indexOf(b.wep)]]) });
      }
    }
    // ---------------------------------------------------------------- what this browser decides
    owns(a) { return !!a && (a === this.G.player || (a.isBot && !a.puppet)); }
    shot(a, x, y, z, dx, dy, dz) { this.ev({ e: 'f', w: WL.indexOf(a.wep), o: [x, y, z], d: [dx, dy, dz], b: a.isPlayer ? 0 : a.id }); }
    // Returns true when the hit was handed to the server (or belongs to somebody else's browser).
    damage(t, n, a, info) {
      const G = this.G, me = G.player; if (G._replay) return true; const env = !a, mine = this._claim || this.owns(a) || (env && (t === me || (t.isBot && !t.puppet))); if (!mine) return true;
      const i = {}; for (const k of ['zone', 'wep', 'explosive', 'melee', 'x', 'y', 'z', 'dx', 'dy', 'dz', 'dist', 'power']) if (info[k] !== undefined) i[k] = typeof info[k] === 'number' ? r2(info[k]) : info[k]; const head = i.zone === 'head';
      if (t.human || t.puppet) { if (a === me && t !== me) { BW.hud.hit(head ? 'head' : 'body'); BW.A.hit(head ? 'head' : 'body'); } this.send({ t: 'hit', v: t.id, n: r2(n), i, b: a && a.isBot ? a.id : 0, env: env ? 1 : 0 }); return true; }
      // a wave enemy this browser simulates
      if (a === me) { BW.hud.hit(head ? 'head' : 'body'); BW.A.hit(head ? 'head' : 'body'); } t.hp -= n; if (a) { t.dmgBy = t.dmgBy || {}; t.dmgBy[a.id] = (t.dmgBy[a.id] || 0) + n; } t.onHurt(n, a, info); if (t.hp > 0) return true;
      t.hp = 0; t.alive = false; t.dead = 0; t.freeCover(); this.send({ t: 'bkill', v: t.id, a: a ? a.id : 0, i, dmg: t.dmgBy || {} }); t.dmgBy = null; return true;
    }
    boom(x, y, z, r, a, kind, bar) { this.ev({ e: 'boom', x: r2(x), y: r2(y), z: r2(z), r, k: kind, bar: bar === undefined ? -1 : bar, b: a && !a.isPlayer && this.owns(a) ? a.id : 0 }); }
    cleared(w) { this.send({ t: 'clear', w }); }
    died() { const h = this.hud; if (!this.G.canBack) { h.d.a.textContent = 'Out until your squad clears the wave'; h._dw = -1; } if (this.menu) h.show('pause'); else this.G.inp.on || this.G.inp.capture(); }

    // ---------------------------------------------------------------- what the server says happened
    hurt(m) { const G = this.G, p = G.player; if (!p.alive) return; p.hp = m.hp; const a = m.by ? G.actorById(m.by) : p; p.onHurt(m.n, a === p ? null : a, m.i); }
    kill(m) {
      const G = this.G, p = G.player, v = G.actorById(m.v), a = m.a ? G.actorById(m.a) : null, i = m.i || {}, me = a === p, self = a === v; if (!v) return; v.hp = 0; v.deaths++; v.streak = 0; v.alive = false; v.dead = 0; v.killedAt = performance.now(); if (v === p) G.canBack = m.back !== false;
      v.onDeath(a, i); G.drop(v); if (a && !self) { a.kills++; a.streak++; if (me) a.score += 100; } BW.hud.feed({ killer: a && !self ? (me ? 'YOU' : a.name) : '', kTeam: a ? a.team : -1, victim: v === p ? 'YOU' : v.name, vTeam: v.team, wep: i.wep || '', head: i.zone === 'head', me: me || v === p });
      if (me && !self) { BW.hud.hit('kill'); BW.A.hit('kill'); const s0 = p.score; G._myKill(v, i, i.zone === 'head', m.st || 0); if (p.score > s0) this.send({ t: 'bonus', n: p.score - s0 }); }
    }
    remote(m) {
      const G = this.G, a = G.actorById(m.b || m.f), nums = L => Array.isArray(L) && L.every(v => typeof v === 'number' && isFinite(v)); switch (m.e) {
        case 'f': if (!a || !a.alive || !nums(m.o) || !nums(m.d)) return; { const w = WL[m.w]; if (w && w !== a.wep) { a.wep = w; a.body.setGun(w); } a.spawnProt = 0; a.body.fire(); G.fire(a, ...m.o, ...m.d); } break;
        case 'pane': { const c = this.pane(m.i); if (c) G.breakPane(c, true); break; }
        case 'bar': if (G.barrelHp[m.i] === undefined || G.barrelHp[m.i] > -9999) G.barrelHp[m.i] = Math.max(0.1, (G.barrelHp[m.i] === undefined ? 55 : G.barrelHp[m.i]) - m.n); break;
        case 'boom': this.blast(m); break;
        case 'nade': if (a && nums(m.o)) { G.throwNade(a, m.k, ...m.o, true); BW.A.nade('throw', m.o[0], m.o[1], m.o[2]); } break;
        case 'pop': if (m.k === 'smoke') { BW.FX.smoke(m.x, m.y, m.z); BW.A.explosion(m.x, m.y, m.z, 0.15); } else if (a) G._flash({ x: m.x, y: m.y, z: m.z, by: a, team: a.team }); break;
        case 'uav': if (a && a.team === 0) { G.uav = 28; BW.A.cue('uav'); BW.hud.subtitle(a.name + ' called a Recon Sweep'); } break;
        case 'air': { BW.FX.marker(m.x, m.y, m.z); BW.A.cue('airstrike'); if (a) BW.hud.subtitle((a.team ? 'ENEMY ' : '') + 'HAMMERFALL INBOUND'); const jet = BW.FX.makeJet(); G.R.scene.add(jet); jet.visible = false; G.strikes.push({ t: -2.1, x: m.x, y: m.y, z: m.z, ax: m.ax, az: m.az, jet, n: 0, snd: null, ghost: true }); break; }
        case 'dr': { if (!a) return; const d = { m: BW.FX.makeDrone(), p: a, t: 0, a: m.a, x: m.x, z: m.z, y: 34, look: 0, snd: BW.A.loop('drone', m.x, 34, m.z) }; G.R.scene.add(d.m); this.rd.push(d); if (a.team) BW.hud.subtitle('ENEMY HORNET OVERHEAD'); break; }
        case 'ds': if (nums(m.o) && nums(m.d)) { const [x, y, z] = m.o, [dx, dy, dz] = m.d, h = G.world.raycast(x, y, z, dx, dy, dz, 90, BW.F.SHOT, G.hb), t = h ? h.t : 90; BW.A.shot('anvil', x, y, z, false); BW.FX.muzzle(x, y, z, dx, dy, dz, 'anvil', false); BW.FX.tracer(x, y, z, x + dx * t, y + dy * t, z + dz * t, a ? a.team : 1, 'anvil'); if (h && h.col.pane === undefined) BW.FX.impact(h.x, h.y, h.z, h.nx, h.ny, h.nz, h.col.surf, dx, dy, dz, 1.2); const d = this.rd.find(q => q.p === a); if (d) d.aim = Math.atan2(-dx, -dz); } break;
      }
    }
    blast(m) { // somebody else's explosion: everything but the damage
      const G = this.G, { x, y, z, r } = m; if (![x, y, z, r].every(v => typeof v === 'number') || r > 20) return; BW.FX.explosion(x, y, z, r / 6, m.k); BW.A.explosion(x, y, z, r / 6); const c = G.R.cam.position, p = G.player; p.trauma = Math.min(1, p.trauma + U.sat(1.15 - Math.hypot(c.x - x, c.y - y, c.z - z) / (r * 5)) * 0.95); if (this.sim) G.noise(x, y, z, 80, G.actorById(m.f), 'boom');
      if (m.bar >= 0) { G.barrelHp[m.bar] = -1e6; if (BW.breakBarrel) BW.breakBarrel(m.bar); } for (const q of G.L.panes) { const w = q.col || q; if (!w.broken && Math.hypot(w.x - x, w.y - y, w.z - z) < r * 1.35) G.breakPane(w, true); }
    }
    endDrone(d) { this.G.R.scene.remove(d.m); if (d.snd) d.snd.stop(); }
    drones(dt) { if (!this.rd) return; const n = performance.now(); dt = Math.min(0.05, (n - (this.dn || n)) / 1000); this.dn = n; for (let i = this.rd.length - 1; i >= 0; i--) { const d = this.rd[i], p = d.p; d.t += dt; if (d.t > 36) { this.endDrone(d); this.rd.splice(i, 1); continue; } d.a += dt * 0.42; d.x = U.damp(d.x, U.clamp(p.x, -45, 45), 0.4, dt); d.z = U.damp(d.z, U.clamp(p.z, -28, 26), 0.4, dt); d.y = U.damp(d.y, d.t > 32 ? 60 : 17, 1.1, dt); const x = d.x + Math.cos(d.a) * 15, z = d.z + Math.sin(d.a) * 15; d.look = U.dampAng(d.look, d.aim === undefined ? -d.a : d.aim, 4, dt); d.m.position.set(x, d.y + Math.sin(d.t * 1.7) * 0.3, z); d.m.rotation.set(-0.12, d.look, Math.sin(d.a * 2) * 0.05); if (d.m.tick) d.m.tick(dt); if (d.snd) d.snd.set(x, d.y, z, 1, 1); } }

    // ---------------------------------------------------------------- Holdout
    roster(L) { const G = this.G; for (const a of G.bots.slice()) if (a.isBot && a.puppet && !L.some(r => r[0] === a.id)) this.remove(a); for (const r of L) if (!G.actorById(r[0])) { const a = new Puppet(G, { id: r[0], name: r[1], team: 1, variant: r[2], kind: r[3], maxHp: r[4] }); G.bots.push(a); G.actors.push(a); } }
    // The previous leader left: carry on with the same wave and the enemies that were still standing.
    takeOver() { const G = this.G; this.sim = true; for (const a of G.bots.slice()) if (a.isBot) this.remove(a); G.nid = BOT + 1000 * (1 + this.me); this.rosterSig = null; G.queue = []; if (G.waveT <= 0) for (let i = 0; i < Math.max(1, G.enemiesLeft); i++) G.queue.push({ skill: G.diff, kind: 'normal', maxHp: 100, wep: U.pick(['corvus', 'dravik', 'wasp']) }); }
    waveClear(m) { const G = this.G, p = G.player; BW.A.cue('waveclear'); BW.A.say('Wave cleared. Resupply.'); BW.hud.banner('WAVE ' + m.w + ' CLEARED', m.up ? 'Ammunition resupplied, one reinforcement earned' : 'Ammunition resupplied', '#ffb545', 3.5); const n = 250 + m.w * 100; p.score += n; BW.hud.popup(n, 'WAVE CLEARED'); if (p.alive) { for (const s of p.inv) s.res = BW.WEAPONS[s.id].res; p.frags = p.tacs = 2; p.hp = p.maxHp; } else if (!G.canBack) { G.canBack = true; G.waitT = G.rtime; this.hud._dw = null; } }

    // ---------------------------------------------------------------- score table
    board() {
      const G = this.G, md = this.set.mode, row = a => ({ name: a.name, k: a.kills, d: a.deaths, a: a.assists, score: a.score, me: a === G.player, alive: a.alive, ping: a === G.player ? this.ping : a.ping }), H = G.actors.filter(a => a.human), by = L => L.map(row).sort((x, y) => (md === 'ffa' ? y.k - x.k : 0) || y.score - x.score);
      if (md === 'ffa' || md === 'survival') return { mode: md, teams: [{ name: md === 'ffa' ? 'Free for all' : 'Your squad', score: md === 'ffa' ? '' : G.score[0], rows: by(H) }] }; return { mode: md, teams: [0, 1].map(t => ({ name: t ? 'Enemy team' : 'Your team', score: G.score[t], rows: by(H.filter(a => a.team === t)) })) };
    }

    // ---------------------------------------------------------------- pause, end of match, leaving
    pause() { this.menu = true; this.hud.show('pause'); const r = $('[data-a=restart]', this.hud.scr.pause); r.style.display = 'none'; $('#ps-i').textContent += '. Online: the match keeps running'; }
    resume() { this.menu = false; this.hud.show(this.G.player.alive ? 'game' : 'death'); this.G.inp.capture(); }
    ended() { this.menu = false; this.closeChat(); this.endButtons(); }
    endButtons() { const L = this.leader(); $('#e-again b').textContent = L ? 'PLAY AGAIN' : 'BACK TO LOBBY'; $('#e-setup').textContent = 'Back to lobby'; $('#e-setup').style.display = L ? '' : 'none'; $('#e-menu').textContent = 'Leave room'; }
    offline() { this.live = this.sim = false; this.menu = false; for (const d of this.rd || []) this.endDrone(d); this.rd = []; const p = this.G.player; p.id = 0; p.name = 'YOU'; p.team = 0; $('[data-a=restart]', this.hud.scr.pause).style.display = ''; $('#e-again b').textContent = 'PLAY AGAIN'; $('#e-setup').textContent = 'Change setup'; $('#e-setup').style.display = ''; $('#e-menu').textContent = 'Main menu'; }
    again() { if (this.leader()) this.send({ t: 'go' }); else this.toLobby(); }
    toLobby() { this.offline(); this.G.quit(); this.show(); return true; }
    leave() { this.send({ t: 'leave' }); this.save(null); this.room = null; this.setUrl(''); if (this.ws) { this.ws.onclose = null; const w = this.ws; this.ws = null; setTimeout(() => w.close(), 100); } const was = this.live; this.offline(); if (was) this.G.quit(); this.hide(); this.paint(); this.status(''); }

    // ---------------------------------------------------------------- lobby screen
    _build() {
      const el = this.el = document.createElement('section'); el.id = 's-lobby'; el.className = 'scr ptr lobby'; let nm = ''; try { nm = localStorage.getItem('bw_name') || ''; } catch (e) { /* ignore */ }
      const seg = (k, L) => '<div class="seg" data-k="' + k + '">' + L.map(o => '<button data-f data-v="' + o[0] + '">' + o[1] + '</button>').join('') + '</div>';
      el.innerHTML = '<div class="shade full"></div><div class="wrap"><header><button class="btn" data-f id="l-back">Back</button><h1 id="l-title">Play online</h1></header><p id="l-st" role="status"></p>' +
        '<div class="l-in"><label for="l-name">Your name</label><input id="l-name" maxlength="14" autocomplete="off" spellcheck="false" placeholder="PLAYER" value="' + esc(nm) + '"><div class="l-two"><div><h2>Start a room</h2><p>You pick the mode and map, friends join with a link or a 4-letter code.</p><button class="go" data-f id="l-new"><b>CREATE ROOM</b></button></div><div><h2>Join a friend</h2><label for="l-code">Room code</label><div class="l-j"><input id="l-code" maxlength="4" autocomplete="off" spellcheck="false" placeholder="ABCD"><button class="btn" data-f id="l-join">Join</button></div></div></div></div>' +
        '<div class="l-room"><div class="l-set"><div class="l-inv"><div><span>Room code</span><b id="l-c"></b></div><button class="btn" data-f id="l-copy">Copy invite link</button></div><div class="lbl">Mode</div><div class="l-modes" data-k="mode">' + Object.keys(MODES).map(m => '<button data-f data-v="' + m + '"><b>' + MODES[m][0] + '</b><span>' + MODES[m][1] + '</span></button>').join('') + '</div><div class="l-opts"><div><div class="lbl">Map</div>' + seg('map', BW.MAPS.slice().reverse().map(m => [m[0], m[1] + (m[0] === 'yard' ? ' (small)' : ' (large)')])) + '</div><div class="o-lim"><div class="lbl">First to</div><div class="seg" data-k="limit"></div></div><div class="o-min"><div class="lbl">Minutes</div>' + seg('mins', [[5, 5], [10, 10], [15, 15]]) + '</div><div class="o-diff"><div class="lbl">Enemy skill</div>' + seg('diff', DIFF.map((d, i) => [i, d])) + '</div></div></div>' +
        '<div class="l-side"><div class="l-teams"></div><button class="go" data-f id="l-go"><b>START</b></button><p id="l-wait"></p></div></div></div>'; this.hud.ui.appendChild(el);
      const chat = this.chatEl = document.createElement('div'); chat.id = 'chat'; chat.innerHTML = '<div class="cl" aria-live="polite"></div><input maxlength="120" aria-label="Chat message" autocomplete="off" placeholder="Message everyone, ENTER to send">'; this.hud.ui.appendChild(chat); const inp = this.chatIn = $('input', chat);
      const keep = () => { try { localStorage.setItem('bw_name', $('#l-name').value.trim()); } catch (e) { /* ignore */ } }; $('#l-name').addEventListener('change', keep);
      const join = () => { const c = $('#l-code').value.trim().toUpperCase(); if (c.length !== 4) return this.status('Room codes have four letters.', true); if (!$('#l-name').value.trim()) { this.status('Type your name first.', true); $('#l-name').focus(); return; } keep(); this.busy = true; this.status('Joining\u2026'); this.connect({ t: 'join', code: c, name: this.name() }); };
      $('#l-join').addEventListener('click', join); $('#l-code').addEventListener('keydown', e => { if (e.key === 'Enter') join(); }); $('#l-code').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''); });
      $('#l-new').addEventListener('click', () => { if (!$('#l-name').value.trim()) { this.status('Type your name first.', true); $('#l-name').focus(); return; } keep(); this.status('Creating the room\u2026'); this.connect({ t: 'create', name: this.name() }); });
      $('#l-back').addEventListener('click', () => { if (this.room) this.leave(); else this.hide(); }); $('#l-go').addEventListener('click', () => { BW.A.init(); this.send({ t: 'go' }); });
      $('#l-copy').addEventListener('click', async e => { const u = this.url(this.room.code), b = e.currentTarget; let ok = false; try { await navigator.clipboard.writeText(u); ok = true; } catch (x) { const t = document.createElement('textarea'); t.value = u; document.body.appendChild(t); t.select(); try { ok = document.execCommand('copy'); } catch (y) { /* ignore */ } t.remove(); } if (!ok) return this.status('Send this link: ' + u); b.textContent = 'Link copied'; setTimeout(() => { b.textContent = 'Copy invite link'; }, 1800); });
      el.addEventListener('click', e => { const t = e.target.closest('[data-team]'); if (t) return this.send({ t: 'team', n: +t.dataset.team }); const b = e.target.closest('[data-v]'); if (!b || !this.leader()) return; const k = b.parentNode.dataset.k, v = b.dataset.v; this.send({ t: 'set', o: { [k]: k === 'mode' || k === 'map' ? v : +v } }); try { BW.A.ui('click'); } catch (x) { /* audio is optional */ } });
      inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { const s = inp.value.trim(); if (s) this.send({ t: 'chat', s }); this.closeChat(true); } else if (e.key === 'Escape') this.closeChat(true); }); inp.addEventListener('blur', () => { if (this.typing) this.closeChat(true); });
    }
    status(s, bad) { const e = $('#l-st'); e.textContent = s || ''; e.className = bad ? 'bad' : ''; }
    show() { this.open = true; this.hud.ui.classList.add('net'); this.el.classList.add('on'); this.paint(); if (!this.room && !$('#l-name').value) setTimeout(() => $('#l-name').focus(), 50); }
    hide() { this.open = false; this.hud.ui.classList.remove('net'); this.el.classList.remove('on'); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }
    paint() {
      const R = this.room, el = this.el; el.classList.toggle('in', !!(R && R.players.length)); $('#l-title').textContent = R ? 'Room ' + R.code : 'Play online'; $('#l-back').textContent = R ? 'Leave room' : 'Back'; if (!R || !R.players.length) return; const S = R.set, L = this.leader(), M = MODES[S.mode]; $('#l-c').textContent = R.code;
      el.classList.toggle('lead', L); const lim = $('[data-k=limit]', el); if (lim.dataset.m !== S.mode) { lim.dataset.m = S.mode; lim.innerHTML = M[2].map(v => '<button data-f data-v="' + v + '">' + v + '</button>').join(''); }
      $$('[data-k]', el).forEach(g => $$('[data-v]', g).forEach(b => { const on = b.dataset.v === String(S[g.dataset.k]); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.disabled = !L; })); const sv = S.mode === 'survival'; $('.o-lim', el).style.display = $('.o-min', el).style.display = sv ? 'none' : ''; $('.o-diff', el).style.display = sv ? '' : 'none';
      const pl = q => '<li class="' + (q.id === this.me ? 'me' : '') + (q.on ? '' : ' off') + '"><span>' + esc(q.name) + '</span><em>' + (q.on ? (q.id === R.leader ? 'Leader' : '') : 'Reconnecting') + '</em></li>', two = S.mode === 'tdm' || S.mode === 'dom', T = $('.l-teams', el);
      T.innerHTML = two ? [0, 1].map(t => { const P = R.players.filter(q => q.team === t), mine = P.some(q => q.id === this.me); return '<div class="l-t t' + t + '"><h2>Team ' + (t + 1) + (mine || R.phase !== 'lobby' ? '' : '<button class="btn" data-f data-team="' + t + '">Switch here</button>') + '</h2><ul>' + (P.map(pl).join('') || '<li class="none">Nobody yet</li>') + '</ul></div>'; }).join('') : '<div class="l-t"><h2>' + (sv ? 'Squad' : 'Players') + '</h2><ul>' + R.players.map(pl).join('') + '</ul></div>';
      const n = R.players.length, one = two && [0, 1].some(t => !R.players.some(q => q.team === t)), go = $('#l-go'), load = R.phase === 'load'; go.style.display = L && R.phase === 'lobby' ? '' : 'none'; $('#l-wait').textContent = load ? 'Loading: ' + R.players.filter(q => q.ready).length + ' of ' + n + ' ready' : !L ? 'Waiting for ' + ((R.players.find(q => q.id === R.leader) || {}).name || 'the leader') + ' to start' : n < 2 && !sv ? 'You\u2019re alone so far. Send the invite link.' : one ? 'Everyone is on the same team. Somebody should switch.' : n + ' players ready'; if (!load && /^Waiting for everyone/.test($('#l-st').textContent)) this.status('');
    }

    // ---------------------------------------------------------------- keyboard and chat
    // Called for every key before the menus see it. True = handled here.
    key(e) {
      if (this.typing) return true; if (this.open) { if (e.code === 'Escape' && !this.room) this.hide(); return true; }
      if (this.live && !e.repeat && BW.Binds.action(e.code) === 'Enter' && (this.hud.screen === 'game' || this.hud.screen === 'death')) { e.preventDefault(); e.stopImmediatePropagation(); this.openChat(); return true; } return false;
    }
    openChat() { this.typing = true; this.G.inp.clear(); this.G.inp.on = false; this.chatEl.classList.add('on'); this.chatIn.value = ''; this.chatIn.focus(); }
    closeChat(back) { if (!this.typing) return; this.typing = false; this.chatEl.classList.remove('on'); this.chatIn.blur(); const I = this.G.inp; if (!back || !this.live || this.G.over) return; I.clear(); if (I.locked) I.on = true; else I.capture(); }
    chat(m) { const a = this.live && this.G.actorById(m.id), d = document.createElement('div'); d.innerHTML = '<b class="t' + (a && a.team ? 1 : 0) + '">' + esc(m.name) + '</b> ' + esc(m.s); this.line(d); }
    say(s) { const d = document.createElement('div'); d.className = 'sys'; d.textContent = s; this.line(d); }
    line(d) { const L = $('.cl', this.chatEl); L.appendChild(d); while (L.children.length > 7) L.firstChild.remove(); setTimeout(() => d.classList.add('out'), 9000); setTimeout(() => d.remove(), 9600); }
  }
  BW.Net = Net; BW.Puppet = Puppet;
})(globalThis.BW = globalThis.BW || {});
