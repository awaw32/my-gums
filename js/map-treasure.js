/**
 * 🗺️ خريطة الكنز على الشاشة: القطع، علامة X، وحفرها. ما يُجمع وما يُمنح يقرره الخادم
 * (server/logic/mapTreasure.js) برسائل: treasure_state (قطعي ومكان كنزي)،
 * treasure_dig (تقدم الحفر، لي ولرفاقي)، treasure_reward (ما خرج من الكنز).
 */
import { drawEmojiArt } from "./ui/emoji-canvas.js";
import { chestBurst } from "./combat/loot-fx.js";
import { combatSound } from "./combat/combat-audio.js";
import { addToPouch } from "./ui/loot-pouch.js";
import { applyBundle, mapLootCard } from "./map-events.js";

const NEAR = 420;

const say = (w, text) => w.store?.set("notification", { text, t: Date.now(), scope: "map" });

export function onTreasureMessage(w, msg) {
  if (msg.type === "treasure_state") {
    w._treasure = { pieces: msg.pieces || 0, need: msg.need || 4, spot: msg.spot || null, r: msg.r || 75, digMs: msg.digMs || 10000 };
    if (msg.full) {
      // بعد بطاقة غنيمة اللص أو الزعيم لا فوقها
      setTimeout(() => { if (w._treasure?.spot) say(w, "🗺️ اكتملت خريطة الكنز! اتبع السهم إلى العلامة الحمراء"); }, 3000);
      combatSound(w, "chest-rare", { x: w.leader?.x, y: w.leader?.y });
    } else if (msg.got && w.leader) {
      w.worldFx?.push({ x: w.leader.x, y: w.leader.y - 52, text: `🗺️ قطعة خريطة ${msg.pieces}/${msg.need}`, color: "#ffe08a", life: 2.2, maxLife: 2.2, size: 17 });
    }
  } else if (msg.type === "treasure_dig") {
    w._dig = msg.owner ? { owner: msg.owner, x: msg.x, y: msg.y, k: msg.k || 0, on: !!msg.on, n: msg.n || 0 } : null;
  } else if (msg.type === "treasure_reward") {
    w._dig = null;
    if (msg.capped) { say(w, "🗺️ ساعدت في كل كنوز اليوم"); return true; }
    applyBundle(w, msg.reward);
    addToPouch(w, msg.reward);
    chestBurst(w, msg.x, msg.y, msg.reward || {});
    (w._lootBeams || (w._lootBeams = [])).push({ x: msg.x, y: msg.y, t: 0, dur: 2.4 });
    w.engine?.shake?.(9, 0.4);
    mapLootCard(w, msg.owner ? "🗺️ كنز فريقك!" : "🗺️ وجدت الكنز!", msg.reward, msg.owner ? `نصيبك من كنز ${msg.owner}` : msg.helpers > 0 ? `حفره معك ${msg.helpers} من فريقك` : "");
  }
  return true;
}

/** الكنز الظاهر لي: كنزي أولًا، وإلا كنز رفيقي */
export function shownTreasure(w) {
  if (!w || w._activeMode || w.mode === "battle_royale") return null;
  const mine = w._treasure?.spot, d = w._dig, me = w.netSync?.username;
  if (mine) return { ...mine, mine: true, k: d?.owner === me ? d.k : 0, on: d?.owner === me && d.on, n: d?.n || 0 };
  if (d && d.owner !== me) return { x: d.x, y: d.y, mine: false, owner: d.owner, k: d.k, on: d.on, n: d.n };
  return null;
}

/** «🗺️ 2/4» في صرّة الغنائم */
export function piecesText(w) {
  const t = w?._treasure;
  return t && !t.spot && t.pieces > 0 && !w._activeMode ? `🗺️ ${t.pieces}/${t.need}` : "";
}

/** near: لا يظهر إلا إن كان قريبًا أو يُحفر الآن (وأنا أرافق القافلة) */
export function treasureHud(w, { near = false } = {}) {
  const s = shownTreasure(w);
  if (!s) return null;
  const dist = w.leader ? Math.round(Math.hypot(s.x - w.leader.x, s.y - w.leader.y)) : 0;
  if (near && !(s.on || dist < NEAR)) return null;
  const line = s.on ? `⛏️ يُحفر الآن${s.n > 1 ? ` · ${s.n} معًا` : " · رفاق فريقك يسرّعونه"}`
    : dist < (w._treasure?.r || 75) ? "ابقَ داخل الدائرة لتحفر" : `اذهب إلى العلامة الحمراء · ${dist}`;
  return { kind: "treasure", icon: "🗺️", title: s.mine ? "كنزك المدفون" : `كنز ${s.owner}`, line, pct: s.k > 0 ? s.k : -1, x: s.x, y: s.y };
}

/** علامة X على الرمل، ودائرة الحفر وقوس التقدم والتراب المتطاير */
export function drawTreasureGround(w, ctx, now = performance.now()) {
  const s = shownTreasure(w);
  if (!s || !w._isEntityVisible(s.x, s.y, 120)) return;
  const r = w._treasure?.r || 75;
  ctx.save();
  ctx.translate(s.x, s.y);
  const pulse = 0.5 + Math.sin(now * 0.005) * 0.5;
  ctx.fillStyle = "rgba(90,50,20,0.28)";
  ctx.beginPath();
  ctx.ellipse(0, 0, 40, 26, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.setLineDash([12, 9]);
  ctx.lineWidth = 3;
  ctx.strokeStyle = `rgba(230,60,40,${0.45 + pulse * 0.4})`;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineCap = "round";
  for (const [c, lw] of [["rgba(60,10,5,0.75)", 13], ["#e8402c", 8]]) {
    ctx.strokeStyle = c;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(-22, -14); ctx.lineTo(22, 14);
    ctx.moveTo(22, -14); ctx.lineTo(-22, 14);
    ctx.stroke();
  }
  if (s.k > 0) {
    ctx.strokeStyle = "#ffe08a";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * s.k);
    ctx.stroke();
  }
  if (s.on) {
    ctx.fillStyle = "#b98a52";
    for (let i = 0; i < 9; i++) {
      const k = (now * 0.0016 + i / 9) % 1, a = i * 2.4;
      ctx.globalAlpha = 1 - k;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 46 * k, Math.sin(a) * 22 * k - Math.sin(Math.PI * k) * 34, 4 - k * 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.rotate(Math.sin(now * 0.012) * 0.5);
    drawEmojiArt(ctx, "⚒", 0, -44, 34);
  }
  ctx.restore();
}

/** X حمراء على الخريطة المصغّرة */
export function drawTreasureOnMiniMap(w, ctx, sx, sy) {
  const s = shownTreasure(w);
  if (!s) return;
  ctx.save();
  ctx.translate(s.x * sx, s.y * sy);
  for (const [c, lw] of [["#3a0a04", 4], ["#ff4a34", 2.2]]) {
    ctx.strokeStyle = c;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(-4, -4); ctx.lineTo(4, 4);
    ctx.moveTo(4, -4); ctx.lineTo(-4, 4);
    ctx.stroke();
  }
  ctx.restore();
}
