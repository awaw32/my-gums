"use strict";

/**
 * ══════════════════════════════════════════════════════════════════
 *  🛡️ مظهر البطل حسب السلاح المجهز
 * ══════════════════════════════════════════════════════════════════
 *
 *  كل لاعبي الخريطة يرسمون بنفس صورة القائد، فكان الفريق كله متشابهًا.
 *  هنا يحدد السلاح المجهز «فئة» البطل، ولكل فئة:
 *   - اسم ولون (حلقة تحت القدمين وشارة في اللوبي)
 *   - وقفة (عرض/طول الجسد وميله): الفأس عريض ثقيل، القوس نحيل مائل للخلف، الرمح منتصب
 *   - طريقة حمل السلاح في اليد (رسم SVG نفسه من js/combat/weapon-art.js):
 *     السيف للأمام، القوس عموديًا أمامه، الرمح منتصبًا بجانبه، الفأس على الكتف…
 *
 *  نفس الدوال ترسم بطلي وأبطال الآخرين (السلاح يصل في world_players.equippedWeapon)،
 *  وكلها بصرية فقط: لا أثر لها على القتال.
 * ══════════════════════════════════════════════════════════════════
 */

import { weaponArtSVG, weaponTier } from "./weapon-art.js";
import { weaponSwingPose, WEAPON_ICONS } from "./weapon-visuals.js";

/**
 * grip: موضع اليد (بنسبة نصف قطر البطل، في إطار الوجه للأمام) وزاوية دوران صورة
 * السلاح (الصورة الأصلية قُطرية: المقبض أسفل اليسار والرأس أعلى اليمين) وطولها.
 * layer: back = خلف الجسد، front = أمامه.
 */
export const WEAPON_LOOKS = {
  w1: {
    cls: "مبارز", role: "ضربات سريعة متوازنة", color: "#f3d27a",
    stance: { sx: 1, sy: 1, lean: 0.03 },
    grip: { x: 0.6, y: -0.8, angle: 0.2, len: 2.4, layer: "front" },
  },
  w2: {
    cls: "رامي", role: "يضرب من بعيد", color: "#8fd3f4",
    stance: { sx: 0.95, sy: 1.02, lean: -0.05 },
    grip: { x: 0.75, y: -0.9, angle: -Math.PI / 4, len: 2.6, layer: "front", ranged: true },
  },
  w3: {
    cls: "رمّاح", role: "طعنات بعيدة المدى", color: "#b9b4ff",
    stance: { sx: 0.97, sy: 1.06, lean: 0 },
    grip: { x: 0.75, y: 0.4, angle: -Math.PI / 4 - 0.1, len: 3.6, layer: "front" },
  },
  w4: {
    cls: "فارس دمشقي", role: "ضربات حاسمة قوية", color: "#ffd24d",
    stance: { sx: 1.03, sy: 1.03, lean: 0.02 },
    grip: { x: 0.55, y: -0.95, angle: -0.5, len: 2.7, layer: "front" },
  },
  w5: {
    cls: "رامي اللهب", role: "سهام نارية تحرق", color: "#ff7a3d",
    stance: { sx: 0.96, sy: 1.03, lean: -0.06 },
    grip: { x: 0.8, y: -0.95, angle: -Math.PI / 4, len: 2.8, layer: "front", ranged: true },
  },
  w6: {
    cls: "محطِّم", role: "ضربة هائلة بطيئة", color: "#d08a4e",
    stance: { sx: 1.1, sy: 1.04, lean: 0.06 },
    grip: { x: 0.1, y: -0.9, angle: -Math.PI / 2 - 0.35, len: 3.0, layer: "back" },
  },
};

/** بلا سلاح: البطل العادي */
export const NO_WEAPON_LOOK = {
  cls: "بلا سلاح", role: "جهّز سلاحًا من الحقيبة", color: "#c8b894",
  stance: { sx: 1, sy: 1, lean: 0 }, grip: null,
};

/** مظهر السلاح (أو المظهر الافتراضي) */
export function weaponLook(weaponId) {
  return WEAPON_LOOKS[weaponId] || NO_WEAPON_LOOK;
}

/** يطبق وقفة الفئة على وضعية الحركة الإجرائية (نسخة جديدة، لا يعدّل الأصل) */
export function stancePose(pose, weaponId) {
  if (!pose) return pose;
  const st = weaponLook(weaponId).stance;
  return { ...pose, sx: pose.sx * st.sx, sy: pose.sy * st.sy, rot: (pose.rot || 0) + st.lean * (pose.face || 1) };
}

// ── صور الأسلحة: SVG → صورة مرة واحدة لكل سلاح ومرتبة ──
const _imgCache = new Map();

/** صورة السلاح جاهزة للرسم على اللوحة، أو null (لم تُحمّل بعد / بيئة بلا صور) */
export function weaponImage(weaponId, starLevel = 1) {
  if (!WEAPON_LOOKS[weaponId] || typeof Image === "undefined") return null;
  const key = weaponId + ":" + weaponTier(starLevel);
  let img = _imgCache.get(key);
  if (!img) {
    img = new Image();
    img.decoding = "async";
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(weaponArtSVG(weaponId, starLevel, { size: 96 }));
    _imgCache.set(key, img);
  }
  return img.complete && img.naturalWidth ? img : null;
}

