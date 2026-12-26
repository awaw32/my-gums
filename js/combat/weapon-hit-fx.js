"use strict";

import { combatSound, bumpHeat } from "./combat-audio.js";

/**
 * 💥 تأثير ضرب خاص بكل سلاح.
 *
 * كل سلاح له «توقيع» بصري يُعرف من أول ضربة:
 *  w1 سيف بدوي   → قوس قطع ذهبي واحد وشرر
 *  w2 قوس طويل   → سهم يطير للهدف ثم شظايا خشب وحلقة صغيرة
 *  w3 رمح حديدي  → طعنة مستقيمة تخترق الهدف وتخرج من خلفه
 *  w4 سيف دمشقي  → ضربتان متقاطعتان (X) بلون الفولاذ الأزرق
 *  w5 قوس ناري   → سهم مشتعل ثم انفجار جمر ودخان
 *  w6 فأس معركة  → ضربة ثقيلة من أعلى، شقوق في الأرض، موجة غبار واهتزاز أقوى
 * والجنود حسب دورهم، والوحوش بمخالب حمراء.
 *
 * بصري بحت: لا يغيّر الضرر ولا التوقيت.
 */

export const HIT_STYLES = {
  fist: { kind: "punch", color: "#fff1c2", glow: "#ffd27a", shake: 1 },
  w1: { sheet: "w1", kind: "slash", color: "#fff3d0", glow: "#ffcf5a", shake: 1 },
  w2: { sheet: "w2", kind: "arrow", color: "#f1dfb6", glow: "#a8d8ea", shake: 0.7 },
  w3: { sheet: "w3", kind: "thrust", color: "#eef2ff", glow: "#8fa8ff", shake: 1.1 },
  w4: { sheet: "w4", kind: "twin", color: "#e4f6ff", glow: "#4fc3ff", accent: "#ffd700", shake: 1.15 },
  w5: { sheet: "w5", kind: "firearrow", color: "#ffc070", glow: "#ff5a1f", shake: 1.25 },
  w6: { sheet: "w6", kind: "cleave", color: "#ffe6bd", glow: "#e0a050", shake: 1.9 },
  "unit-warrior": { sheet: "w1", kind: "slash", color: "#f4ead2", glow: "#e8c27a", shake: 0.5, small: true },
  "unit-scout": { sheet: "w1", kind: "slash", color: "#e8fff0", glow: "#7de8a8", shake: 0.4, small: true },
  "unit-archer": { sheet: "w2", kind: "arrow", color: "#e6d2a8", glow: "#c9e6f0", shake: 0.35, small: true },
  "unit-shield": { kind: "bash", color: "#dfe6ee", glow: "#9fb6cc", shake: 0.6, small: true },
  "unit-cavalry": { sheet: "w3", kind: "thrust", color: "#f2ecff", glow: "#b49cff", shake: 0.6, small: true },
  "unit-siege": { sheet: "w6", kind: "cleave", color: "#ffe0b0", glow: "#d08a40", shake: 0.9, small: true },
  monster: { kind: "claw", color: "#ff6b5a", glow: "#ff2d2d", shake: 0.8 },
  aoe: { kind: "shock", color: "#e2c4ff", glow: "#a855f7", shake: 0.6, small: true },
};

/** مفتاح النمط لمصدر الضربة: سلاح القائد (w1..w6) أو دور جندي أو "monster" */
export function hitStyleFor(source) {
  if (!source) return "fist";
  if (typeof source === "string") return HIT_STYLES[source] ? source : "fist";
  if (source.role) {
    const k = "unit-" + source.role;
    return HIT_STYLES[k] ? k : "unit-warrior";
  }
  return "fist";
}

const MAX_FX = 140;
const MAX_PARTICLES = 420;

/** لوحة تأثير مرسومة من صاحب المشروع (assets/images/map/fx) إن حُمّلت */
function fxSheet(world, key) {
  const img = key && world.images?.get?.("map:fx-" + key);
  return img && img.naturalWidth ? img : null;
}

