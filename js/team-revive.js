"use strict";

/**
 * =============================================================================
 *  💚 السقوط والإنعاش للفريق — في كل خريطة يلعب فيها الفريق معًا
 * =============================================================================
 *  العالم المفتوح (مع فريقك)، غارة الاستخراج (فريقك أو قبيلتك)، والحشد التعاوني.
 *
 *  • من يسقط وفي خريطته عضو من فريقه لا يموت فورًا: يبقى «ساقطًا» 25 ثانية،
 *    لا يتحرك ولا يُضرب، ويرى بطاقة: حليفك يستطيع إنعاشك + زر «استسلم».
 *  • أعضاء فريقه يرون إشعار «🆘 سقط» وسهمًا حول قائدهم يشير إليه مع المسافة،
 *    وعلامة نابضة فوقه. من يقف بجانبه ثانية واحدة ينعشه تلقائيًا.
 *  • الخادم يحسم كل شيء (server/logic/raidPvp.js): من حليف، المسافة، المهلة،
 *    ويُبقي الساقط في مكانه ويمنع الوحوش واللاعبين من ضربه.
 *  • انتهاء المهلة أو الاستسلام: موت عادي بقواعد النمط (الحشد: متفرج حتى الموجة
 *    التالية، الاستخراج: ضياع المحمول، العالم المفتوح: عقوبة الموت المعتادة).
 *
 *  أسماء الرسائل raid_* بقيت كما هي (بدأت في الغارة) ليبقى الخادم والعملاء القدامى متوافقين.
 * =============================================================================
 */

import { drawPointer } from "./ui/mode-hud.js";
import { drawEmojiArt } from "./ui/emoji-canvas.js";

export const TEAM_DOWN_MS = 25000;
export const TEAM_REVIVE_REACH = 140; // أقل من مدى الخادم (160)
export const REVIVE_CHANNEL_SEC = 1.0;
const DOWN_ACK_TIMEOUT_MS = 4000;
const REVIVE_RETRY_MS = 1500;

const hasDom = () => typeof document !== "undefined" && !!document.body;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** النمط الذي يسمح بالإنعاش الآن، أو null (الكهف والمعركة الملكية فرديان) */
export function teamReviveMode(w) {
  if (!w || w.mode === "battle_royale") return null;
  const am = w._activeMode;
  if (!am) return (w.mode || "campaign") === "campaign" ? "campaign" : null;
  if (am.modeName === "extraction") return am._extractionActive ? "extraction" : null;
  if (am.modeName === "horde") return am._coop && am._coop.members?.length >= 2 && !am._hordeOver ? "horde" : null;
  return null;
}

/** هل هذا اللاعب من فريقي في هذه الخريطة؟ */
export function isTeammate(w, name) {
  if (!w || !name) return false;
  if (w.mode === "extraction") return !!w._raidAllies?.has(name);
  if (w.mode === "horde") return !!w._coopMates?.has?.(name);
  return (w.partyMembers || []).includes(name);
}

/** أعضاء فريقي الساقطون الظاهرون على خريطتي */
export function downedAllies(w) {
  const out = [];
  if (!teamReviveMode(w)) return out;
  for (const p of w.otherPlayers?.values?.() || []) {
    if (p.downed && isTeammate(w, p.username)) out.push(p);
  }
  return out;
}

function standingAllies(w) {
  let n = 0;
  for (const p of w.otherPlayers?.values?.() || []) if (!p.downed && isTeammate(w, p.username)) n++;
  return n;
}

// ───────────────────────────── 💀 أنا سقطت ─────────────────────────────

/**
 * يُستدعى من checkWipe عند hp<=0.
 * @returns {boolean} true = لا تُنهِ الجولة الآن (ساقط ينتظر فريقه)
 */
export function interceptTeamDeath(w) {
  const L = w?.leader;
  if (!L) return false;
  if (w._teamDown) { L.hp = 1; return true; }
  if (w._teamDownExpired) { w._teamDownExpired = false; return false; }
  if (!teamReviveMode(w) || !w._sendWS) return false;
  if (w._lastHitBy?.isPlayer || w._pvpDefeatShown) return false;
  if (standingAllies(w) === 0) return false;
  const now = Date.now();
  w._teamDown = { until: now + TEAM_DOWN_MS, pending: true, sentAt: now, speed: L.speed, lastShown: -1 };
  w._reviveChase = null;
  if (w._activeMode) w._activeMode._raidChase = null;
  L.hp = 1;
  L.path = null;
  w._invulnerableTimer = TEAM_DOWN_MS / 1000 + 1;
  w._sendWS({ type: "raid_down" });
  w.engine?.shake?.(6, 0.25);
  renderDownCard(w);
  return true;
}

