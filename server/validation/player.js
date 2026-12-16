"use strict";

const { z } = require("zod");
const { INVESTMENT_DEFS, CAP_HOURS } = require("../logic/investmentServer");

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype", "_isAdmin", "isAdmin", "password", "token", "tokenVersion"]);

function safeObject(maxKeys = 100) {
  return z.record(z.string().max(80), z.any()).refine(
    (obj) => {
      if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
      const keys = Object.keys(obj);
      if (keys.length > maxKeys) return false;
      return keys.every(k => !FORBIDDEN_KEYS.has(k));
    },
    { message: "invalid or oversized object" }
  );
}

const WeaponSchema = z.object({
  id: z.string(),
  level: z.number().int().min(0).max(100).optional(),
  upgradeLevel: z.number().int().min(0).optional(),
  starLevel: z.number().int().min(1).max(10).optional(),
  gemLevel: z.number().int().min(1).max(10).optional(),
  name: z.string().max(100).optional(),
  icon: z.string().max(10).optional(),
  rarity: z.string().max(20).optional(),
  damage: z.number().min(0).optional(),
  speed: z.number().min(0).optional(),
  range: z.number().min(0).optional(),
});

const PlayerSaveSchema = z.object({
  // المال يُخزَّن عددًا صحيحًا: الكسور من الدخل اللحظي تبقى على جهاز اللاعب فقط
  cash: z.number().min(0).max(1e15).transform(Math.floor).optional(),
  gems: z.number().min(0).max(1e15).optional(),
  gold: z.number().min(0).max(1e15).optional(),
  hammers: z.number().min(0).max(1e15).optional(),
  scrolls: z.number().min(0).max(1e15).optional(),
  food: z.number().min(0).max(1e15).optional(),
  water: z.number().min(0).max(1e15).optional(),
  salt: z.number().min(0).max(1e15).optional(),
  leather: z.number().min(0).max(1e15).optional(),
  copper: z.number().min(0).max(1e15).optional(),
  herbs: z.number().min(0).max(1e15).optional(),
  artifacts: z.number().min(0).max(1e15).optional(),
  desertGem: z.number().min(0).max(1e15).optional(),
  army_power: z.number().min(0).max(1e15).optional(),
  x_position: z.number().min(0).max(10000).optional(),
  y_position: z.number().min(0).max(10000).optional(),
  kills: z.number().int().min(0).max(1e9).optional(),
  last_active: z.number().int().positive().optional(),
  unitLevel: z.number().int().min(1).max(1000).optional(),
  trainingLevel: z.number().int().min(1).max(1000).optional(),
  weapons: z.array(WeaponSchema).max(50).optional(),
  equippedWeapon: z.string().max(100).optional(),
  armyYardLevel: z.number().int().min(1).max(100).optional(),
  knowledgeLevel: z.number().int().min(1).max(100).optional(),
  knowledgeType: z.enum(["economic", "military"]).optional(),
  buildings: z.record(z.string().max(40), z.number().int().min(0).max(100)).optional(),
  // 💰 حالة الاستثمار (js/investments.js).
  investments: z.object({
    levels: z.record(z.string().max(30), z.number().int().min(0).max(15)).optional(),
    pending: z.record(z.string().max(30), z.record(z.string().max(20), z.number().min(0).max(1e12))).optional(),
    lastTs: z.number().min(0).optional(),
    totalInvested: z.number().min(0).max(1e15).optional(),
    collectedTotal: z.number().min(0).max(1e15).optional(),
  }).strict().optional(),
  research: z.record(z.string().max(60), z.number().int().min(0).max(50)).optional(),
  // 🪖 تشكيلة الجنود الثمانية (js/army.js) — أدوار معروفة فقط
  armyFormation: z.array(z.enum(["warrior", "archer", "shield", "cavalry", "scout", "siege"])).max(8).optional(),
  xp: z.number().min(0).optional(),
  level: z.number().int().min(1).max(200).optional(),
  allianceLevel: z.number().int().min(0).max(100).optional(),
  upgrades: z.record(z.string().max(30), z.number().int().min(0).max(5)).optional(),
  oases: z.array(safeObject(20)).max(100).optional(),
  prestigeLevel: z.number().int().min(0).max(100).optional(),
  achievements: z.union([z.array(z.any()).max(200), safeObject(200)]).optional(),
  allianceMissions: z.union([z.array(z.any()).max(100), safeObject(100)]).optional(),
  dailyLogin: safeObject(30).optional(),
  inventory: safeObject(150).optional(),
  // 🛡️ events.js يحفظ الآن {events:[...], weekKey} (لدعم دوران الأحداث
  // الأسبوعي)، بعد أن كان مصفوفة مسطّحة قديماً — نقبل الشكلين لتفادي رفض
  // كل عملية حفظ لأي لاعب (كان هذا يسبب فشل saveToDB الصامت بالكامل).
  events: z.union([
    z.array(z.any()).max(50),
    z.object({ events: z.array(z.any()).max(50).optional(), weekKey: z.number().optional() }),
  ]).optional(),
  tutorial: safeObject(40).optional(),
  story: safeObject(60).optional(),
  brWins: z.number().int().min(0).optional(),
  brKills: z.number().int().min(0).optional(),
  landsState: safeObject(60).optional(),
  currentVillageId: z.string().max(50).optional(),
  villageLevels: safeObject(50).optional(),
  maxUpgradeJump: z.number().int().min(1).max(15).optional(),
  hero: safeObject(40).optional(),
  loadout: safeObject(30).optional(),
  market: safeObject(50).optional(),
  reputation: z.object({ score: z.number().int().min(-10000).max(10000) }).optional(),
  // عقوبة PvP فقط (min(1, pvpPenalty)) — ليست مضاعف دخل
  multiplier: z.number().min(0).max(1).optional(),
  researchTree: safeObject(50).optional(),
  completedVillages: z.array(z.string()).max(50).optional(),
  currentChapter: z.number().int().min(1).max(100).optional(),
  legendaryItems: z.array(z.string()).max(50).optional(),
  lastFoodDecayCheck: z.number().int().min(0).optional(),
  isNewPlayer: z.boolean().optional(),
  cosmetics: z.object({
    swordSkin: z.string().max(30).optional(),
    camelSkin: z.string().max(30).optional(),
    titleColor: z.string().max(30).optional(),
    owned: z.array(z.string()).max(100).optional(),
  }).optional(),
  seasonPass: z.object({
    seasonKey: z.number().int().min(0).optional(),
    premiumUnlocked: z.boolean().optional(),
  }).optional(),
  saveVersion: z.number().int().min(0).optional(),
  updatedAt: z.number().int().min(0).optional(),
  lastOfflineClaimAt: z.number().int().min(0).optional(),
  gender: z.enum(["male", "female"]).optional(),
  avatar: z.string().max(16).optional(),
}).strict();