/** نقطة المقبض داخل صورة السلاح (نسبة من العرض/الارتفاع) */
const HANDLE = { x: 0.22, y: 0.9 };

/**
 * زاوية السلاح وإزاحته لحظة الضربة: السلاح القريب يتأرجح، والقوس يرتد قليلًا.
 * swing 0..1 (أو null خارج الضربة).
 */
export function gripMotion(look, swing) {
  if (!look?.grip || !(swing > 0) || swing >= 1) return { angle: 0, dx: 0, dy: 0 };
  if (look.grip.ranged) {
    const k = Math.sin(Math.PI * swing);
    return { angle: 0, dx: -k * 3, dy: 0 };
  }
  const s = weaponSwingPose(swing, 1);
  return { angle: s.angle * 0.8, dx: s.dx * 0.4, dy: s.dy * 0.3 };
}

/**
 * يرسم السلاح في يد البطل. يُستدعى داخل إطار الوضعية (بعد applyPose) فيتبع
 * جسد البطل واتجاهه تلقائيًا. يعيد false إن لم ترسم الصورة (يستعمل المستدعي البديل).
 * @param {CanvasRenderingContext2D} ctx
 * @param {{weaponId:string, starLevel?:number, radius:number, swing?:number|null, layer:"back"|"front"}} o
 */
export function drawHeldWeapon(ctx, { weaponId, starLevel = 1, radius, swing = null, layer }) {
  const look = WEAPON_LOOKS[weaponId];
  if (!look?.grip) return false;
  if (layer && look.grip.layer !== layer) return true;
  const img = weaponImage(weaponId, starLevel);
  if (!img) return false;
  const g = look.grip;
  const mo = gripMotion(look, swing);
  const len = radius * g.len;
  // الصورة مربعة تقريبًا (100×112) والنصل قُطري: طول القطر ≈ 1.25× الضلع
  const w = len / 1.25;
  const h = w * 1.12;
  ctx.save();
  ctx.translate(radius * g.x + mo.dx, radius * g.y + mo.dy);
  ctx.rotate(g.angle + mo.angle);
  ctx.drawImage(img, -w * HANDLE.x, -h * HANDLE.y, w, h);
  ctx.restore();
  return true;
}

/** حلقة الفئة تحت قدمي البطل: لون السلاح يميّز كل لاعب في الفريق */
export function drawClassRing(ctx, weaponId, radius, footY, time = 0) {
  if (!WEAPON_LOOKS[weaponId]) return;
  const c = weaponLook(weaponId).color;
  const rx = radius * 0.95;
  const ry = radius * 0.38;
  ctx.save();
  ctx.translate(0, footY);
  ctx.globalAlpha = 0.55;
  ctx.strokeStyle = c;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();
  // ثلاث علامات تدور ببطء: تُرى من بعيد دون أن تزحم الشاشة
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = c;
  for (let i = 0; i < 3; i++) {
    const a = time * 0.9 + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * rx, Math.sin(a) * ry, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * 🎙️ مؤشر «يتكلم الآن» حول البطل (صوت الفريق): حلقة خضراء نابضة ورمز ميكروفون.
 * يُرسم في إحداثيات العالم حول (x, y).
 */
export function drawSpeakingRing(ctx, x, y, radius, time = 0) {
  const pulse = 0.5 + 0.5 * Math.sin(time * 9);
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = `rgba(76,217,100,${0.55 + 0.4 * pulse})`;
  ctx.lineWidth = 2.5;
  ctx.shadowColor = "#4cd964";
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.ellipse(0, radius * 0.55, radius * (1.25 + 0.12 * pulse), radius * (0.5 + 0.05 * pulse), 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.font = "11px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("🎙️", -radius * 1.35, -radius * 0.9);
  ctx.restore();
}

/** هل يتكلم هذا اللاعب الآن في صوت الفريق؟ ("" = أنا عند محرك الصوت) */
export function isSpeaking(voice, name, me) {
  const sp = voice?.speaking;
  if (!sp || !sp.size || !voice.active) return false;
  return name === me ? sp.has("") : sp.has(name);
}

/** شارة السلاح الصغيرة في اللوبي (HTML) */
export function weaponBadgeHtml(weaponId, starLevel = 1) {
  const look = weaponLook(weaponId);
  const icon = WEAPON_ICONS[weaponId] || "✊";
  const stars = WEAPON_LOOKS[weaponId] ? "★".repeat(Math.max(1, Math.min(5, Number(starLevel) || 1))) : "";
  return `<span class="so-chip-w" style="--wc:${look.color}" title="${look.cls} · ${look.role}"><span class="so-chip-wi">${icon}</span><span class="so-chip-wc">${look.cls}</span>${stars ? `<span class="so-chip-ws">${stars}</span>` : ""}</span>`;
}
