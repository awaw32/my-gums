"use strict";

/**
 * 🤝 نظام الأصدقاء (مثل الألعاب الأخرى)
 * ----------------------------------------------------------------------------
 * طلب صداقة ← قبول أو رفض. الخادم وحده يحفظ القوائم في بيانات اللاعب:
 *   pData.friends   = [username]            الأصدقاء
 *   pData.friendIn  = [{ u, at }]           طلبات وصلتني
 *   pData.friendOut = [{ u, at }]           طلبات أرسلتها
 *   pData.blockedPlayers = [username]      من حظرتهم (لا رسائل ولا دعوات ولا طلبات صداقة بيننا)
 * مخطط الحفظ صارم (validation/player.js) فلا يستطيع العميل كتابة أي منها.
 *
 * - طلب إلى من أرسل لي طلبًا من قبل = قبول فوري.
 * - الطلبات تنتهي بعد 14 يومًا، وللقوائم حدود حتى لا تُغرق.
 * - البحث برقم الهوية (8 أرقام) أو بالاسم.
 * ============================================================================
 */

const MAX_FRIENDS = 100;
const MAX_INCOMING = 50;
const MAX_OUTGOING = 30;
const REQUEST_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const SEARCH_LIMIT = 12;
const MAX_BLOCKED = 100;

const isName = (s) => typeof s === "string" && s.length > 0 && s.length <= 30;

function lists(pData, now = Date.now()) {
  if (!Array.isArray(pData.friends)) pData.friends = [];
  const fresh = (arr) => (Array.isArray(arr) ? arr : [])
    .filter((r) => r && isName(r.u) && Number.isFinite(r.at) && now - r.at < REQUEST_TTL_MS);
  pData.friendIn = fresh(pData.friendIn);
  pData.friendOut = fresh(pData.friendOut);
  return pData;
}

function relationOf(pData, other, now = Date.now()) {
  if (!pData || !other) return "none";
  if (pData.username === other) return "self";
  lists(pData, now);
  if (pData.friends.includes(other)) return "friend";
  if (pData.friendIn.some((r) => r.u === other)) return "incoming";
  if (pData.friendOut.some((r) => r.u === other)) return "outgoing";
  return "none";
}

