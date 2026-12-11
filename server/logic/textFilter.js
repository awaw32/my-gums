"use strict";

/**
 * 🧹 فلتر كلمات عربي بسيط — يستبدل الكلمات المسيئة الشائعة بنجوم.
 * مشترك بين الشات (worldHandler) ونبذة الملف الشخصي (playerProfile).
 */
const CHAT_BAD_WORDS = ["كلب", "حمار", "غبي", "خرا", "قحبة", "منيك", "زبي", "كسم"];

function filterChatMessage(text) {
  let out = String(text ?? "");
  for (const word of CHAT_BAD_WORDS) {
    out = out.replace(new RegExp(word, "gi"), "*".repeat(word.length));
  }
  return out;
}

module.exports = { filterChatMessage, CHAT_BAD_WORDS };
