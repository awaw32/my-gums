"use strict";

/**
 * ✨ رسم الضربة القاضية: هالة دائرية حول البطل بشخصية كل سلاح.
 *
 *  كل ضربة طبقتان: أرض (تحت الكائنات) وأعلى (فوقها)، وما يقف على الأرض (رماح،
 *  ألسنة لهب) يُرسم خلف البطل أو أمامه حسب موضعه فتبدو الدائرة حوله لا فوقه.
 *  تبدأ بنجمة ثمانية تحت البطل وصور السلاح تدور حوله، ثم الضربة نفسها.
 *
 *  الهالة نفسها لوحة صاحب المشروع (assets/images/map/fx/ult-<سلاح>.webp، 4 مراحل:
 *  تجمّع، ذروة، انتشار، خفوت) تُحمَّل عند الحاجة فقط؛ وقبل وصولها يُرسم بديل بالكود.
 *  الشكل يتطور مع نجوم السلاح (tier): 1 خفيفة، 2 اللوحة كاملة، 3 طبقة إضافية تخص
 *  السلاح، 4 ماكس بأعمدة نور ونجمة ذهبية. بصري بحت.
 */

import { burst, HIT_STYLES } from "./weapon-hit-fx.js";
import { combatSound, bumpHeat } from "./combat-audio.js";
import { weaponImage } from "./hero-weapon-look.js";
import { currentPerf } from "../perf-mode.js";

const SQ = 0.72; // = ULT_SQUASH
const TAU = Math.PI * 2;

const LOOKS = {
  w1: { color: "#ffcf5a", hot: "#fff6d8", rgb: "255,207,90", dur: 1.6, hit: 0.3, shake: 5 },
  w2: { color: "#6fc3ff", hot: "#eefaff", rgb: "111,195,255", dur: 2.4, hit: 0.45, shake: 4 },
  w3: { color: "#948cff", hot: "#f1f0ff", rgb: "148,140,255", dur: 2.4, hit: 0.4, shake: 9 },
  w4: { color: "#35cfff", hot: "#eaffff", rgb: "53,207,255", dur: 1.5, hit: 0.35, shake: 8 },
  w5: { color: "#ff6a1a", hot: "#ffe9a8", rgb: "255,106,26", dur: 3.7, hit: 0.4, shake: 9 },
  w6: { color: "#f0a23c", hot: "#fff0c9", rgb: "240,162,60", dur: 2.2, hit: 0.45, shake: 16 },
};

const NAMES = { w1: "عاصفة السيوف!", w2: "وابل السهام!", w3: "غابة الرماح!", w4: "هلال دمشق!", w5: "طوق اللهب!", w6: "زلزال الصحراء!" };

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOut = (p) => 1 - (1 - p) ** 3;
const easeBack = (p) => { const q = p - 1; return 1 + 2.4 * q * q * q + 1.4 * q * q; };

// أصوات كل ضربة: [ثانية، اسم الصوت، مقياس]
const SOUNDS = {
  w1: [[0.05, "swing", 1.3], [0.3, "hit-slash", 1], [0.65, "hit-slash", 0.95], [1.0, "hit-twin", 1]],
  w2: [[0.05, "shoot-arrow", 1], [0.45, "hit-arrow", 1], [0.8, "hit-arrow", 1.1], [1.15, "hit-arrow", 0.95], [1.5, "hit-arrow", 1.2]],
  w3: [[0.05, "swing", 1.4], [0.4, "hit-thrust", 1.3], [0.46, "hit-cleave", 1]],
  w4: [[0.05, "swing", 1], [0.35, "hit-twin", 1], [0.7, "hit-twin", 1.2], [0.74, "crit", 1]],
  w5: [[0.05, "shoot-firearrow", 1], [0.4, "hit-firearrow", 1.6], [1.1, "hit-firearrow", 0.8]],
  w6: [[0.05, "swing", 1.8], [0.45, "hit-cleave", 1.5], [0.5, "death-boss", 1]],
};

const VOLLEYS = [0.45, 0.8, 1.15, 1.5]; // = نبضات w2

/** ما يُوزَّع داخل الدائرة: يُحسب مرة عند الإطلاق */
function buildProps(id, R, low, rng, tier) {
  if (id === "w2") {
    // توزيع حلزوني يملأ الدائرة كلها بالتساوي، على أربع رشقات مع نبضات الضرر
    const n = Math.round([18, 34, 52, 64][tier - 1] * (low ? 0.5 : 1));
    const out = Array.from({ length: n }, (_, i) => {
      const a = i * 2.39996 + rng() * 0.5, r = Math.sqrt((i + 0.6) / n) * R * 0.98;
      const volley = i % VOLLEYS.length;
      return { x: Math.cos(a) * r, y: Math.sin(a) * r * SQ, at: VOLLEYS[volley] - 0.08 + rng() * 0.2, tilt: 0.24 + rng() * 0.1, k: 0.88 + rng() * 0.24 };
    });
    // ماكس: الرشقة الأخيرة ثمانية سهام عملاقة على حافة الدائرة
    if (tier === 4) for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + Math.PI / 8;
      out.push({ x: Math.cos(a) * R * 0.96, y: Math.sin(a) * R * 0.96 * SQ, at: 1.5 + i * 0.02, tilt: 0.2, k: 1.9, giant: true });
    }
    return out.sort((a, b) => a.y - b.y);
  }
  if (id === "w3") {
    const out = [];
    for (const [k, n] of tier >= 4 ? [[0.62, 10], [1, 18]] : [[0.82, 14]]) {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + k * 2 + (rng() - 0.5) * 0.14;
        out.push({ x: Math.cos(a) * R * k, y: Math.sin(a) * R * k * SQ, at: 0.3 + k * 0.16, h: 46 + k * 26 + rng() * 10, lean: Math.cos(a) * 0.3 });
      }
    }
    return out.sort((a, b) => a.y - b.y);
  }
  if (id === "w5") {
    const n = low ? 14 : tier >= 4 ? 34 : 20;
    return Array.from({ length: n }, (_, i) => {
      const a = (i / n) * TAU;
      return { a, x: Math.cos(a), y: Math.sin(a) * SQ, h: (tier >= 4 ? 44 : 30) + rng() * 22, ph: rng() * TAU };
    }).sort((a, b) => a.y - b.y);
  }
  if (id === "w6") {
    // شقوق متكسرة بأطوال مختلفة، يتفرع كل منها مرة أو مرتين
    const out = [];
    const crack = (x, y, dir, len, seg, branch) => {
      const pts = [[x, y]];
      for (let done = 0; done < len;) {
        const step = seg * (0.6 + rng() * 0.8), a = dir + (rng() - 0.5) * 1.3;
        x += Math.cos(a) * step; y += Math.sin(a) * step; done += step;
        pts.push([x, y]);
        if (branch && done > len * 0.3 && rng() < 0.4) crack(x, y, dir + (rng() < 0.5 ? -1 : 1) * (0.6 + rng() * 0.5), len * 0.32, seg * 0.8, false);
      }
      out.push({ pts, w: branch ? 1 : 0.55 });
    };
    for (let i = 0; i < 13; i++) crack(0, 0, (i / 13) * TAU + (rng() - 0.5) * 0.4, R * (0.55 + rng() * 0.45), R * 0.09, true);
    return out;
  }
  return [];
}

