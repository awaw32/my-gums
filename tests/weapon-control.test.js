import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { WEAPON_ABILITIES } from "../js/combat/weapon-abilities.js";
import { flushMonsterDamage, queueMonsterControl, queueMonsterDamage } from "../js/map-events.js";

const require = createRequire(import.meta.url);
const { ABILITY_CONTROL, STUN_FREE_MS, applyAbilityControl } = require("../server/logic/weaponControl.js");
const { controlFactor } = require("../server/logic/weaponUlt.js");

const mon = (extra = {}) => ({ id: 1, alive: true, hp: 100, maxHp: 100, x: 0, y: 0, ...extra });

describe("💫 تثبيت الأسلحة وإبطاؤها على وحوش الخادم", () => {
  it("المدد مطابقة لوصف القدرات عند اللاعب", () => {
    for (const [id, a] of Object.entries(WEAPON_ABILITIES)) {
      const want = {};
      if (a.passive.type === "stun") want[1] = { stunS: a.passive.duration };
      if (a.passive.type === "slow") want[1] = { slow: a.passive.slowPercent, slowS: a.passive.duration };
      if (a.active.stunDuration) want[2] = { stunS: a.active.stunDuration };
      expect(ABILITY_CONTROL[id] || {}, id).toEqual(want);
    }
  });

  it("الرمح يثبّت ثم يفلت الوحش مدة، والفأس تبطئ", () => {
    const c = {}, m = mon();
    expect(applyAbilityControl(c, "w3", 1, m, 0)).toBe(true);
    expect(controlFactor(m, 500)).toBe(0);
    expect(controlFactor(m, 1100)).toBe(1);
    // لاعب آخر لا يجمّده إلى الأبد
    expect(applyAbilityControl({}, "w3", 2, m, 1100)).toBe(false);
    expect(applyAbilityControl({}, "w3", 2, m, 1001 + STUN_FREE_MS)).toBe(true);
    const s = mon();
    applyAbilityControl({}, "w6", 1, s, 0);
    expect(controlFactor(s, 500)).toBeCloseTo(0.7);
  });

  it("سلاح بلا تثبيت أو نوع مخترع أو زعيم: لا أثر", () => {
    for (const [w, k] of [["w1", 1], ["w3", 9], ["__proto__", 1], [undefined, 1]]) {
      const m = mon();
      expect(applyAbilityControl({}, w, k, m, 0)).toBe(false);
      expect(controlFactor(m, 100)).toBe(1);
    }
    const boss = mon({ isBoss: true });
    applyAbilityControl({}, "w3", 2, boss, 0);
    expect(controlFactor(boss, 100)).toBe(1);
  });

  it("الجوال يرفق النوع بصف الضرر مرة واحدة", () => {
    const m = mon({ _srv: true });
    const w = { netSync: { isConnected: true }, sent: [], _sendWS(x) { this.sent.push(x); } };
    queueMonsterControl(w, m, 1);
    queueMonsterDamage(w, m, 50);
    expect(flushMonsterDamage(w, true).h).toEqual([[1, 50, 1]]);
    queueMonsterDamage(w, m, 20);
    expect(flushMonsterDamage(w, true).h).toEqual([[1, 20]]);
  });
});
