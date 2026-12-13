"use strict";

/**
 * 📬 صندوق البريد داخل اللعبة (مثل الألعاب الأونلاين الأخرى)
 * ----------------------------------------------------------------------------
 * الخادم وحده يكتب البريد ويسلّم الجوائز. العميل يطلب فقط: القائمة، القراءة،
 * الاستلام، الحذف.
 *   pData.mail       = [{ id, kind, title, body, from, at, read, reward?, claimed?, report? }]
 *   pData.mailBcastAt = آخر رسالة جماعية وصلت لهذا اللاعب (طابع زمني)
 * الأنواع: system (من صاحب اللعبة) · reward (جائزة حدث) · report (تقرير معركة)
 *          · tribe (رسالة شيخ القبيلة لأعضائها).
 * الرسائل الجماعية (تعويض لكل اللاعبين) تُحفظ مرة واحدة في الحالة العامة
 * وتُسلَّم لكل لاعب حين يفتح بريده، فتصل أيضًا لمن لم يكن متصلًا.
 * ============================================================================
 */

const { grantBundle, mergeBundles, RESOURCE_KEYS } = require("./retention/common");

const MAX_MAIL = 60;
const MAIL_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const REPORT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BROADCASTS = 30;
const BCAST_KEY = "mail_broadcasts";
const TRIBE_MAIL_COOLDOWN_MS = 10 * 60 * 1000;
const KINDS = new Set(["system", "reward", "report", "tribe"]);

const clip = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim().slice(0, n);

/** حزمة جائزة نظيفة: موارد معروفة فقط وأعداد صحيحة موجبة */
function cleanReward(r) {
  if (!r || typeof r !== "object") return null;
  const out = {};
  for (const k of RESOURCE_KEYS) {
    const v = Math.floor(Number(r[k]) || 0);
    if (v > 0) out[k] = Math.min(v, 1e9);
  }
  if (r.items && typeof r.items === "object") {
    for (const [id, n] of Object.entries(r.items)) {
      const v = Math.floor(Number(n) || 0);
      if (v > 0 && /^[a-z0-9_-]{1,40}$/i.test(id)) { out.items = out.items || {}; out.items[id] = Math.min(v, 1e6); }
    }
  }
  if (Array.isArray(r.cosmetics)) {
    const c = r.cosmetics.filter((x) => typeof x === "string" && /^[a-z0-9_-]{1,40}$/i.test(x)).slice(0, 10);
    if (c.length) out.cosmetics = c;
  }
  return Object.keys(out).length ? out : null;
}

function mailList(pData, t) {
  const list = Array.isArray(pData.mail) ? pData.mail : [];
  pData.mail = list.filter((m) => m && typeof m.id === "string" && Number.isFinite(m.at)
    && t - m.at < (m.kind === "report" ? REPORT_TTL_MS : MAIL_TTL_MS)
    // جائزة لم تُستلم لا تُحذف بانتهاء المدة العادية قبل 60 يومًا
    || (m && m.reward && !m.claimed && t - m.at < 2 * MAIL_TTL_MS));
  return pData.mail;
}

/** يقصّ القائمة إلى الحد: يحذف الأقدم المقروء أولًا، ولا يحذف جائزة لم تُستلم إلا أخيرًا */
function trim(list) {
  if (list.length <= MAX_MAIL) return list;
  const score = (m) => (m.reward && !m.claimed ? 2 : 0) + (m.read ? 0 : 1);
  const order = list.map((m, i) => ({ m, i })).sort((a, b) => score(a.m) - score(b.m) || a.m.at - b.m.at);
  const drop = new Set(order.slice(0, list.length - MAX_MAIL).map((x) => x.i));
  return list.filter((_, i) => !drop.has(i));
}

function publicMail(m) {
  return {
    id: m.id, kind: m.kind, title: m.title, body: m.body, from: m.from || "", at: m.at,
    read: !!m.read, reward: m.reward || null, claimed: !!m.claimed, report: m.report || null,
  };
}

