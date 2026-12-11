"use strict";

/**
 * server/logic/cosmetics-shop.js
 * ============================================================================
 * 🎨 متجر المظاهر — Cosmetics Shop (بصري بحت، ممنوع بيع قوة)
 * كل عنصر هنا زخرفي 100% — لا يزيد ضرراً ولا يمنح ذهباً ولا يفتح أي ميزة
 * لعب. السيرفر هو المصدر الوحيد للأسعار (لا يُقرأ أي سعر من العميل) ويخصم
 * gems فقط من memStore، بنفس نمط auction-manager.js's placeBid.
 * ============================================================================
 */

const COSMETIC_ITEMS = {
  // 🗡️ مظاهر سيوف — بصري فقط، لا تغيّر الضرر أو المدى
  sword_black: { id: "sword_black", category: "sword", name: "جلد السيف الأسود", icon: "🗡️", price: 40, color: "#1a1a1a" },
  sword_gold: { id: "sword_gold", category: "sword", name: "جلد السيف الذهبي", icon: "🗡️", price: 80, color: "#FFD700" },
  // 🐫 مظاهر جمال — تظهر في ملفك الشخصي فقط
  camel_white: { id: "camel_white", category: "camel", name: "جمل أبيض", icon: "🐪", price: 30, color: "#f5f5f5" },
  camel_black: { id: "camel_black", category: "camel", name: "جمل أسود", icon: "🐪", price: 30, color: "#2c2c2c" },
  // 👑 ألقاب ملوّنة وإطارات — تظهر بجانب اسمك للجميع
  title_ruby: { id: "title_ruby", category: "title", name: "لقب ياقوتي", icon: "👑", price: 60, color: "#e74c3c" },
  title_emerald: { id: "title_emerald", category: "title", name: "لقب زمرّدي", icon: "👑", price: 60, color: "#2ecc71" },
  title_sapphire: { id: "title_sapphire", category: "title", name: "لقب ياقوت أزرق", icon: "👑", price: 60, color: "#3498db" },

  // 🏅 أشكال تُفتح بالإنجازات فقط (لا تُشترى): ألقاب بجانب الاسم وهالات تحت القائد
  title_loyal_sheikh: { id: "title_loyal_sheikh", category: "title", name: "الشيخ الوفي", icon: "🏛️", color: "#f1c40f", source: "achievement", unlockDesc: "سلسلة دخول 30 يومًا" },
  title_br_champion: { id: "title_br_champion", category: "title", name: "بطل المعركة الملكية", icon: "🏆", color: "#e67e22", source: "achievement", unlockDesc: "10 انتصارات في المعركة الملكية" },
  title_monster_hunter: { id: "title_monster_hunter", category: "title", name: "صياد الوحوش", icon: "🏹", color: "#27ae60", source: "achievement", unlockDesc: "اكتشف 10 وحوش في الألبوم" },
  title_collector: { id: "title_collector", category: "title", name: "جامع الكنوز", icon: "📚", color: "#8e44ad", source: "achievement", unlockDesc: "أكمل مجموعة كاملة في الألبوم" },
  title_boss_slayer: { id: "title_boss_slayer", category: "title", name: "قاهر الزعماء", icon: "🐉", color: "#c0392b", source: "achievement", unlockDesc: "كن من أفضل 10 في ضرر الزعيم العالمي" },
  aura_veteran: { id: "aura_veteran", category: "aura", name: "هالة المحارب", icon: "🔴", color: "#e74c3c", source: "achievement", unlockDesc: "استلم 10 إنجازات" },
  aura_weaponmaster: { id: "aura_weaponmaster", category: "aura", name: "هالة سيد السلاح", icon: "🟣", color: "#9b59b6", source: "achievement", unlockDesc: "ارقِ سلاحًا إلى 5 نجوم" },
  aura_tribe_banner: { id: "aura_tribe_banner", category: "aura", name: "راية القبيلة", icon: "🔵", color: "#3498db", source: "achievement", unlockDesc: "قبيلتك تحكم قرية في نهاية أسبوع حرب القبائل" },
  aura_desert_king: { id: "aura_desert_king", category: "aura", name: "هالة ملك الصحراء", icon: "🟡", color: "#ffd700", source: "achievement", unlockDesc: "بلوغ المستوى 50" },

  // 🎟️ أشكال تذكرة الموسم — تتبدّل كل موسم بين ثلاث مجموعات
  title_s_dunes: { id: "title_s_dunes", category: "title", name: "فارس الكثبان", icon: "🐪", color: "#d4a017", source: "season" },
  title_s_dunes_p: { id: "title_s_dunes_p", category: "title", name: "سيد الكثبان", icon: "👑", color: "#ff8c00", source: "season" },
  aura_s_dunes: { id: "aura_s_dunes", category: "aura", name: "غبار الكثبان", icon: "🟠", color: "#e0b060", source: "season" },
  aura_s_dunes_p: { id: "aura_s_dunes_p", category: "aura", name: "عاصفة الكثبان", icon: "🟧", color: "#ff8c00", source: "season" },
  title_s_oasis: { id: "title_s_oasis", category: "title", name: "حارس الواحة", icon: "🌴", color: "#2ecc71", source: "season" },
  title_s_oasis_p: { id: "title_s_oasis_p", category: "title", name: "أمير الواحات", icon: "👑", color: "#1abc9c", source: "season" },
  aura_s_oasis: { id: "aura_s_oasis", category: "aura", name: "نسيم الواحة", icon: "🟢", color: "#58d68d", source: "season" },
  aura_s_oasis_p: { id: "aura_s_oasis_p", category: "aura", name: "ينبوع الواحة", icon: "🟩", color: "#1abc9c", source: "season" },
  title_s_night: { id: "title_s_night", category: "title", name: "ساري الليل", icon: "🌙", color: "#a569bd", source: "season" },
  title_s_night_p: { id: "title_s_night_p", category: "title", name: "ملك ليل الصحراء", icon: "👑", color: "#7d3c98", source: "season" },
  aura_s_night: { id: "aura_s_night", category: "aura", name: "نجوم الصحراء", icon: "🟪", color: "#bb8fce", source: "season" },
  aura_s_night_p: { id: "aura_s_night_p", category: "aura", name: "خسوف القمر", icon: "⚫", color: "#5b2c6f", source: "season" },
};

