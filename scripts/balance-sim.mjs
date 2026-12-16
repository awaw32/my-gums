// ⚖️ محاكاة تقدم لاعب جشع من الوادي إلى العرش (للتوازن فقط، لا تُشحن مع اللعبة).
// node scripts/balance-sim.mjs [killsPerMin=4] [hoursCap=400]
// يستعمل الأصناف الحقيقية: GameEconomy وGameVillage وGameArmy وcomputePowerScore.
// مصادر الدخل المنمذجة: إنتاج مباني القرية + غنائم القتل (5% من القوة نقدًا و1% ذهبًا،
// combatResolver.computeLoot) + خبرة القتل (js/progression.js). لا يحسب الواحات ولا
// الأحداث ولا المهام ولا البحوث، فهو الحد الأدنى للتقدم.
import { GameEconomy } from "../js/economy.js";
import { GameVillage } from "../js/village.js";
import { GameArmy } from "../js/army.js";
import { computePowerScore, computePowerBreakdown } from "../js/power-score.js";
import { STORY_VILLAGES } from "../js/story.js";
import { getEnemyForLevel, calculateEnemyPower } from "../js/enemies.js";
import { computeKillXp } from "../js/progression.js";
import { OASIS_DATA } from "../js/oasis-manager.js";
import { RESEARCH_DEFS, researchDuration } from "../js/research-tree.js";
import { KINGDOM_BUILDING_DEFS, computeKingdomBuildingCost } from "../js/kingdom-buildings.js";
import { UpgradeTree } from "../js/upgrade-tree.js";

const KPM = Number(process.argv[2]) || 4;
const HOURS_CAP = Number(process.argv[3]) || 400;