function sanitizePlayerData(data) {
  const result = PlayerSaveSchema.safeParse(data);
  if (!result.success) {
    const issues = result.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join(", ");
    throw new Error(`Validation failed: ${issues}`);
  }
  return result.data;
}

// التحقق من معدل تغير الموارد — يمنع الغش بزيادة مفاجئة
// الجواهر ليست هنا: لها رصيد يومي مستقل (applyGemAllowance) لأن سقف «في الثانية» كان يسمح
// بـ150 ألف جوهرة في حفظة واحدة بعد غياب 5 دقائق.
const RESOURCE_NAMES = ["hammers", "scrolls", "food", "water", "salt", "leather", "copper", "herbs", "artifacts", "desertGem"];
const MAX_RESOURCE_GAIN_PER_SEC = {
  cash: 5000, gems: 100, gold: 2000, hammers: 500, scrolls: 500, food: 5000,
  water: 1000, salt: 500, leather: 300, copper: 200, herbs: 200,
  artifacts: 50, desertGem: 10,
};

function validateResourceDelta(existing, incoming, serverNow = Date.now()) {
  // 🛡️ النافذة الزمنية من ساعة الخادم فقط (updatedAt يكتبه الخادم، وlast_active
  // احتياط للصفوف القديمة). كان الفارق يُحسب من last_active القادم من العميل،
  // فيكفي إرسال last_active=1 لفتح سقف لا نهائي لكل الموارد.
  const lastTrusted = Number(existing.updatedAt) || Number(existing.last_active) || 0;
  if (!lastTrusted) return { ok: true };
  const now = serverNow;
  const elapsedSec = Math.min(86400, Math.max(1, (now - lastTrusted) / 1000));
  for (const res of RESOURCE_NAMES) {
    if (incoming[res] === undefined) continue;
    const oldVal = existing[res] || 0;
    const newVal = incoming[res];
    const gain = newVal - oldVal;
    if (gain <= 0) continue;
    // ×1.5 هامش فقط: دخل الغياب يمنحه الخادم نفسه (claim-offline) فلا يمر بالحفظ،
    // وكان ×5 بعد 5 دقائق يفتح سقفًا ضخمًا لحفظة واحدة معدّلة.
    const maxGain = MAX_RESOURCE_GAIN_PER_SEC[res] * elapsedSec * 1.5;
    if (gain > maxGain) {
      return { ok: false, reason: `${res} gain ${Math.floor(gain)} exceeds max ${Math.floor(maxGain)} in ${Math.floor(elapsedSec)}s` };
    }
  }
  return { ok: true };
}

