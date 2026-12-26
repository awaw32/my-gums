"use strict";

import { walkCycleIndex } from "./entity-motion.js";
import { drawFlashed } from "./sprite-flash.js";

/**
 * ══════════════════════════════════════════════════════════════════
 *  🦾 تركيب السلاح على لوحات حركة الأبطال (4×4 = 16 إطارًا)
 * ══════════════════════════════════════════════════════════════════
 *
 *  الملفات (قُصّت من لوحات صاحب المشروع، الخلفية البيضاء أزيلت):
 *   assets/images/map/heroes/hero-<prince|hooded|horned|lion|ember>.webp  شريط 16 إطارًا (256×256 لكل إطار)
 *   assets/images/map/heroes/weapons.webp                       شريط 16 سلاحًا (256×256)
 *   assets/images/map/heroes/weapon-fx.webp                     شريط 16 أثرًا (128×128، خلفية سوداء → شفافية)
 *
 *  ترتيب إطارات البطل (صف بصف، من اليسار):
 *   0-1 وقوف · 2-3 مشي · 4-5 جري · 6 تأهب منخفض · 7 قفزة
 *   8 تحضير الضربة · 9 الضربة · 10 متابعة الضربة · 11 حراسة
 *   12 ألم · 13 دوار/سقوط · 14 إلقاء · 15 نصر
 *
 *  ترتيب الأسلحة: 0 سيف بدوي · 1 سيف ذهبي · 2 سيف مسنّن · 3 سيف مستقيم
 *   4 خنجر مرصّع · 5 سيف متموّج · 6 فأس · 7 فأس مزدوج · 8 رمح · 9 رمح ثلاثي
 *   10 مطرقة شوكية · 11 مطرقة حرب · 12 قوس خشبي · 13 قوس ذهبي · 14 عصا هلال · 15 قوس مستعرض
 *
 *  ⚙️ الضبط (كل القيم نسب من خلية 512×512 أو 256×256، فلا تتغير بتغير الدقة):
 *   FRAME_RIG[f]           موضع اليد x,y وزاوية السلاح angle (درجات: 0 = يمين، -90 = أعلى)
 *                          والحجم scale (طول خلية السلاح نسبة لخلية البطل) وinFront
 *   KIND_RIG[نوع][f]       تعديلات لنوع سلاح (القوس يُمسك عموديًا مثلًا) تُدمج فوق FRAME_RIG
 *   WEAPON_RIG[i]          لكل سلاح: نوعه، ونقطة المقبض في صورته (gx,gy)، واتجاه نصله فيها (axis)
 *   WEAPON_FRAME_RIG[i][f] تعديل دقيق لسلاح بعينه في إطار بعينه
 *  ويمكن تجربة القيم حيًا من أداة الضبط: افتح اللعبة بـ ?rigtuner=1 (js/ui/hero-rig-tuner.js)،
 *  وتُحفظ تعديلاتها في المتصفح (localStorage: dk_rig_overrides) وتُنسخ JSON لإضافتها هنا.
 * ══════════════════════════════════════════════════════════════════
 */

export const HERO_SHEETS = ["prince", "hooded", "horned", "lion", "ember", "warden", "sorcerer", "duelist"];
export const FRAMES = 16;
export const CELL = 256;
/** موضع القدمين داخل خلية البطل (نسبة من الأعلى) */
export const HERO_FOOT = 0.935;
/** ارتفاع جسد البطل داخل الخلية تقريبًا (لتحويل «ارتفاع الشخصية» إلى حجم الخلية) */
export const HERO_BODY = 0.84;