function createMailbox({ memStore, markDirty = () => {}, stateStore = null, now = () => Date.now(), onNew = () => {}, getAlliance = () => null }) {
  let seq = 0;
  const newId = () => `${now().toString(36)}${(seq++ % 1296).toString(36).padStart(2, "0")}${Math.floor(Math.random() * 1296).toString(36)}`;
  const save = (name, pData) => { memStore.set(name, pData); markDirty(name); };
  const tribeMailAt = new Map(); // username -> آخر رسالة قبيلة

  function broadcasts() {
    const b = stateStore?.get(BCAST_KEY);
    return Array.isArray(b) ? b : [];
  }

  /** يسلّم الرسائل الجماعية التي لم تصل هذا اللاعب بعد */
  function pullBroadcasts(pData, t) {
    const seen = Number(pData.mailBcastAt) || 0;
    let changed = false;
    for (const b of broadcasts()) {
      if (b.at <= seen || (b.expiresAt && t > b.expiresAt)) continue;
      mailList(pData, t).push({ id: `b${b.id}`, kind: b.kind || "system", title: b.title, body: b.body, from: b.from || "", at: b.at, read: false, reward: b.reward || null, claimed: false });
      pData.mailBcastAt = Math.max(Number(pData.mailBcastAt) || 0, b.at);
      changed = true;
    }
    if (changed) pData.mail = trim(pData.mail);
    return changed;
  }

  function load(username) {
    const pData = memStore.get(username);
    if (!pData) return null;
    const t = now();
    const before = Array.isArray(pData.mail) ? pData.mail.length : -1;
    mailList(pData, t);
    if (pullBroadcasts(pData, t) || before !== pData.mail.length) save(username, pData);
    return pData;
  }

  /**
   * يرسل رسالة للاعب واحد. kind: system|reward|report|tribe.
   * يعيد الرسالة أو null إن لم يوجد اللاعب.
   */
  function send(username, { kind = "system", title, body = "", from = "", reward = null, report = null } = {}) {
    const pData = memStore.get(username);
    if (!pData || !KINDS.has(kind)) return null;
    const t = now();
    const m = {
      id: newId(), kind, title: clip(title, 80) || "رسالة", body: clip(body, 1000), from: clip(from, 30), at: t, read: false,
    };
    const r = cleanReward(reward);
    if (r) { m.reward = r; m.claimed = false; }
    if (report && typeof report === "object") m.report = report;
    const list = mailList(pData, t);
    list.push(m);
    pData.mail = trim(list);
    save(username, pData);
    try { onNew(username, publicMail(m)); } catch { /* الإشعار اختياري */ }
    return m;
  }

  /** رسالة لكل اللاعبين (تعويض/إعلان). تصل لكل لاعب حين يفتح اللعبة خلال المدة. */
  function broadcast({ title, body = "", reward = null, days = 14, from = "" } = {}) {
    if (!stateStore) return null;
    const t = now();
    const b = {
      id: newId(), kind: reward ? "reward" : "system", title: clip(title, 80) || "رسالة", body: clip(body, 1000),
      from: clip(from, 30), at: t, expiresAt: t + Math.max(1, Math.min(60, Math.floor(Number(days) || 14))) * 86400000,
      reward: cleanReward(reward),
    };
    const list = broadcasts().filter((x) => !x.expiresAt || x.expiresAt > t);
    list.push(b);
    stateStore.set(BCAST_KEY, list.slice(-MAX_BROADCASTS));
    return b;
  }

  function list(username) {
    const pData = load(username);
    if (!pData) return { mail: [], unread: 0 };
    const mail = pData.mail.slice().sort((a, b) => b.at - a.at).map(publicMail);
    return { mail, unread: unreadOf(pData) };
  }

  function unreadOf(pData) {
    return (pData.mail || []).filter((m) => !m.read || (m.reward && !m.claimed)).length;
  }

  function unread(username) {
    const pData = load(username);
    return pData ? unreadOf(pData) : 0;
  }

  function find(pData, id) {
    return (pData.mail || []).find((m) => m.id === id) || null;
  }

  function markRead(username, id) {
    const pData = load(username);
    if (!pData) return { ok: false, reason: "not_found" };
    const ids = id === "*" ? pData.mail.map((m) => m.id) : [String(id || "")];
    let n = 0;
    for (const mid of ids) {
      const m = find(pData, mid);
      if (m && !m.read) { m.read = true; n++; }
    }
    if (n) save(username, pData);
    return { ok: true, count: n };
  }

  /** يستلم جائزة رسالة (أو كل الجوائز بـ id="*") — مرة واحدة فقط */
  function claim(username, id) {
    const pData = load(username);
    if (!pData) return { ok: false, reason: "not_found" };
    const targets = id === "*"
      ? pData.mail.filter((m) => m.reward && !m.claimed)
      : [find(pData, String(id || ""))].filter(Boolean);
    if (!targets.length) return { ok: false, reason: id === "*" ? "nothing" : "not_found" };
    let bundle = null;
    for (const m of targets) {
      if (!m.reward || m.claimed) continue;
      bundle = bundle ? mergeBundles(bundle, m.reward) : { ...m.reward };
      m.claimed = true;
      m.read = true;
    }
    if (!bundle) return { ok: false, reason: "already_claimed" };
    const granted = grantBundle(pData, bundle);
    save(username, pData);
    return { ok: true, granted, ids: targets.map((m) => m.id) };
  }

  /** حذف رسالة (أو كل المقروء بلا جائزة معلقة بـ id="*") — الجائزة غير المستلمة لا تُحذف */
  function remove(username, id) {
    const pData = load(username);
    if (!pData) return { ok: false, reason: "not_found" };
    const before = pData.mail.length;
    if (id === "*") {
      pData.mail = pData.mail.filter((m) => !m.read || (m.reward && !m.claimed));
    } else {
      const m = find(pData, String(id || ""));
      if (!m) return { ok: false, reason: "not_found" };
      if (m.reward && !m.claimed) return { ok: false, reason: "claim_first" };
      pData.mail = pData.mail.filter((x) => x !== m);
    }
    const count = before - pData.mail.length;
    if (count) save(username, pData);
    return { ok: true, count };
  }

  /** رسالة شيخ القبيلة لكل الأعضاء (الشيخ والمحارب فقط، مرة كل 10 دقائق) */
  function sendTribe(username, { title, body } = {}) {
    const pData = memStore.get(username);
    const alliance = pData?.allianceId ? getAlliance(pData.allianceId) : null;
    if (!alliance) return { ok: false, reason: "no_tribe" };
    const me = (alliance.members || []).find((m) => m.username === username);
    if (!me || !["shaykh", "warrior"].includes(me.rank)) return { ok: false, reason: "not_allowed" };
    const t = now();
    const last = tribeMailAt.get(username) || 0;
    if (t - last < TRIBE_MAIL_COOLDOWN_MS) return { ok: false, reason: "cooldown", waitSec: Math.ceil((TRIBE_MAIL_COOLDOWN_MS - (t - last)) / 1000) };
    const text = clip(body, 1000);
    if (!text) return { ok: false, reason: "empty" };
    tribeMailAt.set(username, t);
    let sent = 0;
    for (const mem of alliance.members || []) {
      if (send(mem.username, { kind: "tribe", title: clip(title, 80) || `رسالة من قبيلة ${clip(alliance.name, 30)}`, body: text, from: username })) sent++;
    }
    return { ok: true, sent };
  }

  return { send, broadcast, list, unread, markRead, claim, remove, sendTribe, _broadcasts: broadcasts };
}

