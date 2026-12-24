"use strict";
/**
 * 🧍 شخصية البطل التي يختارها اللاعب في لوبي الحرب (مستقلة عن السلاح).
 * القائمة نفسها في js/combat/hero-rig.js (HERO_CHOICES): أضف البطل الجديد في الموضعين.
 * حارسة الواحة والساحر والمبارز الأسود مخفيون حتى تصل لوحات نظيفة (docs/ROADMAP.md): من اختار
 * أحدهم يظهر بالبطل الافتراضي، ويبقى اختياره محفوظًا فيعود حين يُعاد معرّفه هنا.
 * "" = لم يختر بعد (يظهر البطل الافتراضي).
 */
const HERO_IDS = ["prince", "hooded", "horned", "lion", "ember"];

/** يعيد معرّف بطل صالحًا أو "" */
function sanitizeHero(id) {
  return typeof id === "string" && HERO_IDS.includes(id) ? id : "";
}

/**
 * يطبّق اختيار البطل على حالة الاتصال وعلى بيانات اللاعب المحفوظة.
 * @returns {{ok:boolean, heroId?:string, reason?:string}}
 */
function applyHeroChoice(client, playerData, heroId) {
  if (heroId !== "" && !sanitizeHero(heroId)) return { ok: false, reason: "بطل غير معروف" };
  if (client) client.heroId = heroId;
  if (playerData) playerData.heroId = heroId;
  return { ok: true, heroId };
}

module.exports = { HERO_IDS, sanitizeHero, applyHeroChoice };