// ═══════════════════════════════════════════════════════════════════
//  💎 الجواهر ملك الخادم بالكامل
//  كل منح الجواهر يتم على الخادم (قتل الوحوش وإسقاطاتها، قتلى الأنماط، خطواتك
//  الأولى، المهام، الإنجازات، الزعماء، الموسم...) فيُضاف لسجل اللاعب مباشرة.
//  لذلك الحفظ يقبل نقص الجواهر (إنفاق) ولا يقبل زيادتها إطلاقًا، والزيادة تُقص
//  ولا يُرفض الحفظ كله حتى لا يضيع تقدم اللاعب. الاستثناء الوحيد: إعادة الميلاد
//  (js/prestige.js) تبدأ اللاعب بجواهر لا تقل عن startGems لمستواها.
// ═══════════════════════════════════════════════════════════════════
const GEM_ALLOWANCE_MAX = 0;
// مطابق لـ startGems في PRESTIGE_BONUSES (js/prestige.js) — الفهرس = مستوى البرستيج الجديد - 1
const PRESTIGE_START_GEMS = [25, 60, 120, 250, 500];

function applyGemAllowance(existing, incoming, now = Date.now()) {
  const oldGems = Math.max(0, Number(existing.gems) || 0);
  const allowance = { tokens: 0, at: now };
  if (incoming.gems === undefined) return { gems: undefined, allowance, clamped: 0 };
  const want = Math.max(0, Number(incoming.gems) || 0);
  if (want <= oldGems) return { gems: want, allowance, clamped: 0 };
  if (incoming.prestigeLevel !== undefined && isValidPrestigeTransition(existing, incoming)) {
    const floor = PRESTIGE_START_GEMS[Math.min(PRESTIGE_START_GEMS.length, incoming.prestigeLevel) - 1] || 0;
    const target = Math.min(want, Math.max(oldGems, floor));
    return { gems: target, allowance, clamped: want - target };
  }
  return { gems: oldGems, allowance, clamped: want - oldGems };
}

// ═══════════════════════════════════════════════════════════════════
//  🛡️ مكافحة الغش — Prestige (js/prestige.js) لا مسار WS له، يُحسب محلياً
//  بالكامل ثم يُحفَظ عبر /api/players مباشرة. دالة مشتركة بين validateWeapons
//  Change وvalidateProgressionChange لتفادي رفض حفظة Prestige شرعية (تُصفِّر
//  مستويات الأسلحة إلى 0 كجزء طبيعي من إعادة التعيين) مع بقاء الحماية ضد أي
//  prestigeLevel مزيَّف لا يرافقه بلوغ فعلي للمستوى الأقصى.
// ═══════════════════════════════════════════════════════════════════
const PLAYER_MAX_LEVEL = 110; // مطابق تماماً لـ economy.maxLevel في js/economy.js

function isValidPrestigeTransition(existing, incoming) {
  const existingPrestige = existing.prestigeLevel || 0;
  return (
    incoming.prestigeLevel === existingPrestige + 1 &&
    (existing.level || 1) >= PLAYER_MAX_LEVEL &&
    incoming.level === 1
  );
}