/** تقرير معركة PvP من منظور أحد الطرفين */
function pvpReport({ side, opponent, won, myPower, enemyPower, cashDelta, rounds, myHpLeftPct, enemyHpLeftPct, goldDelta = 0, troops = 0, myFallen = 0, enemyFallen = 0, damageDealt = 0, damageTaken = 0, powerPenaltyPct = 0 }) {
  const n = (v) => Math.max(0, Math.floor(Number(v) || 0));
  const r = {
    side: side === "defense" ? "defense" : "attack",
    opponent: clip(opponent, 30),
    won: !!won,
    myPower: Math.max(0, Math.floor(Number(myPower) || 0)),
    enemyPower: Math.max(0, Math.floor(Number(enemyPower) || 0)),
    cashDelta: Math.floor(Number(cashDelta) || 0),
    rounds: Math.max(0, Math.floor(Number(rounds) || 0)),
    myHpLeftPct: Math.max(0, Math.min(100, Math.round(Number(myHpLeftPct) || 0))),
    enemyHpLeftPct: Math.max(0, Math.min(100, Math.round(Number(enemyHpLeftPct) || 0))),
    goldDelta: Math.floor(Number(goldDelta) || 0),
    troops: Math.min(50, n(troops)),
    myFallen: Math.min(50, n(myFallen)),
    enemyFallen: Math.min(50, n(enemyFallen)),
    damageDealt: n(damageDealt),
    damageTaken: n(damageTaken),
    powerPenaltyPct: Math.min(100, n(powerPenaltyPct)),
  };
  const title = r.side === "attack"
    ? (r.won ? `انتصرت على ${r.opponent}` : `هُزمت أمام ${r.opponent}`)
    : (r.won ? `صددت هجوم ${r.opponent}` : `${r.opponent} هاجمك وانتصر`);
  return { kind: "report", title, body: "", report: r };
}

module.exports = { createMailbox, pvpReport, cleanReward, MAX_MAIL, MAIL_TTL_MS, TRIBE_MAIL_COOLDOWN_MS };
