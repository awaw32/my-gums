// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  RUN_POWERS, createRunPowers, rollOffer, takePower, rankOf, defaultPick, cardOf,
  powerHpMult, powerTakenMult, powerIntervalMult, powerDamageMult, powerGoldMult, waveStrength,
} from "../js/modes/run-powers.js";
import { onPowerStrike, onHeroHit, genieRescue } from "../js/modes/run-power-effects.js";
import { openPowerPick, tickPowerPick, choosePower, rerollPowers, closePowerPick } from "../js/ui/power-pick.js";
import { WeaponAbilityManager } from "../js/combat/weapon-abilities.js";
import { heroBuffMult } from "../js/damage.js";
import { hitBasis } from "../js/vitals.js";
import { HordeMode } from "../js/modes/horde-mode.js";
import coop from "../server/logic/coopHorde.js";
import { existsSync } from "fs";

function world(ranks = {}) {
  const w = {
    W: 2400, H: 2400, mode: "horde", worldFx: [], monsters: [], armyUnits: [], drops: [], treasureChests: [],
    leader: { x: 0, y: 0, hp: 500, maxHp: 1000, speed: 140 },
    economy: { level: 10, addRaw() {}, addXp() {} }, army: { weapons: [{ id: "w1", level: 1 }], unitLevel: 1 }, _equippedWeapon: "w1",
    sessionStats: {}, _weaponAbilities: new WeaponAbilityManager(), _sendWS: vi.fn(),
    hits: [],
    initArmyUnits(n) { this.armyUnits = Array.from({ length: n }, () => ({ hp: 10, maxHp: 10 })); },
    damageMonster(m, d) { this.hits.push([m.id, d]); m.hp -= d; if (m.hp <= 0) m.alive = false; },
    createMonster: (id, x, y) => ({ id, x, y, alive: true, hp: 1000, maxHp: 1000, damage: 100, radius: 12, name: "وحش" }),
  };
  w._activeMode = { modeName: "horde", world: w, powers: { ...createRunPowers(), ranks: { ...ranks } } };
  return w;
}
const mon = (id, x = 0) => ({ id, x, y: 0, alive: true, hp: 1e6, maxHp: 1e6, radius: 12 });

describe("🎴 بطاقات القوى", () => {
  it("ثلاث قوى مختلفة دائمًا، منها هجوم وصمود", () => {
    const w = world();
    for (let i = 0; i < 300; i++) {
      const o = rollOffer(w, w._activeMode.powers);
      expect(new Set(o).size).toBe(3);
      const kinds = o.map((id) => RUN_POWERS[id].kind);
      expect(kinds).toContain("atk");
      expect(kinds).toContain("def");
      expect(o).not.toContain("zeal"); // لا ضربة قاضية مفتوحة
      expect(o).not.toContain("genie"); // يظهر بعد قوتين
    }
  });

  it("القوة التي بلغت ثلاث نجوم لا تُعرض ثانية، والقوى تكفي 19 موجة", () => {
    const w = world();
    const run = w._activeMode.powers;
    for (let i = 0; i < 19; i++) {
      run.offer = rollOffer(w, run, { ult: true });
      expect(run.offer.length).toBe(3);
      for (const id of run.offer) if (!RUN_POWERS[id].instant) expect(rankOf(run, id)).toBeLessThan(RUN_POWERS[id].vals.length);
      takePower(run, i % 3);
    }
    for (const [id, r] of Object.entries(run.ranks)) expect(r).toBeLessThanOrEqual(RUN_POWERS[id].vals.length);
  });

  it("لكل قوة صورة موجودة ونص لكل نجمة، والاسم يناسب السلاح", () => {
    for (const weapon of ["w1", "w2"]) {
      const w = { ...world(), _equippedWeapon: weapon };
      for (const id of Object.keys(RUN_POWERS)) {
        for (let r = 0; r < RUN_POWERS[id].vals.length; r++) {
          const c = cardOf(w, { ranks: r ? { [id]: r } : {} }, id);
          expect(existsSync(c.icon), c.icon).toBe(true);
          expect(c.text).not.toMatch(/undefined|NaN/);
        }
      }
    }
    expect(cardOf({ _equippedWeapon: "w5" }, createRunPowers(), "fire").name).toBe("سهام نارية");
    expect(cardOf({ _equippedWeapon: "w6" }, createRunPowers(), "fire").name).toBe("نصل ملتهب");
  });

  it("إن انتهى الوقت تُختار ترقية لما عنده", () => {
    expect(defaultPick({ ranks: { fist: 1 }, offer: ["blood", "horn", "fist"] })).toBe(2);
    expect(defaultPick({ ranks: {}, offer: ["blood", "horn", "fist"] })).toBe(0);
  });
});