// ═══════════════════════════════════════════════════════════════════
//  🛡️ مكافحة الغش — التحقق من تغييرات مصفوفة الأسلحة (weapons)
//  المسار الشرعي الوحيد لترقية سلاح مملوك هو رسالة WS "weapon_upgrade"
//  (applyWeaponUpgrade في weaponUpgrade.js، محقّقة بالفعل). هذا التحقق
//  يمنع أي محاولة لتعديل مستوى سلاح موجود أو إضافة سلاح دون دفع ثمنه
//  عبر مسارات الحفظ العامة (/api/players و /api/upgrades) — باستثناء حفظة
//  Prestige شرعية حقيقية (isValidPrestigeTransition)، التي تُصفِّر كل مستويات
//  الأسلحة عمداً كجزء من إعادة التعيين الموثَّقة في js/prestige.js.
// ═══════════════════════════════════════════════════════════════════
function validateWeaponsChange(existing, incoming) {
  if (incoming.weapons === undefined) return { ok: true };
  const incomingWeapons = incoming.weapons;
  if (!Array.isArray(incomingWeapons)) return { ok: false, reason: "invalid weapons format" };

  const isPrestigeReset = incoming.prestigeLevel !== undefined && isValidPrestigeTransition(existing, incoming);

  const existingWeapons = existing.weapons || [];
  const existingById = new Map(existingWeapons.map(w => [w.id, w]));
  const incomingIds = new Set();

  let newWeapon = null;
  for (const w of incomingWeapons) {
    if (!w || typeof w.id !== "string") return { ok: false, reason: "invalid weapon entry" };
    if (incomingIds.has(w.id)) return { ok: false, reason: "duplicate weapon id" };
    incomingIds.add(w.id);
    const old = existingById.get(w.id);
    if (!old) {
      if (newWeapon) return { ok: false, reason: "multiple new weapons in one save" };
      newWeapon = w;
      continue;
    }
    if (isPrestigeReset) continue; // 🛡️ إعادة تعيين Prestige شرعية — تخطَّ فحص تغيير المستوى لهذا السلاح
    // سلاح مملوك مسبقاً — يُمنع تغيير مستواه هنا؛ الترقية فقط عبر weapon_upgrade
    if ((w.level || 0) !== (old.level || 0) ||
        (w.starLevel || 1) !== (old.starLevel || 1) ||
        (w.gemLevel || 1) !== (old.gemLevel || 1) ||
        (w.upgradeLevel || 0) !== (old.upgradeLevel || 0)) {
      return { ok: false, reason: `weapon ${w.id} level change rejected — use weapon_upgrade` };
    }
  }

  // لا يجوز حذف سلاح مملوك من المصفوفة
  for (const id of existingById.keys()) {
    if (!incomingIds.has(id)) return { ok: false, reason: `weapon ${id} removed` };
  }

  if (newWeapon) {
    const { WEAPON_DEFS } = require("../db/databaseHelper");
    const def = WEAPON_DEFS.find(d => d.id === newWeapon.id);
    if (!def) return { ok: false, reason: "unknown weapon id" };
    if ((newWeapon.level || 0) > 1 || (newWeapon.starLevel || 1) > 1 ||
        (newWeapon.gemLevel || 1) > 1 || (newWeapon.upgradeLevel || 0) > 1) {
      return { ok: false, reason: "new weapon must start at level 1" };
    }
    // 🛡️ requireLevel يُقاس بمستوى مبنى "خيمة القائد" (landsState.b1.level) — هذا
    // بالضبط ما يتحقق منه العميل قبل إظهار زر الشراء (js/ui/ui-promotion.js:
    // houseLevel = this._landsState?.['b1']?.level)، وما يُرسَل فعلياً في كل
    // حفظ عبر حقل landsState. كان هذا الشرط يستخدم مستوى خبرة اللاعب
    // (economy.level) خطأً — قيمة لا علاقة لها بشرط العميل إطلاقاً — فيرفض
    // الخادم شراء أي سلاح requireLevel>1 بصمت رغم أن العميل يسمح بالشراء.
    // و«بيت الزعيم» في مباني المملكة (buildings.chiefPalace) يُحتسب أيضًا، كما في
    // ui._houseLevel() على العميل — وإلا رفض الخادم شراءً يسمح به العميل.
    const houseLevel = Math.max(1, Number(existing.landsState?.b1?.level) || 1, Number(existing.buildings?.chiefPalace) || 0);
    if (houseLevel < def.requireLevel) return { ok: false, reason: "house level too low for this weapon" };
    const oldCash = existing.cash || 0;
    const newCash = incoming.cash !== undefined ? incoming.cash : oldCash;
    const cashSpent = oldCash - newCash;
    if (cashSpent < def.cashPrice - 0.01) {
      return { ok: false, reason: "insufficient cash decrease for weapon purchase" };
    }
  }

  return { ok: true };
}

// ═══════════════════════════════════════════════════════════════════
//  🛡️ مكافحة الغش — التحقق من السيطرة على الواحات (oases)
//  js/oasis-manager.js لا مسار WS له إطلاقاً — capture() تُحسب بالكامل محلياً
//  (قوة + خصم ذهب) ثم تُحفَظ عبر /api/players مباشرة (captured:true). عميل
//  خبيث يستطيع إرسال captured:true لكل الواحات المعادية (أعلاها 150,000 قوة
//  مطلوبة واقعياً) بلا دفع الذهب/الماء فعلياً ولا امتلاك القوة الحقيقية — دخل
//  إضافي حتى ~500/ثانية إضافية بلا أي تكلفة، لا يُكتشف بسقف معدل الموارد العام
//  لأنه يبدو كدخل طبيعي مرتفع. الجدول أدناه مطابق حرفياً لـ OASIS_DATA في
//  js/oasis-manager.js (قوة/ذهب id×100/ماء) — ويحرس التطابق اختبار انحدار.
// ═══════════════════════════════════════════════════════════════════
// ⚖️ يطابق OASIS_DATA في js/oasis-manager.js (capturePower/captureWater/goldCost/
// income) — اختبار تطابق في tests/oasis-ladder.test.js. income = ذهب كل 15 ثانية.
const OASIS_CAPTURE_DATA = {
  1: { status: "free", capturePower: 0, cost: 0, water: 0, income: 5 },
  2: { status: "hostile", capturePower: 8000, cost: 300, water: 40, income: 15 },
  3: { status: "hostile", capturePower: 25000, cost: 1000, water: 60, income: 30 },
  4: { status: "hostile", capturePower: 70000, cost: 3000, water: 80, income: 60 },
  5: { status: "hostile", capturePower: 160000, cost: 8000, water: 100, income: 100 },
  6: { status: "hostile", capturePower: 350000, cost: 25000, water: 150, income: 250 },
  7: { status: "hostile", capturePower: 600000, cost: 80000, water: 200, income: 600 },
  8: { status: "hostile", capturePower: 1200000, cost: 200000, water: 300, income: 1200 },
};