/** إعداد كل إطار (للسيوف). القيم نسب من الخلية. */
export const FRAME_RIG = [
  { x: 0.63, y: 0.60, angle: -62, scale: 0.44, inFront: true },  // 0 وقوف
  { x: 0.63, y: 0.60, angle: -60, scale: 0.44, inFront: true },  // 1 وقوف (تنفّس)
  { x: 0.69, y: 0.575, angle: -48, scale: 0.44, inFront: true }, // 2 مشي
  { x: 0.70, y: 0.575, angle: -45, scale: 0.44, inFront: true }, // 3 مشي
  { x: 0.80, y: 0.40, angle: -28, scale: 0.44, inFront: true },  // 4 جري
  { x: 0.79, y: 0.39, angle: -30, scale: 0.44, inFront: true },  // 5 جري
  { x: 0.83, y: 0.56, angle: -15, scale: 0.44, inFront: true },  // 6 تأهب
  { x: 0.81, y: 0.45, angle: -35, scale: 0.44, inFront: true },  // 7 قفزة
  { x: 0.30, y: 0.29, angle: -140, scale: 0.44, inFront: false }, // 8 تحضير: السلاح مرفوع للخلف
  { x: 0.80, y: 0.40, angle: 5, scale: 0.46, inFront: true },    // 9 الضربة: ممدود للأمام
  { x: 0.75, y: 0.58, angle: 38, scale: 0.46, inFront: true },   // 10 متابعة: يهوي للأسفل
  { x: 0.64, y: 0.26, angle: -100, scale: 0.44, inFront: true }, // 11 حراسة: مرفوع
  { x: 0.30, y: 0.55, angle: 150, scale: 0.42, inFront: true },  // 12 ألم: يتدلى
  { x: 0.38, y: 0.68, angle: 115, scale: 0.42, inFront: false }, // 13 دوار
  { x: 0.78, y: 0.53, angle: -20, scale: 0.44, inFront: true },  // 14 إلقاء
  { x: 0.33, y: 0.14, angle: -82, scale: 0.46, inFront: true },  // 15 نصر: مرفوع عاليًا
];

/**
 * 🏃 لوحة الحركة الإضافية لكل بطل (hero-<name>-move.webp، 16 إطارًا بالحجم نفسه):
 * تُرقَّم إطاراتها 16..31 كي تُخلط مع اللوحة الأساسية في الانتقالات.
 *  16-19 دورة جري · 20-23 دورة مشي · 24 كبح · 25 انطلاق · 26 تهيئة منخفضة · 27 منتصف الضربة
 *  28 ضربة ثقيلة للأسفل · 29 تعافٍ · 30 ارتداد قوي · 31 ملقى على الأرض
 */
export const MOVE_BASE = 16;
export const ALL_FRAMES = 32;
export const MOVE_FRAMES = {
  run: [16, 17, 18, 19], walk: [20, 21, 22, 23], brake: 24, start: 25,
  windupLow: 26, midSwing: 27, slam: 28, recover: 29, knockback: 30, fallen: 31,
};
/** إن لم تُحمّل لوحة الحركة: أقرب إطار من اللوحة الأساسية */
export const MOVE_FALLBACK = [4, 4, 5, 5, 2, 2, 3, 3, 6, 4, 8, 9, 10, 11, 12, 13];

/** إعداد السلاح لإطارات لوحة الحركة (قيست من موضع القبضة الأمامية في اللوحات) */
export const MOVE_FRAME_RIG = [
  { x: 0.73, y: 0.40, angle: -28, scale: 0.44, inFront: true },  // 16 جري: ملامسة
  { x: 0.73, y: 0.44, angle: -24, scale: 0.44, inFront: true },  // 17 جري: هبوط
  { x: 0.73, y: 0.48, angle: -30, scale: 0.44, inFront: true },  // 18 جري: عبور
  { x: 0.73, y: 0.37, angle: -34, scale: 0.44, inFront: true },  // 19 جري: طيران
  { x: 0.70, y: 0.56, angle: -48, scale: 0.44, inFront: true },  // 20 مشي: ملامسة
  { x: 0.58, y: 0.59, angle: -56, scale: 0.44, inFront: true },  // 21 مشي: هبوط
  { x: 0.64, y: 0.58, angle: -52, scale: 0.44, inFront: true },  // 22 مشي: عبور
  { x: 0.71, y: 0.55, angle: -46, scale: 0.44, inFront: true },  // 23 مشي: دفع
  { x: 0.80, y: 0.52, angle: -60, scale: 0.44, inFront: true },  // 24 كبح: مائل للخلف
  { x: 0.76, y: 0.42, angle: -18, scale: 0.44, inFront: true },  // 25 انطلاق: مائل للأمام
  { x: 0.28, y: 0.53, angle: -165, scale: 0.44, inFront: false }, // 26 تهيئة منخفضة: السلاح للخلف
  { x: 0.62, y: 0.52, angle: -70, scale: 0.45, inFront: true },  // 27 منتصف الضربة
  { x: 0.80, y: 0.64, angle: 42, scale: 0.47, inFront: true },   // 28 ضربة ثقيلة للأسفل
  { x: 0.73, y: 0.54, angle: -40, scale: 0.44, inFront: true },  // 29 تعافٍ
  { x: 0.36, y: 0.56, angle: 150, scale: 0.42, inFront: true },  // 30 ارتداد قوي
  { x: 0.56, y: 0.86, angle: -8, scale: 0.42, inFront: false },  // 31 ملقى
];

