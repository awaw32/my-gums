import { describe, it, expect, afterEach } from "vitest";
import { pushSnap, sampleSnap, INTERP_DELAY } from "../js/net-interp.js";
import { updateRemoteTroops, updateMyUnitInPvP, isEngagedWithMe } from "../js/combat/remote-army.js";
import { RECIPES } from "../js/audio/combat-synth.js";
import { sample, _setBufferForTest, SAMPLE_GROUPS } from "../js/audio/sample-bank.js";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
// مسار من موضع ملف الاختبار: بعض الاختبارات تغيّر مجلد العمل أثناء التشغيل المتوازي
const SFX_DIR = fileURLToPath(new URL("../assets/audio/sfx/", import.meta.url));

describe("🎞️ network snapshot interpolation", () => {
  it("moves at constant speed between server updates instead of rushing then stopping", () => {
    const e = {};
    // 100px كل 100ms = 1000px/s
    for (let i = 0; i <= 5; i++) pushSnap(e, i * 100, 0, 1000 + i * 100);
    const xs = [];
    for (let t = 0; t <= 100; t += 20) xs.push(sampleSnap(e, 1300 + INTERP_DELAY + t).x);
    const steps = xs.slice(1).map((x, i) => x - xs[i]);
    for (const s of steps) expect(s).toBeCloseTo(20, 5);
  });
  it("a far jump (respawn) resets instead of sliding across the map", () => {
    const e = {};
    pushSnap(e, 0, 0, 0); pushSnap(e, 10, 0, 100);
    pushSnap(e, 2000, 2000, 200);
    expect(sampleSnap(e, 1000)).toEqual({ x: 2000, y: 2000 });
  });
  it("extrapolates briefly when a packet is late, then holds", () => {
    const e = {};
    pushSnap(e, 0, 0, 0); pushSnap(e, 100, 0, 100);
    expect(sampleSnap(e, 100 + INTERP_DELAY + 50).x).toBeCloseTo(150, 5);
    expect(sampleSnap(e, 100 + INTERP_DELAY + 5000).x).toBeCloseTo(220, 5);
  });
});

function mkWorld() {
  return { leader: { x: 500, y: 500, hp: 100 }, armyUnits: [], otherPlayers: new Map(), worldFx: [], _hitFx: [] };
}

describe("⚔️ remote armies are real troops", () => {
  it("each troop follows its own formation spot and trails the leader (no rigid block)", () => {
    const w = mkWorld();
    const p = { username: "enemy", x: 100, y: 100, facing: 1, army_power: 6000 };
    updateRemoteTroops(w, p, 0.016);
    expect(p._troops.length).toBe(6);
    const before = p._troops.map((t) => t.x);
    p.x += 40; // القائد تحرك
    updateRemoteTroops(w, p, 0.016);
    p._troops.forEach((t, i) => {
      expect(t.x).toBeGreaterThan(before[i]);
      expect(t.x - before[i]).toBeLessThan(40); // يلحقون تدريجيًا لا قفزة واحدة
    });
  });
  it("troops charge my army when their leader attacks me", () => {
    const w = mkWorld();
    w.armyUnits = [{ x: 480, y: 500, hp: 10 }];
    const p = { username: "enemy", x: 700, y: 500, facing: -1, army_power: 3000, _attackingMeUntil: performance.now() + 5000 };
    expect(isEngagedWithMe(w, p)).toBe(true);
    updateRemoteTroops(w, p, 0.016);
    const d0 = Math.hypot(p._troops[0].x - 480, p._troops[0].y - 500);
    for (let k = 0; k < 120; k++) updateRemoteTroops(w, p, 0.016);
    const d1 = Math.hypot(p._troops[0].x - 480, p._troops[0].y - 500);
    expect(d1).toBeLessThan(Math.min(d0, 30));
    expect(p._troops[0]._mo?.atk ?? 0).toBeGreaterThanOrEqual(0);
  });
  it("my free units charge the enemy army during a PvP fight", () => {
    const w = mkWorld();
    const target = { username: "enemy", x: 700, y: 500, facing: -1, army_power: 2000 };
    w.otherPlayers.set("enemy", target);
    updateRemoteTroops(w, target, 0.016);
    w._isPvPEngaged = true; w._pvpAttackTarget = target;
    const u = { x: 480, y: 500, hp: 10, speed: 90, role: "warrior" };
    const foe = target._troops[0];
    const d0 = Math.hypot(u.x - foe.x, u.y - foe.y);
    for (let k = 0; k < 30; k++) expect(updateMyUnitInPvP(w, u, 0, 0.05)).toBe(true);
    expect(Math.hypot(u.x - foe.x, u.y - foe.y)).toBeLessThan(d0);
    w._isPvPEngaged = false;
    expect(updateMyUnitInPvP(w, u, 0, 0.05)).toBe(false);
  });
});

describe("🔊 real recorded samples", () => {
  afterEach(() => { for (const n of Object.values(SAMPLE_GROUPS).flat()) _setBufferForTest(n, null); });
  it("every sample file exists in assets/audio/sfx", () => {
    for (const n of new Set(Object.values(SAMPLE_GROUPS).flat())) expect(existsSync(`${SFX_DIR}${n}.mp3`), n).toBe(true);
    expect(existsSync(`${SFX_DIR}LICENSE.md`)).toBe(true);
  });
  it("sword hits layer a real clang once samples are loaded, and stay synth-only before", () => {
    let started = 0;
    const p = (v) => ({ value: v, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
    const node = (x = {}) => ({ connect(n) { return n || this; }, disconnect() {}, start() { started++; }, stop() {}, ...x });
    const c = {
      sampleRate: 8000, createGain: () => node({ gain: p(1) }), createOscillator: () => node({ frequency: p(1), type: "" }),
      createBiquadFilter: () => node({ frequency: p(1), Q: p(1) }), createBufferSource: () => node({ buffer: null, playbackRate: p(1) }),
      createBuffer: (ch, len, sr) => ({ sampleRate: sr, getChannelData: () => new Float32Array(len) }),
    };
    expect(sample(c, node(), 0, "clang")).toBe(false);
    _setBufferForTest("clang1", { duration: 0.2 });
    expect(sample(c, node(), 0, "clang")).toBe(true);
    for (const k of ["hit-slash", "clash", "army-charge", "hit-cleave"]) expect(() => RECIPES[k](c, node(), 0, 1), k).not.toThrow();
    expect(started).toBeGreaterThan(5);
  });
});
