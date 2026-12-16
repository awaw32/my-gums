#!/usr/bin/env node
/**
 * 📡 قياس مزامنة الخريطة المشتركة: خادم محلي حقيقي + 3 عملاء مبرمجين بكود العميل
 * نفسه (js/network-sync.js + js/monster-sync.js + رسم world.js) تحت تأخير واهتزاز
 * شبكة جوال مصطنعين.
 *
 *   node scripts/net-sim.mjs [--profile=4g|bad] [--seconds=60] [--json]
 *
 * اللاعب A يمشي مسارًا ثم يصطاد الوحوش. B يشاهد من البداية، C يدخل متأخرًا
 * (انضمام وسط اللعب)، وB يُقطع اتصاله ثم يعود (إعادة اتصال). O مراقب بلا تأخير
 * يمثّل «الحقيقة» على الخادم.
 *
 * المقاييس:
 *  - تأخر رؤية حركة A عند B/C (ms) وخطأ الموضع (px)
 *  - سلاسة: نسبة إطارات التوقف/القفز أثناء حركة A
 *  - الوحوش: الفرق بين ما يرسمه B وC للوحش نفسه (px)، وتأخرها عن الخادم (px)،
 *    وإطارات «وحش ظاهر عند أحدهما فقط»، وتأخر ظهور/موت الوحش، وتأخر الصحة
 *  - زمن الانضمام وإعادة الاتصال حتى يرى اللاعب كل الوحوش وA
 *  - حجم البيانات لكل جوال (KB/s نزولًا وصعودًا)
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import WebSocket from "ws";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, "").split("="); return [k, v ?? true]; }));
const PROFILE = args.profile || "bad";
const SECONDS = Number(args.seconds) || 60;
const PORT = Number(args.port) || 3900 + Math.floor(Math.random() * 90);

/** شبكات مصطنعة: تأخير ذهاب ثابت + اهتزاز + قفزات نادرة (مثل الجوال) */
const PROFILES = {
  lan: { base: 1, jitter: 0, spikeP: 0, spike: 0 },
  "4g": { base: 35, jitter: 40, spikeP: 0.01, spike: 150 },
  bad: { base: 80, jitter: 120, spikeP: 0.03, spike: 350 },
};
const NET = PROFILES[PROFILE];

// ── بيئة متصفح بسيطة لكود العميل ──
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: `http://localhost:${PORT}/` });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.localStorage = dom.window.localStorage;
globalThis.location = dom.window.location;
globalThis.WebSocket = { OPEN: 1, CONNECTING: 0, CLOSING: 2, CLOSED: 3 };
globalThis.Image = dom.window.Image;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 16);
try { Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true }); } catch { /* node 21+ */ }

const { NetworkSync } = await import("../js/network-sync.js");
const { WorldMap } = await import("../js/world.js");

let rngState = 12345;
function rand() { rngState = (rngState * 1664525 + 1013904223) >>> 0; return rngState / 4294967296; }
function netDelay() {
  let d = NET.base + rand() * NET.jitter * (rand() < 0.7 ? 0.4 : 1);
  if (rand() < NET.spikeP) d += NET.spike * (0.5 + rand());
  return d;
}

// ── الخادم ──
const dataDir = mkdtempSync(path.join(tmpdir(), "netsim-"));
const server = spawn(process.execPath, ["server.js"], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, NODE_ENV: "development", RATE_LIMIT_MAX: "100000", JWT_SECRET: "netsim-secret-0123456789abcdef0123456789", LOG_LEVEL: "warn" },
  stdio: ["ignore", "ignore", "pipe"],
});
let serverErr = "";
server.stderr.on("data", (d) => { serverErr += d; });
const cleanup = () => { try { server.kill("SIGKILL"); } catch { /* */ } try { rmSync(dataDir, { recursive: true, force: true }); } catch { /* */ } };
process.on("exit", cleanup);