/**
 * شروط فتح أشكال الإنجازات — تُقرأ من بيانات الخادم الموثوقة فقط.
 * ctx (اختياري): { bossTop10Ever, tribeHolder } من أنظمة الأسبوع.
 */
const ACHIEVEMENT_UNLOCKS = {
  title_loyal_sheikh: (p) => (Number(p.dailyLogin?.streak) || 0) >= 30
    || (Array.isArray(p.dailyLogin?.claimedMilestones) && p.dailyLogin.claimedMilestones.includes(30)),
  title_br_champion: (p) => (Number(p.brWins) || 0) >= 10,
  title_monster_hunter: (p) => (Array.isArray(p.album?.monsters) ? p.album.monsters.length : 0) >= 10,
  title_collector: (p) => Array.isArray(p.album?.claimed) && p.album.claimed.some(k => String(k).endsWith(":full")),
  title_boss_slayer: (p) => !!p.worldBoss?.top10Ever,
  aura_veteran: (p) => (Array.isArray(p.claimedAchievements) ? p.claimedAchievements.length : 0) >= 10,
  aura_weaponmaster: (p) => Array.isArray(p.weapons) && p.weapons.some(w => (Number(w.level) || 0) >= 5),
  aura_tribe_banner: (p) => !!p.tribeWar?.heldVillageEver,
  aura_desert_king: (p) => (Number(p.level) || 1) >= 50,
};

/** يفتح ما استحقه اللاعب من أشكال الإنجازات، ويُرجع المعرّفات الجديدة فقط */
function unlockAchievementCosmetics(pData) {
  const cos = pData.cosmetics && typeof pData.cosmetics === "object"
    ? pData.cosmetics : { swordSkin: "", camelSkin: "", titleColor: "", owned: [] };
  if (!Array.isArray(cos.owned)) cos.owned = [];
  const fresh = [];
  for (const [id, test] of Object.entries(ACHIEVEMENT_UNLOCKS)) {
    if (cos.owned.includes(id)) continue;
    let ok = false;
    try { ok = !!test(pData); } catch { ok = false; }
    if (ok) { cos.owned.push(id); fresh.push(id); }
  }
  pData.cosmetics = cos;
  return fresh;
}