function validateOasesChange(existing, incoming) {
  if (incoming.oases === undefined) return { ok: true };
  if (!Array.isArray(incoming.oases)) return { ok: false, reason: "invalid oases format" };

  const existingById = new Map((existing.oases || []).map(o => [o.id, o]));
  const newlyCaptured = [];
  for (const o of incoming.oases) {
    if (!o || typeof o.id !== "number") continue;
    const def = OASIS_CAPTURE_DATA[o.id];
    if (!def) continue; // id غير معروف — يُتجاهل بلا رفض الحفظة كاملة (توافقية)
    const wasCaptured = existingById.get(o.id)?.captured === true;
    if (o.captured === true && !wasCaptured && def.status === "hostile") {
      newlyCaptured.push({ id: o.id, def });
    }
  }
  if (newlyCaptured.length === 0) return { ok: true };

  const power = incoming.army_power !== undefined ? incoming.army_power : (existing.army_power || 0);
  const oldGold = existing.gold || 0;
  const newGold = incoming.gold !== undefined ? incoming.gold : oldGold;
  const goldSpent = oldGold - newGold;
  const oldWater = Number(existing.water) || 0;
  const newWater = incoming.water !== undefined ? incoming.water : oldWater;
  const waterSpent = oldWater - newWater;
  let requiredCost = 0;
  let requiredWater = 0;
  for (const { id, def } of newlyCaptured) {
    if (power < def.capturePower) {
      return { ok: false, reason: `oasis ${id} capture rejected — insufficient power` };
    }
    requiredCost += def.cost;
    requiredWater += def.water || 0;
  }
  if (goldSpent < requiredCost - 0.01) {
    return { ok: false, reason: "insufficient gold decrease for oasis capture" };
  }
  if (waterSpent < requiredWater - 0.01) {
    return { ok: false, reason: "insufficient water decrease for oasis capture" };
  }
  return { ok: true };
}

// ═══════════════════════════════════════════════════════════════════
//  🛡️ مكافحة الغش — تغييرات landsState (مستويات مباني القرى/الأراضي)
//  js/village.js's VillageBuilding.upgrade() لا مسار WS له إطلاقاً — الترقية
//  تُحسب وتُطبَّق بالكامل محلياً (خصم موارد + زيادة level) ثم تُحفَظ مباشرة
//  عبر landsState. حقل level هنا يُستخدم لاحقاً كبوابة سيرفر حقيقية في 3
//  أماكن منفصلة: شراء أسلحة جديدة (requireLevel أعلاه)، ترقية نجوم الأسلحة
//  (server/logic/weaponUpgrade.js)، وسقف ترقية البحث (server/db/research.js)
//  — عميل خبيث يرسل landsState:{b1:{level:999}} بلا دفع أي تكلفة يفتح فوراً
//  كل الأسلحة وكل ترقيات النجوم وكل أبحاث اللعبة. لا يوجد جدول تكلفة مشترك
//  بين العميل (js/story.js، ESM) والخادم (CommonJS) للتحقق من التكلفة الدقيقة
//  المدفوعة لكل ترقية، لذا نطبّق سقفاً واقعياً (أعلى maxLevel عبر كل القرى
//  الخمس لكل مبنى = 30) ونمنع قفزة أكثر من مستوى واحد لكل حفظة كحد أدنى
//  للحماية العملية، تماشياً مع أسلوب isValidPrestigeTransition أعلاه.
// ═══════════════════════════════════════════════════════════════════
const LANDS_BUILDING_MAX_LEVEL = 30;
const LANDS_MAX_JUMP_PER_SAVE = 10; // العميل يحفظ بعد كل ترقية، و10 تغطي ترقيات متتالية سريعة

function validateLandsStateChange(existing, incoming) {
  if (incoming.landsState === undefined) return { ok: true };
  if (typeof incoming.landsState !== "object" || incoming.landsState === null || Array.isArray(incoming.landsState)) {
    return { ok: false, reason: "invalid landsState format" };
  }
  const existingLands = (existing && typeof existing.landsState === "object" && !Array.isArray(existing.landsState))
    ? existing.landsState
    : {};
  // 🛡️ الحد من الخادم فقط: كان يُقرأ من الحفظ نفسه (maxUpgradeJump) فيرفعه العابث إلى 15
  const maxAllowedJump = LANDS_MAX_JUMP_PER_SAVE;

  for (const [buildingId, entry] of Object.entries(incoming.landsState)) {
    if (!entry || typeof entry !== "object") continue;
    const newLevel = entry.level;
    if (newLevel === undefined) continue;
    if (typeof newLevel !== "number" || !Number.isInteger(newLevel) || newLevel < 0) {
      return { ok: false, reason: `landsState.${buildingId}.level invalid` };
    }
    if (newLevel > LANDS_BUILDING_MAX_LEVEL) {
      return { ok: false, reason: `landsState.${buildingId}.level exceeds max` };
    }
    const oldLevel = Number(existingLands[buildingId]?.level) || 0;
    if (newLevel > oldLevel + maxAllowedJump) {
      return { ok: false, reason: `landsState.${buildingId}.level jump rejected: ${oldLevel} -> ${newLevel}` };
    }
  }
  return { ok: true };
}

