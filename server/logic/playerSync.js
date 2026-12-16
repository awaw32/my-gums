"use strict";
/**
 * 📡 بث اللاعبين على الخريطة المشتركة (يستدعيه server/network/worldHandler.js كل 50ms).
 *
 * رسالتان:
 *  - world_players { list, online }: القائمة الكاملة (هوية كل لاعب: قوته، سلاحه، مظهره…).
 *    تُرسل فور دخول/خروج/تبديل وضع أو تغيّر أي معلومة غير الموضع، ودوريًا كل FULL_LIST_MS.
 *  - wpos { p: [[الاسم، الوضع، x، y، ct، pt، hp]...] }: من تحرك (أو تغيرت صحته)
 *    منذ البث السابق فقط، ولكل لاعب من يشاركه خريطته فقط.
 *
 * كانت القائمة الكاملة (~500 بايت للاعب) تُبث 4 مرات/ث، ومواضع كل اللاعبين (حتى
 * الواقفين ومن في الكهف أو الحشد) 20 مرة/ث لكل جوال. الشبكة الممتلئة هي نفسها
 * سبب للتأخر والتقطيع على الجوال.
 */

const { sharesWorld } = require("./proximity");

const FULL_LIST_MS = 2000;

/** الحقول التي تتغير مع الحركة (لا تدخل بصمة الهوية) */
const MOTION_KEYS = new Set(["x_position", "y_position", "pt", "ct", "hp", "last_active", "br_hp"]);

/** بصمة معلومات اللاعب غير الحركية: تغيّرها يستدعي قائمة كاملة */
function infoSignature(e) {
  let s = "";
  for (const k of Object.keys(e)) {
    if (MOTION_KEYS.has(k)) continue;
    const v = e[k];
    s += k + "=" + (v && typeof v === "object" ? JSON.stringify(v) : v) + ";";
  }
  return s;
}

/** صف wpos مختصر */
function compactRow(e) {
  return [e.username, e.mode, e.x_position, e.y_position, e.ct, e.pt, e.hp];
}

/** هل يرى المشاهد هذا اللاعب على خريطته؟ (نفس قاعدة العميل sharesWorldWith/isCoopMate) */
function viewerSees(viewer, e, c) {
  const vm = viewer.mode || "campaign";
  if (vm === "horde" && e.mode === "horde") return !!viewer.partyCode && c.partyCode === viewer.partyCode;
  return sharesWorld(vm, e.mode);
}

/**
 * يقرر ما يُبث في هذه الدورة.
 * @returns {{ full: boolean, moved: Set<string> }} full = قائمة كاملة، moved = من تغير موضعه
 */
function createPlayerBroadcaster({ fullEveryMs = FULL_LIST_MS } = {}) {
  let rosterSig = "";
  let lastFullAt = 0;
  const infoSigs = new Map(); // username → بصمة
  const lastMotion = new Map(); // username → "x,y,ct,hp"
  return function plan(list, now = Date.now()) {
    let full = false;
    const sig = list.map((e) => `${e.username}:${e.mode}`).join("|");
    if (sig !== rosterSig) full = true;
    const seen = new Set();
    const moved = new Set();
    for (const e of list) {
      seen.add(e.username);
      const is = infoSignature(e);
      if (infoSigs.get(e.username) !== is) { infoSigs.set(e.username, is); full = true; }
      const ms = `${e.x_position},${e.y_position},${e.ct},${e.pt},${e.hp}`;
      if (lastMotion.get(e.username) !== ms) { lastMotion.set(e.username, ms); moved.add(e.username); }
    }
    for (const k of infoSigs.keys()) if (!seen.has(k)) { infoSigs.delete(k); lastMotion.delete(k); }
    if (now - lastFullAt >= fullEveryMs) full = true;
    if (full) { rosterSig = sig; lastFullAt = now; }
    return { full, moved };
  };
}

/**
 * رسائل wpos لكل مشاهد: من تحرك في خريطته فقط. المشاهدون بنفس الخريطة يتشاركون
 * الرسالة نفسها (تسلسل JSON مرة واحدة لكل مجموعة).
 * @param {Array<object>} entries عناصر القائمة مع _c (عميل الخادم)
 * @param {Set<string>} moved
 * @param {(viewer, entries) => Array<object>} [filterFor] تصفية إضافية (القرب عند الزحام)
 * @returns {Map<object, string|null>} العميل → نص الرسالة (null = لا شيء له)
 */
function positionMessages(viewers, entries, moved, filterFor = null) {
  const movedEntries = entries.filter((e) => moved.has(e.username));
  const out = new Map();
  const cache = new Map();
  for (const v of viewers) {
    const base = filterFor ? filterFor(v, movedEntries) : movedEntries;
    const rows = base.filter((e) => e.username !== v.username && viewerSees(v, e, e._c));
    if (!rows.length) { out.set(v, null); continue; }
    const key = filterFor ? null : rows.map((e) => e.username).join("|");
    let msg = key !== null ? cache.get(key) : undefined;
    if (msg === undefined) {
      msg = JSON.stringify({ type: "wpos", p: rows.map(compactRow) });
      if (key !== null) cache.set(key, msg);
    }
    out.set(v, msg);
  }
  return out;
}

module.exports = { FULL_LIST_MS, infoSignature, compactRow, viewerSees, createPlayerBroadcaster, positionMessages };