function createCosmeticsShop(deps) {
  const { memStore, getDefaultPlayer, markDirty } = deps;

  function getCatalog() {
    return Object.values(COSMETIC_ITEMS);
  }

  /** يفحص أشكال الإنجازات للاعب ويحفظ ما فُتح، ويُرجع الجديد منها */
  function checkUnlocks(username) {
    const pData = memStore.get(username);
    if (!pData) return [];
    const fresh = unlockAchievementCosmetics(pData);
    if (fresh.length) { memStore.set(username, pData); markDirty(username); }
    return fresh;
  }

  function getPlayerCosmetics(username) {
    const pData = memStore.get(username) || getDefaultPlayer(username);
    return pData.cosmetics || { swordSkin: "", camelSkin: "", titleColor: "", owned: [] };
  }

  /** شراء وهمي (mock) — لا بوابة دفع حقيقية، يخصم gems فقط، سيرفر-موثوق بالكامل */
  function purchase(username, itemId) {
    const item = COSMETIC_ITEMS[itemId];
    if (!item) return { ok: false, reason: "unknown_item" };
    // أشكال الإنجازات والموسم لا تُباع
    if (!Number.isFinite(item.price)) return { ok: false, reason: "not_for_sale" };

    const pData = memStore.get(username) || getDefaultPlayer(username);
    const cosmetics = pData.cosmetics || { swordSkin: "", camelSkin: "", titleColor: "", owned: [] };
    if (!Array.isArray(cosmetics.owned)) cosmetics.owned = [];
    if (cosmetics.owned.includes(itemId)) return { ok: false, reason: "already_owned" };
    if ((pData.gems || 0) < item.price) return { ok: false, reason: "insufficient_gems" };

    pData.gems -= item.price;
    cosmetics.owned.push(itemId);
    pData.cosmetics = cosmetics;
    memStore.set(username, pData);
    markDirty(username);

    return { ok: true, item, gemsRemaining: pData.gems };
  }

  /** تجهيز مظهر مملوك بالفعل — لا تكلفة، فقط تبديل العرض */
  function equip(username, itemId) {
    const item = COSMETIC_ITEMS[itemId];
    if (!item) return { ok: false, reason: "unknown_item" };

    const pData = memStore.get(username) || getDefaultPlayer(username);
    const cosmetics = pData.cosmetics || { swordSkin: "", camelSkin: "", titleColor: "", owned: [] };
    if (!Array.isArray(cosmetics.owned) || !cosmetics.owned.includes(itemId)) return { ok: false, reason: "not_owned" };

    if (item.category === "sword") cosmetics.swordSkin = itemId;
    else if (item.category === "camel") cosmetics.camelSkin = itemId;
    else if (item.category === "title") cosmetics.titleColor = itemId;
    else if (item.category === "aura") cosmetics.aura = itemId;

    pData.cosmetics = cosmetics;
    memStore.set(username, pData);
    markDirty(username);

    return { ok: true, cosmetics };
  }

  /** خلع شكل من فئة (لقب أو هالة) */
  function unequip(username, category) {
    const pData = memStore.get(username) || getDefaultPlayer(username);
    const cosmetics = pData.cosmetics || { swordSkin: "", camelSkin: "", titleColor: "", owned: [] };
    if (category === "title") cosmetics.titleColor = "";
    else if (category === "aura") cosmetics.aura = "";
    else return { ok: false, reason: "unknown_category" };
    pData.cosmetics = cosmetics;
    memStore.set(username, pData);
    markDirty(username);
    return { ok: true, cosmetics };
  }

  return { getCatalog, getPlayerCosmetics, purchase, equip, unequip, checkUnlocks };
}

module.exports = { createCosmeticsShop, COSMETIC_ITEMS, ACHIEVEMENT_UNLOCKS, unlockAchievementCosmetics };
