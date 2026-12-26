"use strict";

/**
 * =============================================================================
 *  💌 الدردشة الخاصة بين لاعبين (قناة "whisper" في الشات)
 * =============================================================================
 *  كل رسالة تُحفظ عند الطرفين في pData.dms (يكتبها الخادم وحده، انظر
 *  SERVER_OWNED_SAVE_KEYS في routes/api.js):
 *    { w: الطرف الآخر, o: 1 إن كانت صادرة مني, m: النص, t: الوقت, n: 1 إن لم تُقرأ }
 *  - الصديق غير المتصل تصله الرسالة عند دخوله. غير الصديق يُراسَل وهو متصل فقط
 *    (لا إغراق لصناديق لاعبين لا يعرفون المرسل).
 *  - الحد 30 رسالة لكل محادثة و120 للاعب كله: الأقدم يُحذف أولًا.
 * =============================================================================
 */

const MAX_PER_CHAT = 30;
const MAX_TOTAL = 120;

const REASONS = {
  self: "لا يمكنك مراسلة نفسك",
  not_found: "لا يوجد لاعب بهذا الاسم",
  you_blocked: "حظرت هذا اللاعب. ألغِ الحظر لتراسله",
  not_accepting: "هذا اللاعب لا يستقبل رسائلك",
  offline: "اللاعب غير متصل الآن. أضفه صديقًا لتصله رسائلك وهو خارج اللعبة",
};

function listOf(pData) {
  if (!Array.isArray(pData.dms)) pData.dms = [];
  return pData.dms;
}

/** يضيف رسالة ويحذف الأقدم عند تجاوز حد المحادثة أو الحد الكلي */
function push(pData, entry) {
  let list = [...listOf(pData), entry];
  const extra = list.filter((x) => x.w === entry.w).length - MAX_PER_CHAT;
  if (extra > 0) {
    let drop = extra;
    list = list.filter((x) => !(x.w === entry.w && drop-- > 0));
  }
  if (list.length > MAX_TOTAL) list = list.slice(-MAX_TOTAL);
  pData.dms = list;
}

function createDirectChat({ memStore, markDirty = () => {}, isFriend = () => false, isOnline = () => false, isBlocked = () => false, now = () => Date.now() }) {
  const save = (name, pData) => { memStore.set(name, pData); markDirty(name); };

  /** @returns {{ok:true, to:string, t:number, online:boolean} | {ok:false, reason:string}} */
  function send(from, to, text) {
    if (!to || !memStore.has(to)) return { ok: false, reason: REASONS.not_found };
    if (to === from) return { ok: false, reason: REASONS.self };
    if (isBlocked(from, to)) return { ok: false, reason: REASONS.you_blocked };
    if (isBlocked(to, from)) return { ok: false, reason: REASONS.not_accepting };
    const online = !!isOnline(to);
    if (!online && !isFriend(to, from)) return { ok: false, reason: REASONS.offline };
    const t = now();
    const mine = memStore.get(from);
    const theirs = memStore.get(to);
    if (mine) { push(mine, { w: to, o: 1, m: text, t }); save(from, mine); }
    push(theirs, { w: from, o: 0, m: text, t, n: 1 });
    save(to, theirs);
    return { ok: true, to, t, online };
  }

  /** المحادثات: الأحدث أولًا مع آخر رسالة وعدد غير المقروء */
  function chats(me) {
    const pData = memStore.get(me);
    const by = new Map();
    for (const x of pData ? listOf(pData) : []) {
      if (isBlocked(me, x.w)) continue; // تعود المحادثة عند إلغاء الحظر
      const c = by.get(x.w) || { with: x.w, unread: 0 };
      c.last = x.m; c.mine = !!x.o; c.t = x.t;
      if (x.n) c.unread++;
      by.set(x.w, c);
    }
    return [...by.values()].sort((a, b) => b.t - a.t);
  }

  function history(me, other) {
    const pData = memStore.get(me);
    return (pData ? listOf(pData) : []).filter((x) => x.w === other).map((x) => ({ mine: !!x.o, m: x.m, t: x.t }));
  }

  function markRead(me, other) {
    const pData = memStore.get(me);
    if (!pData) return false;
    let changed = false;
    for (const x of listOf(pData)) if (x.w === other && x.n) { delete x.n; changed = true; }
    if (changed) save(me, pData);
    return changed;
  }

  const unread = (me) => chats(me).reduce((s, c) => s + c.unread, 0);

  return { send, chats, history, markRead, unread };
}

module.exports = { createDirectChat, MAX_PER_CHAT, MAX_TOTAL };