async function waitServer() {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/health`); if (r.ok) return; } catch { /* */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("server did not start\n" + serverErr);
}
async function register(name) {
  const r = await fetch(`http://127.0.0.1:${PORT}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: name, password: "pass1234", mode: "register" }),
  });
  const j = await r.json();
  if (!j.token) throw new Error("register failed " + JSON.stringify(j));
  return j.token;
}

// ── عميل مبرمج ──
function fakeWorld(x, y) {
  const w = {
    mode: "campaign", W: 2400, H: 2400,
    leader: { x, y, hp: 500, maxHp: 500 },
    sessionStats: { kills: 0, coinsEarned: 0 },
    armyUnits: [], otherPlayers: new Map(), monsters: [],
    economy: { power: 5000, level: 1, addRaw() {}, add() {}, addGold() {}, addCash() {} },
    _getMonsterImageKey: (id) => id,
    _spawnDeathAnim: () => {},
  };
  return w;
}

class SimClient {
  constructor(name, token, x, y, { delayed = true, clockOffset = 0 } = {}) {
    this.name = name; this.token = token; this.delayed = delayed; this.clockOffset = clockOffset;
    this.w = fakeWorld(x, y);
    this.ns = new NetworkSync("", name);
    this.ns.world = this.w;
    this.w.netSync = this.ns;
    this.rx = 0; this.tx = 0; this.rxMsgs = 0; this.byType = {};
    this.lastUp = 0; this.lastDown = 0;
    this.onMsg = null;
    this.connectedAt = 0;
  }
  connect() {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws/world?token=${encodeURIComponent(this.token)}`);
    this.ws = ws;
    const gen = this.gen = (this.gen || 0) + 1;
    this.connectedAt = performance.now();
    const self = this;
    // ws مزيّف يراه NetworkSync: الإرسال يمر بتأخير الصعود
    this.ns._ws = {
      get readyState() { return ws.readyState; },
      send(data) {
        self.tx += Buffer.byteLength(data);
        if (!self.delayed) { if (ws.readyState === 1) ws.send(data); return; }
        const at = Math.max(self.lastUp, performance.now() + netDelay());
        self.lastUp = at;
        setTimeout(() => { if (ws.readyState === 1) ws.send(data); }, at - performance.now());
      },
      close() { ws.close(); },
    };
    ws.on("open", () => this.ns._ws.onopen?.());
    ws.on("message", (data) => {
      const s = data.toString();
      this.rx += Buffer.byteLength(s); this.rxMsgs++;
      const ty = /"type":"([a-z_]+)"/.exec(s)?.[1] || "?";
      this.byType[ty] = (this.byType[ty] || 0) + Buffer.byteLength(s);
      const deliver = () => {
        const msg = JSON.parse(s);
        this.onMsg?.(msg, gen);
        try { this.ns._handleMessage(msg); } catch (e) { if (!this._err) { this._err = 1; console.error(this.name, "handle", msg.type, e.message); } }
      };
      if (!this.delayed) return deliver();
      const at = Math.max(this.lastDown, performance.now() + netDelay());
      this.lastDown = at;
      setTimeout(deliver, at - performance.now());
    });
    return new Promise((res) => ws.on("open", () => {
      const w = this.w;
      this.ns.send({ type: "join", username: this.name, mode: "campaign", x_position: w.leader.x, y_position: w.leader.y, hp: 500, maxHp: 500 });
      res();
    }));
  }
  drop() { this.ws.terminate(); }
  tickSend() {
    this.w._simAt = performance.now() + this.clockOffset;
    this.ns.sendWSUpdate();
  }
  render(dt) {
    WorldMap.prototype._lerpMonsterPositions.call(this.w, dt);
    try { WorldMap.prototype.updateOtherPlayers.call(this.w, dt); } catch (e) { if (!this._rerr) { this._rerr = 1; console.error("render", e.message); } }
  }
}

// ── إحصاءات ──
const stats = {
  latency: [], posErr: [], stall: 0, jump: 0, movingFrames: 0,
  monDesync: [], monLag: [], visMismatch: 0, visFrames: 0,
  spawnDelay: [], deathDelay: [], hpDelay: [],
  joinMonsters: null, joinPlayer: null, reconMonsters: null, reconPlayer: null,
};
const pct = (arr, p) => { if (!arr.length) return NaN; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const mean = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : NaN;

// ── السيناريو ──
await waitServer();
const tokens = {};
for (const n of ["simA", "simB", "simC", "simO"]) tokens[n] = await register(n);

const A = new SimClient("simA", tokens.simA, 1050, 700, { clockOffset: 123456 });
const B = new SimClient("simB", tokens.simB, 1250, 860, { clockOffset: -5000 });
const C = new SimClient("simC", tokens.simC, 1150, 860, { clockOffset: 777 });
const O = new SimClient("simO", tokens.simO, 1200, 1200, { delayed: false });
await O.connect();
await A.connect();
await B.connect();

// تاريخ موضع A الحقيقي
const hist = [];
const SPEED = 140;
const path1 = [[1050, 700], [1350, 700], [1350, 950], [1050, 950]];
let wp = 1, pauseUntil = 0, hunting = false, huntTarget = null;
const t0 = performance.now();

// تتبع حالة الوحوش عند المراقب (الخادم) والعملاء: ظهور/موت/صحة
const oState = new Map(); // id → {alive, hp, t}
const pendingSpawn = []; const pendingDeath = []; const pendingHp = [];
O.onMsg = (msg) => {
  const now = performance.now();
  const rows = msg.type === "mon_pos" ? msg.p.map((r) => ({ id: r[0], hp: r[3], alive: !!r[4] }))
    : msg.type === "world_monsters" ? msg.list.map((m) => ({ id: m.id, hp: m.hp, alive: !!m.alive }))
    : msg.type === "mon_d" ? null : null;
  if (!rows) return;
  for (const r of rows) {
    const prev = oState.get(r.id);
    if (prev) {
      if (!prev.alive && r.alive) pendingSpawn.push({ id: r.id, t: now, seen: new Set() });
      if (prev.alive && !r.alive) pendingDeath.push({ id: r.id, t: now, seen: new Set() });
      if (prev.alive && r.alive && r.hp < prev.hp) pendingHp.push({ id: r.id, hp: r.hp, t: now, seen: new Set() });
    }
    oState.set(r.id, { alive: r.alive, hp: r.hp });
  }
  if (pendingHp.length > 400) pendingHp.splice(0, pendingHp.length - 400);
};
// للرسائل المختصرة الجديدة (إن وُجدت) نقرأ حالة O من عالمه بعد المعالجة
let lastOStateFromWorld = 0;
function syncOStateFromWorld(now) {
  if (now - lastOStateFromWorld < 16) return;
  lastOStateFromWorld = now;
  for (const m of O.w.monsters) {
    const prev = oState.get(m.id);
    const r = { alive: !!m.alive, hp: m.hp };
    if (prev) {
      if (!prev.alive && r.alive) pendingSpawn.push({ id: m.id, t: now, seen: new Set() });
      if (prev.alive && !r.alive) pendingDeath.push({ id: m.id, t: now, seen: new Set() });
      if (prev.alive && r.alive && r.hp < prev.hp) pendingHp.push({ id: m.id, hp: r.hp, t: now, seen: new Set() });
    }
    oState.set(m.id, r);
  }
}

function aTruth(t) {
  // موضع A عند الزمن t من تاريخه (استيفاء)
  for (let i = hist.length - 1; i > 0; i--) {
    if (hist[i - 1].t <= t) {
      const a = hist[i - 1], b = hist[i];
      const k = Math.min(1, Math.max(0, (t - a.t) / Math.max(1, b.t - a.t)));
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
  }
  return hist[0];
}
function aMovingAt(t) {
  const p1 = aTruth(t), p2 = aTruth(t - 50);
  return Math.hypot(p1.x - p2.x, p1.y - p2.y) > SPEED * 0.05 * 0.8;
}

const observers = [B, C];
const r1x = (v) => Math.round(v);
const prevRender = new Map();
let cJoined = false, bDropped = false, bBack = false, bDropAt = 0;
let lastFrame = performance.now();
// إعادة الاتصال: من فتح الاتصال الجديد حتى أول وحوش وأول موضع لـA يصلان لـB
B.onMsg = (msg, gen) => {
  if (!bDropped || gen < 2 || gen !== B.gen) return;
  const now = performance.now();
  if (stats.reconMonsters === null && (msg.type === "world_monsters" || msg.type === "mon_pos")) stats.reconMonsters = now - B.connectedAt;
  const hasA = msg.type === "world_players" ? msg.list?.some((p) => p.username === "simA")
    : msg.type === "wpos" ? msg.p?.some((r) => r[0] === "simA") : false;
  if (stats.reconPlayer === null && hasA) stats.reconPlayer = now - B.connectedAt;
};
let lastSend = performance.now();
let lastDmg = 0;
const rxStart = new Map();
let measureFrom = t0 + 4000;

const frame = setInterval(async () => {
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  const el = (now - t0) / 1000;

  // ─ حركة A ─
  const L = A.w.leader;
  if (!hunting && el > SECONDS * 0.5) hunting = true;
  if (!hunting) {
    if (now >= pauseUntil) {
      const [tx, ty] = path1[wp];
      const d = Math.hypot(tx - L.x, ty - L.y);
      const step = SPEED * dt;
      if (d <= step) { L.x = tx; L.y = ty; wp = (wp + 1) % path1.length; pauseUntil = now + 800; }
      else { L.x += (tx - L.x) / d * step; L.y += (ty - L.y) / d * step; }
    }
  } else {
    // اصطياد: أقرب وحش حي عند A، يقترب منه ويضربه
    if (!huntTarget || !huntTarget.alive) {
      let best = null, bd = Infinity;
      for (const m of A.w.monsters) {
        if (!m.alive) continue;
        const d = Math.hypot(m.x - L.x, m.y - L.y);
        if (d < bd && Math.hypot(m.x - 1200, m.y - 1200) > 300) { bd = d; best = m; }
      }
      huntTarget = best;
    }
    if (huntTarget) {
      const d = Math.hypot(huntTarget.x - L.x, huntTarget.y - L.y);
      const step = SPEED * dt;
      if (d > 45) { L.x += (huntTarget.x - L.x) / d * Math.min(step, d - 40); L.y += (huntTarget.y - L.y) / d * Math.min(step, d - 40); }
      else if (now - lastDmg > 120) { lastDmg = now; A.ns.send({ type: "monster_dmg", h: [[huntTarget.id, 25]] }, { queueable: false }); }
    }
  }
  hist.push({ t: now, x: L.x, y: L.y });
  if (hist.length > 600) hist.splice(0, hist.length - 600);

  // ─ إرسال (نفس مؤقت العميل) ─
  if (now - lastSend >= 50) { lastSend = now; for (const c of [A, B, C, O]) if (c.ws?.readyState === 1) c.tickSend(); }

  // ─ رسم ─
  for (const c of [A, B, C, O]) if (c.ws) c.render(dt);
  syncOStateFromWorld(now);

  // ─ أحداث ─
  if (!cJoined && el > 8) { cJoined = true; C.connect(); }
  if (!bDropped && el > SECONDS * 0.7) { bDropped = true; bDropAt = now; B.drop(); for (const ev of [...pendingSpawn, ...pendingDeath, ...pendingHp]) ev.seen.add("simB"); setTimeout(() => { for (const ev of [...pendingSpawn, ...pendingDeath, ...pendingHp]) ev.seen.add("simB"); }, 1600 + 600); setTimeout(async () => { await B.connect(); bBack = true; }, 1500); }

  if (args.debug === "clock" && Math.floor(el * 60) % 120 === 0) { const pa = B.w.otherPlayers.get("simA"); if (pa) console.error(el.toFixed(1), "clock", JSON.stringify({ d: r1x(pa._clock.delay), jit: r1x(pa._clock.jit), lag: r1x(now - pa._clock.off - pa._clock.play), snaps: pa._snaps?.length, lastSnapAge: r1x(now - pa._clock.off - pa._snaps?.at(-1)?.t) })); }
  if (now < measureFrom) return;
  // ─ قياس اللاعب A عند B وC ─
  for (const c of observers) {
    if (!c.ws || c.ws.readyState !== 1) continue;
    const pa = c.w.otherPlayers.get("simA");
    const key = c.name;
    if (c === C && cJoined && stats.joinPlayer === null && pa) stats.joinPlayer = now - C.connectedAt;
    if (!pa) continue;
    const truth = aTruth(now);
    if (!hunting && aMovingAt(now - 400) && aMovingAt(now)) {
      // التأخر: أقرب نقطة في تاريخ A للموضع المرسوم
      let bestTau = 0, bestD = Infinity;
      for (let tau = 0; tau <= 1200; tau += 4) {
        const p = aTruth(now - tau);
        const d = Math.hypot(p.x - pa.x, p.y - pa.y);
        if (d < bestD) { bestD = d; bestTau = tau; }
      }
      stats.latency.push(bestTau);
      stats.posErr.push(Math.hypot(truth.x - pa.x, truth.y - pa.y));
      const pr = prevRender.get(key);
      if (pr && dt > 0.005) {
        const v = Math.hypot(pa.x - pr.x, pa.y - pr.y) / dt;
        stats.movingFrames++;
        if (v < SPEED * 0.35) stats.stall++;
        else if (v > SPEED * 1.8) stats.jump++;
      }
    }
    prevRender.set(key, { x: pa.x, y: pa.y });
  }
  // ─ الوحوش ─
  const bReady = B.ws?.readyState === 1 && !(bDropped && !bBack);
  const cReady = cJoined && C.ws?.readyState === 1;
  const truthMons = new Map(O.w.monsters.filter((m) => m.alive).map((m) => [m.id, m]));
  if (bReady && cReady) {
    const bm = new Map(B.w.monsters.filter((m) => m.alive).map((m) => [m.id, m]));
    const cm = new Map(C.w.monsters.filter((m) => m.alive).map((m) => [m.id, m]));
    stats.visFrames++;
    const ids = new Set([...bm.keys(), ...cm.keys()]);
    let mism = false;
    for (const id of ids) {
      const a = bm.get(id), b = cm.get(id);
      if (!a || !b) { mism = true; continue; }
      stats.monDesync.push(Math.hypot(a.x - b.x, a.y - b.y));
    }
    if (mism) stats.visMismatch++;
  }
  for (const c of [B, C]) {
    if (!(c === B ? bReady : cReady)) continue;
    for (const m of c.w.monsters) {
      const tm = truthMons.get(m.id);
      if (m.alive && tm) stats.monLag.push(Math.hypot(m.x - tm._snaps?.at(-1)?.x, m.y - tm._snaps?.at(-1)?.y) || 0);
    }
    for (const ev of pendingSpawn) if (!ev.seen.has(c.name) && c.w.monsters.find((m) => m.id === ev.id)?.alive) { ev.seen.add(c.name); stats.spawnDelay.push(now - ev.t); }
    for (const ev of pendingDeath) if (!ev.seen.has(c.name) && c.w.monsters.find((m) => m.id === ev.id && !m.alive)) { ev.seen.add(c.name); stats.deathDelay.push(now - ev.t); }
    for (const ev of pendingHp) if (!ev.seen.has(c.name)) { const m = c.w.monsters.find((mm) => mm.id === ev.id); if (m && (m.hp <= ev.hp || !m.alive)) { ev.seen.add(c.name); stats.hpDelay.push(now - ev.t); if (args.debug && now - ev.t > 400) console.error("lateHp", c.name, ((ev.t - t0) / 1000).toFixed(2), Math.round(now - ev.t), ev.id, ev.hp, m.hp); } }
  }
  if (cReady && stats.joinMonsters === null && C.w.monsters.length && C.w.monsters.length >= O.w.monsters.length) stats.joinMonsters = now - C.connectedAt;
}, 16);

// البايتات: نبدأ العدّ بعد الاستقرار
setTimeout(() => { for (const c of [A, B, C]) rxStart.set(c.name, { rx: c.rx, tx: c.tx, wire: c.ws._socket?.bytesRead || 0, t: performance.now() }); }, 10000);
let bwOut = {};
setTimeout(() => {
  for (const c of [A, B, C]) { const s = rxStart.get(c.name); const sec = (performance.now() - s.t) / 1000; bwOut[c.name] = { downKBs: (c.rx - s.rx) / 1024 / sec, wireKBs: ((c.ws._socket?.bytesRead || 0) - s.wire) / 1024 / sec, upKBs: (c.tx - s.tx) / 1024 / sec }; }
}, SECONDS * 0.7 * 1000 - 200);

await new Promise((r) => setTimeout(r, SECONDS * 1000));
clearInterval(frame);
for (const c of [A, B, C, O]) try { c.ws.terminate(); } catch { /* */ }

const r1 = (v) => Math.round(v * 10) / 10;
const out = {
  profile: PROFILE, seconds: SECONDS, net: NET,
  player: {
    latencyMs: { mean: r1(mean(stats.latency)), p95: r1(pct(stats.latency, 0.95)) },
    posErrPx: { mean: r1(mean(stats.posErr)), p95: r1(pct(stats.posErr, 0.95)) },
    stallPct: r1(100 * stats.stall / Math.max(1, stats.movingFrames)),
    jumpPct: r1(100 * stats.jump / Math.max(1, stats.movingFrames)),
  },
  monsters: {
    desyncBvsCPx: { mean: r1(mean(stats.monDesync)), p95: r1(pct(stats.monDesync, 0.95)) },
    lagVsServerPx: { mean: r1(mean(stats.monLag)), p95: r1(pct(stats.monLag, 0.95)) },
    visibleMismatchPct: r1(100 * stats.visMismatch / Math.max(1, stats.visFrames)),
    spawnDelayMs: { n: stats.spawnDelay.length, mean: r1(mean(stats.spawnDelay)), p95: r1(pct(stats.spawnDelay, 0.95)) },
    deathDelayMs: { n: stats.deathDelay.length, mean: r1(mean(stats.deathDelay)), p95: r1(pct(stats.deathDelay, 0.95)) },
    hpDelayMs: { n: stats.hpDelay.length, mean: r1(mean(stats.hpDelay)), p95: r1(pct(stats.hpDelay, 0.95)) },
  },
  joinMs: { monsters: stats.joinMonsters && r1(stats.joinMonsters), player: stats.joinPlayer && r1(stats.joinPlayer) },
  reconnectMs: { monsters: stats.reconMonsters && r1(stats.reconMonsters), player: stats.reconPlayer && r1(stats.reconPlayer) },
  bandwidthKBs: Object.fromEntries(Object.entries(bwOut).map(([k, v]) => [k, { down: r1(v.downKBs), wire: r1(v.wireKBs), up: r1(v.upKBs) }])),
};
if (args.types) out.downBytesByType = B.byType;
console.log(JSON.stringify(out, null, args.json ? 0 : 2));
cleanup();
process.exit(0);