/**
 * قبضة كل بطل حين تختلف وضعيات لوحته عن المقاس الأساسي (الأمير): HERO_FRAME_RIG[بطل][إطار].
 * تُدمج فوق FRAME_RIG/MOVE_FRAME_RIG وتحت KIND_RIG، فتبقى زوايا الرمح والقوس كما هي.
 */
export const HERO_FRAME_RIG = {
  hooded: {
    18: { x: 0.73, y: 0.51 }, 20: { x: 0.715, y: 0.575 }, 21: { x: 0.545, y: 0.585 }, 23: { x: 0.72, y: 0.57 },
    25: { x: 0.75, y: 0.48 }, 26: { x: 0.24, y: 0.43 }, 27: { x: 0.81, y: 0.35, angle: -20 }, 28: { x: 0.78, y: 0.77 },
    30: { x: 0.24, y: 0.60 }, 31: { x: 0.55, y: 0.91 },
  },
  horned: {
    17: { x: 0.73, y: 0.51 }, 18: { x: 0.74, y: 0.45 }, 20: { x: 0.72, y: 0.57 }, 21: { x: 0.64, y: 0.60 }, 23: { x: 0.72, y: 0.57 },
    25: { x: 0.76, y: 0.485 }, 26: { x: 0.185, y: 0.375 }, 27: { x: 0.80, y: 0.36, angle: -20 }, 28: { x: 0.815, y: 0.81 },
    29: { x: 0.78, y: 0.375, angle: -85 }, 30: { x: 0.47, y: 0.45 }, 31: { x: 0.555, y: 0.90 },
  },
  warden: {
    6: { x: 0.55, y: 0.73, angle: -20 }, 7: { x: 0.71, y: 0.49 }, 8: { x: 0.37, y: 0.215 }, 9: { x: 0.87, y: 0.325 },
    10: { x: 0.83, y: 0.41, angle: 20 }, 12: { x: 0.38, y: 0.47 }, 13: { x: 0.41, y: 0.59 }, 14: { x: 0.73, y: 0.27, angle: -55 },
    15: { x: 0.57, y: 0.105 }, 17: { x: 0.73, y: 0.40 }, 18: { x: 0.73, y: 0.41 }, 19: { x: 0.72, y: 0.445 },
    26: { x: 0.31, y: 0.485 }, 27: { x: 0.80, y: 0.33, angle: -20 }, 29: { x: 0.70, y: 0.34, angle: -85 },
    30: { x: 0.41, y: 0.58 }, 31: { x: 0.64, y: 0.85 },
  },
  sorcerer: {
    5: { x: 0.77, y: 0.455 }, 6: { x: 0.57, y: 0.72, angle: -20 }, 7: { x: 0.70, y: 0.47 }, 8: { x: 0.32, y: 0.245 },
    9: { x: 0.85, y: 0.34 }, 10: { x: 0.80, y: 0.415, angle: 20 }, 11: { x: 0.69, y: 0.34 }, 12: { x: 0.42, y: 0.54 },
    13: { x: 0.41, y: 0.64 }, 14: { x: 0.74, y: 0.30, angle: -55 }, 15: { x: 0.36, y: 0.13 }, 17: { x: 0.73, y: 0.45 },
    18: { x: 0.75, y: 0.55 }, 19: { x: 0.73, y: 0.55 }, 21: { x: 0.70, y: 0.60 }, 22: { x: 0.72, y: 0.575 },
    26: { x: 0.24, y: 0.35, angle: -145 }, 27: { x: 0.84, y: 0.345, angle: -20 }, 28: { x: 0.78, y: 0.68 },
    29: { x: 0.76, y: 0.40, angle: -85 }, 30: { x: 0.41, y: 0.56 },
  },
  duelist: {
    5: { x: 0.77, y: 0.44 }, 6: { x: 0.55, y: 0.72, angle: -20 }, 7: { x: 0.74, y: 0.455 }, 8: { x: 0.36, y: 0.20 },
    9: { x: 0.895, y: 0.34 }, 10: { x: 0.835, y: 0.425, angle: 20 }, 11: { x: 0.66, y: 0.34 }, 12: { x: 0.42, y: 0.47 },
    13: { x: 0.34, y: 0.62 }, 14: { x: 0.73, y: 0.33, angle: -55 }, 15: { x: 0.41, y: 0.10 }, 18: { x: 0.705, y: 0.475 },
    19: { x: 0.765, y: 0.55 }, 21: { x: 0.71, y: 0.56 }, 22: { x: 0.65, y: 0.54 }, 25: { x: 0.77, y: 0.48 },
    26: { x: 0.38, y: 0.25, angle: -145 }, 27: { x: 0.88, y: 0.355, angle: -20 }, 29: { x: 0.725, y: 0.345, angle: -85 },
    30: { x: 0.455, y: 0.485 },
  },
};