// ═══════════════════════════════════════════════════════════════════
//  🛡️ مكافحة الغش — البطل (js/hero.js) لا مسار WS له إطلاقاً، يُحسب بالكامل
//  محلياً (hero.addXp من قتلات/بناء/ترقيات/فصول قصة/انتصارات PvP) ثم يُحفَظ
//  عبر /api/players مباشرة بحقل hero: z.record(z.any()) بلا أي تحقق سيرفري.
//  hero.level يُستهلَك فعلياً في damage/defense/powerContribution — قوة
//  قتالية حقيقية يحسمها الخادم. أي عميل خبيث يرسل hero.level مزيَّفاً
//  (hero:{level:50}) يحصل على ضرر/دفاع إضافيين حقيقيين فوراً بلا أي خبرة
//  مكتسبة فعلياً.
//
//  لا يوجد جدول خبرة مشترك بين العميل (ESM) والخادم (CommonJS) لإعادة حساب
//  المسار الدقيق، فنطبّق سقف قفزة واقعي بدلاً من ذلك: أقصى قفزة شرعية دفعة
//  واحدة (لاعب بمستوى بطل 1 يكمل الفصل 6 بمكافأة 5000 heroXp في حفظة واحدة)
//  محسوبة رياضياً = 12 مستوى. نسمح بـ20 (هامش أمان لخلط قتلات/PvP معها) —
//  يمنع القفزة الفورية للحد الأقصى (50) دفعة واحدة، تماشياً مع أسلوب
//  landsState أعلاه.
// ═══════════════════════════════════════════════════════════════════
const HERO_MAX_LEVEL = 50;
const HERO_MAX_LEVEL_JUMP_PER_SAVE = 20;

const HERO_ABILITY_REQS = { heal: 5, powerStrike: 10, shield: 15, rally: 20 };

function validateHeroChange(existing, incoming) {
  if (incoming.hero === undefined) return { ok: true };
  if (typeof incoming.hero !== "object" || incoming.hero === null || Array.isArray(incoming.hero)) {
    return { ok: false, reason: "invalid hero format" };
  }
  const newLevel = incoming.hero.level;
  const effectiveLevel = newLevel !== undefined ? newLevel : (existing.hero?.level || 1);
  if (newLevel !== undefined) {
    if (typeof newLevel !== "number" || !Number.isInteger(newLevel) || newLevel < 1) {
      return { ok: false, reason: "hero.level invalid" };
    }
    if (newLevel > HERO_MAX_LEVEL) {
      return { ok: false, reason: "hero.level exceeds max" };
    }
    const oldLevel = existing.hero?.level || 1;
    if (newLevel > oldLevel + HERO_MAX_LEVEL_JUMP_PER_SAVE) {
      return { ok: false, reason: "hero.level jump rejected" };
    }
  }
  if (incoming.hero.abilities && typeof incoming.hero.abilities === "object") {
    for (const [key, ab] of Object.entries(incoming.hero.abilities)) {
      const req = HERO_ABILITY_REQS[key];
      if (!req) return { ok: false, reason: `hero.abilities.${key} unknown` };
      if (ab && ab.unlocked && effectiveLevel < req) {
        return { ok: false, reason: `hero.abilities.${key} unlocked before level ${req}` };
      }
    }
  }
  return { ok: true };
}

const ARMY_MAX_UNIT_LEVEL = 100;
const ARMY_MAX_TRAINING_LEVEL = 20;
const ARMY_MAX_JUMP_PER_SAVE = 3;

function validateArmyChange(existing, incoming) {
  if (incoming.unitLevel !== undefined) {
    if (typeof incoming.unitLevel !== "number" || !Number.isInteger(incoming.unitLevel) || incoming.unitLevel < 1 || incoming.unitLevel > ARMY_MAX_UNIT_LEVEL) {
      return { ok: false, reason: "unitLevel invalid" };
    }
    const oldUnit = Number(existing.unitLevel) || 1;
    // قصّ لا رفض: الرفض كان يوقف كل الحفظات اللاحقة للاعب (مكافآت القصة +5/+10 قديمًا)
    if (incoming.unitLevel > oldUnit + ARMY_MAX_JUMP_PER_SAVE) incoming.unitLevel = oldUnit + ARMY_MAX_JUMP_PER_SAVE;
  }
  if (incoming.trainingLevel !== undefined) {
    if (typeof incoming.trainingLevel !== "number" || !Number.isInteger(incoming.trainingLevel) || incoming.trainingLevel < 1 || incoming.trainingLevel > ARMY_MAX_TRAINING_LEVEL) {
      return { ok: false, reason: "trainingLevel invalid" };
    }
    const oldTrain = Number(existing.trainingLevel) || 1;
    if (incoming.trainingLevel > oldTrain + ARMY_MAX_JUMP_PER_SAVE) incoming.trainingLevel = oldTrain + ARMY_MAX_JUMP_PER_SAVE;
  }
  return { ok: true };
}

function validateEquippedWeapon(existing, incoming) {
  if (incoming.equippedWeapon === undefined) return { ok: true };
  if (incoming.equippedWeapon === "") return { ok: true };
  const weapons = incoming.weapons !== undefined ? incoming.weapons : (existing.weapons || []);
  const owned = (weapons || []).some(w => w.id === incoming.equippedWeapon);
  if (!owned) return { ok: false, reason: "cannot equip unowned weapon" };
  return { ok: true };
}