/**
 * 🎞️ يشغّل لوحة تأثير (4 إطارات) عند نقطة. from/to: مدى الإطارات المستخدمة.
 * يعيد false إن لم تُحمَّل اللوحة (فيبقى الرسم الإجرائي).
 */
export function spawnSheetFx(world, key, x, y, size, opts = {}) {
  const img = fxSheet(world, key);
  if (!img) return false;
  pushFx(world, { type: "sheet", img, x, y, size, rot: opts.rot || 0, flip: opts.flip || 1, from: opts.from ?? 0, to: opts.to ?? 3, dur: opts.dur || 0.32, delay: opts.delay || 0, ground: !!opts.ground });
  return true;
}

function pushFx(world, fx) {
  const list = world._hitFx || (world._hitFx = []);
  if (list.length >= MAX_FX) list.shift();
  fx.t = 0;
  list.push(fx);
}

function pushParticle(world, p) {
  const list = world._pvpParticles || (world._pvpParticles = []);
  if (list.length >= MAX_PARTICLES) return;
  list.push(p);
}

export function burst(world, rng, x, y, n, o) {
  for (let i = 0; i < n; i++) {
    const a = o.angle !== undefined ? o.angle + (rng() - 0.5) * (o.spread ?? Math.PI * 2) : rng() * Math.PI * 2;
    const sp = o.speed[0] + rng() * (o.speed[1] - o.speed[0]);
    const life = o.life[0] + rng() * (o.life[1] - o.life[0]);
    pushParticle(world, {
      x: x + (rng() - 0.5) * (o.jitter || 0),
      y: y + (rng() - 0.5) * (o.jitter || 0),
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp + (o.lift || 0),
      life, maxLife: life,
      r: o.size[0] + rng() * (o.size[1] - o.size[0]),
      color: Array.isArray(o.color) ? o.color[Math.floor(rng() * o.color.length)] : o.color,
      gravity: o.gravity ?? 60,
      spark: !!o.glow,
      shape: o.shape,
      rot: rng() * Math.PI * 2,
      spin: (rng() - 0.5) * 18,
      drag: o.drag || 0,
    });
  }
}

