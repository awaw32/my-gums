/**
 * ⚔️ نظام الضرر: المصدر الوحيد لضربة البطل وجنوده، ولما يزيدها مؤقتًا.
 *
 *  - ضربة البطل = أساس من قوته ومستواه × (السلاح ونجومه + شجرة الجيش + القبيلة).
 *  - على الوحوش فوقها: مضاعف إعادة الميلاد، وسيوف الشنطة، وقدرة «ضربة قوية».
 *  - ضربة الجندي نصيب من ضربة البطل حسب دوره، وتكبر مع مستوى الجنود والتدريب.
 *  - المعركة الملكية بلا زيادات مؤقتة ولا ميلاد: الجميع متساوون.
 *  - قتال اللاعبين يحسمه الخادم من ضربة البطل وحدها (server/logic/combatResolver.js).
 */
import { computePlayerDamage, damageBonusMult, monsterHitBasis, prestigePveMult } from "./combat-engine.js";
import { powerDamageMult, powerArmyDamageMult } from "./modes/run-powers.js";

export const POWER_STRIKE_MULT = 1.8;
export const RALLY_MULT = 1.3;
/** نقطة ضرر في دور الجندي = 1% من ضربة بطله (المقاتل 5 = 5%) */
export const SOLDIER_SHARE_PER_POINT = 0.01;
export const SOLDIER_DMG_PER_UNIT_LEVEL = 0.01;
export const SOLDIER_DMG_PER_TRAINING = 0.015;

const isRoyale = (w) => w?.mode === "battle_royale";

/** ضربة البطل الثابتة { totalDamage, coreDamage, bonusMult, weaponStats } */
export function heroHit(w) {
  return computePlayerDamage({
    equippedWeapon: w._equippedWeapon || "",
    weapons: w.army?.weapons || [],
    playerLevel: w.economy?.level || 1,
    unitLevel: w.army?.unitLevel || 1,
    prestigeLevel: prestigeOf(w),
    armyPower: w.economy?.power || 5000,
    upgradeTree: w._upgradeTree,
    allianceManager: w._allianceManager,
  });
}

/** economy.prestigeLevel لا وجود له: كان الميلاد يُقرأ 0 دائمًا في ضربة البطل */
export function prestigeOf(w) {
  return w?._prestige?.level ?? w?.economy?.prestigeLevel ?? 0;
}

/** 👑 ضربة البطل على الوحوش بلا الزيادات المؤقتة (وهي التي يحسبها الخادم للضربة القاضية) */
export function heroPveDamage(w, hit = heroHit(w)) {
  return isRoyale(w) ? hit.totalDamage : Math.floor(hit.totalDamage * prestigePveMult(prestigeOf(w)));
}

/** الضربة التي تُقاس بها صحة الوحوش أمام هذا اللاعب */
export function heroMonsterBasis(w) {
  const { coreDamage, bonusMult } = heroHit(w);
  return monsterHitBasis({ coreDamage, bonusMult, prestigeLevel: prestigeOf(w), level: w.economy?.level || 1 });
}

// ───────────────────────────── الزيادات المؤقتة ─────────────────────────────

/**
 * يبدأ مفعول عنصر مستخدم من الحقيبة. النوع نفسه يُجدّد مدته ولا يتراكم.
 * kind: hero (سيف) أو army (خوذة)
 */
export function startGearBuff(w, id, kind, pct, durationMs, now = Date.now()) {
  (w._gearBuffs || (w._gearBuffs = {}))[id] = { kind, pct, until: now + durationMs };
}

/** مضاعف العتاد: المجهز في الشنطة طوال النمط + المستخدم من الحقيبة حتى تنتهي مدته */
export function gearMult(w, kind, now = Date.now()) {
  if (isRoyale(w)) return 1;
  let pct = w._activeMode ? Number(w._loadoutDamage?.[kind]) || 0 : 0;
  for (const [id, b] of Object.entries(w._gearBuffs || {})) {
    if (b.until <= now) delete w._gearBuffs[id];
    else if (b.kind === kind) pct += b.pct;
  }
  return 1 + pct / 100;
}

const abilityOn = (w, key) => !isRoyale(w) && !!w._hero?.abilities?.[key]?.active;

export function heroBuffMult(w) {
  return gearMult(w, "hero") * (abilityOn(w, "powerStrike") ? POWER_STRIKE_MULT : 1) * powerDamageMult(w);
}

export function armyBuffMult(w) {
  return gearMult(w, "army") * (abilityOn(w, "rally") ? RALLY_MULT : 1) * powerArmyDamageMult(w);
}

// ───────────────────────────── 🪖 الجنود ─────────────────────────────

export function soldierDamageScale({ unitLevel = 1, trainingLevel = 1 } = {}) {
  return 1
    + (Math.max(1, unitLevel) - 1) * SOLDIER_DMG_PER_UNIT_LEVEL
    + (Math.max(1, trainingLevel) - 1) * SOLDIER_DMG_PER_TRAINING;
}

/**
 * ضربة جندي قبل الحرجة وميزة الدور. كانت رقم الدور الثابت (5 للمقاتل) أمام وحوش بآلاف
 * النقاط، فلا يغيّر الجيش ولا ترقياته شيئًا. في المعركة الملكية تبقى كما كانت.
 */
export function soldierHit(w, unit, hit = heroHit(w)) {
  if (isRoyale(w)) return unit.baseDmg + (unit.dmgBonus || 0) + hit.weaponStats.weaponDamage * 0.3;
  const scale = soldierDamageScale({ unitLevel: w.army?.unitLevel, trainingLevel: w.army?.trainingLevel });
  const pve = prestigePveMult(prestigeOf(w));
  return hit.coreDamage * unit.baseDmg * SOLDIER_SHARE_PER_POINT * scale
    * damageBonusMult(unit.dmgBonus) * pve * armyBuffMult(w);
}