export function simulate({ killsPerMin = KPM, hoursCap = HOURS_CAP, log = false, guards = null } = {}) {
  const economy = new GameEconomy();
  const village = new GameVillage(economy);
  // guards = { villageId: [p1..p5] } لتجربة قيم حرس بديلة دون تعديل js/story.js
  if (guards) {
    for (const v of village.villages) if (guards[v.id]) v.buildings = v.buildings.map((b, i) => ({ ...b, monsterPower: guards[v.id][i] }));
    village.initVillage(village.currentVillageId);
  }
  const army = new GameArmy(economy);
  const upgradeTree = new UpgradeTree(economy);
  const researchTree = { research: {} };
  economy.buildings = Object.fromEntries(Object.keys(KINGDOM_BUILDING_DEFS).map((k) => [k, 0]));
  const skills = [];
  for (const br of Object.values(RESEARCH_DEFS)) for (const sk of Object.values(br.skills || {})) skills.push({ key: `${br.id}.${sk.id}`, ...sk });
  let researchBusyUntil = 0;
  const ups = () => {
    const owned = army.weapons.filter((w) => w.owned);
    const best = owned.sort((a, b) => b.power - a.power)[0];
    return computePowerScore({ economy, village, army, equippedWeapon: best?.id, upgradeTree, researchTree });
  };
  const events = [];
  const breakdown = () => {
    const owned = army.weapons.filter((w) => w.owned).sort((a, b) => b.power - a.power);
    const bd = computePowerBreakdown({ economy, village, army, equippedWeapon: owned[0]?.id, upgradeTree, researchTree });
    return Object.fromEntries(bd.components.map((c) => [c.id, Math.round(c.value * 36)]));
  };
  const houseLevel = () => village.villageLevels?.wadi?.b1 || village.buildings.find((b) => b.id === "b1")?.level || 1;
  let t = 0; // دقائق
  const owned = new Set([1]);
  economy.resources.gems = 20; // جواهر الترحيب من الخادم
  const stepMin = 1;
  let villageStart = 0;
  while (t < hoursCap * 60) {
    // دخل دقيقة
    for (let s = 0; s < 60; s += 5) village.update(5);
    const p = ups();
    for (let k = 0; k < killsPerMin * stepMin; k++) {
      const en = calculateEnemyPower(getEnemyForLevel(economy.level), economy.level);
      const lm = 1 + economy.level * 0.02;
      const cap = Math.floor(p * 0.15);
      economy.addRaw("cash", Math.min(cap, Math.floor((en.reward.cash || 5) * lm)));
      economy.addRaw("gold", Math.min(Math.floor(cap * 0.3), Math.floor((en.reward.gold || 1) * lm)));
      economy.addXp(computeKillXp({ playerLevel: economy.level }));
      economy.resources.gems += 0.02 + (en.reward.gems || 0); // فرصة جوهرة 2% (serverGems.rollKillDrops)
    }
    // الواحات: تُحتل بالقوة + الذهب، ودخلها ذهب كل 15 ثانية
    for (const o of OASIS_DATA) {
      if (!owned.has(o.id) && p >= o.capturePower && economy.canAfford("gold", o.goldCost)) {
        economy.spend("gold", o.goldCost); owned.add(o.id);
        events.push({ t, ev: `oasis ${o.id}`, level: economy.level, ups: p, villageMin: 0 });
      }
      if (owned.has(o.id)) economy.addRaw("gold", o.income * 4);
    }
    // إنفاق جشع: بناء ← انتقال ← أرخص ما يرفع القوة
    let spent = true;
    let guard = 0;
    while (spent && guard++ < 200) {
      spent = false;
      const power = ups();
      const locked = village.buildings.filter((b) => b.state === "locked").sort((a, b) => a.currentMonsterPower - b.currentMonsterPower)[0];
      if (locked && power >= locked.currentMonsterPower && locked.canAfford(economy)) {
        locked.fight(power, economy);
        locked.constructTimer = 0; locked.state = "ready"; locked.level = 1;
        spent = true; continue;
      }
      if (village.canMoveToNext()) {
        const from = village.currentVillageId;
        village.moveToNext();
        events.push({ t, ev: `move ${from}→${village.currentVillageId}`, level: economy.level, ups: ups(), villageMin: t - villageStart, parts: breakdown() });
        villageStart = t;
        spent = true; continue;
      }
      // خيارات الشراء: [تكلفة نقدية مكافئة، قوة مضافة، تنفيذ]
      const opts = [];
      for (const b of village.buildings) {
        if (b.state === "ready" && b.canUpgrade(economy)) opts.push({ c: (b.currentUpgradeCost.cash || 0) + 4 * (b.currentUpgradeCost.gold || 0), run: () => b.upgrade(economy) });
      }
      if (economy.canAfford("cash", army.unitUpgradeCost) && army.unitLevel < army.maxUnitLevel) opts.push({ c: army.unitUpgradeCost, run: () => army.upgradeUnits() });
      if (economy.canAfford("gold", army.trainingUpgradeCost) && army.trainingLevel < army.maxTrainingLevel) opts.push({ c: 4 * army.trainingUpgradeCost, run: () => army.upgradeTraining() });
      // مباني المملكة: بيت الزعيم يحد البقية، والأكاديمية تحد البحوث (مستويان لكل مستوى)
      const kb = economy.buildings;
      for (const [id, d] of Object.entries(KINGDOM_BUILDING_DEFS)) {
        const lvl = kb[id] || 0;
        if (lvl >= d.maxLevel || (id !== "chiefPalace" && lvl >= (kb.chiefPalace || 0))) continue;
        const cost = computeKingdomBuildingCost(id, lvl);
        if (Object.entries(cost).every(([r, a]) => economy.canAfford(r, a))) {
          opts.push({ c: (cost.cash || 0) + 4 * (cost.gold || 0) + 40 * (cost.hammers || 0) + 50 * (cost.scrolls || 0),
            run: () => { for (const [r, a] of Object.entries(cost)) economy.spend(r, a); kb[id] = lvl + 1; } });
        }
      }
      for (const pth of upgradeTree.getPaths()) {
        if (pth.currentLevel < pth.maxLevel && upgradeTree.canUpgrade(pth.id)) opts.push({ c: 4 * pth.cost, run: () => upgradeTree.upgrade(pth.id) });
      }
      if (t >= researchBusyUntil) {
        const cap = 2 * (kb.researchAcademy || 0);
        for (const sk of skills) {
          const lvl = researchTree.research[sk.key] || 0;
          if (lvl >= sk.maxLevel || lvl >= cap) continue;
          if (sk.requires && !(researchTree.research[sk.key.split(".")[0] + "." + sk.requires] > 0)) continue;
          const cost = {};
          for (const [r, a] of Object.entries(sk.baseCost)) cost[r] = Math.floor(a * Math.pow(sk.costScale, lvl));
          if (Object.entries(cost).every(([r, a]) => economy.canAfford(r, a))) {
            opts.push({ c: (cost.cash || 0) + 4 * (cost.gold || 0) + 50 * (cost.scrolls || 0),
              run: () => { for (const [r, a] of Object.entries(cost)) economy.spend(r, a); researchTree.research[sk.key] = lvl + 1; researchBusyUntil = t + researchDuration(lvl) / 60; } });
          }
        }
      }
      for (const w of army.weapons) {
        if (!w.owned && economy.level >= w.requireLevel && economy.canAfford("cash", w.cashPrice)) opts.push({ c: w.cashPrice, run: () => w.buy(economy) });
      }
      // الأرخص أولًا، لكن نوفر للمبنى المقفل التالي إن كانت قوتنا تكفيه
      if (locked && power >= locked.currentMonsterPower) break;
      opts.sort((a, b) => a.c - b.c);
      if (opts.length) { opts[0].run(); spent = true; }
    }
    t += stepMin;
    if (log && t % 60 === 0) console.log(`h${t / 60} L${economy.level} ups ${ups()} village ${village.currentVillageId} cash ${Math.floor(economy.resources.cash)}`);
    if (village.currentVillageId === "throne" && village.isVillageComplete()) {
      events.push({ t, ev: "throne complete", level: economy.level, ups: ups(), villageMin: t - villageStart });
      break;
    }
  }
  return { events, final: { t, level: economy.level, ups: ups(), parts: breakdown(), research: Object.values(researchTree.research).reduce((a, b) => a + b, 0), kingdom: { ...economy.buildings }, unitLevel: army.unitLevel, training: army.trainingLevel, upgradeTree: { ...upgradeTree.levels }, village: village.currentVillageId, buildings: village.buildings.map((b) => `${b.id}:${b.state === "ready" ? b.level : "-"}(${b.currentMonsterPower})`) } };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = simulate({ log: true, guards: process.env.GUARDS ? JSON.parse(process.env.GUARDS) : null });
  for (const e of r.events) console.log(`${(e.t / 60).toFixed(1)}h  ${e.ev}  L${e.level}  UPS ${e.ups}  (${(e.villageMin / 60).toFixed(1)}h in village)`, JSON.stringify(e.parts || {}));
  console.log("final", JSON.stringify(r.final));
  for (const v of STORY_VILLAGES) console.log(v.id, "req L", v.levelRequired, "guards", v.buildings.map((b) => b.monsterPower).join(" "));
}
