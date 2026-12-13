"use strict";

/**
 * server/logic/storyRewards.js
 * ============================================================================
 * 📖 مكافآت القصة يمنحها الخادم (كانت تُضاف على الجهاز ثم تُحفظ):
 *  - إكمال الفصل + إكمال قريته: مال وذهب وجواهر ومواد وخبرة ومستويات الجيش والمعرفة.
 *  - خيارات المشاهد: مرة واحدة لكل مشهد.
 * كانت الجواهر تُقص عند الحفظ (الجواهر ملك الخادم) فتضيع، وكانت قفزة الجيش
 * (+5/+10) ومستوى المعرفة يرفضان كل حفظ لاحق للاعب.
 * السجل في pData.storyClaims = { chapters: [id...], choices: { sceneId: index } } (ملك الخادم).
 * الأرقام من server/logic/storyRewardsData.json المولّد من js/story.js.
 * ============================================================================
 */

const DATA = require("./storyRewardsData.json");
const { addXp } = require("./xpCurve");

const RESOURCE_KEYS = ["cash", "gold", "gems", "scrolls", "hammers", "food", "water"];
const MAX_UNIT_LEVEL = 100;
const MAX_TRAINING_LEVEL = 20;
const MAX_KNOWLEDGE_LEVEL = 100;

function claimsOf(pData) {
  if (!pData.storyClaims || typeof pData.storyClaims !== "object") pData.storyClaims = {};
  const c = pData.storyClaims;
  if (!Array.isArray(c.chapters)) c.chapters = [];
  if (!c.choices || typeof c.choices !== "object") c.choices = {};
  return c;
}

/** يطبق حزمة على السجل ويرجع ما أُضيف فعلًا */
function applyBundle(pData, bundle, granted) {
  for (const [k, v] of Object.entries(bundle || {})) {
    const n = Math.max(0, Math.floor(Number(v) || 0));
    if (!n) continue;
    if (RESOURCE_KEYS.includes(k)) {
      pData[k] = (Number(pData[k]) || 0) + n;
      granted[k] = (granted[k] || 0) + n;
    } else if (k === "xp") {
      addXp(pData, n);
      granted.xp = (granted.xp || 0) + n;
    } else if (k === "unitLevels") {
      const before = Number(pData.unitLevel) || 1;
      pData.unitLevel = Math.min(MAX_UNIT_LEVEL, before + n);
      granted.unitLevels = (granted.unitLevels || 0) + (pData.unitLevel - before);
    } else if (k === "trainingLevel") {
      const before = Number(pData.trainingLevel) || 1;
      pData.trainingLevel = Math.min(MAX_TRAINING_LEVEL, before + n);
      granted.trainingLevel = (granted.trainingLevel || 0) + (pData.trainingLevel - before);
    } else if (k === "knowledgeLevel") {
      // مستوى المعرفة يرتفع إلى رقم الفصل (لا يُضاف)
      pData.knowledgeLevel = Math.min(MAX_KNOWLEDGE_LEVEL, Math.max(Number(pData.knowledgeLevel) || 1, n));
    }
  }
  return granted;
}

function snapshot(pData) {
  return {
    level: pData.level || 1, xp: pData.xp || 0,
    unitLevel: pData.unitLevel || 1, trainingLevel: pData.trainingLevel || 1,
    knowledgeLevel: pData.knowledgeLevel || 1,
  };
}

function chapterById(id) {
  return DATA.chapters.find((c) => c.id === Number(id)) || null;
}

function claimChapter(pData, chapterId) {
  if (!pData) return { ok: false, reason: "no_player" };
  const ch = chapterById(chapterId);
  if (!ch) return { ok: false, reason: "unknown_chapter" };
  const claims = claimsOf(pData);
  if (claims.chapters.includes(ch.id)) return { ok: false, reason: "already_claimed", chapterId: ch.id };
  if ((Number(pData.level) || 1) < ch.levelRequired) return { ok: false, reason: "level_required", chapterId: ch.id };
  claims.chapters.push(ch.id);
  const granted = {};
  applyBundle(pData, ch.reward, granted);
  applyBundle(pData, ch.villageReward, granted);
  return { ok: true, kind: "chapter", chapterId: ch.id, granted, state: snapshot(pData) };
}

function claimChoice(pData, sceneId, index) {
  if (!pData) return { ok: false, reason: "no_player" };
  const sid = String(sceneId || "").slice(0, 40);
  const idx = Math.floor(Number(index));
  const ch = DATA.chapters.find((c) => c.choices && c.choices[sid]);
  if (!ch) return { ok: false, reason: "unknown_scene" };
  const options = ch.choices[sid];
  if (!(idx >= 0 && idx < options.length)) return { ok: false, reason: "bad_choice" };
  const claims = claimsOf(pData);
  if (claims.choices[sid] !== undefined) return { ok: false, reason: "already_claimed", sceneId: sid };
  if ((Number(pData.level) || 1) < ch.levelRequired) return { ok: false, reason: "level_required", sceneId: sid };
  claims.choices[sid] = idx;
  const granted = applyBundle(pData, options[idx], {});
  return { ok: true, kind: "choice", sceneId: sid, granted, state: snapshot(pData) };
}

module.exports = { claimChapter, claimChoice, DATA };
