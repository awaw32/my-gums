import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { applyMonsterRoster } from "../js/monster-sync.js";

const require = createRequire(import.meta.url);
const rv = require("../server/logic/brRivals.js");
const { createBrMatches } = require("../server/logic/brMatch.js");
const { createModeMonsters } = require("../server/logic/modeMonsters.js");
const { createDamageLedger } = require("../server/logic/monsterCombat.js");
const { nearObstacle } = require("../server/logic/mapObstacles.js");

/** مولّد ثابت: المباريات نفسها في كل تشغيل */
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function match({ humans = ["me"], seed = 1, dmg = 20, level = 5 } = {}) {
  let t = 1_000_000;
  const rand = seeded(seed);
  const worldClients = new Map();
  const br = createBrMatches({ now: () => t });
  const down = [];
  const mm = createModeMonsters({
    worldClients, statsOf: () => ({ level, dmg }), rand, now: () => t,
    ledger: createDamageLedger({ getCap: () => 1e6, now: () => t }),
    keyOf: (c) => { const m = br.matchOf(c.username); return m && !m.ended && m.alive.has(c.username) ? `br:${m.id}` : null; },
    brMatch: (k) => br.matches.get(k.slice(3)) || null,
    onKill: (inst, m, by) => { if (m.tag === "rival") { br.eliminateRival(inst.key.slice(3), m.name, by); down.push({ name: m.name, by, at: t }); } },
  });
  humans.forEach((username, i) => {
    const received = [];
    worldClients.set(username, { username, mode: "battle_royale", x: 1000 + i * 30, y: 1000, received, ws: { readyState: 1, send: (x) => received.push(JSON.parse(x)) } });
  });
  const m = br.start("m", humans, 600, rv.rivalNames(humans, rv.BR_FILL, rand));
  const start = t;
  return {
    br, mm, m, down, me: worldClients.get("me"), age: () => t - start,
    inst: () => mm.instances.get("br:m"),
    run(ms, each) { for (let i = 0; i < ms && !m.ended; i += 50) { t += 50; mm.step(0.05, t); each?.(); } },
  };
}

