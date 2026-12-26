/**
 * 🏃 لص الذهب الهارب على الشاشة: الرسم والتأثيرات والمطاردة. ظهوره وهروبه وذهبه
 * على الخادم (server/logic/mapThief.js) برسائل: map_thief (حاله)، thief_drop (ذهب
 * نثرته ضربتي)، thief_reward (كيسه بعد سقوطه)، thief_capped (انتهت حصة اليوم).
 */
import { drawEmojiArt } from "./ui/emoji-canvas.js";
import { dropCredited } from "./combat/kill-loot.js";
import { combatSound } from "./combat/combat-audio.js";
import { computePath } from "./pathfinding.js";
import { applyBundle, mapLootCard } from "./map-events.js";

/** صحته بضربات البطل (مطابق لـ THIEF_HITS في server/logic/mapThief.js) */
export const THIEF_HITS = 9;
/** الهدف يتحرك: يُعاد حساب الطريق إليه كل هذه المدة */
const REPATH_S = 0.45;

const say = (w, text) => w.store?.set("notification", { text, t: Date.now(), scope: "map" });

export function onThiefMessage(w, msg) {
  if (msg.type === "map_thief") {
    if (msg.phase === "active") {
      w._mapThief = { id: msg.id, x: msg.x, y: msg.y, until: performance.now() + (msg.left || 0) };
      if (msg.born) say(w, "🏃 لص ذهب ظهر! طارده قبل أن يهرب بالكيس");
    } else {
      const had = w._mapThief;
      w._mapThief = null;
      if (msg.phase === "escaped" && had) say(w, "💨 هرب لص الذهب بكيسه");
      else if (msg.phase === "caught" && had && msg.by?.length && !msg.by.includes(w.netSync?.username)) say(w, `🏆 ${msg.by[0]} أمسك لص الذهب`);
    }
  } else if (msg.type === "thief_drop") {
    const gold = Number(msg.gold) || 0;
    if (gold > 0) {
      w.economy?.addRaw("gold", gold);
      dropCredited(w, msg.x, msg.y, 0, gold);
      combatSound(w, "coin", { x: msg.x, y: msg.y, vol: 0.7 });
    }
  } else if (msg.type === "thief_reward") {
    applyBundle(w, msg.reward);
    dropCredited(w, msg.x, msg.y, 0, Number(msg.reward?.gold) || 0);
    w.engine?.shake?.(7, 0.3);
    mapLootCard(w, "🏆 أمسكت لص الذهب!", msg.reward, msg.team ? "مكافأة الفريق ×1.2" : "");
  } else if (msg.type === "thief_capped") {
    say(w, "🏃 أخذت كل ذهب اللصوص اليوم");
  }
  return true;
}

/** اللص كما أراه الآن (موضعه الناعم من مزامنة الوحوش، وإلا آخر موضع معلن) */
function thiefNow(w) {
  const t = w?._mapThief;
  if (!t || w._activeMode || w.mode === "battle_royale") return null;
  const m = (w.monsters || []).find((x) => x.id === t.id);
  if (m && !m.alive) return null;
  return { t, m, x: m?.x ?? t.x, y: m?.y ?? t.y };
}

/** من يطارده يتبعه: المسار المحسوب عند بدء القتال يصف مكانه القديم */
export function updateThief(w, dt) {
  const h = w.leader;
  if (!h?.fighting?.isThief || !h.fighting.alive) { w._thiefPathT = 0; return; }
  w._thiefPathT = (w._thiefPathT || 0) - dt;
  if (w._thiefPathT > 0) return;
  w._thiefPathT = REPATH_S;
  h.path = computePath(h.x, h.y, h.fighting.x, h.fighting.y);
  h.pathIdx = 0;
}

/** سطر لوحة الحدث */
export function thiefHud(w, now = performance.now()) {
  const s = thiefNow(w);
  if (!s) return null;
  const left = Math.max(0, Math.ceil((s.t.until - now) / 1000));
  const dist = w.leader ? Math.round(Math.hypot(s.x - w.leader.x, s.y - w.leader.y)) : 0;
  return {
    kind: "thief", icon: "💰", title: "لص الذهب الهارب",
    line: `يختفي بعد ${left}ث · ${dist > 260 ? `على بعد ${dist}` : "كل ضربة تنثر ذهبه!"}`,
    pct: s.m ? Math.max(0, Math.min(1, s.m.hp / s.m.maxHp)) : 1, x: s.x, y: s.y,
  };
}

/** كيس الذهب على ظهره، يصغر مع ما نُثر منه، وبريق يميزه من بعيد (الإحداثيات نسبية له) */
export function drawThiefSack(ctx, m, now = performance.now()) {
  const full = 0.55 + 0.45 * Math.max(0, m.hp / m.maxHp);
  const side = (m.facing || 1) < 0 ? 1 : -1;
  const bob = Math.sin(now * 0.018) * 1.5;
  drawEmojiArt(ctx, "💰", side * 15, -8 + bob, 26 * full);
  ctx.save();
  ctx.fillStyle = "#ffe680";
  for (let i = 0; i < 3; i++) {
    const k = (now * 0.0011 + i / 3) % 1;
    ctx.globalAlpha = 1 - k;
    ctx.beginPath();
    ctx.arc(side * (16 + i * 5) + Math.sin(i * 9) * 6, -12 + k * 26, 2.2 * (1 - k * 0.5), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** نقطة ذهبية نابضة على الخريطة المصغّرة */
export function drawThiefOnMiniMap(w, ctx, sx, sy, now = performance.now()) {
  const s = thiefNow(w);
  if (!s) return;
  const r = 4.5 + Math.sin(now * 0.012) * 1.5;
  ctx.save();
  ctx.fillStyle = "#ffd700";
  ctx.strokeStyle = "#7a2b00";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(s.x * sx, s.y * sy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