/** تعديلات حسب نوع السلاح (تُدمج فوق FRAME_RIG) */
export const KIND_RIG = {
  blade: {},
  heavy: {
    0: { angle: -75, scale: 0.52 }, 1: { angle: -74, scale: 0.52 }, 2: { angle: -65, scale: 0.52 }, 3: { angle: -62, scale: 0.52 },
    4: { scale: 0.52 }, 5: { scale: 0.52 }, 6: { scale: 0.52 }, 7: { scale: 0.52 },
    8: { angle: -150, scale: 0.54 }, 9: { angle: 15, scale: 0.54 }, 10: { angle: 55, scale: 0.54 }, 11: { scale: 0.52 },
    12: { scale: 0.5 }, 13: { scale: 0.5 }, 14: { scale: 0.52 }, 15: { scale: 0.54 },
  },
  // الرمح والعصا: طويلان ويُمسكان قائمَين بجانب الجسد
  pole: {
    0: { angle: -84, scale: 0.78, y: 0.62 }, 1: { angle: -84, scale: 0.78, y: 0.62 },
    2: { angle: -76, scale: 0.78 }, 3: { angle: -74, scale: 0.78 },
    4: { angle: -20, scale: 0.74 }, 5: { angle: -20, scale: 0.74 }, 6: { angle: -8, scale: 0.74 }, 7: { angle: -25, scale: 0.74 },
    8: { x: 0.6, y: 0.5, angle: -170, scale: 0.76, inFront: true }, 9: { angle: -3, scale: 0.8 }, 10: { angle: 12, scale: 0.8 },
    11: { angle: -92, scale: 0.78 }, 12: { scale: 0.7 }, 13: { scale: 0.7 }, 14: { angle: -70, scale: 0.78 }, 15: { angle: -88, scale: 0.8 },
  },
  // القوس: يُمسك من وسطه عموديًا أمام الجسد، ويُشد أفقيًا للأمام عند الرمي
  bow: {
    0: { angle: -100, scale: 0.5 }, 1: { angle: -100, scale: 0.5 }, 2: { angle: -98, scale: 0.5 }, 3: { angle: -98, scale: 0.5 },
    4: { angle: -105, scale: 0.48 }, 5: { angle: -105, scale: 0.48 }, 6: { angle: -95, scale: 0.5 }, 7: { angle: -110, scale: 0.48 },
    8: { x: 0.78, y: 0.5, angle: -95, scale: 0.52, inFront: true }, 9: { angle: -92, scale: 0.54 }, 10: { angle: -88, scale: 0.52 },
    11: { angle: -95, scale: 0.5 }, 12: { angle: 170, scale: 0.46 }, 13: { angle: 120, scale: 0.46 }, 14: { angle: -95, scale: 0.5 }, 15: { angle: -95, scale: 0.5 },
  },
  crossbow: {
    0: { angle: -30, scale: 0.46 }, 1: { angle: -30, scale: 0.46 }, 2: { angle: -25, scale: 0.46 }, 3: { angle: -25, scale: 0.46 },
    8: { x: 0.78, y: 0.5, angle: -10, inFront: true }, 9: { angle: -2, scale: 0.48 }, 10: { angle: 0, scale: 0.48 },
  },
};

