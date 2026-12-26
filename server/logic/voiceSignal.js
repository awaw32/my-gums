"use strict";

/**
 * =============================================================================
 *  🎙️ الشات الصوتي للحزب: إشارات WebRTC فقط (الصوت لا يمر عبر Node)
 * =============================================================================
 *  الصوت يتدفق مباشرة بين أجهزة أعضاء الحزب (شبكة نظير لنظير). الخادم يمرر
 *  فقط رسائل الإعداد القصيرة (offer / answer / ice) بين أعضاء غرفة الصوت
 *  نفسها، بحجم محدود. الغرفة = كود الحزب، وحدّها 6 أشخاص.
 * =============================================================================
 */

const crypto = require("crypto");

const VOICE_MAX_PEERS = 6;
const VOICE_MAX_SIGNAL_BYTES = 16000;
const VOICE_SIGNAL_KINDS = new Set(["offer", "answer", "ice"]);

/**
 * 🧊 خوادم ICE للعميل: STUN يكفي أغلب الشبكات، لكن بيانات جوال كثيرة (NAT متماثل) لا
 * تتصل مباشرة إلا عبر TURN. يُفعَّل من البيئة: TURN_URLS (بفواصل) و TURN_SECRET
 * (static-auth-secret في coturn)؛ الاسم مؤقت وكلمة السر HMAC فلا يخرج السر للعميل.
 */
const TURN_TTL_S = 12 * 60 * 60;
function voiceIceServers({ env = process.env, now = Date.now() } = {}) {
  const out = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
  const urls = String(env.TURN_URLS || "").split(",").map((u) => u.trim()).filter((u) => /^turns?:/.test(u));
  if (urls.length && env.TURN_SECRET) {
    const username = `${Math.floor(now / 1000) + TURN_TTL_S}:voice`;
    const credential = crypto.createHmac("sha1", env.TURN_SECRET).update(username).digest("base64");
    out.push({ urls, username, credential });
  }
  return out;
}

function createVoiceRooms() {
  /** كود الحزب ← أسماء من فتحوا الصوت */
  const rooms = new Map();

  function roomOf(username) {
    for (const [code, set] of rooms) if (set.has(username)) return { code, set };
    return null;
  }

  /** @returns {{ok:boolean, reason?:string, code?:string, peers?:string[]}} */
  function join(username, partyCode) {
    if (!username || !partyCode) return { ok: false, reason: "انضم إلى حزب أولًا لتتحدث مع أصدقائك" };
    const cur = roomOf(username);
    if (cur && cur.code !== partyCode) leave(username);
    let set = rooms.get(partyCode);
    if (!set) { set = new Set(); rooms.set(partyCode, set); }
    if (!set.has(username) && set.size >= VOICE_MAX_PEERS) return { ok: false, reason: `الصوت ممتلئ (${VOICE_MAX_PEERS} أشخاص)` };
    const peers = [...set].filter((u) => u !== username);
    set.add(username);
    return { ok: true, code: partyCode, peers };
  }

  /** @returns {{code:string, peers:string[]}|null} من بقي في الغرفة لإبلاغهم */
  function leave(username) {
    const cur = roomOf(username);
    if (!cur) return null;
    cur.set.delete(username);
    if (cur.set.size === 0) rooms.delete(cur.code);
    return { code: cur.code, peers: [...cur.set] };
  }

  /** @returns {string|null} سبب رفض تمرير الإشارة، أو null */
  function signalBlock(from, to, data) {
    const a = roomOf(from);
    if (!a || !a.set.has(to) || from === to) return "not_in_room";
    if (!data || typeof data !== "object" || !VOICE_SIGNAL_KINDS.has(data.kind)) return "bad_signal";
    let size = 0;
    try { size = JSON.stringify(data).length; } catch { return "bad_signal"; }
    if (size > VOICE_MAX_SIGNAL_BYTES) return "too_big";
    return null;
  }

  return { rooms, join, leave, roomOf, signalBlock };
}

module.exports = { createVoiceRooms, voiceIceServers, VOICE_MAX_PEERS, VOICE_MAX_SIGNAL_BYTES };