/** التأثير عند نقطة الإصابة (بعد وصول السهم للأسلحة البعيدة) */
function impact(world, st, x, y, ang, isCrit, sc, rng, groundY = y + 8) {
  const c = isCrit ? 1.35 : 1;
  const s = sc * c;
  // 🔊 صوت الضربة بتوقيع السلاح، والوحدات الصغيرة أخفض صوتًا كي لا تغطي ضربة القائد
  combatSound(world, "hit-" + st.kind, { x, y, scale: st.small ? 0.85 : sc * (isCrit ? 1.15 : 1), vol: st.small ? 0.45 : 1 });
  if (isCrit) combatSound(world, "crit", { x, y });
  bumpHeat(world, st.small ? 0.05 : 0.14, x, y);
  // 🎞️ لوحة السلاح المرسومة تحل محل الأشكال الإجرائية، ونُبقي الشرر والشظايا فوقها
  const left = Math.cos(ang) < 0 ? -1 : 1;
  let drew = false;
  if (st.sheet) {
    const sh = st.sheet;
    if (sh === "w2" || sh === "w5") drew = spawnSheetFx(world, sh, x, y, (sh === "w5" ? 84 : 70) * s, { from: 1, to: 3, dur: 0.3 });
    else if (sh === "w3") drew = spawnSheetFx(world, sh, x, y, 84 * s, { rot: ang, dur: 0.28 });
    else if (sh === "w6") drew = spawnSheetFx(world, sh, x, groundY - 20 * s, 104 * s, { flip: left, dur: 0.42 });
    else drew = spawnSheetFx(world, sh, x, y, (sh === "w4" ? 84 : 74) * s, { rot: sh === "w1" ? ang : 0, dur: 0.3 });
  }
  if (drew) {
    switch (st.kind) {
      case "firearrow":
        burst(world, rng, x, y, isCrit ? 12 : 7, { speed: [40, 150], life: [0.4, 0.8], size: [1.4, 2.8], color: ["#ffd27a", "#ff8a2a", "#ff5a1f"], gravity: -70, shape: "ember", glow: true, drag: 1.6 });
        break;
      case "cleave":
        burst(world, rng, x, groundY, isCrit ? 8 : 4, { angle: -Math.PI / 2, spread: 1.6, speed: [90, 190], life: [0.35, 0.55], size: [1.5, 2.6], color: ["#8a6a48", "#b48c5c"], gravity: 420, shape: "chip" });
        break;
      case "arrow":
        burst(world, rng, x, y, isCrit ? 5 : 3, { angle: ang + Math.PI, spread: 1.8, speed: [60, 140], life: [0.3, 0.5], size: [1.2, 2.2], color: ["#a77b45", "#d9b47c"], gravity: 260, shape: "chip" });
        break;
      default:
        burst(world, rng, x, y, isCrit ? 8 : 4, { angle: ang, spread: 1.6, speed: [90, 200], life: [0.18, 0.32], size: [1, 2], color: [st.glow, "#ffffff"], gravity: 140, shape: "spark", glow: true });
    }
  } else switch (st.kind) {
    case "slash": {
      pushFx(world, { type: "arc", x: x - Math.cos(ang) * 16 * s, y: y - Math.sin(ang) * 16 * s - 6 * s, ang: ang + 0.35, r: 30 * s, w: 12 * s, color: st.color, glow: st.glow, dur: 0.26, dir: rng() < 0.5 ? 1 : -1 });
      burst(world, rng, x, y, isCrit ? 10 : 5, { angle: ang, spread: 1.6, speed: [90, 200], life: [0.18, 0.32], size: [1, 2], color: [st.glow, "#ffffff"], gravity: 140, shape: "spark", glow: true });
      break;
    }
    case "twin": {
      pushFx(world, { type: "arc", x: x - Math.cos(ang) * 16 * s, y: y - Math.sin(ang) * 16 * s - 10 * s, ang: ang + 0.55, r: 32 * s, w: 11 * s, color: st.color, glow: st.glow, dur: 0.24, dir: 1 });
      pushFx(world, { type: "arc", x: x - Math.cos(ang) * 16 * s, y: y - Math.sin(ang) * 16 * s + 10 * s, ang: ang - 0.55, r: 32 * s, w: 11 * s, color: st.color, glow: st.glow, dur: 0.26, dir: -1, delay: 0.07 });
      pushFx(world, { type: "flash", x, y, r: 22 * s, color: st.glow, dur: 0.18 });
      burst(world, rng, x, y, isCrit ? 12 : 7, { speed: [80, 180], life: [0.2, 0.35], size: [1, 2], color: [st.glow, st.accent, "#ffffff"], gravity: 120, shape: "spark", glow: true });
      break;
    }
    case "thrust": {
      pushFx(world, { type: "streak", x: x - Math.cos(ang) * 34 * s, y: y - Math.sin(ang) * 34 * s, ang, len: 66 * s, w: 7 * s, color: st.color, glow: st.glow, dur: 0.22 });
      pushFx(world, { type: "ring", x, y, r0: 3, r1: 18 * s, w: 3, color: st.glow, dur: 0.24, squash: 1 });
      // شظايا تخرج من الجهة الأخرى (اختراق)
      burst(world, rng, x + Math.cos(ang) * 8, y + Math.sin(ang) * 8, isCrit ? 10 : 6, { angle: ang, spread: 0.5, speed: [160, 300], life: [0.14, 0.26], size: [1, 1.8], color: [st.glow, "#ffffff"], gravity: 40, shape: "spark", glow: true });
      break;
    }
    case "arrow": {
      pushFx(world, { type: "ring", x, y, r0: 2, r1: 16 * s, w: 2.5, color: st.glow, dur: 0.26, squash: 0.6 });
      burst(world, rng, x, y, isCrit ? 7 : 4, { angle: ang + Math.PI, spread: 1.8, speed: [60, 140], life: [0.3, 0.5], size: [1.2, 2.2], color: ["#a77b45", "#d9b47c", "#6b4a2a"], gravity: 260, shape: "chip" });
      break;
    }
    case "firearrow": {
      pushFx(world, { type: "flash", x, y, r: 26 * s, color: "#ffb347", dur: 0.18 });
      pushFx(world, { type: "ring", x, y, r0: 4, r1: 30 * s, w: 4, color: st.glow, dur: 0.3, squash: 0.55 });
      burst(world, rng, x, y, isCrit ? 18 : 11, { speed: [40, 150], life: [0.4, 0.8], size: [1.4, 2.8], color: ["#ffd27a", "#ff8a2a", "#ff5a1f"], gravity: -70, shape: "ember", glow: true, drag: 1.6 });
      burst(world, rng, x, y - 4, isCrit ? 5 : 3, { angle: -Math.PI / 2, spread: 1.2, speed: [10, 35], life: [0.6, 0.9], size: [3, 5], color: "rgba(150,120,95,0.38)", gravity: -25, shape: "smoke" });
      break;
    }
    case "cleave": {
      pushFx(world, { type: "arc", x: x + Math.cos(ang) * 6 * s, y: y - 30 * s, ang: Math.PI / 2 + (Math.cos(ang) >= 0 ? -0.35 : 0.35), r: 38 * s, w: 16 * s, color: st.color, glow: st.glow, dur: 0.28, dir: 1 });
      pushFx(world, { type: "ring", ground: true, x, y: groundY, r0: 6, r1: 46 * s, w: 5, color: "rgba(214,170,110,0.9)", dur: 0.38, squash: 0.42 });
      const lines = [];
      const n = isCrit ? 6 : 4;
      for (let i = 0; i < n; i++) lines.push({ a: (i / n) * Math.PI * 2 + rng() * 0.6, len: (14 + rng() * 16) * s, kink: (rng() - 0.5) * 0.8 });
      pushFx(world, { type: "crack", ground: true, x, y: groundY, lines, color: "rgba(60,34,14,0.75)", dur: 0.9 });
      burst(world, rng, x, groundY, isCrit ? 14 : 9, { angle: -Math.PI / 2, spread: Math.PI * 1.1, speed: [50, 140], life: [0.45, 0.8], size: [3, 6], color: ["rgba(222,190,140,0.75)", "rgba(196,160,110,0.7)"], gravity: 40, shape: "smoke", drag: 2.5 });
      burst(world, rng, x, y, isCrit ? 8 : 4, { angle: -Math.PI / 2, spread: 1.6, speed: [90, 190], life: [0.35, 0.55], size: [1.5, 2.6], color: ["#8a6a48", "#b48c5c"], gravity: 420, shape: "chip" });
      break;
    }
    case "bash": {
      pushFx(world, { type: "star", x, y, r: 18 * s, points: 6, color: st.color, glow: st.glow, dur: 0.2 });
      pushFx(world, { type: "ring", x, y, r0: 4, r1: 18 * s, w: 3, color: st.glow, dur: 0.22, squash: 0.8 });
      break;
    }
    case "claw": {
      const base = ang + Math.PI / 2 + 0.35;
      for (let i = -1; i <= 1; i++) {
        const ox = Math.cos(ang) * i * 6 * s, oy = Math.sin(ang) * i * 6 * s;
        pushFx(world, { type: "streak", x: x + ox - Math.cos(base) * 13 * s, y: y + oy - Math.sin(base) * 16 * s, ang: base, len: 32 * s, w: 4 * s, color: st.color, glow: st.glow, dur: 0.26, delay: (i + 1) * 0.025 });
      }
      burst(world, rng, x, y, isCrit ? 6 : 3, { speed: [40, 110], life: [0.25, 0.45], size: [1.2, 2.2], color: ["#c0392b", "#ff4444"], gravity: 220 });
      break;
    }
    case "shock": {
      pushFx(world, { type: "ring", x, y, r0: 4, r1: 22 * s, w: 3, color: st.glow, dur: 0.26, squash: 0.6 });
      burst(world, rng, x, y, 4, { speed: [40, 100], life: [0.25, 0.4], size: [1, 2], color: [st.color, st.glow], gravity: 0, glow: true });
      break;
    }
    case "punch":
    default: {
      pushFx(world, { type: "star", x, y, r: 15 * s, points: 5, color: st.color, glow: st.glow, dur: 0.18 });
      burst(world, rng, x, y, isCrit ? 7 : 3, { speed: [60, 130], life: [0.15, 0.28], size: [1, 2], color: ["#ffffff", st.glow], gravity: 80, shape: "spark", glow: true });
    }
  }
  if (isCrit && spawnSheetFx(world, "crit", x, y, 96 * sc, { dur: 0.34 })) {
    pushFx(world, { type: "flash", x, y, r: 26 * sc, color: "#ffffff", dur: 0.1 });
  } else if (isCrit) {
    pushFx(world, { type: "flash", x, y, r: 30 * sc, color: "#ffffff", dur: 0.12 });
    pushFx(world, { type: "ring", x, y, r0: 6, r1: 38 * sc, w: 3, color: "#ffd700", dur: 0.3, squash: 0.7 });
  }
}

