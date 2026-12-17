"use strict";

/**
 * server/logic/monsterMaterials.js
 * ============================================================================
 * 🔨📜 الوحوش تُسقط مواد البناء (المطارق والمخطوطات) عند قتلها.
 * كانت مكافأة الوحش مالًا وذهبًا فقط (+ فرصة 3% لمخطوطة)، والمطارق لا تأتي
 * من القتال أبدًا، مع أن ترقيات القرى من الأطلال فصاعدًا تطلبها.
 *
 *  - وحش الخريطة العادي: فرصة مطرقة وفرصة مخطوطة، الكمية × materialScale
 *    (×1 في المستوى 1 حتى ×4 في 100) فتتبع حاجة القرى المتقدمة.
 *  - الزعيم: مطارق ومخطوطات مضمونة.
 *  - قتلى الأنماط (الحشد/الكهف/الاستخراج): فرصة أصغر لأن القتل أسرع بكثير.
 *  - سقف يومي لكل مصدر (× materialScale) حتى لا يصبح الصيد بلا توقف أسرع من
 *    مباني الإنتاج ويتجاوز سقف حفظ المواد (saveClamps.MATERIAL_BASE_PER_SEC).
 *
 * العدّاد اليومي pData.matDropsDaily ملك الخادم (SERVER_OWNED_SAVE_KEYS).
 * ============================================================================
 */

const { materialScale } = require("./rewardScale");
const { dayKey } = require("./retention/common");

const MAP_DROP = {
  normal: { hammerChance: 0.3, scrollChance: 0.2, hammers: [1, 2], scrolls: [1, 1] },
  boss: { hammerChance: 1, scrollChance: 1, hammers: [4, 8], scrolls: [2, 5] },
};
const MODE_DROP = { hammerChance: 0.04, scrollChance: 0.02 };

// السقف اليومي قبل materialScale (لاعب المستوى 100 يأخذ ×4)
const DAILY_CAP = {
  map: { hammers: 150, scrolls: 100 },
  mode: { hammers: 40, scrolls: 20 },
};

function rollRange([min, max], rand) {
  return min + Math.floor(rand() * (max - min + 1));
}

function dailyState(pData, now) {
  const dk = dayKey(now);
  let d = pData.matDropsDaily;
  if (!d || typeof d !== "object" || d.day !== dk) d = { day: dk };
  for (const src of Object.keys(DAILY_CAP)) {
    if (!d[src] || typeof d[src] !== "object") d[src] = { hammers: 0, scrolls: 0 };
  }
  pData.matDropsDaily = d;
  return d;
}

/** يطبّق السقف اليومي ويضيف المواد إلى pData، ويعيد ما مُنح فعلًا */
function grantCapped(pData, src, want, now) {
  const d = dailyState(pData, now);
  const scale = materialScale(pData.level);
  const out = { hammers: 0, scrolls: 0 };
  for (const res of ["hammers", "scrolls"]) {
    const cap = Math.floor(DAILY_CAP[src][res] * scale);
    const got = Math.max(0, Math.min(want[res] || 0, cap - (d[src][res] || 0)));
    if (!got) continue;
    d[src][res] = (d[src][res] || 0) + got;
    pData[res] = (Number(pData[res]) || 0) + got;
    out[res] = got;
  }
  return out;
}

/**
 * مواد وحش خريطة واحد لصاحب القتلة. يضيفها إلى pData ويعيد { hammers, scrolls }.
 */
function grantMapMaterials(pData, mon, { rand = Math.random, now = Date.now() } = {}) {
  if (!pData) return { hammers: 0, scrolls: 0 };
  const t = mon && mon.isBoss ? MAP_DROP.boss : MAP_DROP.normal;
  const scale = materialScale(pData.level);
  const want = {
    hammers: rand() < t.hammerChance ? Math.round(rollRange(t.hammers, rand) * scale) : 0,
    scrolls: rand() < t.scrollChance ? Math.round(rollRange(t.scrolls, rand) * scale) : 0,
  };
  return grantCapped(pData, "map", want, now);
}

/** مواد n وحوش من نمط (الحشد/الكهف/الاستخراج) */
function grantModeMaterials(pData, n, { rand = Math.random, now = Date.now() } = {}) {
  if (!pData || !(n > 0)) return { hammers: 0, scrolls: 0 };
  const want = { hammers: 0, scrolls: 0 };
  for (let i = 0; i < n; i++) {
    if (rand() < MODE_DROP.hammerChance) want.hammers++;
    if (rand() < MODE_DROP.scrollChance) want.scrolls++;
  }
  return grantCapped(pData, "mode", want, now);
}

module.exports = { grantMapMaterials, grantModeMaterials, MAP_DROP, MODE_DROP, DAILY_CAP };