/** استسلام أو انتهاء المهلة: موت عادي في الإطار التالي */
export function endTeamDown(w) {
  const d = w?._teamDown;
  if (!d) return;
  w._teamDown = null;
  w._teamDownExpired = true;
  w._invulnerableTimer = 0;
  if (w.leader) {
    if (Number.isFinite(d.speed)) w.leader.speed = d.speed;
    w.leader.hp = 0;
  }
  w._sendWS?.({ type: "raid_down_end" });
  removeDownCard();
}

export function onTeamDownAck(w, msg) {
  const d = w?._teamDown;
  if (!d) return;
  if (!msg?.ok) { endTeamDown(w); return; }
  d.pending = false;
  d.until = Date.now() + Math.max(0, Math.min(TEAM_DOWN_MS, Number(msg.ms) || TEAM_DOWN_MS));
}

export function onTeamRevived(w, msg) {
  const d = w?._teamDown;
  const L = w?.leader;
  if (!d || !L) return;
  w._teamDown = null;
  if (Number.isFinite(d.speed)) L.speed = d.speed;
  const ratio = Math.max(0.1, Math.min(1, Number(msg?.hpRatio) || 0.35));
  L.hp = Math.max(1, Math.round(L.maxHp * ratio));
  w._invulnerableTimer = 3;
  removeDownCard();
  w.worldFx?.push({ x: L.x, y: L.y - 30, text: "💚 قمت من جديد!", color: "#4cd964", life: 1.6, maxLife: 1.6 });
  notify(w, `💚 ${msg?.from || "حليفك"} أنعشك! تستطيع الحركة الآن`);
}

// ───────────────────────────── 🆘 حليفي سقط ─────────────────────────────

export function onAllyDowned(w, msg) {
  const name = String(msg?.name || "");
  if (!name || !w) return;
  const p = w.otherPlayers?.get?.(name);
  if (p) p.downed = true;
  w._allyDownAt = w._allyDownAt || new Map();
  w._allyDownAt.set(name, Date.now() + Math.max(1000, Math.min(TEAM_DOWN_MS, Number(msg.ms) || TEAM_DOWN_MS)));
  const d = Number.isFinite(msg.x) && w.leader ? Math.round(Math.hypot(msg.x - w.leader.x, msg.y - w.leader.y) / 10) : null;
  notify(w, `🆘 ${name} سقط ويحتاج إنعاشك! اتبع السهم${d !== null ? ` · ${d} م` : ""}`);
  w.engine?.shake?.(3, 0.15);
}

export function onAllyUp(w, msg) {
  const name = String(msg?.name || "");
  if (!name || !w) return;
  const p = w.otherPlayers?.get?.(name);
  if (p) p.downed = false;
  w._allyDownAt?.delete(name);
  if (w._reviveChan?.name === name) w._reviveChan = null;
  if (w._reviveChase?.name === name) w._reviveChase = null;
  if (msg.revived && msg.by && msg.by !== (w.netSync?.username || w.username)) notify(w, `💚 ${msg.by} أنعش ${name}`);
}

export function onReviveOk(w, msg) {
  w._reviveChan = null;
  notify(w, `💚 أنعشت ${msg?.target || "حليفك"} · الفريق يعيش معًا`);
}

/** «💚 أنعِش» من بطاقة اللاعب: يتجه إليه، والإنعاش يتم عند الوصول */
export function startRevive(w, p) {
  if (!w?.leader || !p || w._teamDown) return;
  w._reviveChase = { name: p.username, until: Date.now() + TEAM_DOWN_MS };
  if (dist(p, w.leader) > TEAM_REVIVE_REACH * 0.7) w.movePlayerTo?.(p.x, p.y);
}

// ───────────────────────────── 🔁 كل إطار ─────────────────────────────

/** @returns {boolean} true = أنا ساقط (أوقف تحديث النمط) */
export function tickTeamRevive(w, dt) {
  if (!w?.leader) return false;
  const d = w._teamDown;
  if (d) {
    const now = Date.now();
    if ((d.pending && now - d.sentAt > DOWN_ACK_TIMEOUT_MS) || now >= d.until || !teamReviveMode(w)) {
      endTeamDown(w);
      return true;
    }
    const L = w.leader;
    L.hp = 1;
    L.path = null;
    L.speed = 0;
    w._invulnerableTimer = Math.max(w._invulnerableTimer || 0, 1);
    const left = Math.ceil((d.until - now) / 1000);
    if (left !== d.lastShown) { d.lastShown = left; renderDownCard(w); }
    return true;
  }

  const down = downedAllies(w);
  if (!down.length) { w._reviveChan = null; return false; }
  // 🧭 اتجه للحليف الذي ضغطت «أنعِش» عليه
  const c = w._reviveChase;
  if (c) {
    const p = w.otherPlayers?.get?.(c.name);
    if (!p || !p.downed || Date.now() > c.until) w._reviveChase = null;
    else if (dist(p, w.leader) > TEAM_REVIVE_REACH * 0.7 && (!c.repathAt || Date.now() > c.repathAt)) {
      c.repathAt = Date.now() + 900;
      w.movePlayerTo?.(p.x, p.y);
    }
  }
  // 💚 الوقوف بجانب حليف ساقط ينعشه بعد ثانية (بلا ضغط زر)
  let near = null;
  for (const p of down) {
    if (dist(p, w.leader) <= TEAM_REVIVE_REACH && (!near || dist(p, w.leader) < dist(near, w.leader))) near = p;
  }
  if (!near) { w._reviveChan = null; return false; }
  const ch = w._reviveChan && w._reviveChan.name === near.username ? w._reviveChan : { name: near.username, t: 0, sentAt: 0 };
  ch.t += dt;
  w._reviveChan = ch;
  if (ch.t >= REVIVE_CHANNEL_SEC && Date.now() - ch.sentAt > REVIVE_RETRY_MS) {
    ch.sentAt = Date.now();
    w.leader.path = null;
    w._sendWS?.({ type: "raid_revive", target: near.username });
  }
  return false;
}

