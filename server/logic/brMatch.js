"use strict";

/**
 * =============================================================================
 *  👑 المعركة الملكية على الخادم: من بقي حيًا، ومن قتل من، ومن الفائز
 * =============================================================================
 *  كانت المباراة كلها على جهاز اللاعب: أي عضو يعلن «انتهت» فيرى الجميع شاشة
 *  الفوز، والقتلى عدّاد محلي. الآن الخادم يحفظ لكل مباراة:
 *    - الأعضاء والأحياء، والقتلى لكل لاعب (من مبارزات يحسمها الخادم)
 *    - الخروج بالإخلاء، والسقوط بالمنطقة أو قطاع الطرق (يُبلغ عنه الساقط نفسه)
 *    - الفائز: آخر حيّ حين تبدأ المباراة بمتنافسين أو أكثر
 *    - الخصوم الآليين (server/logic/brRivals.js) الذين يكملون العدد: أحياؤهم وقتلاهم
 *  المكافأة تُصرف فقط للفائز أو لمن أخلى، وبقتلى الخادم لا بقتلى العميل.
 * =============================================================================
 */

const BR_MIN_DURATION_MS = 60 * 1000;
const BR_MAX_DURATION_MS = 15 * 60 * 1000;
const BR_DEFAULT_DURATION_MS = 10 * 60 * 1000;
const BR_GRACE_MS = 30 * 1000;
/** من يبدأ في أول هذه المدة ينضم للمباراة نفسها. أقصر من أول تضييق للمنطقة (30ث) */
const BR_JOIN_WINDOW_MS = 25 * 1000;
const BR_DUEL_RANGE = 220;
const BR_DUEL_COOLDOWN_MS = 5000;

function clampDuration(sec) {
  const ms = Math.floor(Number(sec) * 1000);
  if (!Number.isFinite(ms) || ms <= 0) return BR_DEFAULT_DURATION_MS;
  return Math.max(BR_MIN_DURATION_MS, Math.min(BR_MAX_DURATION_MS, ms));
}

