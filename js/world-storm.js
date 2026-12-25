// ═══════════════════════════════════════════════════════════════════
//  🏜️ العاصفة الرملية في العالم المفتوح (الرسم)
//  ---------------------------------------------------------------------------
//  موعدها من ساعة العالم الموحّدة (js/world-clock.js). الرؤية تضيق حول بطلك، والرمل
//  يعبر الشاشة مع الريح. الخادم يطبّق القاعدة نفسها: لا يرسل موضع غريب أبعد من
//  STORM_SIGHT، والوحوش تلاحظك من مسافة أقصر وتعود أسرع (server/logic/combatLoop.js).
// ═══════════════════════════════════════════════════════════════════

import { stormAt, stormStrength, worldNow } from "./world-clock.js";
import { currentPerf } from "./perf-mode.js";

const FOG_R = 1500; // نصف قطر لوحة الضباب بوحدات الخريطة
let _fog = null;
let _puff = null;

function radial(size, stops) {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  if (!g) return null;
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) gr.addColorStop(o, col);
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return c;
}

/** شدة العاصفة على شاشتي الآن: العالم المفتوح فقط */
export function stormOnMap(w, now = worldNow()) {
  if (!w || w._activeMode || w._campaignMode || (w.mode || "campaign") !== "campaign") return 0;
  return stormStrength(now);
}

export function drawStorm(w, ctx, cam, now = worldNow()) {
  const k = stormOnMap(w, now);
  if (k <= 0 || !ctx.canvas) return;
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const m = ctx.getTransform?.() || { a: 1, d: 1, e: 0, f: 0 };
  const L = w.leader;
  const cx = L && cam ? (L.x - cam.x) * m.a + m.e : W / 2;
  const cy = L && cam ? (L.y - cam.y) * m.d + m.f : H / 2;
  const sc = m.a || 1;
  if (!_fog) {
    _fog = radial(512, [[0, "rgba(196,146,82,0.1)"], [0.09, "rgba(196,146,82,0.22)"], [0.19, "rgba(188,136,72,0.62)"], [0.28, "rgba(178,126,64,0.88)"], [0.45, "rgba(170,118,58,0.94)"], [0.999, "rgba(170,118,58,0.94)"], [1, "rgba(170,118,58,0.94)"]]);
    _puff = radial(128, [[0, "rgba(232,190,126,0.5)"], [0.5, "rgba(222,176,110,0.22)"], [1, "rgba(222,176,110,0)"]]);
  }
  if (!_fog) return;
  const t = now / 1000;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = k;
  // الضباب حول البطل، وما خرج عن لوحته (شاشة عريضة جدًا) يُملأ بلون حافته
  const R = Math.max(FOG_R * sc, Math.hypot(W, H));
  ctx.drawImage(_fog, cx - R, cy - R, R * 2, R * 2);
  // سحب رمل تعبر مع الريح
  const low = !!currentPerf()?.low;
  const u = Math.max(W, H);
  const puffs = low ? 3 : 7;
  for (let i = 0; i < puffs; i++) {
    const s = u * (0.55 + (i % 3) * 0.2);
    const span = W + s * 2;
    const x = ((i * 0.37 * span + t * u * (0.28 + (i % 4) * 0.07)) % span) - s;
    const y = H * ((i * 0.291 + 0.1) % 1) + Math.sin(t * 0.8 + i) * H * 0.04;
    ctx.drawImage(_puff, x - s / 2, y - s * 0.28, s, s * 0.56);
  }
  // حبيبات سريعة
  const n = low ? 22 : 70;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const sp = 0.9 + (i % 7) * 0.16;
    const len = u * (0.018 + (i % 5) * 0.007);
    const x = ((i * 0.6180339 + t * sp) % 1) * (W + len * 2) - len;
    const y = ((i * 0.7548777 + t * sp * 0.13) % 1) * H;
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y + len * 0.16);
  }
  ctx.strokeStyle = "rgba(255,232,186,0.55)";
  ctx.lineWidth = Math.max(1, u / 640);
  ctx.stroke();
  // العد التنازلي
  const left = Math.max(0, Math.ceil((stormAt(now).endsAt - now) / 1000));
  const s = Math.max(1, Math.min(W, H) / 420);
  const label = `🏜️ عاصفة رملية ${left}`;
  ctx.font = `bold ${Math.round(13 * s)}px sans-serif`;
  ctx.textAlign = "center";
  const tw = ctx.measureText(label).width + 22 * s;
  const y = H * 0.25;
  ctx.fillStyle = "rgba(70,42,14,0.78)";
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(W / 2 - tw / 2, y - 16 * s, tw, 24 * s, 12 * s); else ctx.rect(W / 2 - tw / 2, y - 16 * s, tw, 24 * s);
  ctx.fill();
  ctx.fillStyle = "#ffe9c2";
  ctx.fillText(label, W / 2, y + 1 * s);
  ctx.restore();
}