// الأنواع على إطارات لوحة الحركة: الجري والمشي يأخذان ميل إطارات الجري/المشي الأساسية للنوع
for (const [kind, rig] of Object.entries(KIND_RIG)) {
  const copy = (from, to) => { if (rig[from]) for (const t of to) rig[t] = { ...rig[from], ...(rig[t] || {}) }; };
  copy(4, MOVE_FRAMES.run); copy(2, MOVE_FRAMES.walk); copy(3, [MOVE_FRAMES.brake]); copy(4, [MOVE_FRAMES.start]);
  copy(12, [MOVE_FRAMES.knockback]); copy(13, [MOVE_FRAMES.fallen]); copy(11, [MOVE_FRAMES.recover]);
  if (kind === "heavy") Object.assign(rig, { 26: { scale: 0.54 }, 27: { scale: 0.54 }, 28: { angle: 55, scale: 0.56 } });
  if (kind === "pole") Object.assign(rig, { 26: { angle: -175, scale: 0.76 }, 27: { angle: -40, scale: 0.78 }, 28: { angle: 18, scale: 0.8 } });
}

/**
 * لكل سلاح في اللوحة: نوعه، ونقطة المقبض (gx,gy نسب من خلية السلاح)، واتجاه السلاح فيها (axis بالدرجات:
 * من المقبض إلى الرأس). قيست آليًا من صورة السلاح (المحور الرئيسي لشكله).
 */
export const WEAPON_RIG = [
  { name: "سيف بدوي", kind: "blade", gx: 0.24, gy: 0.81, axis: -45 },
  { name: "سيف ذهبي", kind: "blade", gx: 0.24, gy: 0.82, axis: -45 },
  { name: "سيف مسنّن", kind: "blade", gx: 0.23, gy: 0.81, axis: -45 },
  { name: "سيف مستقيم", kind: "blade", gx: 0.21, gy: 0.81, axis: -46 },
  { name: "خنجر مرصّع", kind: "blade", gx: 0.26, gy: 0.78, axis: -45 },
  { name: "سيف متموّج", kind: "blade", gx: 0.23, gy: 0.80, axis: -47 },
  { name: "فأس", kind: "heavy", gx: 0.22, gy: 0.73, axis: -42 },
  { name: "فأس مزدوج", kind: "heavy", gx: 0.31, gy: 0.73, axis: -52 },
  { name: "رمح", kind: "pole", gx: 0.36, gy: 0.67, axis: -46 },
  { name: "رمح ثلاثي", kind: "pole", gx: 0.34, gy: 0.67, axis: -46 },
  { name: "مطرقة شوكية", kind: "heavy", gx: 0.24, gy: 0.77, axis: -47 },
  { name: "مطرقة حرب", kind: "heavy", gx: 0.23, gy: 0.77, axis: -46 },
  { name: "قوس خشبي", kind: "bow", gx: 0.46, gy: 0.46, axis: -46 },
  { name: "قوس ذهبي", kind: "bow", gx: 0.46, gy: 0.46, axis: -46 },
  { name: "عصا الهلال", kind: "pole", gx: 0.34, gy: 0.68, axis: -48 },
  { name: "قوس مستعرض", kind: "crossbow", gx: 0.36, gy: 0.61, axis: -44 },
];

/** تعديل دقيق لسلاح في إطار: WEAPON_FRAME_RIG[رقم السلاح][رقم الإطار] = { ... } */
export const WEAPON_FRAME_RIG = {};

// ── ربط أسلحة اللعبة (w1..w6) بالصور والأبطال والآثار ──

/** سلاح اللعبة ← خانته في لوحة الأسلحة */
export const GAME_WEAPON_CELL = { w1: 0, w2: 12, w3: 8, w4: 1, w5: 13, w6: 6 };
/**
 * 🧍 الأبطال الذين يختار اللاعب منهم شخصيته (لوبي الحرب ← «البطل»). الشخصية مستقلة عن
 * السلاح: تغيير السلاح يغيّر ما في اليد فقط. يُحفظ الاختيار على الخادم (heroId، رسالة set_hero
 * في server/network/worldHandler.js) ويصل للآخرين في world_players وparty_state.looks.
 * لإضافة بطل: ضع hero-<id>.webp (و-move) في assets/images/map/heroes/ ثم أضفه هنا وفي
 * HERO_SHEETS/MOVE_SHEETS وفي HERO_IDS على الخادم (server/logic/heroChoice.js)، وإن اختلفت
 * وضعيات يده عن الأمير فاضبط قبضته في HERO_FRAME_RIG.
 */