// ═══════════════════════════════════════════════════════════════════
//  🛡️ مكافحة الغش — منع ترقية مجانية لمستوى مخزن الجيش/المعرفة
//  المسار الشرعي الوحيد لترقيتهما هو رسائل WS "upgrade_army_yard"/
//  "upgrade_knowledge" (محقّقة بالفعل وتخصم التكلفة). أي تغيير لهذين
//  الحقلين عبر مسارات الحفظ العامة (/api/players و /api/upgrades) يُرفض.
// ═══════════════════════════════════════════════════════════════════
function validateProgressionChange(existing, incoming) {
  // 🛡️ هذان يغيرهما الخادم وحده (upgrade_army_yard / upgrade_knowledge / مكافأة الفصل).
  // الفرق يُتجاهل ولا يُرفض الحفظ كله: كان الرفض يوقف كل حفظات اللاعب للأبد بعد
  // أن رفعت مكافأة الفصل مستوى المعرفة على الجهاز.
  if (incoming.armyYardLevel !== undefined && incoming.armyYardLevel !== (existing.armyYardLevel || 1)) {
    delete incoming.armyYardLevel;
  }
  if (incoming.knowledgeLevel !== undefined && incoming.knowledgeLevel !== (existing.knowledgeLevel || 1)) {
    delete incoming.knowledgeLevel;
  }
  // 🛡️ Prestige (js/prestige.js) لا مسار WS له إطلاقاً — يُحسب ويُطبَّق بالكامل
  // محلياً (level→1، موارد ابتدائية، dmgMult/xpMult) ثم يُحفَظ مباشرة عبر
  // /api/players. prestigeLevel يُستهلَك فعلياً في computePlayerStats
  // (totalDamage += prestigeLevel*3، maxHp += prestigeLevel*5) — أي عميل خبيث
  // يرسل prestigeLevel مزيَّفاً يحصل على ضرر/صحة إضافيين حقيقيين في أي معركة
  // PvP يحسمها الخادم، بلا أي حاجة للوصول الفعلي للمستوى 110.
  const existingPrestige = existing.prestigeLevel || 0;
  if (incoming.prestigeLevel !== undefined && incoming.prestigeLevel !== existingPrestige) {
    if (!isValidPrestigeTransition(existing, incoming)) {
      return { ok: false, reason: "prestigeLevel change rejected — requires reaching max level once" };
    }
  }
  return { ok: true };
}

// 🛡️ التحقق من الاستثمارات (investments) — منع قفز المستويات أو قيم غير صالحة
const INVESTMENT_MAX_LEVEL = 15;
const INVESTMENT_MAX_JUMP = 3;

function validateInvestmentsChange(existing, incoming) {
  if (incoming.investments === undefined) return { ok: true };
  if (typeof incoming.investments !== "object" || incoming.investments === null || Array.isArray(incoming.investments)) {
    return { ok: false, reason: "invalid investments format" };
  }
  const levels = incoming.investments.levels;
  if (levels !== undefined) {
    if (typeof levels !== "object" || levels === null || Array.isArray(levels)) {
      return { ok: false, reason: "invalid investments.levels" };
    }
    const oldLevels = existing.investments?.levels || {};
    for (const [id, lvl] of Object.entries(levels)) {
      if (typeof lvl !== "number" || !Number.isInteger(lvl) || lvl < 0 || lvl > INVESTMENT_MAX_LEVEL) {
        return { ok: false, reason: `investments.levels.${id} invalid` };
      }
      const prev = Number(oldLevels[id]) || 0;
      if (lvl > prev + INVESTMENT_MAX_JUMP) {
        return { ok: false, reason: `investments.levels.${id} jump rejected` };
      }
    }
  }
  const pending = incoming.investments.pending;
  if (pending !== undefined) {
    if (typeof pending !== "object" || pending === null || Array.isArray(pending)) {
      return { ok: false, reason: "invalid investments.pending" };
    }
    // 🛡️ pending مخزن تراكمي يرسله العميل. كان مقبولاً حتى 1e12 بلا سقف،
    // فيمكن لعميل معدّل ملؤه ثم تحصيله عبر /invest (التحصيل يقصّ على سقف
    // المستوى لكنه يبدأ من هذه القيمة). نُعيد تقييده بسقف الخادم الحقيقي:
    // hourly × level × CAP_HOURS لكل مورد، ونحذف المفاتيح غير المعروفة.
    // أولاً: رفض أي قيمة سالبة/غير رقمية (بأي شكل قديم أو جديد) قبل التطبيع.
    for (const [k, val] of Object.entries(pending)) {
      if (typeof val === "number") {
        if (!Number.isFinite(val) || val < 0) {
          return { ok: false, reason: `investments.pending.${k} invalid` };
        }
      } else if (val && typeof val === "object" && !Array.isArray(val)) {
        for (const [res, amt] of Object.entries(val)) {
          if (typeof amt !== "number" || !Number.isFinite(amt) || amt < 0) {
            return { ok: false, reason: `investments.pending.${k}.${res} invalid` };
          }
        }
      } else {
        return { ok: false, reason: `investments.pending.${k} invalid` };
      }
    }
    const effLevels = (levels && typeof levels === "object") ? levels : (existing.investments?.levels || {});
    for (const [id, bucket] of Object.entries(pending)) {
      const def = INVESTMENT_DEFS[id];
      if (!def || !bucket || typeof bucket !== "object" || Array.isArray(bucket)) {
        delete pending[id];
        continue;
      }
      const lvl = Math.max(0, Math.min(def.maxLevel, Number(effLevels[id]) || 0));
      for (const [res, amt] of Object.entries(bucket)) {
        if (typeof amt !== "number" || !Number.isFinite(amt) || amt < 0) {
          return { ok: false, reason: `investments.pending.${id}.${res} invalid` };
        }
        const perHour = Number(def.hourly[res]) || 0;
        if (perHour <= 0) { delete bucket[res]; continue; }
        const cap = perHour * lvl * CAP_HOURS;
        if (cap <= 0) { delete bucket[res]; continue; }
        if (amt > cap) bucket[res] = cap;
      }
      if (Object.keys(bucket).length === 0) delete pending[id];
    }
  }
  return { ok: true };
}

