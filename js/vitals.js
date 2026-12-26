/**
 * ❤️ نظام الدم: المصدر الوحيد لصحة البطل والجنود وأثر الترقيات فيها.
 *
 *  - العالم المفتوح والقصة: صحة البطل من تطويره (heroBaseMaxHp).
 *  - أنماط الحرب (استخراج/حشد/كهف): الضعف بحد أدنى 240، والدرع في الاستخراج فوقها.
 *  - المعركة الملكية: 120 للجميع وجنود بلا ترقيات — مباراة متكافئة عمدًا
 *    (أضرار الخصوم في server/logic/brRivals.js مضبوطة على ذلك).
 *
 * syncVitals تُستدعى كل إطار: أي ترقية تصل للبطل وجنوده فورًا بنسبة دمهم الحالية.
 */
import { computePlayerMaxHp } from "./combat-engine.js";
import { powerHpMult, powerArmyHpMult, powerDodge } from "./modes/run-powers.js";

export const BR_HERO_HP = 120;
/** نصيب كل ترقية من صحة الجندي (نسبة من صحة دوره الأساسية) */
export const SOLDIER_HP_PER_UNIT_LEVEL = 0.04;
export const SOLDIER_HP_PER_TRAINING = 0.05;
export const SOLDIER_HP_PER_BARRACKS = 0.05;
/** أقصى ضربة لوحش في العالم المفتوح والقصة، نسبةً من أساس الضربة (hitBasis) */
export const OPEN_MONSTER_MAX_HIT = 0.08;
export const OPEN_BOSS_MAX_HIT = 0.12;
/** ضربة زعيم الخريطة الأرضية: يُخرج من دائرتها، فسقفها أعلى */
export const MAP_BOSS_MAX_HIT = 0.25;
/** تعافي الواحة: نسبة الصحة في الثانية */
export const OASIS_HEAL_PER_S = 0.04;
/** قيم عناصر العلاج وُضعت لبطل صحته 240: فوقها تكبر بالنسبة نفسها */
const HEAL_REF_HP = 240;

const isRoyale = (w) => w?.mode === "battle_royale";
/** ساقط ينتظر إنعاش فريقه أو الموجة التالية: دمه بيد الإنعاش وحده */
const isDown = (w) => !!(w?._teamDown || w?._activeMode?._coopDown || !(w?.leader?.hp > 0));

/** مدخلات صحة البطل من أنظمة التطوير */
export function heroHpInputs(w) {
  return {
    playerLevel: w?.economy?.level || 1,
    unitLevel: w?.army?.unitLevel || 1,
    trainingLevel: w?.army?.trainingLevel || 1,
    prestigeLevel: w?._prestige?.level ?? w?.economy?.prestigeLevel ?? 0,
    armyYardLevel: w?.economy?.armyYardLevel || 1,
    heroLevel: w?._hero?.level || 1,
  };
}

export function heroBaseMaxHp(w) {
  return computePlayerMaxHp(heroHpInputs(w));
}

/** صحة البطل القصوى حيث يقف الآن */
export function heroMaxHp(w) {
  if (isRoyale(w)) return BR_HERO_HP;
  if (w?._activeMode && typeof w._modeLeaderMaxHp === "function") {
    return Math.round(w._modeLeaderMaxHp(w._activeModeName, w._activeMode.progress) * powerHpMult(w));
  }
  return heroBaseMaxHp(w);
}

/** مضاعف صحة الجنود من مستواهم وتدريبهم وثكنات الفرسان */
export function soldierHpScale({ unitLevel = 1, trainingLevel = 1, barracks = 0 } = {}) {
  return 1
    + (Math.max(1, unitLevel) - 1) * SOLDIER_HP_PER_UNIT_LEVEL
    + (Math.max(1, trainingLevel) - 1) * SOLDIER_HP_PER_TRAINING
    + Math.max(0, barracks) * SOLDIER_HP_PER_BARRACKS;
}

export function soldierScaleOf(w) {
  if (isRoyale(w)) return 1;
  return soldierHpScale({
    unitLevel: w?.army?.unitLevel || 1,
    trainingLevel: w?.army?.trainingLevel || 1,
    barracks: Number(w?.economy?.buildings?.troopBarracks) || 0,
  }) * powerArmyHpMult(w);
}

/** يغيّر السقف ويُبقي نسبة الدم كما هي (ترقية جريح لا تشفيه ولا تُضعفه) */
function setMaxHp(e, maxHp) {
  if (!(maxHp > 0) || e.maxHp === maxHp) return;
  const ratio = e.maxHp > 0 ? Math.max(0, Math.min(1, e.hp / e.maxHp)) : 1;
  e.maxHp = maxHp;
  e.hp = maxHp * ratio;
}

export function syncVitals(w) {
  if (!w || w._modeInitializing) return;
  if (w.leader) setMaxHp(w.leader, heroMaxHp(w));
  const scale = soldierScaleOf(w);
  for (const u of w.armyUnits || []) {
    if (u.baseHp > 0) setMaxHp(u, Math.round(u.baseHp * scale));
  }
}

/** الدم المعروض لغيري: من بقي له أقل من نقطة حيّ لا ميت */
export function shownHp(l) {
  return l.hp > 0 ? Math.max(1, Math.floor(l.hp)) : 0;
}

