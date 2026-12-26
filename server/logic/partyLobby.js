"use strict";
/**
 * 🏕️ حالة لوبي الفريق (الخادم هو المرجع): القائد، النمط المختار، من جاهز، ومقاعد مفتوحة.
 *
 * خطوات اللوبي كما يراها اللاعب: تأكيد البطل والسلاح ← ضم الأصدقاء ← اختيار النمط ← «جاهز» ← البدء.
 *  - القائد = أول من في الفريق؛ إن غادر صار التالي قائدًا.
 *  - القائد وحده يختار النمط ويفتح المقاعد ويجنّد من الشات.
 *  - تغيير النمط يُلغي جاهزية الجميع، وتغيير اللاعب لسلاحه يلغي جاهزيته هو.
 *  - القائد = صانع الغرفة (من أرسل أول دعوة أو أنشأ الفريق)، ويبقى قائدًا ما دام فيها.
 *  - البدء: القائد يضغط «ابدأ» حين يكون الكل جاهزًا والنمط مختارًا، فيبدأ عدّ تنازلي يراه الجميع،
 *    ويُلغى إن ألغى أحد جاهزيته أو غيّر سلاحه أو غادر أو تغيّر النمط.
 */

const LOBBY_MODES = new Set(["horde", "extraction"]);
const RECRUIT_COOLDOWN_MS = 30000;

function createPartyLobby({ now = () => Date.now() } = {}) {
  /** code → { leader, mode, ready:Set, open, recruitAt } */
  const lobbies = new Map();

  function get(code) {
    if (!code) return null;
    let l = lobbies.get(code);
    if (!l) { l = { leader: "", mode: "", ready: new Set(), open: false, recruitAt: -Infinity, cd: null }; lobbies.set(code, l); }
    return l;
  }

  /**
   * يُستدعى عند كل تغيّر في الأعضاء: يحذف جاهزية من غادر ويعيّن القائد، ويمسح اللوبي الفارغ.
   * away = من انقطع اتصاله قبل لحظات وقد يعود (الخروج من الخريطة يعيد الاتصال أيضًا):
   * يبقى قائدًا إن كان القائد، ولا يُمسح اللوبي.
   */
  function syncMembers(code, members, away = []) {
    if (!code) return null;
    if (!members || !members.length) {
      if (away.length && lobbies.has(code)) return lobbies.get(code); lobbies.delete(code); return null; }
    const l = get(code);
    const before = l.ready.size;
    for (const n of [...l.ready]) if (!members.includes(n)) l.ready.delete(n);
    if (l.ready.size !== before) l.cd = null; // غادر أحد أثناء العدّ: يُلغى
    if (!members.includes(l.leader) && !away.includes(l.leader)) l.leader = members[0];
    if (members.length >= 4) l.open = false;
    return l;
  }

  const isLeader = (code, name) => !!code && get(code).leader === name;

  function setMode(code, by, mode) {
    if (!LOBBY_MODES.has(mode) || !isLeader(code, by)) return false;
    const l = get(code);
    if (l.mode === mode) return true;
    l.mode = mode;
    l.ready.clear();
    l.cd = null;
    return true;
  }

  function setReady(code, name, ready) {
    if (!code) return false;
    const l = get(code);
    if (ready) l.ready.add(name); else { l.ready.delete(name); l.cd = null; }
    return true;
  }

  /** غيّر سلاحه: يعيد تأكيد بطله قبل أن يُعدّ جاهزًا */
  function unready(code, name) {
    if (!code || !lobbies.has(code)) return false;
    const l = lobbies.get(code);
    const had = l.ready.delete(name);
    if (had) l.cd = null;
    return had;
  }

  function setOpen(code, by, open) {
    if (!isLeader(code, by)) return false;
    get(code).open = !!open;
    return true;
  }

  /** هل يُسمح للقائد بالتجنيد من الشات الآن؟ (مرة كل 30ث لكل فريق) */
  function canRecruit(code, by) {
    if (!isLeader(code, by)) return false;
    const l = get(code);
    const t = now();
    if (t - l.recruitAt < RECRUIT_COOLDOWN_MS) return false;
    l.recruitAt = t;
    return true;
  }

  /** @returns {{ok:boolean, reason?:string, mode?:string}} */
  function canStart(code, members, requestedMode) {
    if (!code || !members || members.length < 2) return { ok: false, reason: "ادعُ صديقًا واحدًا على الأقل" };
    const l = get(code);
    const mode = l.mode || requestedMode;
    if (!LOBBY_MODES.has(mode)) return { ok: false, reason: "اختر النمط أولًا" };
    const waiting = members.filter((n) => !l.ready.has(n));
    if (waiting.length) return { ok: false, reason: `بانتظار جاهزية: ${waiting.join("، ")}`, waiting };
    return { ok: true, mode };
  }

  /** ⏳ عدّ تنازلي قبل البدء: يعيد رمزًا، أو null إن كان عدّ جارٍ */
  let _cdSeq = 0;
  function beginCountdown(code, ms) {
    const l = get(code);
    if (l.cd && l.cd.until > now()) return null;
    l.cd = { token: ++_cdSeq, until: now() + ms };
    return l.cd.token;
  }
  /** هل ما زال هذا العدّ قائمًا (لم يُلغَ بتغيير جاهزية/نمط/أعضاء)؟ */
  function countdownToken(code, token) {
    const l = lobbies.get(code);
    return !!l?.cd && l.cd.token === token;
  }
  function endCountdown(code) {
    const l = lobbies.get(code);
    if (l) l.cd = null;
  }

  /** بعد البدء: الجاهزية تُعاد للجولة التالية */
  function started(code) {
    if (lobbies.has(code)) lobbies.get(code).ready.clear();
  }

  /** ما يُرسل للأعضاء ضمن party_state */
  function snapshot(code) {
    const l = code && lobbies.get(code);
    if (!l) return { leader: "", mode: "", ready: [], open: false, countdown: 0 };
    const countdown = l.cd ? Math.max(0, l.cd.until - now()) : 0;
    return { leader: l.leader, mode: l.mode, ready: [...l.ready], open: l.open, countdown };
  }

  /** فرق مفتوحة للانضمام السريع (لمن ليس في فريق) */
  function openList(membersOf) {
    const out = [];
    for (const [code, l] of lobbies) {
      if (!l.open) continue;
      const members = membersOf(code);
      if (!members.length || members.length >= 4) continue;
      out.push({ code, leader: l.leader, mode: l.mode, count: members.length });
    }
    return out.slice(0, 10);
  }

  return { syncMembers, isLeader, setMode, setReady, unready, setOpen, canRecruit, canStart, beginCountdown, countdownToken, endCountdown, started, snapshot, openList, _lobbies: lobbies };
}

module.exports = { createPartyLobby, LOBBY_MODES, RECRUIT_COOLDOWN_MS };
