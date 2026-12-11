"use strict";

/**
 * 🔢 أرقام هوية اللاعبين (ID)
 * ----------------------------------------------------------------------------
 * لكل لاعب رقم من 8 خانات (أرقام فقط، لا يبدأ بصفر) يراه الجميع في ملفه
 * ويُبحث به عنه. الرقم يحفظ في بيانات اللاعب (pData.pid) ولا يتغير أبدًا.
 *
 * - يُعطى الرقم من الخادم وحده: مخطط الحفظ (validation/player.js) صارم فلا
 *   يستطيع العميل إرسال pid أو تغييره.
 * - الترحيل: عند الإقلاع تُقرأ كل بيانات اللاعبين (قبل أي إخلاء من الذاكرة)
 *   فيُسجل كل رقم موجود، ويُعطى من لا رقم له رقمًا جديدًا. الأرقام المستعملة
 *   تبقى محجوزة طوال عمر العملية حتى لو أُخلي صاحبها من الذاكرة.
 * - رقم مكرر (لا يُفترض أن يحدث) يُبقيه أول لاعب ويُعطى الثاني رقمًا جديدًا.
 * ============================================================================
 */

const PID_MIN = 10000000;
const PID_MAX = 99999999;

function isValidPid(n) {
  return Number.isInteger(n) && n >= PID_MIN && n <= PID_MAX;
}

/** يحوّل نص بحث مثل "#4821 7730" أو "ID: 48217730" إلى رقم هوية، وإلا 0 */
function parsePid(q) {
  const digits = String(q ?? "").replace(/[\s#\-_.:]|id/gi, "");
  if (!/^\d{8}$/.test(digits)) return 0;
  const n = Number(digits);
  return isValidPid(n) ? n : 0;
}

function createPlayerIds({ memStore, markDirty = () => {}, random = Math.random } = {}) {
  const byPid = new Map(); // pid -> username
  const used = new Set();

  function draw() {
    for (let i = 0; i < 1000; i++) {
      const n = PID_MIN + Math.floor(random() * (PID_MAX - PID_MIN + 1));
      if (!used.has(n)) return n;
    }
    // احتياط نظري: بحث خطي عن أول رقم حر
    for (let n = PID_MIN; n <= PID_MAX; n++) if (!used.has(n)) return n;
    throw new Error("player id space exhausted");
  }

  function claim(username, pData) {
    const n = draw();
    used.add(n);
    byPid.set(n, username);
    pData.pid = n;
    markDirty(username);
    return n;
  }

  /** يسجل أرقام كل اللاعبين في الذاكرة ويعطي من لا رقم له. يعيد عدد من أُعطوا أرقامًا */
  function migrate() {
    const missing = [];
    for (const [username, pData] of memStore) {
      if (!pData || typeof pData !== "object") continue;
      const n = Number(pData.pid);
      if (isValidPid(n) && !used.has(n)) {
        used.add(n);
        byPid.set(n, username);
        if (pData.pid !== n) pData.pid = n;
      } else {
        missing.push([username, pData]);
      }
    }
    for (const [username, pData] of missing) claim(username, pData);
    return missing.length;
  }

  /** رقم اللاعب (يُعطى رقمًا إن لم يكن له) */
  function ensure(username) {
    if (!username) return 0;
    const pData = memStore.get(username);
    if (!pData) return 0;
    const n = Number(pData.pid);
    if (isValidPid(n) && byPid.get(n) === username) return n;
    if (isValidPid(n) && !used.has(n)) {
      used.add(n);
      byPid.set(n, username);
      return n;
    }
    return claim(username, pData);
  }

  function pidOf(username) {
    const n = Number(memStore.get(username)?.pid);
    return isValidPid(n) && byPid.get(n) === username ? n : 0;
  }

  function usernameOf(pid) {
    const n = typeof pid === "number" ? pid : parsePid(pid);
    return byPid.get(n) || null;
  }

  return { migrate, ensure, pidOf, usernameOf, size: () => byPid.size };
}

module.exports = { createPlayerIds, parsePid, isValidPid, PID_MIN, PID_MAX };
