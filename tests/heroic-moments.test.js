// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import { STREAK_TIERS, streakTierFor, onKillStreak, bossIntro, bossFall, heroicTimeScale, updateHeroic } from "../js/combat/heroic-moments.js";
import { RECIPES } from "../js/audio/combat-synth.js";

function world(extra = {}) {
  return { leader: { x: 0, y: 0 }, monsters: [], engine: { camera: { zoom: 1, maxZoom: 3 }, shake: vi.fn() }, ...extra };
}

beforeEach(() => { document.body.innerHTML = ""; document.body.className = ""; });

describe("kill streak", () => {
  it("announces only at the tier thresholds and every 10 after 20", () => {
    expect(streakTierFor(2)).toBeNull();
    expect(streakTierFor(3).title).toBe("ثلاثية!");
    expect(streakTierFor(4)).toBeNull();
    expect(streakTierFor(30).title).toContain("30");
    for (const t of STREAK_TIERS) expect(RECIPES["streak-" + Math.min(4, t.tier)]).toBeTypeOf("function");
  });

  it("shows one banner (newer replaces older) with the count", () => {
    const w = world();
    onKillStreak(w, 3);
    onKillStreak(w, 5);
    const b = document.querySelectorAll("#hm-streak");
    expect(b).toHaveLength(1);
    expect(b[0].textContent).toContain("×5");
    expect(b[0].textContent).toContain("مذبحة");
  });
});

describe("boss intro", () => {
  it("plays once per spawn when the leader comes near, and again after the boss respawns", () => {
    const w = world();
    const boss = { isBoss: true, alive: true, x: 1000, y: 0, name: "<b>عقرب</b>" };
    w.monsters.push(boss);
    updateHeroic(w, 1);
    expect(boss._introShown).toBeFalsy();
    boss.x = 200;
    updateHeroic(w, 1);
    expect(boss._introShown).toBe(true);
    expect(document.body.classList.contains("hm-cinema")).toBe(true);
    // الاسم يُعرض نصًا لا HTML
    expect(document.querySelector(".hm-boss-name").innerHTML).toContain("&lt;b&gt;");
    expect(bossIntro(w, boss)).toBe(false);
    boss.alive = false;
    updateHeroic(w, 1);
    boss.alive = true;
    updateHeroic(w, 1);
    expect(boss._introShown).toBe(true);
  });

  it("is skipped in battle royale", () => {
    const w = world({ mode: "battle_royale" });
    const boss = { isBoss: true, alive: true, x: 10, y: 0 };
    w.monsters.push(boss);
    updateHeroic(w, 1);
    expect(boss._introShown).toBeFalsy();
  });
});

describe("boss fall slow motion", () => {
  it("slows time and zooms in, then returns exactly to normal speed and zoom", () => {
    const w = world();
    w.engine.camera.zoom = 1.2;
    bossFall(w, { x: 0, y: 0 });
    const scaled = [];
    let maxZoom = 0;
    for (let i = 0; i < 120; i++) {
      scaled.push(heroicTimeScale(w, 1 / 60));
      maxZoom = Math.max(maxZoom, w.engine.camera.zoom);
    }
    expect(Math.min(...scaled)).toBeLessThan(0.3 / 60);
    expect(maxZoom).toBeGreaterThan(1.4);
    expect(w._slowMo).toBeNull();
    expect(w.engine.camera.zoom).toBe(1.2);
    expect(heroicTimeScale(w, 0.016)).toBe(0.016);
  });

  it("never slows battle royale", () => {
    const w = world({ mode: "battle_royale" });
    expect(bossFall(w, {})).toBe(false);
    expect(heroicTimeScale(w, 0.016)).toBe(0.016);
  });
});