export const HERO_CHOICES = [
  { id: "prince", name: "الأمير", sub: "فارس الواحة الشاب" },
  { id: "hooded", name: "المقنّع", sub: "صيّاد الظلال" },
  { id: "horned", name: "ذو القرنين", sub: "المحطِّم الجبلي" },
  { id: "lion", name: "حارس الأسد", sub: "فارس دمشقي مدرّع" },
  { id: "ember", name: "البدوية الحمراء", sub: "رامية اللهب" },
  { id: "warden", name: "حارسة الواحة", sub: "درع الواحة" },
  { id: "sorcerer", name: "الساحر", sub: "سيد الرمل والرعد" },
  { id: "duelist", name: "المبارز الأسود", sub: "ظل السيفين" },
];
export const DEFAULT_HERO = "prince";
/** بطل صالح أو الافتراضي (يحمي من قيم غريبة تصل من الشبكة) */
export function validHero(id) {
  return HERO_CHOICES.some((h) => h.id === id) ? id : DEFAULT_HERO;
}
/** سلاح اللعبة ← أثر الضربة من لوحة الآثار (0 بريق أبيض، 1 أزرق، 2 بنفسجي، 3 ذهبي، 4 لهب، 8 إعصار رمل) */
export const GAME_WEAPON_FX = { w1: 0, w2: 1, w3: 2, w4: 3, w5: 4, w6: 8 };

/** أي إطار يُرسم لكل حالة حركة */
export const STATE_FRAMES = {
  idle: [0, 1],
  walk: [2, 4, 3, 5],
  windup: 8,
  strike: 9,
  follow: 10,
  hurt: 12,
  down: 13,
  victory: 15,
};

// ── الضبط الحي (أداة ?rigtuner=1) ──
const OVR_KEY = "dk_rig_overrides";
let _ovr = null;
function overrides() {
  if (_ovr) return _ovr;
  _ovr = { frame: {}, kind: {}, weapon: {} };
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(OVR_KEY) : null;
    if (raw) Object.assign(_ovr, JSON.parse(raw));
  } catch { /* */ }
  return _ovr;
}
export function setOverride(scope, key, frame, patch) {
  const o = overrides();
  const bucket = scope === "frame" ? o.frame : (o[scope][key] || (o[scope][key] = {}));
  bucket[frame] = { ...(bucket[frame] || {}), ...patch };
  try { localStorage.setItem(OVR_KEY, JSON.stringify(o)); } catch { /* */ }
}
export function clearOverrides() {
  _ovr = { frame: {}, kind: {}, weapon: {} };
  try { localStorage.removeItem(OVR_KEY); } catch { /* */ }
}
export function exportOverrides() { return JSON.stringify(overrides(), null, 1); }

/** الإعداد النهائي لسلاح في إطار (FRAME_RIG ← HERO_FRAME_RIG ← KIND_RIG ← WEAPON_FRAME_RIG ← تعديلات الضبط الحي) */
export function rigFor(frame, weaponIdx, hero = DEFAULT_HERO) {
  const f = Math.max(0, Math.min(ALL_FRAMES - 1, frame | 0));
  const w = WEAPON_RIG[weaponIdx];
  const kind = w?.kind || "blade";
  const o = overrides();
  return {
    ...(f >= MOVE_BASE ? MOVE_FRAME_RIG[f - MOVE_BASE] : FRAME_RIG[f]),
    ...(HERO_FRAME_RIG[hero]?.[f] || {}),
    ...(KIND_RIG[kind]?.[f] || {}),
    ...(WEAPON_FRAME_RIG[weaponIdx]?.[f] || {}),
    ...(o.frame?.[f] || {}),
    ...(o.kind?.[kind]?.[f] || {}),
    ...(o.weapon?.[weaponIdx]?.[f] || {}),
  };
}

/**
 * يختار إطار البطل من حالة الحركة الإجرائية للكائن (ent._mo من entity-motion.js).
 * @param {object} ent
 * @param {number} now ms
 */