function createBrMatches({ now = () => Date.now() } = {}) {
  const matches = new Map();
  const byUser = new Map();

  function start(id, usernames, durationSec, rivals = []) {
    const t = now();
    const members = new Set(usernames.filter(Boolean));
    // من كان في مباراة سابقة لم تنته يغادرها (لا يُحسب حيًا في مباراتين)
    for (const u of members) {
      const old = matchOf(u);
      if (old && old.id !== id) eliminate(u, "left");
    }
    const m = {
      id, startedAt: t, durationMs: clampDuration(durationSec), members, alive: new Set(members),
      rivals: new Set(rivals), rivalTotal: rivals.length, rivalKills: new Map(),
      kills: new Map(), extracted: new Set(), ended: false, winner: null, lastDuel: new Map(),
    };
    matches.set(id, m);
    for (const u of members) byUser.set(u, id);
    return m;
  }

  /**
   * مباراة يدخلها من ضغط «ابدأ» بعد غيره بثوانٍ. كان كل ضاغط يفتح مباراة لنفسه، فيقف
   * الصديقان في الساحة نفسها ولكلٍّ خصومه، ولا يتبارزان ولا يرى أحدهما ضربة الآخر.
   * @param {(member:string)=>boolean} sameGroup هل هذا العضو من مجموعة الداخل؟
   */
  function openMatchFor(username, sameGroup) {
    const t = now();
    for (const m of matches.values()) {
      if (m.ended || t - m.startedAt > BR_JOIN_WINDOW_MS) continue;
      // من خرج منها لا يعود إليها
      if (m.members.has(username) && !m.alive.has(username)) continue;
      if ([...m.alive].some((u) => u === username || sameGroup(u))) return m;
    }
    return null;
  }

  function join(m, username) {
    const old = matchOf(username);
    if (old && old !== m) eliminate(username, "left");
    m.members.add(username);
    m.alive.add(username);
    byUser.set(username, m.id);
    return m;
  }

  /** ما مضى من المباراة: يضبط به المتأخر عدّاده ومنطقته */
  function elapsedSec(m) {
    return Math.max(0, now() - m.startedAt) / 1000;
  }

  function matchOf(username) {
    const id = byUser.get(username);
    return id ? matches.get(id) || null : null;
  }

  function finish(m, winner) {
    if (m.ended) return;
    m.ended = true;
    m.winner = winner || null;
    m.endedAt = now();
  }

  /** نهاية بالبقاء: مباراة بدأت بمتنافسين أو أكثر وبقي فيها حيّ واحد، أو لم يبق لاعب حقيقي */
  function checkEnd(m) {
    if (m.ended || m.members.size + m.rivalTotal < 2) return false;
    if (m.alive.size && m.alive.size + m.rivals.size > 1) return false;
    const [last] = m.alive;
    finish(m, last && !m.extracted.has(last) ? last : null);
    return true;
  }

  /** @returns {{ok:boolean, match?:object, ended?:boolean, killer?:string|null}} */
  function eliminate(username, by) {
    const m = matchOf(username);
    if (!m || m.ended || !m.alive.has(username)) return { ok: false };
    m.alive.delete(username);
    const killer = by && by !== username && m.alive.has(by) ? by : null;
    if (killer) m.kills.set(killer, (m.kills.get(killer) || 0) + 1);
    return { ok: true, match: m, killer, ended: checkEnd(m) };
  }

  /** سقوط خصم آلي. by = لاعب أو آلي آخر أو "zone" */
  function eliminateRival(id, name, by) {
    const m = matches.get(id);
    if (!m || m.ended || !m.rivals.delete(name)) return { ok: false };
    const killer = m.alive.has(by) ? by : null;
    if (killer) {
      m.kills.set(killer, (m.kills.get(killer) || 0) + 1);
      m.rivalKills.set(killer, (m.rivalKills.get(killer) || 0) + 1);
    }
    return { ok: true, match: m, killer, ended: checkEnd(m) };
  }

  /** الأحياء والمجموع (لاعبون + آليون) لعدّاد الشاشة */
  function headcount(m) {
    return { alive: m.alive.size + m.rivals.size, total: m.members.size + m.rivalTotal };
  }

  /**
   * ما يُكافأ عليه: قتيل اللاعب الحقيقي كامل، وكل 4 آليين بقتيل واحد، وأساس الجواهر
   * نصفه حين لا يكون في المباراة لاعب حقيقي آخر، كي لا تصير المباراة الفردية منجم جواهر.
   */
  function rewardOf(username) {
    const m = matchOf(username);
    if (!m) return { kills: 0, base: 100 };
    const all = m.kills.get(username) || 0;
    const bots = m.rivalKills.get(username) || 0;
    return { kills: all - bots + Math.floor(bots / 4), base: m.rivalTotal && m.members.size < 2 ? 50 : 100 };
  }

  function extract(username) {
    const m = matchOf(username);
    if (!m || m.ended || !m.alive.has(username)) return { ok: false };
    m.alive.delete(username);
    m.extracted.add(username);
    return { ok: true, match: m, ended: checkEnd(m) };
  }

  /** @returns {string|null} سبب منع المبارزة، أو null إن جازت */
  function duelBlock(a, b, ax, ay, bx, by) {
    const m = matchOf(a);
    if (!m || m.ended) return "لا مباراة جارية";
    if (matchOf(b) !== m) return "الخصم ليس في مباراتك";
    if (!m.alive.has(a)) return "خرجت من المباراة";
    if (!m.alive.has(b)) return "الخصم خرج من المباراة";
    if (![ax, ay, bx, by].every(Number.isFinite) || Math.hypot(ax - bx, ay - by) > BR_DUEL_RANGE) return "اقترب أكثر من خصمك";
    const t = now();
    if (m.lastDuel.has(a) && t - m.lastDuel.get(a) < BR_DUEL_COOLDOWN_MS) return "انتظر قليلًا قبل الهجوم";
    m.lastDuel.set(a, t);
    return null;
  }

  function killsOf(username) {
    return matchOf(username)?.kills.get(username) || 0;
  }

  /** winner | extracted | alive | eliminated | none */
  function outcomeOf(username) {
    const m = matchOf(username);
    if (!m) return "none";
    if (m.extracted.has(username)) return "extracted";
    if (m.ended && m.winner === username) return "winner";
    if (m.alive.has(username)) return "alive";
    return "eliminated";
  }

  /** انتهاء الوقت وتنظيف المباريات القديمة. يُرجع المباريات التي انتهت الآن */
  function tick() {
    const t = now();
    const ended = [];
    for (const [id, m] of matches) {
      if (!m.ended && t > m.startedAt + m.durationMs + BR_GRACE_MS) {
        finish(m, null);
        ended.push(m);
      }
      if (m.ended && t - m.endedAt > 20 * 60 * 1000) {
        matches.delete(id);
        for (const u of m.members) if (byUser.get(u) === id) byUser.delete(u);
      }
    }
    return ended;
  }

  function resultMsg(m) {
    return {
      type: "br_match_result",
      matchId: m.id,
      winner: m.winner,
      kills: Object.fromEntries(m.kills),
    };
  }

  return { matches, start, openMatchFor, join, elapsedSec, matchOf, eliminate, eliminateRival, headcount, rewardOf, extract, duelBlock, killsOf, outcomeOf, tick, resultMsg };
}

module.exports = { createBrMatches, clampDuration, BR_JOIN_WINDOW_MS, BR_DUEL_RANGE, BR_DUEL_COOLDOWN_MS, BR_MAX_DURATION_MS };