describe("🤖 الخصوم الآليون في المعركة الملكية", () => {
  it("يكملون العدد إلى 8 بأسماء مختلفة معلّمة، ولا يأخذون اسم لاعب", () => {
    expect(rv.rivalNames(["a"])).toHaveLength(7);
    expect(rv.rivalNames(["a", "b", "c"])).toHaveLength(5);
    expect(rv.rivalNames(Array.from({ length: 9 }, (_, i) => `p${i}`))).toHaveLength(0);
    const all = rv.rivalNames(["🤖 صقر الرمال"], 99);
    expect(all).not.toContain("🤖 صقر الرمال");
    expect(new Set(all).size).toBe(all.length);
    expect(all.every((n) => n.startsWith("🤖 "))).toBe(true);
  });

  it("يصلون للجوال أبطالًا بأسلحة، بعيدين عن اللاعب وخارج الصخور", () => {
    const g = match();
    g.run(50);
    const roster = g.me.received.find((x) => x.type === "mode_monsters");
    const list = roster.list.filter((x) => x.tag === "rival");
    expect(list).toHaveLength(7);
    for (const r of list) {
      expect(r.hero && r.weapon).toBeTruthy();
      expect(nearObstacle(r.x, r.y)).toBe(false);
      expect(Math.hypot(r.x - g.me.x, r.y - g.me.y)).toBeGreaterThan(300);
    }
    const w = { mode: "battle_royale", monsters: [] };
    applyMonsterRoster(w, roster.list, roster.t, 0, roster.k);
    expect(w.monsters.filter((x) => x._rival)).toHaveLength(7);
  });

  it("لا يهاجمون اللاعب في أول 20 ثانية، ولا يجتمع أكثر من اثنين عليه بعدها", () => {
    const g = match({ seed: 3 });
    const hitsOnMe = () => g.me.received.filter((x) => x.type === "mode_mon_atk").flatMap((x) => x.a)
      .filter((a) => a[2][0] === "me" && g.inst()?.monsters.find((x) => x.id === a[0])?.tag === "rival");
    g.run(rv.START_GRACE_MS - 100);
    expect(hitsOnMe()).toHaveLength(0);
    let most = 0, everHit = false;
    g.run(200_000, () => {
      most = Math.max(most, (g.inst()?.monsters || []).filter((x) => x.alive && x._target === "me").length);
      everHit = everHit || hitsOnMe().length > 0;
      g.me.received.length = 0;
    });
    expect(most).toBeLessThanOrEqual(rv.MAX_ON_HUMAN);
    expect(everHit).toBe(true);
  });

  it("لا يدخلون الصخور ويلحقون بالمنطقة حين تضيق", () => {
    const g = match({ seed: 5 });
    let inRock = 0;
    g.run(300_000, () => { for (const x of g.inst()?.monsters || []) if (x.alive && x.tag === "rival" && nearObstacle(x.x, x.y)) inRock++; });
    expect(inRock).toBe(0);
    const zone = rv.zoneAt(g.age());
    for (const x of g.inst()?.monsters || []) if (x.alive && x.tag === "rival") expect(Math.hypot(x.x - zone.x, x.y - zone.y)).toBeLessThan(zone.r + 90);
  });

  it("اللاعب الوحيد يفوز حين يسقط الجميع، وقتل الآلي يُحسب له", () => {
    const g = match({ seed: 7 });
    g.run(1000);
    const r = g.inst().monsters.find((x) => x.tag === "rival");
    g.me.x = r.x + 10; g.me.y = r.y;
    expect(g.mm.hit(g.me, r.id, 1e6).killed).toBe(true);
    expect(g.br.killsOf("me")).toBe(1);
    expect(g.br.headcount(g.m)).toEqual({ alive: 7, total: 8 });
    for (const name of [...g.m.rivals]) g.br.eliminateRival("m", name, "zone");
    expect(g.m.ended).toBe(true);
    expect(g.br.outcomeOf("me")).toBe("winner");
  });

  it("تنتهي المباراة حين لا يبقى لاعب حقيقي", () => {
    const g = match();
    g.br.eliminate("me", "🤖 برق الصحراء");
    expect(g.m.ended).toBe(true);
    expect(g.m.winner).toBeNull();
  });

  it("المكافأة: كل 4 آليين بقتيل، وأساس الفردية نصف المباراة الحقيقية", () => {
    const g = match();
    for (const name of [...g.m.rivals].slice(0, 5)) g.br.eliminateRival("m", name, "me");
    expect(g.br.rewardOf("me")).toEqual({ kills: 1, base: 50 });
    const two = match({ humans: ["me", "b"] });
    two.br.eliminate("b", "me");
    expect(two.br.rewardOf("me")).toEqual({ kills: 1, base: 100 });
  });

  it("يبقى للاعب من ينافسه: 6 في الدقيقة الأولى (وقد تأخذ العاصفة واحدًا)، ثم يتناقصون إلى اثنين على الأكثر", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const g = match({ seed });
      g.run(59_000);
      const byStorm = () => g.down.filter((d) => d.by === "zone").length;
      expect(g.m.rivals.size + byStorm()).toBeGreaterThanOrEqual(6);
      expect(g.m.rivals.size).toBeGreaterThanOrEqual(5);
      g.run(100_000);
      expect(g.m.rivals.size + byStorm()).toBeGreaterThanOrEqual(4); // العاصفة لا يقيدها MIN_LEFT
      g.run(240_000);
      expect(g.m.rivals.size).toBeLessThanOrEqual(2);
      expect(g.down.some((d) => d.by.startsWith("🤖"))).toBe(true);
    }
  });

  it("من تعافى فبقي له كسر من نقطة يسقط بالضربة، ولا يصير خالدًا", () => {
    const g = match();
    g.run(1000);
    const r = g.inst().monsters.find((x) => x.tag === "rival");
    Object.assign(g.me, { x: r.x + 20, y: r.y });
    r.hp = 50.6;
    const hit = g.mm.hit(g.me, r.id, 50);
    expect(hit.killed || g.mm.hit(g.me, r.id, 1).killed).toBe(true);
    expect(g.m.rivals.has(r.name)).toBe(false);
  });
});