/** 🗺️ مغادرة النمط أو الخريطة: لا يبقى أي أثر للسقوط */
export function resetTeamRevive(w) {
  if (!w) return;
  if (w._teamDown) {
    const d = w._teamDown;
    w._teamDown = null;
    if (w.leader && Number.isFinite(d.speed)) w.leader.speed = d.speed;
    w._sendWS?.({ type: "raid_down_end" });
  }
  w._teamDownExpired = false;
  w._reviveChan = null;
  w._reviveChase = null;
  w._allyDownAt?.clear?.();
  removeDownCard();
}

// ───────────────────────────── 🎨 الرسم ─────────────────────────────

/** بعد ctx.restore: سهم حول قائدي لكل حليف ساقط + علامة فوقه وحلقة الإنعاش */
export function drawTeamRevive(w, ctx, cam) {
  if (!ctx || !cam || !w?.leader) return;
  const down = downedAllies(w);
  if (!down.length) return;
  const now = Date.now();
  for (const p of down) {
    drawPointer(ctx, cam, w.leader, p, { icon: "🆘", color: "#ff4d3d", minDist: 150, radius: 84 });
    const sx = p.x - cam.x, sy = p.y - cam.y;
    const pulse = 0.5 + Math.sin(now * 0.008) * 0.5;
    ctx.save();
    ctx.strokeStyle = `rgba(255,77,61,${0.45 + pulse * 0.45})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(sx, sy + 6, 26 + pulse * 8, 11 + pulse * 3, 0, 0, Math.PI * 2);
    ctx.stroke();
    drawEmojiArt(ctx, "🆘", sx, sy - 62 - pulse * 4, 32);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const until = w._allyDownAt?.get?.(p.username);
    if (until) {
      ctx.font = "bold 11px Cairo, sans-serif";
      ctx.direction = "ltr";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(0,0,0,0.75)";
      ctx.fillStyle = "#fff";
      const s = `${Math.max(0, Math.ceil((until - now) / 1000))}`;
      ctx.strokeText(s, sx, sy - 44);
      ctx.fillText(s, sx, sy - 44);
    }
    const ch = w._reviveChan;
    if (ch && ch.name === p.username) {
      const f = Math.min(1, ch.t / REVIVE_CHANNEL_SEC);
      ctx.strokeStyle = "#4cd964";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(sx, sy - 10, 30, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
}

// ───────────────────────────── 🪧 بطاقة الساقط ─────────────────────────────

function renderDownCard(w) {
  if (!hasDom()) return;
  const d = w._teamDown;
  if (!d) { removeDownCard(); return; }
  let el = document.getElementById("team-down");
  if (!el) {
    el = document.createElement("div");
    el.id = "team-down";
    el.className = "team-down";
    el.setAttribute("role", "alert");
    el.innerHTML = `<b>💀 سقطت!</b><span class="td-sub"></span><div class="td-bar"><i></i></div>
      <button type="button" class="td-give">🏳️ استسلم</button>`;
    el.querySelector(".td-give").addEventListener("click", () => endTeamDown(w));
    document.body.appendChild(el);
  }
  const left = Math.max(0, Math.ceil((d.until - Date.now()) / 1000));
  const near = [...(w.otherPlayers?.values?.() || [])].filter((p) => !p.downed && isTeammate(w, p.username))
    .sort((a, b) => dist(a, w.leader) - dist(b, w.leader))[0];
  const who = near ? `${near.username} (${Math.round(dist(near, w.leader) / 10)} م)` : "فريقك";
  el.querySelector(".td-sub").textContent = `🆘 أُبلغ فريقك. ${who} يستطيع إنعاشك خلال ${left} ث. لا تستطيع الحركة حتى ذلك.`;
  el.querySelector(".td-bar i").style.width = `${Math.round((left / (TEAM_DOWN_MS / 1000)) * 100)}%`;
}

function removeDownCard() {
  if (hasDom()) document.getElementById("team-down")?.remove();
}

function notify(w, text) {
  w?.store?.set?.("notification", { text, t: Date.now(), scope: "map" });
}