/**
 * مراحل اللوحة لكل ضربة: لحظة بدء كل إطار (ثانية) وسرعة دورانه (راديان/ثانية).
 * الذروة تبدأ قبيل أول نبضة ضرر، والخفوت في آخر المدة.
 */
export const ULT_ART = {
  w1: { at: [0, 0.22, 1.0, 1.3], spin: [1.5, 9, 5, 2] },
  w2: { at: [0, 0.36, 1.45, 2.0], spin: [0.8, 0.25, 3.5, 1.5] },
  w3: { at: [0, 0.32, 1.3, 1.95], spin: [0.8, 0, 0, 0] },
  w4: { at: [0, 0.24, 0.8, 1.15], spin: [2, 10, 4, 1] },
  w5: { at: [0, 0.3, 0.85, 3.1], spin: [1, 0.3, 0.9, 0.3] },
  w6: { at: [0, 0.42, 1.0, 1.65], spin: [0.6, 0, 0, 0] },
};
const LIGHT_CELL = [0, 2, 2, 3];
const INNER = { w1: true, w2: true, w4: true, w5: true };
const GOLD = "255,204,60";
const ART_BLEND = 0.14; // تلاشي الإطار السابق تحت الجديد

/** يطلب لوحة ضربة السلاح مرة واحدة (نحو 300 ك.ب، فلا تُحمَّل إلا لسلاح يُستعمل) */
export function ensureUltArt(w, id) {
  if (!ULT_ART[id] || !w?.images?.set || typeof Image === "undefined") return;
  const req = w._ultArtRequested || (w._ultArtRequested = new Set());
  if (req.has(id)) return;
  req.add(id);
  const img = new Image();
  img.onload = () => w.images.set("map:fx-ult-" + id, img);
  img.onerror = () => {};
  img.src = `assets/images/map/fx/ult-${id}.webp?v=${globalThis.window?._buildId || "1"}`;
}

export function startUltFx(w, { ult, x, y, ent = null, mine = false, rng = Math.random }) {
  const look = LOOKS[ult.weaponId];
  if (!look) return null;
  ensureUltArt(w, ult.weaponId);
  const low = !!currentPerf().low;
  const tier = Math.max(1, Math.min(4, ult.stars - 1));
  const f = {
    id: ult.weaponId, look, R: ult.radius, stars: ult.stars, tier, x, y, t: 0, low, mine,
    ent: ult.follow ? ent : null, pulses: ult.pulses.map((p) => p[0]), fired: 0,
    sounds: [...(SOUNDS[ult.weaponId] || [])], props: buildProps(ult.weaponId, ult.radius, low, rng, tier), rng,
  };
  const list = w._ultFx || (w._ultFx = []);
  if (list.length >= 6) list.shift();
  list.push(f);
  w.worldFx?.push({ x, y: y - 58, text: tier === 4 ? `👑 ${NAMES[f.id]}` : NAMES[f.id], color: tier === 4 ? "#ffd84a" : look.color, life: 1.5, maxLife: 1.5, size: (mine ? 22 : 16) + tier * 2 });
  return f;
}

/** يلغي رسم ضربتي (رفضها الخادم) */
export function cancelUltFx(w) {
  if (w._ultFx) w._ultFx = w._ultFx.filter((f) => !f.mine);
}