describe("⚔️ أثر القوى", () => {
  it("بلا قوى (أو خارج الأنماط) كل المضاعفات 1", () => {
    for (const w of [world(), { leader: {} }, null]) {
      for (const f of [powerHpMult, powerTakenMult, powerIntervalMult, powerDamageMult, powerGoldMult]) expect(f(w)).toBe(1);
    }
  });

  it("زند المحارب يزيد ضربة البطل، وقلب الجمل لا يكبّر ضربات الوحوش", () => {
    expect(heroBuffMult(world({ fist: 1 }))).toBeCloseTo(1 + RUN_POWERS.fist.vals[0]);
    const a = world(), b = world({ heart: 2 });
    b.leader.maxHp = a.leader.maxHp * powerHpMult(b);
    expect(hitBasis(b)).toBeCloseTo(hitBasis(a));
  });

  it("النار تشتعل ولا تتراكم مع نفسها", () => {
    const w = world({ fire: 3 });
    const m = mon("a");
    vi.spyOn(Math, "random").mockReturnValue(0);
    onPowerStrike(w, m, 1000);
    onPowerStrike(w, m, 1000);
    vi.restoreAllMocks();
    expect(w._weaponAbilities.activeEffects.get("a").length).toBe(1);
    w._weaponAbilities.update(1);
    expect(w._weaponAbilities.getDotDamage("a")).toBe(200);
  });

  it("سرقة الدم تشفي الحي ولا تُنهض الساقط", () => {
    const w = world({ blood: 1 });
    onPowerStrike(w, mon("a"), 100);
    expect(w.leader.hp).toBeCloseTo(500 + 1000 * RUN_POWERS.blood.vals[0]);
    w._activeMode._coopDown = true;
    w.leader.hp = 1;
    onPowerStrike(w, mon("a"), 100);
    expect(w.leader.hp).toBe(1);
  });

  it("عاصفة الرمل كل 5 ضربات تصيب الجيران لا الهدف ولا البعيد", () => {
    const w = world({ storm: 1 });
    const t = mon("t");
    w.monsters = [t, mon("near", 60), mon("far", 400)];
    for (let i = 0; i < 4; i++) onPowerStrike(w, t, 100);
    expect(w.hits).toEqual([]);
    onPowerStrike(w, t, 100);
    expect(w.hits).toEqual([["near", 60]]);
  });

  it("شوك الصبار يؤذي من ضرب البطل", () => {
    const w = world({ cactus: 1 });
    onHeroHit(w, mon("a"));
    expect(w.hits[0][1]).toBeGreaterThan(0);
  });

  it("جنّي المصباح ينهض مرة واحدة", () => {
    const w = world({ genie: 1 });
    w.leader.hp = 0;
    expect(genieRescue(w)).toBe(true);
    expect(w.leader.hp).toBe(500);
    w.leader.hp = 0;
    expect(genieRescue(w)).toBe(false);
    expect(genieRescue({ leader: { hp: 0 } })).toBe(false);
  });
});