/**
 * يطلق تأثير ضربة على (x, y) قادمة من (fromX, fromY).
 * style: مفتاح من HIT_STYLES (w1..w6، unit-*, monster, aoe, fist).
 * يعيد مضاعف الاهتزاز المناسب للسلاح (الفأس أثقل من القوس).
 */
export function spawnWeaponHit(world, { x, y, fromX, fromY, style = "fist", isCrit = false, scale = 1, bodyR = 12, rng = Math.random } = {}) {
  if (!world || !Number.isFinite(x) || !Number.isFinite(y)) return 1;
  const st = HIT_STYLES[style] || HIT_STYLES.fist;
  const sc = scale * (st.small ? 0.7 : 1);
  const fx = Number.isFinite(fromX) ? fromX : x - 1;
  const fy = Number.isFinite(fromY) ? fromY : y;
  const ang = Math.atan2(y - fy, x - fx);
  // منتصف جسم الصورة لا القدمين (الصورة ترتفع ~2.9 نصف قطر فوق قدميها)
  const ty = y - Math.max(6, Math.min(40, bodyR * 0.7));

  if (st.kind === "arrow" || st.kind === "firearrow") {
    const sx = fx + Math.cos(ang) * 10, sy = fy - 14;
    const dist = Math.hypot(x - sx, ty - sy);
    if (dist > 24) {
      combatSound(world, "shoot-" + st.kind, { x: fx, y: fy, vol: st.small ? 0.4 : 0.9 });
      pushFx(world, {
        type: "proj", x0: sx, y0: sy, x1: x, y1: ty,
        dur: Math.max(0.12, Math.min(0.26, dist / 800)),
        fire: st.kind === "firearrow", color: st.color, glow: st.glow, sc,
        img: fxSheet(world, st.sheet),
        onDone: () => impact(world, st, x, ty, ang, isCrit, sc, rng, y),
      });
      return st.shake;
    }
  }
  impact(world, st, x, ty, ang, isCrit, sc, rng, y);
  return st.shake;
}