function onPulse(w, f, i) {
  const { look, R, rng, low, tier } = f;
  bumpHeat(w, 0.35, f.x, f.y);
  if (f.mine) w.engine?.shake?.(look.shake * (0.5 + tier * 0.2) * (i ? 0.6 : 1), f.id === "w6" ? 0.45 : 0.22);
  const n = Math.round((low ? 10 : 22) * (0.4 + tier * 0.3));
  const around = (count, o) => {
    for (let k = 0; k < count; k++) {
      const a = rng() * TAU, r = R * (0.45 + rng() * 0.55);
      burst(w, rng, f.x + Math.cos(a) * r, f.y + Math.sin(a) * r * SQ, 1, { angle: a, spread: 0.8, ...o });
    }
  };
  if (tier === 4) around(low ? 8 : 20, { angle: -Math.PI / 2, speed: [60, 170], life: [0.6, 1.2], size: [1.5, 3], color: ["#ffe27a", "#fff6cf", "#ffc22e"], gravity: -40, shape: "spark", glow: !low });
  if (f.id === "w5") around(i ? n / 2 : n * 1.5, { speed: [20, 90], life: [0.5, 1.1], size: [1.5, 3.4], color: ["#ffd27a", "#ff8a2a", "#ff5a1f"], gravity: -90, shape: "ember", glow: false, drag: 1.4 });
  else if (f.id === "w6") {
    around(n, { angle: -Math.PI / 2, speed: [120, 280], life: [0.5, 0.9], size: [2, 5], color: ["#8a6a48", "#b48c5c", "#6e5136"], gravity: 520, shape: "chip" });
    around(n, { speed: [40, 120], life: [0.7, 1.2], size: [6, 12], color: ["rgba(222,190,140,0.55)", "rgba(196,160,110,0.5)"], gravity: -10, shape: "smoke", drag: 2.5 });
  } else if (f.id === "w3") {
    around(n, { angle: -Math.PI / 2, speed: [80, 190], life: [0.35, 0.6], size: [1.5, 3], color: ["#b48c5c", "#d8c3a0"], gravity: 460, shape: "chip" });
    around(n / 2, { angle: -Math.PI / 2, speed: [120, 240], life: [0.25, 0.45], size: [1, 2], color: [look.color, "#ffffff"], gravity: 60, shape: "spark", glow: !low });
  } else if (f.id !== "w2") around(n, { speed: [110, 260], life: [0.2, 0.42], size: [1, 2.2], color: [look.color, "#ffffff"], gravity: 80, shape: "spark", glow: !low });
}

export function updateUltFx(w, dt) {
  const list = w._ultFx;
  if (!list?.length) return;
  for (let i = list.length - 1; i >= 0; i--) {
    const f = list[i];
    f.t += dt;
    if (f.ent) { f.x = f.ent.x; f.y = f.ent.y; }
    while (f.sounds.length && f.t >= f.sounds[0][0]) {
      const [, name, scale] = f.sounds.shift();
      combatSound(w, name, { x: f.x, y: f.y, scale, vol: f.mine ? 1 : 0.6 });
    }
    while (f.fired < f.pulses.length && f.t >= f.pulses[f.fired]) onPulse(w, f, f.fired++);
    if (f.t >= f.look.dur) list.splice(i, 1);
  }
}

// ───────────────────────────── 🖌️ أدوات الرسم ─────────────────────────────

function sheetImg(w, key) {
  const img = w.images?.get?.("map:fx-" + key);
  return img?.naturalWidth ? img : null;
}

/** إطار من لوحة (4 إطارات أفقية) متمركز عند الأصل الحالي */
function frame(ctx, img, i, size) {
  const fw = img.naturalWidth / 4;
  ctx.drawImage(img, fw * i, 0, fw, img.naturalHeight, -size / 2, -size / 2, size, size);
}

/** مرحلة اللوحة عند t: الإطار الحالي وعمره */
export function ultArtStage(id, t) {
  const { at } = ULT_ART[id];
  let i = 0;
  while (i < 3 && t >= at[i + 1]) i++;
  return { i, age: t - at[i] };
}

/** هالة صاحب المشروع مسطّحة على الأرض: تنفتح، تنبض مع كل ضربة، ثم تتسع وتخفت */
function drawArt(ctx, f, img) {
  const { t, look, R } = f;
  const { at, spin } = ULT_ART[f.id];
  const { i, age } = ultArtStage(f.id, t);
  let beat = 0;
  for (const p of f.pulses) if (t >= p) beat = Math.max(beat, 1 - (t - p) / 0.25);
  const size = [
    (n) => 0.35 + 0.65 * easeOut(clamp01(n / at[1])),
    (n) => 0.78 + 0.22 * easeBack(clamp01(n / 0.2)),
    (n) => 1 + 0.06 * clamp01(n / 0.5),
    (n) => 1.06 + 0.1 * clamp01(n / 0.4),
  ];
  const { tier } = f;
  const layer = (cell, alpha, rot, scale) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.rotate(rot);
    frame(ctx, img, cell, R * 2.5 * scale * (1 + 0.05 * beat));
    ctx.restore();
  };
  const one = (k, alpha) => {
    if (alpha <= 0) return;
    const n = t - at[k], rot = n * spin[k], sc = size[k](n);
    if (tier === 1) return layer(LIGHT_CELL[k], alpha * 0.85, rot, sc); // خفيفة: بلا إطار الذروة
    // ماكس: ذروة ثانية بين فراغات الأولى فتتضاعف السيوف والرماح والألسنة
    if (tier === 4 && k === 1 && !f.low) layer(1, alpha * 0.9, -rot * 0.6 + Math.PI / 8, sc * 1.1);
    layer(k, alpha, rot, sc);
    // عنيفة وما فوق: حلقة داخلية تدور عكس الخارجية
    if (tier >= 3 && k < 3 && INNER[f.id] && !f.low) layer(k, alpha * 0.9, -rot * 1.2 - n * 0.6, sc * 0.6);
  };
  ctx.save();
  ctx.translate(0, 6);
  ctx.scale(1, SQ);
  const mix = f.low ? 1 : clamp01(age / ART_BLEND);
  const out = clamp01((look.dur - t) / 0.35);
  if (i && mix < 1) one(i - 1, 1 - mix);
  one(i, (i ? 0.35 + 0.65 * mix : clamp01(t / 0.12)) * out);
  ctx.restore();
}

/** حلقة متوهجة بلا shadowBlur (ثقيل على الجوال): ثلاث طبقات متداخلة */
function glowRing(ctx, r, width, rgb, a) {
  if (r <= 0 || a <= 0) return;
  for (const [k, alpha] of [[4, 0.22], [2.2, 0.5], [1.2, 1]]) {
    ctx.strokeStyle = `rgba(${rgb},${(alpha * a).toFixed(3)})`;
    ctx.lineWidth = width * k;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
  }
  ctx.strokeStyle = `rgba(255,255,255,${(0.85 * a).toFixed(3)})`;
  ctx.lineWidth = width * 0.4;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
}