describe("⚖️ صعوبة الآليين حسب مستوى اللاعب", () => {
  const { computePlayerStats } = require("../server/logic/formulas.js");
  const rival = (level, hitDmg) => rv.makeRival({}, "🤖 x", { level, hitDmg, zone: rv.zoneAt(0), rand: () => 0.5 });

  it("لا آلي يُسقط بطلًا (120 صحة) بضربتين مهما علا المستوى، ومعه قاطع الطريق", () => {
    for (const level of [1, 20, 60, 100]) {
      const strongest = rival(level, 500).damage * 1.25 * rv.LATE.mult;
      expect(strongest * 2, `مستوى ${level}`).toBeLessThan(120);
    }
    expect(rival(60, 500).damage).toBeGreaterThan(rival(1, 500).damage);
    const g = match({ level: 60 });
    g.run(100);
    for (const b of g.inst().monsters.filter((x) => x.tag !== "rival")) expect(b.damage).toBe(rv.BANDIT_DAMAGE);
  });

  it("السلاح القوي يُسقط الآلي أسرع، لكن ليس بضربتين", () => {
    const strikes = (w, stars, level) => {
      const stats = computePlayerStats({ level, army_power: 20000, equippedWeapon: w, weapons: [{ id: w, level: stars }] });
      const factor = rv.strikeFactor(w, stats);
      const perStrike = Math.pow(factor, 1 / 0.7); // متوسط الضربة الفعلي (قدرة السلاح والحرجة)
      return rival(level, factor).hp && (rv.HITS[1] * factor) / perStrike;
    };
    expect(strikes("w6", 5, 60)).toBeGreaterThan(5);
    expect(strikes("w6", 5, 60)).toBeLessThan(strikes("w1", 5, 60));
    expect(rv.strikeFactor("", null)).toBe(1);
    expect(rv.strikeFactor("constructor", {})).toBe(1);
  });

  it("أثر قدرات الأسلحة مطابق لتعريفها في الجوال", async () => {
    const { WEAPON_ABILITIES } = await import("../js/combat/weapon-abilities.js");
    for (const [id, mult] of Object.entries(rv.ABILITY_MULT)) {
      const a = WEAPON_ABILITIES[id].active, p = WEAPON_ABILITIES[id].passive;
      expect(a.chance, `${id}: قدرة بلا فرصة تعمل مع كل ضربة`).toBeGreaterThan(0);
      // الدائرة (radius) تضرب الهدف نفسه مرة ثانية
      const active = a.chance * a.multiplier * (a.radius ? 2 : 1);
      const passive = p.type === "crit_boost" ? 1 + p.chance * p.bonusCritDamage
        : p.hitShare ? 1 + p.chance * p.hitShare * p.duration / (1 + active) // نزيف وحرق
          : p.defenseReduction ? 1 + 0.8 * p.defenseReduction // مفعوله باقٍ نحو 80% من القتال
            : 1;
      expect(Math.abs(mult / ((1 + active) * passive) - 1), id).toBeLessThan(0.08);
    }
  });

  it("السلاح الأغلى أقوى ضربة عند كل عدد نجوم", () => {
    const { WEAPON_DEFS } = require("../server/db/databaseHelper.js");
    const byPrice = [...WEAPON_DEFS].sort((a, b) => a.cashPrice - b.cashPrice).map((w) => w.id);
    for (let stars = 0; stars <= 5; stars++) {
      const power = byPrice.map((id) => rv.strikeFactor(id, computePlayerStats({ level: 20, army_power: 20000, equippedWeapon: id, weapons: [{ id, level: stars }] })));
      for (let i = 1; i < power.length; i++) expect(power[i], `${byPrice[i]} عند ${stars} نجوم`).toBeGreaterThan(power[i - 1]);
    }
  });

  it("ضربة الآلي تشتد في آخر المباراة", () => {
    const m = { damage: 10 };
    expect(rv.rivalHit(m, 30_000)).toBe(10);
    expect(rv.rivalHit(m, 75_000)).toBe(15);
    expect(rv.rivalHit(m, 300_000)).toBe(20);
  });

  it("من أصاب عدة آليين بضربة واسعة لا يجتمعون كلهم عليه", () => {
    const g = match({ seed: 4 });
    g.run(1000);
    const rivals = g.inst().monsters.filter((x) => x.tag === "rival");
    rivals.forEach((r, i) => { r.x = g.me.x + 60 + i * 5; r.y = g.me.y; });
    for (const r of rivals) g.mm.hit(g.me, r.id, 1);
    let most = 0;
    g.run(5000, () => { most = Math.max(most, rivals.filter((x) => x.alive && x._target === "me").length); });
    expect(most).toBe(rv.MAX_ON_HUMAN);
  });
});
