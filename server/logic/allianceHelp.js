"use strict";

/**
 * 🤝 مساعدة القبيلة (مثل الألعاب الأونلاين): من يبحث يطلب المساعدة، وكل عضو
 * يساعد مرة واحدة فيقصر وقت البحث. الطلب محفوظ في البحث نفسه:
 *   pData.researchActive.helpReq = true, .helpers = [usernames]
 * كل مساعدة تقطع 3% من المدة الكاملة (دقيقة على الأقل)، وحتى 10 مساعدات للبحث.
 * المساعِد يكسب ذهبًا صغيرًا ونقطة مساهمة في القبيلة، حتى 30 مساعدة مكافأة يوميًا.
 *   pData.allianceHelp = { day, rewarded }
 * ============================================================================
 */

const { dayKey } = require("./retention/common");
const { levelScale } = require("./rewardScale");
const { settleResearch, researchState, getResearchSkill } = require("../db/research");

const MAX_HELPS = 10;
const HELP_SHARE = 0.03;
const MIN_HELP_MS = 60 * 1000;
const DAILY_REWARDED = 30;
const HELP_GOLD = 20;

const helpCut = (totalMs) => Math.max(MIN_HELP_MS, Math.round((Number(totalMs) || 0) * HELP_SHARE));

function createAllianceHelp({ memStore, markDirty = () => {}, getAlliance = () => null, now = () => Date.now(), send = () => {}, addContribution = null }) {
  const save = (n, p) => { memStore.set(n, p); markDirty(n); };

  function tribeOf(username) {
    const p = memStore.get(username);
    const a = p?.allianceId ? getAlliance(p.allianceId) : null;
    return a ? { p, a } : null;
  }

  /** يطلب المساعدة على البحث الجاري */
  function request(username) {
    const x = tribeOf(username);
    if (!x) return { ok: false, reason: "no_tribe" };
    settleResearch(x.p, now());
    const ra = x.p.researchActive;
    if (!ra) return { ok: false, reason: "no_research" };
    if (ra.helpReq) return { ok: false, reason: "already_requested" };
    ra.helpReq = true;
    ra.helpers = [];
    save(username, x.p);
    const def = getResearchSkill(ra.cat, ra.skill);
    for (const m of x.a.members || []) {
      if (m.username !== username) send(m.username, { type: "help_new", from: username, what: def?.name || "" });
    }
    return { ok: true, ...researchState(x.p) };
  }

  /** الطلبات التي يستطيع هذا اللاعب المساعدة فيها */
  function list(username) {
    const x = tribeOf(username);
    if (!x) return { inTribe: false, requests: [] };
    const t = now();
    const requests = [];
    for (const m of x.a.members || []) {
      if (m.username === username) continue;
      const p = memStore.get(m.username);
      const ra = p?.researchActive;
      if (!ra?.helpReq || ra.endsAt <= t) continue;
      const helpers = Array.isArray(ra.helpers) ? ra.helpers : [];
      if (helpers.length >= MAX_HELPS || helpers.includes(username)) continue;
      const def = getResearchSkill(ra.cat, ra.skill);
      requests.push({ username: m.username, what: def?.name || "", icon: def?.icon || "🔬", helps: helpers.length, max: MAX_HELPS, leftMs: ra.endsAt - t });
    }
    return { inTribe: true, requests };
  }

  function helpOne(username, me, target, t) {
    const p = memStore.get(target);
    if (!p || p.allianceId !== me.allianceId || target === username) return null;
    settleResearch(p, t);
    const ra = p.researchActive;
    if (!ra?.helpReq) return null;
    if (!Array.isArray(ra.helpers)) ra.helpers = [];
    if (ra.helpers.length >= MAX_HELPS || ra.helpers.includes(username)) return null;
    const cut = Math.min(helpCut(ra.total), Math.max(0, ra.endsAt - t));
    ra.endsAt -= cut;
    ra.helpers.push(username);
    const done = settleResearch(p, t);
    save(target, p);
    send(target, { type: "research_state", action: "research_sync", ...researchState(p) });
    send(target, { type: "help_received", by: username, cutMs: cut, completed: done || null });
    return cut;
  }

  /** يساعد لاعبًا واحدًا، أو الجميع بـ target="*" */
  function help(username, target) {
    const x = tribeOf(username);
    if (!x) return { ok: false, reason: "no_tribe" };
    const t = now();
    const targets = target === "*" ? list(username).requests.map((r) => r.username) : [String(target || "")];
    let helped = 0;
    let cutMs = 0;
    for (const tg of targets) {
      const c = helpOne(username, x.p, tg, t);
      if (c !== null) { helped++; cutMs += c; }
    }
    if (!helped) return { ok: false, reason: "nothing" };
    const day = dayKey(t);
    const ah = x.p.allianceHelp && x.p.allianceHelp.day === day ? x.p.allianceHelp : { day, rewarded: 0 };
    const rewardable = Math.min(helped, Math.max(0, DAILY_REWARDED - ah.rewarded));
    ah.rewarded += rewardable;
    x.p.allianceHelp = ah;
    const gold = Math.round(HELP_GOLD * levelScale(x.p.level || 1)) * rewardable;
    if (gold > 0) x.p.gold = (Number(x.p.gold) || 0) + gold;
    save(username, x.p);
    if (rewardable && addContribution) { try { addContribution(username, rewardable); } catch { /* المساهمة اختيارية */ } }
    return { ok: true, helped, cutMs, granted: gold > 0 ? { gold } : null, rewardedLeft: DAILY_REWARDED - ah.rewarded };
  }

  return { request, list, help };
}

module.exports = { createAllianceHelp, helpCut, MAX_HELPS, DAILY_REWARDED };