export function updateHitFx(world, dt) {
  const list = world._hitFx;
  if (!list || !list.length) return;
  for (let i = list.length - 1; i >= 0; i--) {
    const f = list[i];
    f.t += dt;
    const end = f.dur + (f.delay || 0);
    if (f.t >= end) {
      list.splice(i, 1);
      if (f.onDone) f.onDone();
    }
  }
}

const easeOut = (p) => 1 - (1 - p) * (1 - p);

function drawArc(ctx, f, p) {
  // قوس هلالي يكتسح ثم يرق ويختفي. مركزه خلف الهدف فيمرّ القوس عبر جسده
  const sweep = Math.PI * 0.85;
  const grow = easeOut(Math.min(1, p * 2.2));
  const fade = p < 0.45 ? 1 : 1 - (p - 0.45) / 0.55;
  const a0 = f.ang - sweep / 2;
  const span = sweep * grow;
  const start = f.dir > 0 ? a0 : a0 + sweep - span;
  const end = start + span;
  const thick = f.w * (1 - p * 0.6);
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.scale(1, 0.72);
  ctx.globalAlpha = fade;
  ctx.shadowColor = f.glow;
  ctx.shadowBlur = 12;
  ctx.fillStyle = f.color;
  ctx.beginPath();
  ctx.arc(0, 0, f.r, start, end);
  // الحافة الداخلية مزاحة نحو مركز القوس فيتكوّن هلال رفيع الطرفين
  const mid = (start + end) / 2;
  const off = thick * 0.9;
  ctx.arc(Math.cos(mid) * off, Math.sin(mid) * off, f.r - off * 0.4, end, start, true);
  ctx.closePath();
  ctx.fill();
  // طبقة توهج مضافة تجعل القوس يلمع فوق أي أرضية
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = fade * 0.45;
  ctx.fill();
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = fade * 0.9;
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = Math.max(1, thick * 0.22);
  ctx.beginPath();
  ctx.arc(0, 0, f.r, start, end);
  ctx.stroke();
  ctx.restore();
}

