import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { RECIPES } from "../js/audio/combat-synth.js";
import { DesertMusic } from "../js/audio/desert-music.js";
import { combatSound, bumpHeat, updateCombatAudio } from "../js/combat/combat-audio.js";
import { HIT_STYLES, spawnWeaponHit } from "../js/combat/weapon-hit-fx.js";

// سياق صوت وهمي يكفي لتشغيل الوصفات والتحقق من عدد العُقد
function param(v = 0) {
  return { value: v, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime(x) { this.value = x; }, cancelScheduledValues() {} };
}
function node(extra = {}) {
  return { connect(n) { return n || this; }, disconnect() {}, start() {}, stop() {}, ...extra };
}
function fakeCtx() {
  const c = {
    currentTime: 1, sampleRate: 8000, state: "running", created: 0, destination: node(),
    createGain() { c.created++; return node({ gain: param(1) }); },
    createOscillator() { c.created++; return node({ frequency: param(440), detune: param(0), type: "sine" }); },
    createBiquadFilter() { c.created++; return node({ frequency: param(1000), Q: param(1), type: "lowpass" }); },
    createBufferSource() { c.created++; return node({ buffer: null, loop: false }); },
    createBuffer(ch, len, sr) { return { sampleRate: sr, getChannelData: () => new Float32Array(len) }; },
    createStereoPanner() { c.created++; return node({ pan: param(0) }); },
  };
  return c;
}

describe("combat synth recipes", () => {
  it("has a hit sound for every weapon hit kind and a launch sound for projectiles", () => {
    for (const st of Object.values(HIT_STYLES)) {
      expect(RECIPES["hit-" + st.kind], st.kind).toBeTypeOf("function");
      if (st.kind === "arrow" || st.kind === "firearrow") expect(RECIPES["shoot-" + st.kind]).toBeTypeOf("function");
    }
    for (const k of ["crit", "swing", "roar", "roar-boss", "death", "death-boss", "kill"]) expect(RECIPES[k]).toBeTypeOf("function");
  });

  it("every recipe builds audio nodes without throwing", () => {
    for (const [name, fn] of Object.entries(RECIPES)) {
      const c = fakeCtx();
      expect(() => fn(c, node(), 1, 1.2), name).not.toThrow();
      expect(c.created, name).toBeGreaterThan(0);
    }
  });
});

describe("combatSound (position in the world)", () => {
  let calls;
  beforeEach(() => {
    calls = [];
    globalThis.window = globalThis.window || {};
    window._audio = { playCombat: (name, o) => { calls.push({ name, ...o }); return true; } };
  });
  afterEach(() => { delete window._audio; });

  it("is louder near the leader, panned to the side, and silent far away", () => {
    const world = { leader: { x: 0, y: 0 } };
    combatSound(world, "hit-slash", { x: 10, y: 0 });
    combatSound(world, "hit-slash", { x: 500, y: 0 });
    combatSound(world, "hit-slash", { x: 5000, y: 0 });
    expect(calls).toHaveLength(2);
    expect(calls[0].vol).toBeGreaterThan(calls[1].vol);
    expect(calls[1].pan).toBeGreaterThan(0.5);
  });

  it("every weapon hit plays its own sound at impact", () => {
    const world = { leader: { x: 0, y: 0 } };
    spawnWeaponHit(world, { x: 20, y: 0, fromX: 0, fromY: 0, style: "w6" });
    spawnWeaponHit(world, { x: 20, y: 0, fromX: 0, fromY: 0, style: "w4", isCrit: true });
    const names = calls.map((c) => c.name);
    expect(names).toContain("hit-cleave");
    expect(names).toContain("hit-twin");
    expect(names).toContain("crit");
  });

  it("a bow shot far from its target plays the launch sound first", () => {
    const world = { leader: { x: 0, y: 0 } };
    spawnWeaponHit(world, { x: 200, y: 0, fromX: 0, fromY: 0, style: "w5" });
    expect(calls[0].name).toBe("shoot-firearrow");
  });

  it("does nothing when there is no audio manager (tests, server)", () => {
    delete window._audio;
    expect(combatSound({ leader: { x: 0, y: 0 } }, "roar", { x: 0, y: 0 })).toBe(false);
  });
});

describe("battle heat drives the music", () => {
  it("near hits heat up, far hits don't, heat cools over time, and a near boss keeps it high", () => {
    const heats = [];
    globalThis.window = globalThis.window || {};
    window._audio = { musicTick: (h) => heats.push(h) };
    const world = { leader: { x: 0, y: 0 }, monsters: [] };
    bumpHeat(world, 0.5, 2000, 0);
    expect(world._combatHeat || 0).toBe(0);
    bumpHeat(world, 0.5, 10, 0);
    expect(world._combatHeat).toBe(0.5);
    updateCombatAudio(world, 1);
    expect(world._combatHeat).toBeLessThan(0.5);
    world.monsters.push({ alive: true, isBoss: true, x: 100, y: 0 });
    updateCombatAudio(world, 1);
    expect(world._combatHeat).toBeGreaterThanOrEqual(0.85);
    expect(heats).toHaveLength(2);
    delete window._audio;
  });
});

describe("DesertMusic", () => {
  it("schedules drums only when the battle is hot, and stops cleanly", () => {
    vi.useFakeTimers();
    const c = fakeCtx();
    const m = new DesertMusic(c, node());
    m.start();
    expect(m.running).toBe(true);
    const drums = vi.spyOn(m, "_drum");
    vi.advanceTimersByTime(200);
    expect(drums).not.toHaveBeenCalled();
    m.setHeat(1);
    c.currentTime += 2;
    vi.advanceTimersByTime(200);
    expect(drums).toHaveBeenCalled();
    m.stop();
    expect(m.running).toBe(false);
    vi.useRealTimers();
  });
});

describe("🔇 الخروج من الخريطة يقطع صوتها", () => {
  it("stopMapAudio يوقف الموسيقى فورًا، وموسيقى القرية لا تبدأ قبل السكتة، ولا ريح في الأراضي", async () => {
    const { AudioManager, MENU_MUSIC_GAP_MS } = await import("../js/audio.js");
    const { MUSIC_MOODS } = await import("../js/audio/desert-music.js");
    expect(MUSIC_MOODS.village.wind).toBe(0);
    const a = Object.create(AudioManager.prototype);
    a.ctx = fakeCtx();
    a.musicGain = node({ gain: param(1) });
    a.musicTick(0.6, "horde");
    expect(a._music.running).toBe(true);
    a.stopMapAudio();
    expect(a._music.running).toBe(false);
    a.musicTick(0, "village");
    expect(a._music.running).toBe(false); // سكتة واضحة بعد الخروج
    a._mapAudioStoppedAt = performance.now() - MENU_MUSIC_GAP_MS - 10;
    a.musicTick(0, "village");
    expect(a._music.running).toBe(true);
    a._music.stop();
    clearInterval(a._musicWatch);
  });
});