export function heroFrame(ent, now = 0) {
  if (ent?.downed || ent?.dead) return STATE_FRAMES.down;
  const m = ent?._mo;
  if (!m) return STATE_FRAMES.idle[0];
  if (m.hit > 0.35) return STATE_FRAMES.hurt;
  if (m.atk > 0) {
    const p = 1 - m.atk;
    if (p < 0.3) return STATE_FRAMES.windup;
    if (p < 0.6) return STATE_FRAMES.strike;
    if (p < 0.85) return STATE_FRAMES.follow;
  }
  if (m.speed > 8) {
    const w = STATE_FRAMES.walk;
    return w[walkCycleIndex(m, w.length)];
  }
  const idle = STATE_FRAMES.idle;
  return idle[Math.floor(now / 700) % idle.length];
}

/** مظهر لاعب: البطل من اختياره (heroId)، وخانة السلاح وأثره من سلاحه */
export function heroLookFor(weaponId, heroId) {
  const id = GAME_WEAPON_CELL[weaponId] !== undefined ? weaponId : "";
  return {
    hero: validHero(heroId),
    weapon: id ? GAME_WEAPON_CELL[id] : -1,
    fx: id ? GAME_WEAPON_FX[id] : -1,
  };
}

// ── تحميل الصور ──
const _imgs = new Map();
function load(name) {
  let img = _imgs.get(name);
  if (!img && typeof Image !== "undefined") {
    img = new Image();
    img.decoding = "async";
    const v = (typeof window !== "undefined" && window._buildId) || "1";
    img.src = `assets/images/map/heroes/${name}.webp?v=${v}`;
    _imgs.set(name, img);
  }
  return img && img.complete && img.naturalWidth ? img : null;
}
export function heroSheet(hero) { return load("hero-" + hero); }
/** لوحة الحركة الإضافية للبطل (null حتى تُحمّل أو إن لم توجد) */
export function moveSheet(hero) { return MOVE_SHEETS.has(hero) ? load("hero-" + hero + "-move") : null; }
/** الأبطال الذين لهم لوحة حركة إضافية */
export const MOVE_SHEETS = new Set(["prince", "hooded", "horned", "lion", "ember", "warden", "sorcerer", "duelist"]);
export function weaponSheet() { return load("weapons"); }
export function fxSheet() { return load("weapon-fx"); }

/**
 * يرسم السلاح فوق/خلف خلية البطل. ctx مُزاح بحيث خلية البطل تبدأ عند (cx, cy) بحجم size.
 * r = إعداد مسبق (مثلًا إعداد منتقل بين إطارين من rig-anim.js)، وإلا يُحسب من الإطار.
 * يعيد موضع رأس السلاح (لرسم الأثر) ومقبضه { x, y, hx, hy } أو null.
 */
export function drawRigWeapon(ctx, wImg, weaponIdx, frame, cx, cy, size, r = null) {
  const w = WEAPON_RIG[weaponIdx];
  if (!wImg || !w) return null;
  r = r || rigFor(frame, weaponIdx);
  const ws = size * r.scale; // حجم خلية السلاح
  const hx = cx + r.x * size, hy = cy + r.y * size;
  const rot = ((r.angle - w.axis) * Math.PI) / 180;
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(rot);
  ctx.drawImage(wImg, weaponIdx * CELL, 0, CELL, CELL, -w.gx * ws, -w.gy * ws, ws, ws);
  ctx.restore();
  // القوس: الأثر يخرج أمام اليد (اتجاه السهم) لا عند طرف القوس
  if (w.kind === "bow" || w.kind === "crossbow") return { x: hx + size * 0.3, y: hy - size * 0.02, hx, hy };
  // رأس السلاح: ~0.95 من طول خلية السلاح على اتجاهه من المقبض
  const a = (r.angle * Math.PI) / 180;
  const reach = ws * 0.95 * Math.hypot(1 - w.gx, w.gy) * 0.9;
  return { x: hx + Math.cos(a) * reach, y: hy + Math.sin(a) * reach, hx, hy };
}