function drawStreak(ctx, f, p) {
  const grow = easeOut(Math.min(1, p * 3));
  const fade = p < 0.35 ? 1 : 1 - (p - 0.35) / 0.65;
  const tailCut = Math.max(0, (p - 0.3) / 0.7);
  const x0 = f.x + Math.cos(f.ang) * f.len * tailCut;
  const y0 = f.y + Math.sin(f.ang) * f.len * tailCut;
  const x1 = f.x + Math.cos(f.ang) * f.len * grow;
  const y1 = f.y + Math.sin(f.ang) * f.len * grow;
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.lineCap = "round";
  ctx.shadowColor = f.glow;
  ctx.shadowBlur = 10;
  ctx.strokeStyle = f.color;
  ctx.lineWidth = f.w * (1 - p * 0.5);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = Math.max(1, f.w * 0.3);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.restore();
}

function drawRing(ctx, f, p) {
  const r = f.r0 + (f.r1 - f.r0) * easeOut(p);
  ctx.save();
  ctx.globalAlpha = (1 - p) * 0.9;
  ctx.strokeStyle = f.color;
  ctx.lineWidth = Math.max(0.5, f.w * (1 - p * 0.7));
  ctx.beginPath();
  ctx.ellipse(f.x, f.y, r, r * (f.squash ?? 1), 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawFlash(ctx, f, p) {
  const r = f.r * (0.6 + 0.6 * easeOut(p));
  ctx.save();
  ctx.globalAlpha = (1 - p) * 0.85;
  ctx.globalCompositeOperation = "lighter";
  const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(0.35, f.color);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawStar(ctx, f, p) {
  const r = f.r * (0.5 + 0.7 * easeOut(p));
  const n = f.points || 5;
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.rotate(p * 0.6);
  ctx.globalAlpha = 1 - p;
  ctx.shadowColor = f.glow;
  ctx.shadowBlur = 10;
  ctx.fillStyle = f.color;
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const rr = i % 2 === 0 ? r : r * 0.38;
    const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
    if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawCrack(ctx, f, p) {
  const grow = easeOut(Math.min(1, p * 5));
  const fade = p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4;
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.scale(1, 0.45);
  ctx.globalAlpha = fade;
  ctx.strokeStyle = f.color;
  ctx.lineCap = "round";
  ctx.lineWidth = 2.2;
  for (const l of f.lines) {
    const mx = Math.cos(l.a) * l.len * 0.5, my = Math.sin(l.a) * l.len * 0.5;
    const ea = l.a + l.kink;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(mx * Math.min(1, grow * 2), my * Math.min(1, grow * 2));
    if (grow > 0.5) ctx.lineTo(mx + Math.cos(ea) * l.len * 0.5 * (grow - 0.5) * 2, my + Math.sin(ea) * l.len * 0.5 * (grow - 0.5) * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSheet(ctx, f, p) {
  const n = f.to - f.from + 1;
  const frame = f.from + Math.min(n - 1, Math.floor(p * n));
  const fw = f.img.naturalWidth / 4, fh = f.img.naturalHeight;
  ctx.save();
  ctx.translate(f.x, f.y);
  if (f.rot) ctx.rotate(f.rot);
  if (f.flip < 0) ctx.scale(-1, 1);
  // آخر إطار يخبو بدل أن يختفي فجأة
  const local = p * n - (n - 1);
  ctx.globalAlpha = local > 0 ? 1 - local : 1;
  ctx.drawImage(f.img, fw * frame, 0, fw, fh, -f.size / 2, -f.size / 2, f.size, f.size);
  ctx.restore();
}

function drawProj(ctx, f, p) {
  const x = f.x0 + (f.x1 - f.x0) * p;
  const y = f.y0 + (f.y1 - f.y0) * p - Math.sin(Math.PI * p) * 10; // قوس خفيف
  const prevP = Math.max(0, p - 0.08);
  const px = f.x0 + (f.x1 - f.x0) * prevP;
  const py = f.y0 + (f.y1 - f.y0) * prevP - Math.sin(Math.PI * prevP) * 10;
  const ang = Math.atan2(y - py, x - px);
  const L = 16 * (f.sc || 1);
  if (f.img) {
    // 🎞️ إطار السهم الطائر من اللوحة (يواجه اليمين) مدارًا على اتجاه الطيران
    const fw = f.img.naturalWidth / 4, fh = f.img.naturalHeight;
    const S = (f.fire ? 62 : 52) * (f.sc || 1);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.drawImage(f.img, 0, 0, fw, fh, -S * 0.7, -S / 2, S, S);
    ctx.restore();
    return;
  }
  ctx.save();
  // أثر خلف السهم
  const tail = Math.max(0, p - 0.35);
  const tx = f.x0 + (f.x1 - f.x0) * tail, tyy = f.y0 + (f.y1 - f.y0) * tail - Math.sin(Math.PI * tail) * 10;
  const g = ctx.createLinearGradient(tx, tyy, x, y);
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(1, f.fire ? "rgba(255,140,40,0.85)" : "rgba(220,240,255,0.7)");
  ctx.strokeStyle = g;
  ctx.lineWidth = f.fire ? 4 : 2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(tx, tyy);
  ctx.lineTo(x, y);
  ctx.stroke();
  // السهم نفسه
  ctx.translate(x, y);
  ctx.rotate(ang);
  if (f.fire) {
    ctx.shadowColor = "#ff5a1f";
    ctx.shadowBlur = 14;
  }
  ctx.strokeStyle = "#5a3a1c";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-L, 0);
  ctx.lineTo(0, 0);
  ctx.stroke();
  ctx.fillStyle = f.fire ? "#ffb347" : "#d9dde3";
  ctx.beginPath();
  ctx.moveTo(4, 0);
  ctx.lineTo(-3, -3);
  ctx.lineTo(-3, 3);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = f.fire ? "#ff5a1f" : "#f3efe6";
  ctx.fillRect(-L, -2.5, 4, 5);
  ctx.restore();
}

/** ground=true يرسم ما على الأرض (شقوق، موجة الغبار) تحت الكائنات، والباقي فوقها */
export function drawHitFx(world, ctx, ground = false) {
  const list = world._hitFx;
  if (!list || !list.length) return;
  for (const f of list) {
    if (!!f.ground !== ground) continue;
    const local = f.t - (f.delay || 0);
    if (local < 0) continue;
    const p = Math.min(1, local / f.dur);
    switch (f.type) {
      case "arc": drawArc(ctx, f, p); break;
      case "streak": drawStreak(ctx, f, p); break;
      case "ring": drawRing(ctx, f, p); break;
      case "flash": drawFlash(ctx, f, p); break;
      case "star": drawStar(ctx, f, p); break;
      case "crack": drawCrack(ctx, f, p); break;
      case "proj": drawProj(ctx, f, p); break;
      case "sheet": drawSheet(ctx, f, p); break;
      default: break;
    }
  }
}
