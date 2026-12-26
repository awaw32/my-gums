"use strict";

/**
 * server/logic/teamInvite.js
 * ============================================================================
 * 👥 دعوة لاعب لفريقك، أو طلب الانضمام لفريقه — قرار واحد يستعمله:
 *   - بطاقة اللاعب (player_card.team) لتعرض الزر الصحيح قبل الضغط،
 *   - ورسائل party_invite / party_join_ask / party_join_ask_reply عند التنفيذ.
 *
 * الحالات (status) بالترتيب:
 *   self      هذا أنت
 *   offline   غير متصل
 *   mate      معك في الفريق
 *   playing   داخل نمط/مباراة الآن (ليس العالم المفتوح)
 *   full      في فريق آخر مكتمل
 *   ask_join  في فريق آخر فيه مكان → «اطلب الانضمام لفريقه»
 *   my_full   فريقك مكتمل
 *   invited   دعوته/طلبت منه قبل قليل وما زال ينتظر الرد
 *   invite    يمكن دعوته لفريقك
 *
 * الطلبات المعلّقة في الذاكرة فقط (دقيقة): لا تمس الاقتصاد.
 * ============================================================================
 */

const PENDING_TTL_MS = 60 * 1000;
/** «العالم المفتوح» ليس مباراة: من فيه يستطيع قبول الدعوة والذهاب للوبي */
const FREE_MODES = new Set(["", "campaign"]);
const MODE_NAMES = { horde: "الحشد", extraction: "غارة الذهب", cave: "الكهف", battle_royale: "المعركة الملكية", story: "القصة" };

const REASONS = {
  self: "هذا أنت",
  offline: "اللاعب غير متصل الآن",
  mate: "معك في الفريق بالفعل",
  full: "فريقه مكتمل العدد",
  my_full: "فريقك مكتمل العدد",
  invited: "أرسلت له قبل قليل، انتظر رده",
};

function reasonText(status, info = {}) {
  if (status === "playing") return `يلعب الآن${info.modeName ? ` في ${info.modeName}` : ""}، ادعه حين ينتهي`;
  return REASONS[status] || "";
}

/**
 * @param {object} o
 * @param {string} o.from  اسمي
 * @param {string} o.to    اسم اللاعب الآخر
 * @param {Map} o.clients  worldClients (username -> { partyCode, mode, _disconnectedAt })
 * @param {(code:string)=>string[]} o.membersOf أعضاء فريق بكوده (المتصلون)
 * @param {number} o.max   أقصى عدد للفريق
 * @param {(from:string,to:string)=>boolean} [o.isPending]
 * @returns {{status:string, ok:boolean, kind:"invite"|"ask_join"|"", reason:string, count:number, max:number, code:string|null, modeName:string}}
 */
function inviteStatus({ from, to, clients, membersOf, max, isPending = () => false }) {
  const out = (status, extra = {}) => {
    const kind = status === "invite" ? "invite" : status === "ask_join" ? "ask_join" : "";
    const r = { status, ok: !!kind, kind, count: 0, max, code: null, modeName: "", ...extra };
    r.reason = reasonText(status, r);
    return r;
  };
  if (!to || to === from) return out("self");
  const me = clients.get(from);
  const them = clients.get(to);
  if (!me || !them || them._disconnectedAt) return out("offline");
  if (me.partyCode && me.partyCode === them.partyCode) return out("mate");
  const mode = String(them.mode || "");
  if (!FREE_MODES.has(mode)) return out("playing", { modeName: MODE_NAMES[mode] || "" });
  const theirs = them.partyCode ? membersOf(them.partyCode) : [];
  // فريق فيه غيره = «اطلب الانضمام»؛ غرفة فيها هو وحده تُعامل كأنه بلا فريق
  if (theirs.length > 1) {
    if (theirs.length >= max) return out("full", { count: theirs.length, code: them.partyCode });
    if (isPending(from, to)) return out("invited", { count: theirs.length, code: them.partyCode });
    return out("ask_join", { count: theirs.length, code: them.partyCode });
  }
  const mine = me.partyCode ? membersOf(me.partyCode) : [from];
  if (mine.length >= max) return out("my_full", { count: mine.length });
  if (isPending(from, to)) return out("invited", { count: mine.length });
  return out("invite", { count: mine.length });
}

/** سجل الدعوات وطلبات الانضمام المعلّقة: from>to -> { kind, code, at } */
function createTeamInvites({ now = () => Date.now() } = {}) {
  const pending = new Map();
  const key = (a, b) => `${a}>${b}`;
  const prune = () => {
    const t = now();
    for (const [k, v] of pending) if (t - v.at > PENDING_TTL_MS) pending.delete(k);
  };
  function record(from, to, kind, code) {
    prune();
    pending.set(key(from, to), { from, to, kind, code: code || null, at: now() });
  }
  function isPending(from, to) {
    prune();
    return pending.has(key(from, to));
  }
  /** يأخذ الطلب (مرة واحدة) إن كان من النوع المطلوب وما زال صالحًا */
  function take(from, to, kind) {
    prune();
    const k = key(from, to);
    const v = pending.get(k);
    if (!v || v.kind !== kind) return null;
    pending.delete(k);
    return v;
  }
  /** دخل الفريق بكود الدعوة: تسقط كل دعوة أرسلها له أعضاء ذلك الفريق */
  function settle(to, code) {
    for (const [k, v] of pending) if (v.to === to && v.kind === "invite" && v.code === code) pending.delete(k);
  }
  /** من غادر اللعبة تسقط طلباته المعلّقة */
  function forget(name) {
    for (const [k, v] of pending) if (v.from === name || v.to === name) pending.delete(k);
  }
  return { record, isPending, take, settle, forget, size: () => pending.size };
}

module.exports = { inviteStatus, createTeamInvites, reasonText, PENDING_TTL_MS, MODE_NAMES };