/** تعافٍ بطيء خارج القتال، وسريع داخل واحة العالم المفتوح */
export function regenVitals(w, dt) {
  const L = w?.leader;
  const oasis = !!L && !w._activeMode && !isRoyale(w) && !w._campaignMode && !!w.isInSafeZone?.(L.x, L.y);
  const grow = (e, perSec) => {
    if (e.fighting || !(e.hp > 0) || e.hp >= e.maxHp) return; // الميت لا يتعافى قبل فحص السقوط
    e.hp = Math.min(e.maxHp, e.hp + e.maxHp * Math.max(perSec, oasis ? OASIS_HEAL_PER_S : 0) * dt);
  };
  for (const u of w.armyUnits || []) grow(u, 0.005);
  if (L && !isDown(w)) grow(L, 1 / 1200);
}

/** قيمة عنصر علاج لهذا البطل: المكتوبة عليه، وتكبر مع من زادت صحته عن 240 */
export function healAmount(maxHp, flat) {
  return Math.round(flat * Math.max(1, (maxHp || 0) / HEAL_REF_HP));
}

/** هل يفيد العلاج الآن؟ (لا: ميت، ساقط ينتظر فريقه، دمه كامل، أو في المعركة الملكية) */
export function canHeal(w) {
  const L = w?.leader;
  return !!L && !isDown(w) && L.hp < L.maxHp && !isRoyale(w);
}

export function healRefusal(w) {
  if (isRoyale(w)) return "⚔️ لا علاج في المعركة الملكية: أسقط خصمًا لتستعيد دمك";
  if (isDown(w)) return "💀 لا علاج وأنت ساقط";
  return "❤️ دم بطلك كامل";
}

/** قدرة «علاج البطل» */
export const HERO_HEAL_RATIO = 0.4;

/** يعالج البطل ويعيد ما زاد فعلًا في دمه (0 = لم يُعالج فلا يُستهلك شيء) */
export function healHero(w, amount) {
  if (!canHeal(w) || !(amount > 0)) return 0;
  const L = w.leader;
  const before = L.hp;
  L.hp = Math.min(L.maxHp, L.hp + amount);
  return Math.max(1, Math.round(L.hp - before));
}

/** 🩹 استراحة: نسبة من الدم للبطل ولكل جندي حيّ. تعيد ما أُضيف للبطل */
export function healSquad(w, ratio) {
  for (const u of w?.armyUnits || []) {
    if (u.hp > 0) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * ratio);
  }
  const L = w?.leader;
  if (!L || isDown(w)) return 0;
  const heal = Math.round((L.maxHp || 0) * ratio);
  L.hp = Math.min(L.maxHp, L.hp + heal);
  return heal;
}

/**
 * الصحة التي تُحسب منها حدود ضربات الوحوش. كانت من صحة البطل الحالية كاملة، فكل زيادة
 * في دمه (الدرع، التدريب، الساحة…) تكبّر الضربة بالقدر نفسه ولا تفيده في شيء. الآن
 * بين صحة المستوى وحده وصحته الفعلية: كل ترقية تزيد عدد الضربات التي يتحملها.
 */
export function hitBasis(w) {
  const actual = (w?.leader?.maxHp || 120) / powerHpMult(w); // قوة «قلب الجمل» لا تكبّر ضربات الوحوش
  const bare = computePlayerMaxHp({ playerLevel: w?.economy?.level || 1 });
  const floor = w?._activeMode || w?._modeInitializing ? Math.max(240, bare * 2) : bare;
  return actual > floor ? Math.sqrt(floor * actual) : actual;
}

/** ضربة وحش في العالم المفتوح أو القصة بعد السقف: لا موت من ضربة واحدة */
export function capOpenHit(w, m, dmg) {
  if (!w || w._activeMode || isRoyale(w)) return dmg;
  return Math.min(dmg, Math.ceil(hitBasis(w) * (m?.isMapBoss ? MAP_BOSS_MAX_HIT : m?.isBoss ? OPEN_BOSS_MAX_HIT : OPEN_MONSTER_MAX_HIT)));
}

/** نسبة ما يصدّه الدفاع (0 إلى 0.5) */
export function defenseCut(def) {
  const d = Math.max(0, Number(def) || 0);
  return Math.min(0.5, d / (d + 100));
}

/** 🏜️ بحث «التفادي»: فرصة ألا تصيب ضربة الوحش البطل (حتى 50%، لا في المعركة الملكية) */
export function heroDodges(w, rand = Math.random) {
  const pct = isRoyale(w) ? 0 : Math.min(50, Math.max(0, (Number(w?.economy?.researchDodge) || 0) + powerDodge(w)));
  return pct > 0 && rand() * 100 < pct;
}

/** ضرر على جندي: دفاع الترقيات يحميه كما يحمي بطله */
export function damageSoldier(w, u, dmg) {
  if (!u || !(dmg > 0)) return;
  u.hp = Math.max(0, (u.hp || 0) - dmg * (1 - (isRoyale(w) ? 0 : defenseCut(u.defBonus))));
}

/** 🍞 بلا طعام: الجنود يفقدون 5% كل دورة. البطل يضعف ولا يموت جوعًا */
export function starve(w) {
  if (!w || isRoyale(w)) return;
  for (const u of w.armyUnits || []) if (u.hp > 0) u.hp = Math.max(0, u.hp - u.maxHp * 0.05);
  const L = w.leader;
  if (L && L.hp > 1) L.hp = Math.max(1, L.hp - L.maxHp / 120);
}