/** النجمة الثمانية (مربعان متراكبان) داخل دائرتين */
function octagram(ctx, r, rot, rgb, a) {
  ctx.save();
  ctx.rotate(rot);
  ctx.lineJoin = "round";
  for (const [lw, al, col] of [[8, 0.3, rgb], [3.2, 1, rgb], [0.9, 0.85, "255,255,255"]]) {
    ctx.strokeStyle = `rgba(${col},${(al * a).toFixed(3)})`;
    ctx.lineWidth = lw;
    ctx.beginPath();
    for (const off of [0, Math.PI / 4]) {
      for (let i = 0; i <= 4; i++) {
        const t = off + (i % 4) * (Math.PI / 2);
        if (i) ctx.lineTo(Math.cos(t) * r, Math.sin(t) * r);
        else ctx.moveTo(Math.cos(t) * r, Math.sin(t) * r);
      }
    }
    ctx.moveTo(r * 0.54, 0);
    ctx.arc(0, 0, r * 0.54, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

/** هلال رفيع الطرفين يكتسح من a0 بمقدار span */
function crescent(ctx, r, thick, a0, span, fill, alpha) {
  const N = 26;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = fill;
  ctx.beginPath();
  for (let i = 0; i <= N; i++) {
    const a = a0 + (span * i) / N;
    if (i) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  for (let i = N; i >= 0; i--) {
    const p = i / N, a = a0 + span * p;
    // أسمك قرب المقدمة ويرق نحو الذيل
    const rr = r - thick * Math.sin(Math.PI * Math.pow(p, 1.7));
    ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}

/** صور السلاح تدور حول البطل ورؤوسها للخارج. front: النصف الأمامي أم الخلفي */
function orbitWeapons(ctx, f, front, { n, r, rot, size, alpha, tangent = false }) {
  const img = weaponImage(f.id, f.stars);
  if (!img || alpha <= 0) return;
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * TAU;
    const x = Math.cos(a) * r, y = Math.sin(a) * r * SQ;
    if ((y >= 0) !== front) continue;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y - 14);
    // الصورة قُطرية (الرأس أعلى اليمين) فنضيف 45° ليصير رأسها على الزاوية المطلوبة
    ctx.rotate(Math.atan2(Math.sin(a) * SQ, Math.cos(a)) + Math.PI / 4 + (tangent ? 1.1 : 0));
    ctx.drawImage(img, -size / 2, -size / 2, size, size);
    ctx.restore();
  }
}

// ───────────────────────────── 🌍 الأرض ─────────────────────────────

const ARROW_W = 26, ARROW_H = 78;
// لكل مرحلة سهمها: خشب، فولاذ، جليد، ذهب
const ARROWS = [
  { shaft: ["#7a5230", "#b98a56"], head: ["#7d8794", "#dfe6ee"], fin: ["#5b8fb8", "#d9eefc"], wrap: "#3b2615", halo: "111,195,255", glow: 0.25 },
  { shaft: ["#3f4c66", "#8ea6c9"], head: ["#5f7ea6", "#f4fbff"], fin: ["#1f7fd0", "#a9e0ff"], wrap: "#d8a63c", halo: "90,190,255", glow: 0.5 },
  { shaft: ["#1d7fc4", "#c9f3ff"], head: ["#2aa5ea", "#ffffff"], fin: ["#1590e0", "#e4fbff"], wrap: "#ffffff", halo: "70,200,255", glow: 0.55 },
  { shaft: ["#a86a0c", "#ffe48a"], head: ["#d8920f", "#fffbe0"], fin: ["#1a8be6", "#dff6ff"], wrap: "#fff3b8", halo: "255,205,80", glow: 0.55 },
];
const arrowCache = [];

/** صورة سهم المرحلة وذيله الضوئي، تُرسم مرة واحدة ثم تُنسخ (النصل أسفل، الريش أعلى) */
function arrowSprite(tier) {
  if (arrowCache[tier]) return arrowCache[tier];
  if (typeof document === "undefined") return null;
  const S = 4, c = ARROWS[tier - 1];
  const make = (w, h) => {
    const el = document.createElement("canvas");
    el.width = w * S; el.height = h * S;
    const g = el.getContext("2d");
    g.scale(S, S);
    g.translate(w / 2, 0);
    return [el, g];
  };
  const [arrow, g] = make(ARROW_W, ARROW_H);
  const side = (pair, x0, x1) => { const l = g.createLinearGradient(x0, 0, x1, 0); l.addColorStop(0, pair[1]); l.addColorStop(1, pair[0]); return l; };
  // هالة ناعمة بطول السهم
  g.save();
  g.scale(1, ARROW_H / ARROW_W);
  const halo = g.createRadialGradient(0, ARROW_W / 2, 0, 0, ARROW_W / 2, ARROW_W / 2);
  halo.addColorStop(0, `rgba(${c.halo},${c.glow})`);
  halo.addColorStop(1, `rgba(${c.halo},0)`);
  g.fillStyle = halo;
  g.fillRect(-ARROW_W / 2, 0, ARROW_W, ARROW_W);
  g.restore();
  g.lineJoin = "round";
  g.strokeStyle = "rgba(24,14,8,0.85)";
  // الساق
  g.lineWidth = 1.4;
  g.fillStyle = side(c.shaft, -1.6, 1.6);
  g.beginPath(); g.rect(-1.6, 5, 3.2, 54); g.stroke(); g.fill();
  // الريش: جناحان مسننان من الخلف
  for (const d of [-1, 1]) {
    g.fillStyle = side(c.fin, d * 8, 0);
    g.beginPath();
    g.moveTo(d * 1.4, 26);
    g.quadraticCurveTo(d * 8.5, 21, d * 8.5, 13);
    g.lineTo(d * 6.6, 13.5); g.lineTo(d * 8.8, 8.5); g.lineTo(d * 6.8, 8.5); g.lineTo(d * 8.4, 2);
    g.quadraticCurveTo(d * 3, 3, d * 1.4, 8);
    g.closePath(); g.stroke(); g.fill();
    g.save();
    g.strokeStyle = "rgba(255,255,255,0.55)"; g.lineWidth = 0.6;
    g.beginPath();
    for (const y of [11, 15.5, 20]) { g.moveTo(d * 1.8, y + 3); g.lineTo(d * 7, y - 2.5); }
    g.stroke();
    g.restore();
  }
  // الرباط
  g.fillStyle = c.wrap;
  g.fillRect(-2.1, 26, 4.2, 1.8); g.fillRect(-2.1, 29, 4.2, 1); g.fillRect(-2.4, 55.5, 4.8, 3.4);
  // النصل: ورقة بحافتين فاتحة وداكنة
  g.beginPath(); g.moveTo(0, 77); g.lineTo(6.4, 62.5); g.lineTo(2.2, 58.5); g.lineTo(-2.2, 58.5); g.lineTo(-6.4, 62.5); g.closePath(); g.stroke();
  g.fillStyle = c.head[1]; g.beginPath(); g.moveTo(0, 77); g.lineTo(-6.4, 62.5); g.lineTo(-2.2, 58.5); g.lineTo(0, 58.5); g.closePath(); g.fill();
  g.fillStyle = c.head[0]; g.beginPath(); g.moveTo(0, 77); g.lineTo(6.4, 62.5); g.lineTo(2.2, 58.5); g.lineTo(0, 58.5); g.closePath(); g.fill();

  const [trail, k] = make(ARROW_W, 60);
  const l = k.createLinearGradient(0, 60, 0, 0);
  l.addColorStop(0, `rgba(${c.halo},0.85)`);
  l.addColorStop(1, `rgba(${c.halo},0)`);
  for (const [wd, fill] of [[4.5, l], [1.6, "rgba(255,255,255,0.5)"]]) {
    k.fillStyle = fill;
    k.beginPath(); k.moveTo(-wd, 60); k.lineTo(0, 0); k.lineTo(wd, 60); k.closePath(); k.fill();
  }
  return (arrowCache[tier] = { arrow, trail });
}

function drawGround(w, ctx, f, art) {
  const { look, R, t } = f;
  const hit = look.hit, dur = look.dur;
  const grow = easeOut(clamp01(t / hit));
  const fade = clamp01((dur - t) / (dur * 0.35));
  ctx.save();
  ctx.translate(f.x, f.y + 6);
  ctx.scale(1, SQ);

  // تعتيم الأرض داخل الدائرة يُبرز التوهج فوق الرمل الفاتح
  const g = ctx.createRadialGradient(0, 0, R * 0.1, 0, 0, R * 1.05);
  g.addColorStop(0, "rgba(28,14,6,0.5)");
  g.addColorStop(0.75, "rgba(28,14,6,0.34)");
  g.addColorStop(1, "rgba(28,14,6,0)");
  ctx.globalAlpha = grow * fade;
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, R * 1.05, 0, TAU); ctx.fill();
  ctx.globalAlpha = 1;

  if (f.id === "w6" && (!art || f.tier >= 3)) {
    // شقوق متوهجة تمتد من مركز الضربة ثم تبرد
    const p = clamp01((t - hit) / 0.22);
    if (p > 0) {
      const heat = clamp01(1.25 - (t - hit) / 1.5);
      ctx.lineJoin = ctx.lineCap = "round";
      for (const [lw, col] of [[11, `rgba(35,18,8,${0.7 * fade})`], [6.5, `rgba(255,120,30,${0.95 * heat * fade})`], [2.6, `rgba(255,240,180,${heat * fade})`]]) {
        ctx.strokeStyle = col;
        for (const c of f.props) {
          const n = Math.max(2, Math.ceil(c.pts.length * p));
          for (let i = 1; i < n; i++) {
            ctx.lineWidth = lw * c.w * (1 - (i / c.pts.length) * 0.8);
            ctx.beginPath();
            ctx.moveTo(c.pts[i - 1][0], c.pts[i - 1][1]);
            ctx.lineTo(c.pts[i][0], c.pts[i][1]);
            ctx.stroke();
          }
        }
      }
    }
  }

  ctx.globalCompositeOperation = "lighter";
  const base = f.id === "w5" ? "255,90,20" : look.rgb;
  const inner = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
  inner.addColorStop(0, `rgba(${base},0.42)`);
  inner.addColorStop(0.6, `rgba(${base},0.12)`);
  inner.addColorStop(1, `rgba(${base},0.3)`);
  ctx.globalAlpha = grow * fade * 0.8;
  ctx.fillStyle = inner;
  ctx.beginPath(); ctx.arc(0, 0, R * grow, 0, TAU); ctx.fill();
  ctx.globalAlpha = 1;

  ctx.globalCompositeOperation = "source-over"; // الإضافة فوق الرمل الفاتح تُبيّض اللون
  if (!art) {
    const star = (f.id === "w6" ? clamp01(1 - (t - hit) / 0.4) : 1) * fade * clamp01(t / 0.12);
    octagram(ctx, R * 0.72 * grow, t * 0.9, look.rgb, star * 0.9);
    glowRing(ctx, R * grow, 3.2, look.rgb, fade * clamp01(t / 0.1));
  }

  // موجة صدم عند كل نبضة تخرج من الدائرة
  for (const at of f.id === "w5" ? f.pulses.slice(0, 1) : f.pulses) {
    const p = (t - at) / 0.45;
    if (p > 0 && p < 1) glowRing(ctx, R * (0.35 + 0.85 * easeOut(p)), (f.id === "w6" ? 9 : 5) * (1 - p) + 0.5, look.rgb, (1 - p) * 0.9);
  }
  ctx.restore();
}

// ───────────────────────────── 🗡️ لكل سلاح (خلف/أمام) ─────────────────────────────

const DRAW = {
  /** سيف بدوي: سيوف تدور وخلفها أهلة ذهبية */
  w1(w, ctx, f, front, art) {
    if (art && f.tier < 3) return; // السيوف والأهلة مرسومة في اللوحة
    const { t, R, look } = f;
    const k = easeOut(clamp01(t / look.hit)) * clamp01((look.dur - t) / 0.35);
    const rot = -1.2 + t * 11;
    if (!front && !art) {
      ctx.save();
      ctx.scale(1, SQ);
      ctx.translate(0, -12);
      for (let i = 0; i < 4; i++) {
        const a = rot + (i / 4) * TAU;
        crescent(ctx, R * 0.98 * k, 36, a - 1.35, 1.35, "#f09a1c", 0.7 * k);
        crescent(ctx, R * 0.96 * k, 22, a - 1.15, 1.15, look.color, 0.95 * k);
        crescent(ctx, R * 0.94 * k, 9, a - 0.9, 0.9, look.hot, k);
        crescent(ctx, R * 0.6 * k, 18, a - 0.7, 1.1, look.color, 0.6 * k);
      }
      ctx.restore();
    }
    orbitWeapons(ctx, f, front, { n: f.tier === 4 ? 8 : 4, r: R * 0.76 * k, rot, size: f.tier === 4 ? 78 : 62, alpha: k, tangent: true });
  },

  /** قوس طويل: سهام تهوي من السماء وتنغرس */
  w2(w, ctx, f, front) {
    const { t, look } = f;
    const orb = clamp01(t / 0.25) * clamp01((0.75 - t) / 0.3);
    orbitWeapons(ctx, f, front, { n: 5, r: 52, rot: t * 3, size: 40, alpha: orb });
    const FALL = 0.24, H = 380;
    const spr = arrowSprite(f.tier);
    if (!spr) return;
    for (const a of f.props) {
      if ((a.y >= 0) !== front) continue;
      const p = (t - a.at + FALL) / FALL;
      if (p <= 0) continue;
      const left = 1 - Math.min(1, p);
      const x = a.x + left * H * a.tilt, y = a.y - left * H;
      const since = t - a.at;
      const h = ARROW_H * a.k * (0.86 + f.tier * 0.07), wd = h * (ARROW_W / ARROW_H);
      if (since > 0) {
        // ظل ممدود وحفرة رمل عند موضع الانغراس
        ctx.globalAlpha = 0.34 * clamp01((look.dur - t) / 0.5);
        ctx.fillStyle = "#1c0e06";
        ctx.beginPath(); ctx.ellipse(a.x - h * 0.2, a.y + 1, h * 0.27, 3 * a.k, -0.06, 0, TAU); ctx.fill();
      }
      ctx.save();
      ctx.globalAlpha = clamp01((look.dur - t) / 0.5);
      ctx.translate(x, y);
      // يرتجف لحظة الانغراس ثم يسكن
      ctx.rotate(Math.atan(a.tilt) + (since > 0 ? Math.sin(since * 60) * 0.1 * Math.exp(-since * 9) : 0));
      if (left > 0) {
        ctx.drawImage(spr.trail, -wd * 0.5, -h * 2.9, wd, h * 2.4);
        ctx.drawImage(spr.arrow, -wd / 2, -h, wd, h);
      } else {
        // النصل مدفون: يُرسم الجزء الظاهر فوق الأرض فقط
        const vis = 0.8;
        ctx.drawImage(spr.arrow, 0, 0, spr.arrow.width, spr.arrow.height * vis, -wd / 2, -h * vis, wd, h * vis);
      }
      ctx.restore();
      if (since > 0) {
        ctx.globalAlpha = clamp01((look.dur - t) / 0.5);
        ctx.fillStyle = "#b98a52";
        ctx.beginPath(); ctx.ellipse(a.x, a.y + 1, 6.5 * a.k, 2.8 * a.k, 0, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
      const q = since / (a.giant ? 0.5 : 0.32);
      if (q > 0 && q < 1) {
        ctx.save();
        ctx.translate(a.x, a.y); ctx.scale(1, SQ);
        glowRing(ctx, (4 + 20 * easeOut(q)) * a.k, 2.6 * (1 - q) + 0.4, a.giant ? GOLD : look.rgb, 1 - q);
        ctx.restore();
      }
    }
  },

  /** رمح: ثلاث حلقات رماح تخرج من الأرض */
  w3(w, ctx, f, front, art) {
    const { t, look } = f;
    orbitWeapons(ctx, f, front, { n: 6, r: 48 + t * 40, rot: t * 2, size: 44, alpha: clamp01(t / 0.2) * clamp01((0.45 - t) / 0.12) });
    if (art && f.tier < 3) return; // الرماح مرسومة في اللوحة
    for (const s of f.props) {
      if ((s.y >= 0) !== front) continue;
      const up = clamp01((t - s.at) / 0.16);
      if (up <= 0) continue;
      const down = clamp01((look.dur - 0.1 - t) / 0.35);
      const h = s.h * easeBack(up) * easeOut(down);
      if (h <= 1) continue;
      ctx.save();
      ctx.translate(s.x, s.y + 6);
      // كومة رمل عند القاعدة
      ctx.fillStyle = "rgba(96,64,34,0.75)";
      ctx.beginPath(); ctx.ellipse(0, 0, 9, 4, 0, 0, TAU); ctx.fill();
      ctx.rotate(s.lean);
      ctx.fillStyle = "#5b3a1e";
      ctx.fillRect(-1.7, -h * 0.62, 3.4, h * 0.62);
      ctx.fillStyle = "#d8a63c";
      ctx.fillRect(-3.2, -h * 0.64, 6.4, 4);
      const tip = -h, base = -h * 0.6;
      ctx.fillStyle = "#8f95b8";
      ctx.beginPath(); ctx.moveTo(0, tip); ctx.lineTo(6.4, base - 8); ctx.lineTo(0, base); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#f2f4ff";
      ctx.beginPath(); ctx.moveTo(0, tip); ctx.lineTo(-6.4, base - 8); ctx.lineTo(0, base); ctx.closePath(); ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      const heat = clamp01(1 - (t - s.at) / 0.7);
      ctx.strokeStyle = `rgba(${look.rgb},${(0.25 + 0.75 * heat).toFixed(2)})`;
      ctx.lineWidth = 2 + 3 * heat;
      ctx.beginPath(); ctx.moveTo(-6.4, base - 8); ctx.lineTo(0, tip); ctx.lineTo(6.4, base - 8); ctx.stroke();
      ctx.restore();
    }
  },

  /** سيف دمشقي: هلالان عملاقان متعاكسان ثم شظايا بلورية */
  w4(w, ctx, f, front, art) {
    const { t, R, look } = f;
    orbitWeapons(ctx, f, front, { n: f.tier >= 3 ? 4 : 2, r: 40 + f.tier * 7, rot: -t * 9, size: 62 + f.tier * 7, alpha: clamp01(t / 0.15) * clamp01((look.dur - t) / 0.4), tangent: true });
    if (!front || art) return;
    ctx.save();
    ctx.translate(0, -10);
    ctx.scale(1, SQ);
    f.pulses.forEach((at, i) => {
      const p = clamp01((t - at + 0.12) / 0.55);
      if (p <= 0 || p >= 1) return;
      const dir = i ? -1 : 1;
      const sweep = easeOut(Math.min(1, p * 1.7)) * TAU * 0.92;
      const a = p < 0.5 ? 1 : (1 - p) / 0.5;
      const start = i ? 0.6 : -2.2;
      crescent(ctx, R * 1.06, 60, start, dir * sweep, "#0f8fd6", 0.6 * a);
      crescent(ctx, R * 1.04, 38, start, dir * sweep, look.color, 0.85 * a);
      crescent(ctx, R * 1.01, 14, start, dir * sweep, look.hot, a);
      crescent(ctx, R * 0.7, 18, start + 2.4, dir * sweep, "#ffc935", 0.85 * a);
    });
    ctx.restore();
    const img = sheetImg(w, "w4");
    const q = (t - f.pulses[1]) / 0.5;
    if (img && q > 0 && q < 1) {
      ctx.save();
      ctx.globalAlpha = 1 - q;
      ctx.scale(1, 0.85);
      frame(ctx, img, q < 0.22 ? 1 : 2, R * (1.5 + q * 0.8));
      ctx.restore();
    }
  },

  /** قوس ناري: انفجار حلقة نار ثم سور لهب على حافتها */
  w5(w, ctx, f, front, art) {
    const { t, R, look } = f;
    orbitWeapons(ctx, f, front, { n: 5, r: 50, rot: t * 4, size: 42, alpha: clamp01(t / 0.2) * clamp01((0.55 - t) / 0.2) });
    const p = clamp01((t - look.hit + 0.12) / 0.5);
    const img = sheetImg(w, "w5");
    if (!art && !front && img && p > 0 && p < 1) {
      ctx.save();
      ctx.scale(1, SQ);
      ctx.globalAlpha = Math.min(1, (1 - p) * 1.6);
      if (p < 0.35) frame(ctx, img, 1, R * (0.9 + p * 2.4));
      frame(ctx, img, 2, R * 2.5 * easeOut(p));
      ctx.restore();
    }
    if (p <= 0 || (art && f.tier < 3)) return;
    const spread = easeOut(p);
    const fade = clamp01((look.dur - t) / 0.7);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const s of f.props) {
      if ((s.y >= 0) !== front) continue;
      const flick = 0.78 + 0.22 * Math.sin(t * 13 + s.ph) + 0.12 * Math.sin(t * 23 + s.ph * 2);
      const h = s.h * flick * (0.35 + 0.65 * fade) * (p < 1 ? 1.25 : 1);
      const sway = Math.sin(t * 7 + s.ph) * 5;
      const x = s.x * R * spread, y = s.y * R * spread + 6;
      for (const [k, wd, col] of [[1, 15, "rgba(255,60,10,0.55)"], [0.74, 10, "rgba(255,140,30,0.75)"], [0.45, 5.5, "rgba(255,236,150,0.75)"]]) {
        ctx.globalAlpha = fade;
        ctx.fillStyle = col;
        const H = h * k;
        ctx.beginPath();
        ctx.moveTo(x - wd, y);
        ctx.bezierCurveTo(x - wd, y - H * 0.45, x + sway * 0.3, y - H * 0.5, x + sway * k, y - H);
        ctx.bezierCurveTo(x + wd * 0.5, y - H * 0.5, x + wd, y - H * 0.4, x + wd, y);
        ctx.quadraticCurveTo(x, y + wd * 0.5, x - wd, y);
        ctx.fill();
      }
    }
    ctx.restore();
  },

  /** فأس: فأس عملاقة تهوي، انفجار صخر وغبار */
  w6(w, ctx, f, front, art) {
    const { t, R, look } = f;
    const img = sheetImg(w, "w6");
    const q = (t - look.hit) / 0.9;
    if (!front) {
      if (!art && img && q > 0 && q < 1) {
        ctx.save();
        ctx.translate(0, -8);
        ctx.globalAlpha = Math.min(1, (1 - q) * 1.4);
        frame(ctx, img, q < 0.55 ? 2 : 3, R * (1.3 + 1.5 * easeOut(q)));
        ctx.restore();
      }
      return;
    }
    // الفأس ترتفع ثم تهوي على الأرض أمام البطل
    const axe = weaponImage(f.id, f.stars);
    const gone = clamp01((look.hit + 0.5 - t) / 0.3);
    if (axe && gone > 0) {
      const up = clamp01(t / 0.28), fall = clamp01((t - 0.3) / (look.hit - 0.3));
      const S = 105 + f.tier * 24;
      ctx.save();
      ctx.globalAlpha = up * gone;
      ctx.translate(0, -30 - 95 * easeOut(up) * (1 - fall * fall));
      ctx.rotate(-0.9 + 2.5 * fall * fall);
      ctx.drawImage(axe, -S * 0.42, -S * 0.75, S, S);
      ctx.restore();
    }
    if (img && t >= look.hit && t < look.hit + 0.32) {
      const p = (t - look.hit) / 0.32;
      ctx.save();
      ctx.translate(0, -R * 0.32);
      ctx.globalAlpha = 1 - p * p;
      frame(ctx, img, 1, R * (1.7 + 0.5 * easeOut(p)));
      ctx.restore();
    }
  },
};

/** ماكس: نجمة ثمانية ذهبية فوق الهالة تفتح مع الضربة وتدور ببطء */
function drawGoldStar(ctx, f) {
  const { t, R, look } = f;
  const open = easeOut(clamp01(t / look.hit));
  const a = clamp01(t / 0.1) * clamp01((look.dur - t) / 0.5);
  ctx.save();
  ctx.translate(0, 6);
  ctx.scale(1, SQ);
  octagram(ctx, R * 1.12 * open, -t * 0.7, GOLD, a * 0.75);
  glowRing(ctx, R * 1.12 * open, 3, GOLD, a);
  ctx.restore();
}

/** ماكس: أعمدة نور ذهبية على حافة الدائرة وعمود خلف البطل */
function drawPillars(ctx, f, front) {
  const { t, R, look } = f;
  const p = t - look.hit;
  if (p <= 0) return;
  const a = clamp01(p / 0.12) * clamp01((look.dur - t) / 0.5);
  const beam = (x, y, wd, h, rgb, al) => {
    const g = ctx.createLinearGradient(0, y, 0, y - h);
    g.addColorStop(0, `rgba(${rgb},${(al * a).toFixed(3)})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x - wd / 2, y); ctx.lineTo(x - wd * 0.3, y - h); ctx.lineTo(x + wd * 0.3, y - h); ctx.lineTo(x + wd / 2, y);
    ctx.quadraticCurveTo(x, y + wd * 0.3, x - wd / 2, y);
    ctx.fill();
  };
  const rise = easeOut(clamp01(p / 0.25));
  if (!front) {
    beam(0, 8, 78, 210 * rise, look.rgb, 0.4);
    beam(0, 6, 40, 240 * rise, "255,236,170", 0.6);
  }
  for (let i = 0; i < 8; i++) {
    const an = (i / 8) * TAU - t * 0.7;
    const y = Math.sin(an) * R * 1.12 * SQ + 6;
    if ((y >= 0) !== front) continue;
    const x = Math.cos(an) * R * 1.12, h = (120 + 26 * Math.sin(t * 6 + i * 1.7)) * rise;
    beam(x, y, 26, h, GOLD, 0.5);
    beam(x, y, 8, h * 0.8, "255,250,220", 0.6);
  }
}

function drawBody(w, ctx, f, front, art) {
  ctx.save();
  ctx.translate(f.x, f.y);
  if (art && !front) drawArt(ctx, f, art);
  if (f.tier === 4) {
    if (!front) drawGoldStar(ctx, f);
    drawPillars(ctx, f, front);
  }
  DRAW[f.id](w, ctx, f, front, art);
  // ومضة لحظة الضربة
  const flash = (f.t - f.look.hit) / 0.16;
  if (front && flash > 0 && flash < 1) {
    const r = f.R * (0.5 + 0.5 * flash);
    const g = ctx.createRadialGradient(0, -8, 0, 0, -8, r);
    g.addColorStop(0, "rgba(255,255,255,0.9)");
    g.addColorStop(0.35, `rgba(${f.look.rgb},0.6)`);
    g.addColorStop(1, `rgba(${f.look.rgb},0)`);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 1 - flash;
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, -8, r, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

/** تحت الكائنات: الأرض والنصف الخلفي من الهالة */
export function drawUltGround(w, ctx) {
  for (const f of w._ultFx || []) {
    const art = sheetImg(w, "ult-" + f.id);
    drawGround(w, ctx, f, art);
    drawBody(w, ctx, f, false, art);
  }
}

/** فوق الكائنات: النصف الأمامي */
export function drawUltFront(w, ctx) {
  for (const f of w._ultFx || []) drawBody(w, ctx, f, true, sheetImg(w, "ult-" + f.id));
}

/** حلقة خفيفة تُظهر مدى الضربة وهي جاهزة وعدو داخل المدى */
export function drawUltReady(ctx, x, y, ult, t) {
  const look = LOOKS[ult?.weaponId];
  if (!look) return;
  ctx.save();
  ctx.translate(x, y + 6);
  ctx.scale(1, SQ);
  ctx.globalAlpha = 0.5 + 0.2 * Math.sin(t * 5);
  ctx.strokeStyle = look.color;
  ctx.lineWidth = 3;
  ctx.setLineDash([18, 12]);
  ctx.lineDashOffset = -t * 30;
  ctx.beginPath(); ctx.arc(0, 0, ult.radius, 0, TAU); ctx.stroke();
  ctx.restore();
}

// ضربة خفيفة على كل عدو أصابته الهالة (js/combat/weapon-hit-fx.js)
for (const [id, l] of Object.entries(LOOKS)) {
  HIT_STYLES["ult-" + id] = { sheet: id === "w2" ? null : id, kind: "shock", color: l.hot, glow: l.color, shake: 0.4 };
}