describe("🖼️ شاشة الاختيار", () => {
  beforeEach(() => { document.body.innerHTML = ""; vi.useFakeTimers(); });
  afterEach(() => vi.useRealTimers());

  it("تعرض ثلاث بطاقات، ولمسة قتال متأخرة لا تختار، والتبديل مرة واحدة", () => {
    const w = world(), mode = w._activeMode;
    const done = vi.fn();
    openPowerPick(mode, { title: "الموجة 1 انتهت", onDone: done });
    const card = () => document.querySelector("#power-pick .rpw-card");
    expect(document.querySelectorAll("#power-pick .rpw-card").length).toBe(3);
    card().click();
    expect(done).not.toHaveBeenCalled();
    expect(rerollPowers(mode)).toBe(true);
    expect(rerollPowers(mode)).toBe(false);
    vi.advanceTimersByTime(600);
    card().click();
    expect(done).toHaveBeenCalledOnce();
    expect(mode.powers.picks).toBe(1);
    expect(mode.powers.offer).toBe(null);
    expect(document.getElementById("power-pick")).toBe(null);
  });

  it("البطل لا يُؤذى والبطاقات مفتوحة، وينتهي الوقت فتُختار بطاقة", () => {
    const w = world(), mode = w._activeMode;
    openPowerPick(mode, { title: "", seconds: 5 });
    expect(powerTakenMult(w)).toBe(0);
    expect(tickPowerPick(mode, 4)).toBe(true);
    expect(tickPowerPick(mode, 2)).toBe(false);
    expect(mode.powers.picks).toBe(1);
  });

  it("نداء النجدة يعيد الجنود، والخروج يغلق البطاقات", () => {
    const w = world(), mode = w._activeMode;
    mode.powers.offer = ["horn", "fist", "blood"];
    choosePower(mode, 0);
    expect(w.armyUnits.length).toBe(8);
    expect(mode.powers.ranks.horn).toBeUndefined();
    openPowerPick(mode, { title: "" });
    closePowerPick(mode);
    expect(document.getElementById("power-pick")).toBe(null);
  });
});

describe("🌊 الحشد مع القوى", () => {
  it("الموجة التالية تنتظر الاختيار", () => {
    const w = world();
    const mode = new HordeMode(w);
    w._activeMode = mode;
    mode.init();
    w.monsters.forEach((m) => { m.alive = false; });
    for (let i = 0; i < 25; i++) mode.update(0.05);
    expect(mode.powers.offer.length).toBe(3);
    for (let i = 0; i < 100; i++) mode.update(0.05); // 5 ثوانٍ: أطول من الاستراحة
    expect(mode._wave).toBe(1);
    choosePower(mode, 0);
    for (let i = 0; i < 70; i++) mode.update(0.05);
    expect(mode._wave).toBe(2);
  });

  it("شدة الموجات متطابقة بين العميل والخادم وتزيد دائمًا", () => {
    for (let n = 1; n <= 20; n++) {
      expect(waveStrength(n)).toBe(coop.waveStrength(n));
      if (n > 1) expect(waveStrength(n)).toBeGreaterThan(waveStrength(n - 1));
    }
  });
});

describe("🤝 اختيار القوى في الحشد التعاوني", () => {
  function restRoom() {
    let t = 1000;
    const co = coop.createCoopHorde({ now: () => t });
    co.join({ username: "a", partyCode: "P" });
    const room = co.join({ username: "b", partyCode: "P" });
    const clear = () => { while (room.phase === "fight") co.creditKill("a"); };
    clear();
    return { co, room, clear, at: (ms) => { t += ms; co.tick(); } };
  }

  it("الموجة تبدأ سريعًا حين يختار الجميع", () => {
    const { co, room, at } = restRoom();
    expect(co.powerPicked("a")).toBe(true);
    expect(co.powerPicked("a")).toBe(false); // مرة لكل موجة
    at(coop.COOP_REST_PICKED_MS + 1);
    expect(room.phase).toBe("rest");
    expect(co.publicState(room).members.map((m) => m.picked)).toEqual([true, false]);
    co.powerPicked("b");
    at(coop.COOP_REST_PICKED_MS + 1);
    expect(room.wave).toBe(2);
  });

  it("من لم يختر لا يوقف فريقه، ومن غادر لا يُنتظر", () => {
    const one = restRoom();
    one.at(coop.COOP_REST_MS + 1);
    expect(one.room.wave).toBe(2);
    const two = restRoom();
    two.co.powerPicked("a");
    two.co.leave("b");
    two.at(coop.COOP_REST_PICKED_MS + 1);
    expect(two.room.wave).toBe(2);
  });

  it("سقف الضرر يرتفع بعدد الاختيارات التي عدّها الخادم فقط، وله حد", () => {
    const { co, room, clear, at } = restRoom();
    expect(co.powerHeadroom("a")).toBe(1);
    expect(co.powerHeadroom("غريب")).toBe(1);
    for (let i = 0; i < 18; i++) {
      co.powerPicked("a"); co.powerPicked("b");
      at(coop.COOP_REST_PICKED_MS + 1);
      expect(co.powerPicked("a")).toBe(false); // أثناء القتال
      if (room.boss) co.creditKill("a", { boss: true });
      clear();
    }
    expect(co.powerHeadroom("a")).toBe(2.5);
  });
});