/**
 * يرسم البطل كاملًا بسلاحه في إطار. ctx في نقطة القدمين، والوجه لليمين (اقلب المحور قبله للسار).
 * @param {CanvasRenderingContext2D} ctx
 * @param {{hero:string, weapon:number, fx?:number, frame:number, height:number,
 *          prevFrame?:number, blend?:number, rig?:object, flash?:number, out?:object}} o
 *   height = ارتفاع الشخصية المرسومة بالبكسل
 *   prevFrame/blend = انتقال ناعم من الإطار السابق (0 = السابق كله، 1 = الحالي كله)
 *   rig = إعداد السلاح المنتقل بين الإطارين (rig-anim.js)، flash = وميض أبيض عند تلقي الضربة
 *   out = كائن يُملأ بموضع رأس السلاح ومقبضه (tip) لرسم أثر الضربة
 * @returns {boolean} false إن لم تُحمّل لوحة البطل بعد
 */
export function drawRiggedHero(ctx, { hero, weapon = -1, fx = -1, frame = 0, height = 52, prevFrame = -1, blend = 1, rig: rigIn = null, flash = 0, out = null }) {
  let rig = rigIn;
  const hImg = heroSheet(hero);
  if (!hImg) return false;
  const mImg = moveSheet(hero);
  // إطار من لوحة الحركة: إن لم تُحمّل بعد نرسم أقرب إطار من اللوحة الأساسية
  const resolve = (fr) => {
    const v = Math.max(0, Math.min(ALL_FRAMES - 1, fr | 0));
    if (v < MOVE_BASE) return { img: hImg, cell: v, f: v };
    return mImg ? { img: mImg, cell: v - MOVE_BASE, f: v } : { img: hImg, cell: MOVE_FALLBACK[v - MOVE_BASE], f: MOVE_FALLBACK[v - MOVE_BASE] };
  };
  const cur = resolve(frame);
  const wImg = weapon >= 0 ? weaponSheet() : null;
  const size = height / HERO_BODY;
  const cx = -size / 2, cy = -size * HERO_FOOT;
  const f = cur.f;
  if (!mImg && frame >= MOVE_BASE) rig = null; // الإعداد المنتقل يخص إطار الحركة الغائب
  const r = weapon >= 0 ? (rig || rigFor(f, weapon, hero)) : null;
  let tip = null;
  if (wImg && r && !r.inFront) tip = drawRigWeapon(ctx, wImg, weapon, f, cx, cy, size, r);
  // 🎞️ انتقال ناعم: الإطار السابق يتلاشى تحت الجديد (كأنه طيف حركة) بدل القفز بين الوضعيات
  const prev = prevFrame >= 0 ? resolve(prevFrame) : null;
  const fading = prev && (prev.img !== cur.img || prev.cell !== cur.cell) && blend < 1;
  const a0 = ctx.globalAlpha;
  if (fading) {
    ctx.globalAlpha = a0 * (1 - blend);
    ctx.drawImage(prev.img, prev.cell * CELL, 0, CELL, CELL, cx, cy, size, size);
    ctx.globalAlpha = a0 * Math.min(1, 0.3 + blend * 1.4);
  }
  ctx.drawImage(cur.img, cur.cell * CELL, 0, CELL, CELL, cx, cy, size, size);
  ctx.globalAlpha = a0;
  // ⚪ وميض أبيض لحظة تلقي الضربة (مثل بقية الشخصيات)
  if (flash > 0.02) drawFlashed(ctx, cur.img, cx, cy, size, size, flash * 0.65, "#ffffff", [cur.cell * CELL, 0, CELL, CELL]);
  if (wImg && r && r.inFront) tip = drawRigWeapon(ctx, wImg, weapon, f, cx, cy, size, r);
  if (out) { out.tip = tip; out.size = size; }
  // ✨ أثر الضربة عند رأس السلاح في إطاري الضربة والمتابعة
  if (tip && fx >= 0 && (f === STATE_FRAMES.strike || f === STATE_FRAMES.follow || f === MOVE_FRAMES.slam)) {
    const fImg = fxSheet();
    if (fImg) {
      const fc = fImg.naturalHeight;
      const s = size * 0.55;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = a0 * (f === STATE_FRAMES.follow ? 0.55 : 0.95) * (fading ? Math.min(1, 0.4 + blend) : 1);
      ctx.drawImage(fImg, fx * fc, 0, fc, fc, tip.x - s / 2, tip.y - s / 2, s, s);
      ctx.restore();
    }
  }
  return true;
}
