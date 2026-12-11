"use strict";

/**
 * 🎁 هدية صديق يومية
 * يُهدى الصديق المقبول (pData.friends في friends.js) أو رفيق لعب معك في فريق
 * (pData.playMates)، والقائمتان يكتبهما الخادم وحده فلا يستطيع العميل اختراع صديق. كل لاعب يرسل هدية واحدة
 * لكل صديق في اليوم، بحد يومي للإرسال وللاستلام، والهدية ثابتة من الخادم.
 */
const GIFT_REWARD = { gold: 100 };
const MAX_MATES = 30;
const MAX_SENDS_PER_DAY = 5;
const MAX_RECEIVES_PER_DAY = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

function dayOf(now) { return Math.floor(now / DAY_MS); }

function giftState(pData, now) {
  const day = dayOf(now);
  const g = pData.friendGifts && pData.friendGifts.day === day ? pData.friendGifts : { day, sentTo: [], received: 0 };
  if (!Array.isArray(g.sentTo)) g.sentTo = [];
  pData.friendGifts = g;
  return g;
}

/** يسجل أن هؤلاء اللاعبين لعبوا معًا (يُستدعى عند تغيّر أعضاء الحزب) */
function recordPlayMates(memStore, getDefaultPlayer, markDirty, names) {
  const list = [...new Set((names || []).filter((n) => typeof n === "string" && n))];
  if (list.length < 2) return;
  for (const me of list) {
    const pData = memStore.get(me) || getDefaultPlayer(me);
    const prev = Array.isArray(pData.playMates) ? pData.playMates : [];
    const others = list.filter((n) => n !== me);
    pData.playMates = [...others, ...prev.filter((n) => !others.includes(n))].slice(0, MAX_MATES);
    memStore.set(me, pData);
    markDirty(me);
  }
}

/** من يمكن إهداؤه: الأصدقاء أولًا ثم رفاق اللعب */
function giftable(pData) {
  const f = Array.isArray(pData.friends) ? pData.friends : [];
  const m = Array.isArray(pData.playMates) ? pData.playMates : [];
  return [...new Set([...f, ...m])];
}

function sendGift(memStore, getDefaultPlayer, markDirty, from, to, now = Date.now()) {
  if (!to || to === from) return { ok: false, reason: "invalid_target" };
  const sender = memStore.get(from) || getDefaultPlayer(from);
  if (!giftable(sender).includes(to)) return { ok: false, reason: "not_mate" };
  const sState = giftState(sender, now);
  if (sState.sentTo.includes(to)) return { ok: false, reason: "already_sent" };
  if (sState.sentTo.length >= MAX_SENDS_PER_DAY) return { ok: false, reason: "send_limit" };
  const receiver = memStore.get(to);
  if (!receiver) return { ok: false, reason: "invalid_target" };
  const rState = giftState(receiver, now);
  if ((rState.received || 0) >= MAX_RECEIVES_PER_DAY) return { ok: false, reason: "receiver_full" };
  for (const [res, amt] of Object.entries(GIFT_REWARD)) receiver[res] = (receiver[res] || 0) + amt;
  rState.received = (rState.received || 0) + 1;
  sState.sentTo.push(to);
  memStore.set(from, sender); markDirty(from);
  memStore.set(to, receiver); markDirty(to);
  return { ok: true, to, reward: { ...GIFT_REWARD } };
}

function giftStatus(memStore, getDefaultPlayer, username, now = Date.now()) {
  const pData = memStore.get(username) || getDefaultPlayer(username);
  const g = pData.friendGifts && pData.friendGifts.day === dayOf(now) ? pData.friendGifts : { sentTo: [] };
  return { mates: giftable(pData), sentTo: g.sentTo || [], sendsLeft: MAX_SENDS_PER_DAY - (g.sentTo || []).length };
}

module.exports = { recordPlayMates, sendGift, giftStatus, GIFT_REWARD, MAX_SENDS_PER_DAY, MAX_RECEIVES_PER_DAY };