function createFriends({ memStore, markDirty = () => {}, playerIds = null, now = () => Date.now() }) {
  const save = (name, pData) => { memStore.set(name, pData); markDirty(name); };
  const get = (name) => (isName(name) ? memStore.get(name) : null);

  function makeFriends(a, aData, b, bData) {
    for (const [me, mine, other] of [[a, aData, b], [b, bData, a]]) {
      lists(mine, now());
      if (!mine.friends.includes(other)) mine.friends.unshift(other);
      mine.friendIn = mine.friendIn.filter((r) => r.u !== other);
      mine.friendOut = mine.friendOut.filter((r) => r.u !== other);
      save(me, mine);
    }
  }

  /** طلب صداقة. يعيد { ok, status: "sent" | "accepted", to } أو { ok:false, reason } */
  function request(from, to) {
    if (!isName(to) || to === from) return { ok: false, reason: "invalid_target" };
    const me = get(from);
    const other = get(to);
    if (!me) return { ok: false, reason: "invalid_target" };
    if (!other) return { ok: false, reason: "not_found" };
    if (isBlocked(from, to)) return { ok: false, reason: "you_blocked" };
    if (isBlocked(to, from)) return { ok: false, reason: "not_accepting" };
    const t = now();
    lists(me, t); lists(other, t);
    if (me.friends.includes(to)) return { ok: false, reason: "already_friends" };
    // هو أرسل لي من قبل؟ نصبح أصدقاء مباشرة
    if (me.friendIn.some((r) => r.u === to)) {
      if (me.friends.length >= MAX_FRIENDS) return { ok: false, reason: "my_list_full" };
      if (other.friends.length >= MAX_FRIENDS) return { ok: false, reason: "their_list_full" };
      makeFriends(from, me, to, other);
      return { ok: true, status: "accepted", to };
    }
    if (me.friendOut.some((r) => r.u === to)) return { ok: false, reason: "already_sent" };
    if (me.friends.length >= MAX_FRIENDS) return { ok: false, reason: "my_list_full" };
    if (other.friends.length >= MAX_FRIENDS) return { ok: false, reason: "their_list_full" };
    if (me.friendOut.length >= MAX_OUTGOING) return { ok: false, reason: "too_many_sent" };
    if (other.friendIn.length >= MAX_INCOMING) return { ok: false, reason: "their_requests_full" };
    me.friendOut.unshift({ u: to, at: t });
    other.friendIn.unshift({ u: from, at: t });
    save(from, me); save(to, other);
    return { ok: true, status: "sent", to };
  }

  function accept(me, from) {
    const mine = get(me);
    const other = get(from);
    if (!mine || !other) return { ok: false, reason: "not_found" };
    lists(mine, now()); lists(other, now());
    if (!mine.friendIn.some((r) => r.u === from)) return { ok: false, reason: "no_request" };
    if (mine.friends.length >= MAX_FRIENDS) return { ok: false, reason: "my_list_full" };
    if (other.friends.length >= MAX_FRIENDS) return { ok: false, reason: "their_list_full" };
    makeFriends(me, mine, from, other);
    return { ok: true, status: "accepted", to: from };
  }

  function decline(me, from) {
    const mine = get(me);
    if (!mine) return { ok: false, reason: "not_found" };
    lists(mine, now());
    const before = mine.friendIn.length;
    mine.friendIn = mine.friendIn.filter((r) => r.u !== from);
    save(me, mine);
    const other = get(from);
    if (other) { lists(other, now()); other.friendOut = other.friendOut.filter((r) => r.u !== me); save(from, other); }
    return before === mine.friendIn.length ? { ok: false, reason: "no_request" } : { ok: true, status: "declined", to: from };
  }

  function cancel(me, to) {
    const mine = get(me);
    if (!mine) return { ok: false, reason: "not_found" };
    lists(mine, now());
    mine.friendOut = mine.friendOut.filter((r) => r.u !== to);
    save(me, mine);
    const other = get(to);
    if (other) { lists(other, now()); other.friendIn = other.friendIn.filter((r) => r.u !== me); save(to, other); }
    return { ok: true, status: "cancelled", to };
  }

  function remove(me, other) {
    const mine = get(me);
    if (!mine) return { ok: false, reason: "not_found" };
    lists(mine, now());
    if (!mine.friends.includes(other)) return { ok: false, reason: "not_friends" };
    mine.friends = mine.friends.filter((n) => n !== other);
    save(me, mine);
    const theirs = get(other);
    if (theirs) { lists(theirs, now()); theirs.friends = theirs.friends.filter((n) => n !== me); save(other, theirs); }
    return { ok: true, status: "removed", to: other };
  }

  const blockedOf = (name) => { const l = get(name)?.blockedPlayers; return Array.isArray(l) ? l : []; };
  /** هل حظر me اللاعبَ other؟ */
  function isBlocked(me, other) { return blockedOf(me).includes(other); }

  /** 🚫 حظر لاعب: يزيل الصداقة والطلبات بيننا. المحظور لا يُبلَّغ */
  function block(me, other) {
    const mine = get(me);
    const theirs = get(other);
    if (!mine || !isName(other) || other === me) return { ok: false, reason: "invalid_target" };
    if (!theirs) return { ok: false, reason: "not_found" };
    if (isBlocked(me, other)) return { ok: true, status: "blocked", to: other };
    if (blockedOf(me).length >= MAX_BLOCKED) return { ok: false, reason: "block_list_full" };
    for (const [pData, who] of [[mine, other], [theirs, me]]) {
      lists(pData, now());
      pData.friends = pData.friends.filter((n) => n !== who);
      pData.friendIn = pData.friendIn.filter((r) => r.u !== who);
      pData.friendOut = pData.friendOut.filter((r) => r.u !== who);
    }
    mine.blockedPlayers = [other, ...blockedOf(me)];
    save(me, mine); save(other, theirs);
    return { ok: true, status: "blocked", to: other };
  }

  function unblock(me, other) {
    const mine = get(me);
    if (!mine) return { ok: false, reason: "not_found" };
    mine.blockedPlayers = blockedOf(me).filter((n) => n !== other);
    save(me, mine);
    return { ok: true, status: "unblocked", to: other };
  }

  /** ملخص عام قصير للاعب (يظهر في القوائم وبطاقة الخريطة) — لا موارد */
  function summary(name, { isOnline = () => false, modeOf = () => "", partyOf = () => null } = {}) {
    const p = memStore.get(name);
    if (!p) return { username: name, missing: true };
    const prof = p.profile && typeof p.profile === "object" ? p.profile : {};
    return {
      username: name,
      pid: playerIds ? playerIds.ensure(name) : (Number(p.pid) || 0),
      level: Number(p.level) || 1,
      power: Math.floor(Number(p.army_power) || 0),
      avatarV: Number(p.avatarV) || 0,
      avatarEmoji: typeof prof.avatarEmoji === "string" ? prof.avatarEmoji.slice(0, 16) : "",
      gender: prof.gender === "female" ? "female" : prof.gender === "male" ? "male" : "",
      online: !!isOnline(name),
      mode: isOnline(name) ? (modeOf(name) || "") : "",
      inParty: !!partyOf(name),
      lastActive: Number(p.last_active) || 0,
    };
  }

  /** كل ما تعرضه صفحة الأصدقاء: الأصدقاء (المتصلون أولًا) والطلبات */
  function state(me, ctx = {}) {
    const mine = get(me);
    if (!mine) return { friends: [], incoming: [], outgoing: [], pid: 0 };
    lists(mine, now());
    const friends = mine.friends.filter((n) => memStore.has(n)).map((n) => summary(n, ctx))
      .sort((a, b) => (b.online - a.online) || (b.lastActive - a.lastActive));
    return {
      pid: playerIds ? playerIds.ensure(me) : (Number(mine.pid) || 0),
      friends,
      incoming: mine.friendIn.map((r) => ({ ...summary(r.u, ctx), at: r.at })).filter((r) => !r.missing),
      outgoing: mine.friendOut.map((r) => ({ ...summary(r.u, ctx), at: r.at })).filter((r) => !r.missing),
      max: MAX_FRIENDS,
      blocked: [...blockedOf(me)],
    };
  }

  /** بحث برقم الهوية أو بالاسم (المطابق تمامًا ثم ما يبدأ به ثم ما يحتويه) */
  function search(me, rawQ, ctx = {}) {
    const q = String(rawQ ?? "").trim().slice(0, 30);
    if (!q) return [];
    const mine = get(me);
    const out = [];
    const seen = new Set();
    const push = (name) => {
      if (!name || seen.has(name) || !memStore.has(name)) return;
      seen.add(name);
      out.push({ ...summary(name, ctx), relation: relationOf(mine, name, now()) });
    };
    if (playerIds) {
      const byId = playerIds.usernameOf(q);
      if (byId) push(byId);
    }
    if (memStore.has(q)) push(q);
    const lq = q.toLowerCase();
    if (lq.length >= 2) {
      const starts = [];
      const contains = [];
      for (const [name, p] of memStore) {
        if (seen.has(name) || !p) continue;
        const ln = String(name).toLowerCase();
        if (ln.startsWith(lq)) starts.push(name);
        else if (ln.includes(lq)) contains.push(name);
        if (starts.length >= SEARCH_LIMIT * 2) break;
      }
      for (const n of [...starts, ...contains]) { if (out.length >= SEARCH_LIMIT) break; push(n); }
    }
    return out.slice(0, SEARCH_LIMIT);
  }

  function isFriend(a, b) {
    const p = get(a);
    return !!p && Array.isArray(p.friends) && p.friends.includes(b);
  }

  return { request, accept, decline, cancel, remove, block, unblock, isBlocked, state, search, summary, isFriend, relation: (a, b) => relationOf(get(a), b, now()) };
}

module.exports = { createFriends, relationOf, MAX_FRIENDS, MAX_INCOMING, MAX_OUTGOING, REQUEST_TTL_MS };