// 🛡️ التحقق من شجرة الترقيات (upgrades) والبحوث (researchTree)
function validateUpgradesAndResearchChange(existing, incoming) {
  if (incoming.upgrades !== undefined) {
    if (typeof incoming.upgrades !== "object" || incoming.upgrades === null || Array.isArray(incoming.upgrades)) {
      return { ok: false, reason: "invalid upgrades format" };
    }
    const oldUpgrades = existing.upgrades || {};
    for (const [track, lvl] of Object.entries(incoming.upgrades)) {
      if (typeof lvl !== "number" || !Number.isInteger(lvl) || lvl < 0 || lvl > 5) {
        return { ok: false, reason: `upgrades.${track} invalid` };
      }
      const prev = Number(oldUpgrades[track]) || 0;
      if (lvl > prev + 3) {
        return { ok: false, reason: `upgrades.${track} jump rejected` };
      }
    }
  }
  if (incoming.researchTree !== undefined) {
    if (typeof incoming.researchTree !== "object" || incoming.researchTree === null || Array.isArray(incoming.researchTree)) {
      return { ok: false, reason: "invalid researchTree format" };
    }
    const levels = incoming.researchTree.levels || incoming.researchTree;
    if (typeof levels === "object" && levels !== null && !Array.isArray(levels)) {
      const oldLevels = existing.researchTree?.levels || existing.researchTree || {};
      for (const [k, v] of Object.entries(levels)) {
        if (typeof v !== "number") continue;
        if (!Number.isInteger(v) || v < 0 || v > 30) {
          return { ok: false, reason: `researchTree.${k} invalid` };
        }
        const prev = typeof oldLevels[k] === "number" ? oldLevels[k] : 0;
        if (v > prev + 5) {
          return { ok: false, reason: `researchTree.${k} jump rejected` };
        }
      }
    }
  }
  return { ok: true };
}

const ARMY_POWER_MAX_GAIN_PER_SEC = 300;
const ARMY_POWER_JUMP_ALLOWANCE = 60000;

function validateArmyPowerChange(existing, incoming, elapsedSec) {
  if (incoming.army_power === undefined) return { ok: true };
  const next = Number(incoming.army_power);
  if (!Number.isFinite(next) || next < 0) return { ok: false, reason: "army_power invalid" };
  const prev = Number(existing.army_power) || 0;
  if (next <= prev) return { ok: true }; // الانخفاض شرعي (عقوبة PvP / إعادة توزيع القوة)
  const windowSec = Math.min(3600, Math.max(1, Number(elapsedSec) || 1));
  const maxGain = Math.max(prev * 0.5, ARMY_POWER_JUMP_ALLOWANCE) + ARMY_POWER_MAX_GAIN_PER_SEC * windowSec;
  if (next - prev > maxGain) {
    return { ok: false, reason: `army_power jump ${Math.floor(next - prev)} exceeds max ${Math.floor(maxGain)}` };
  }
  return { ok: true };
}

module.exports = { sanitizePlayerData, PlayerSaveSchema, validateResourceDelta, applyGemAllowance, GEM_ALLOWANCE_MAX, PRESTIGE_START_GEMS, validateWeaponsChange, validateEquippedWeapon, validateProgressionChange, validateOasesChange, validateLandsStateChange, validateHeroChange, validateArmyChange, validateArmyPowerChange, validateInvestmentsChange, validateUpgradesAndResearchChange, PLAYER_MAX_LEVEL, OASIS_CAPTURE_DATA, LANDS_BUILDING_MAX_LEVEL, HERO_MAX_LEVEL };
