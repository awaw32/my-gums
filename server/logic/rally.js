"use strict";

/**
 * 🚩 حشد القبيلة: هجوم مشترك على الزعيم العالمي
 * ----------------------------------------------------------------------------
 * الشيخ أو المحارب يفتح حشدًا، فيصل نداء لكل أعضاء القبيلة المتصلين. من ينضم خلال
 * دقيقتين يضرب الزعيم مع الجميع في لحظة واحدة. كل منضم يستهلك ضربة مجانية من
 * ضرباته اليومية، والضرر يكبر بعدد المشاركين: +10% لكل عضو بعد الأول حتى +50%.
 * الخادم وحده يجمع المنضمين ويطلق الهجوم (worldBoss.attack) ويرسل النتيجة.
 * ============================================================================
 */

const RALLY_MS = 120 * 1000;
const MAX_MEMBERS = 30;
const BONUS_PER_MEMBER = 0.1;
const MAX_MULT = 1.5;

const rallyMult = (n) => Math.min(MAX_MULT, 1 + BONUS_PER_MEMBER * Math.max(0, n - 1));

function createRally({ memStore, getAlliance = () => null, worldBoss, send = () => {}, mailbox = null, now = () => Date.now(), setTimer = setTimeout }) {
  const rallies = new Map(); // allianceId -> rally
  let seq = 0;

  function allianceOf(username) {
    const p = memStore.get(username);
    const a = p?.allianceId ? getAlliance(p.allianceId) : null;
    return a ? { p, a } : null;
  }

  function publicRally(r) {
    if (!r) return null;
    return { id: r.id, leader: r.leader, endsAt: r.endsAt, members: r.members.slice(), mult: rallyMult(r.members.length), target: "world_boss" };
  }

  function notifyTribe(a, obj, except = "") {
    for (const m of a.members || []) if (m.username !== except) send(m.username, obj);
  }

  function state(username) {
    const x = allianceOf(username);
    if (!x) return { rally: null, canOpen: false };
    const me = (x.a.members || []).find((m) => m.username === username);
    return { rally: publicRally(rallies.get(x.a.id)), canOpen: !!me && ["shaykh", "warrior"].includes(me.rank) };
  }

  function open(username) {
    const x = allianceOf(username);
    if (!x) return { ok: false, reason: "no_tribe" };
    const me = (x.a.members || []).find((m) => m.username === username);
    if (!me || !["shaykh", "warrior"].includes(me.rank)) return { ok: false, reason: "not_allowed" };
    if (rallies.has(x.a.id)) return { ok: false, reason: "already_open" };
    const boss = worldBoss.getBoss?.();
    if (!boss || boss.hp <= 0) return { ok: false, reason: "boss_defeated" };
    if (!worldBoss.hasAttacksLeft(x.p)) return { ok: false, reason: "no_attacks_left" };
    const r = { id: `r${now().toString(36)}${(seq++).toString(36)}`, allianceId: x.a.id, leader: username, endsAt: now() + RALLY_MS, members: [username] };
    rallies.set(x.a.id, r);
    setTimer(() => launch(x.a.id, r.id), RALLY_MS);
    notifyTribe(x.a, { type: "rally_open", rally: publicRally(r) });
    return { ok: true, rally: publicRally(r) };
  }

  function join(username) {
    const x = allianceOf(username);
    if (!x) return { ok: false, reason: "no_tribe" };
    const r = rallies.get(x.a.id);
    if (!r) return { ok: false, reason: "no_rally" };
    if (r.members.includes(username)) return { ok: false, reason: "already_joined" };
    if (r.members.length >= MAX_MEMBERS) return { ok: false, reason: "full" };
    if (!worldBoss.hasAttacksLeft(x.p)) return { ok: false, reason: "no_attacks_left" };
    r.members.push(username);
    notifyTribe(x.a, { type: "rally_update", rally: publicRally(r) });
    return { ok: true, rally: publicRally(r) };
  }

  /** الإطلاق: كل منضم يضرب بمضاعف الحشد، ثم النتيجة للجميع وفي البريد */
  function launch(allianceId, id) {
    const r = rallies.get(allianceId);
    if (!r || r.id !== id) return null;
    rallies.delete(allianceId);
    const mult = rallyMult(r.members.length);
    const hits = [];
    let killed = false;
    for (const u of r.members) {
      const res = worldBoss.attack(u, false, Math.random, { mult, rally: true });
      if (res.ok) { hits.push({ username: u, damage: res.damage, crit: !!res.crit }); if (res.killed) killed = true; }
    }
    const total = hits.reduce((s, h) => s + h.damage, 0);
    const result = { type: "rally_result", id, leader: r.leader, mult, total, hits, killed };
    const a = getAlliance(allianceId);
    if (a) notifyTribe(a, result);
    if (mailbox) {
      for (const h of hits) {
        mailbox.send(h.username, {
          kind: "tribe",
          title: killed ? "🚩 حشد القبيلة أسقط الزعيم!" : `🚩 حشد القبيلة: ${total.toLocaleString("en-US")} ضرر`,
          body: `شارك ${hits.length} من القبيلة بمضاعف ×${mult.toFixed(1)}. ضربتك: ${h.damage.toLocaleString("en-US")}${h.crit ? " (حاسمة!)" : ""}.`,
          from: r.leader,
        });
      }
    }
    return result;
  }

  return { state, open, join, launch, _rallies: rallies };
}

module.exports = { createRally, rallyMult, RALLY_MS, MAX_MEMBERS };
