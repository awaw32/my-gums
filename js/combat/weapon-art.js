"use strict";

/**
 * ══════════════════════════════════════════════════════════════════
 *  ورشة الأسلحة — رسم متجهي (SVG) بنمط واحد لكل الأسلحة
 * ══════════════════════════════════════════════════════════════════
 *
 *  المرجع البصري: سيف مقوّس عربي — نصل فولاذي لامع، حَدّ ذهبي،
 *  مقبض جلدي ملفوف، حارس ذهبي مرصّع بجوهرة، وهالة وهج أسطورية.
 *
 *  كل الأسلحة (سيف، قوس، رمح، سيف دمشقي، قوس ناري، فأس) تُرسم
 *  بنفس المواد ونفس الإضاءة ونفس الزاوية القُطرية، فتبدو مجموعة واحدة.
 *
 *  الشكل يتغيّر مع مستوى الترقية (0 → 5 نجوم):
 *    0–1  فولاذ مطفي، مقبض جلدي، جوهرة صغيرة واحدة
 *    2    نقش على النصل + جوهرتان
 *    3    حَدّ ذهبي + تطريز + جوهرة فيروزية + وهج خفيف
 *    4    جوهرة ياقوتية + زخرفة جناح + وهج أقوى + شرارات
 *    5    أسطوري: نصل مذهّب، هالة إشعاعية، تاج على الصَّدَمة، شرارات ذهبية
 *
 *  الواجهة العامة:
 *    weaponArtSVG(weaponId, level)  → نص SVG (بدون غلاف)
 *    weaponTier(level)              → 0..5
 *    weaponTierName(level)          → اسم عربي للمرتبة
 *    weaponTierColors(level)        → ألوان المرتبة (للواجهة)
 */

const ICON_IDS = ["w1", "w2", "w3", "w4", "w5", "w6"];

export function weaponTier(level) {
  const n = Number(level) || 0;
  return Math.max(0, Math.min(5, Math.round(n)));
}

export const TIER_NAMES = [
  "مُهمَل",
  "بدوي",
  "مُحسَّن",
  "مُذهَّب",
  "أسطوري",
  "خالد",
];

export const TIER_RANK = [
  "حديد صدئ",
  "فولاذ بدوي",
  "فولاذ منقوش",
  "ذهب صحراوي",
  "ياقوت أسطوري",
  "ذهب خالد",
];

export function weaponTierName(level) {
  return TIER_RANK[weaponTier(level)];
}

export function weaponTierColors(level) {
  const t = weaponTier(level);
  // الهالة دافئة (ذهب/رمل) في كل المراتب — يزيد سطوعها فقط،
  // حتى لا يبدو السلاح المطوَّر أزرق باهتاً بدل أن يبدو أفخم.
  const palette = [
    { gem: "#8d9aa5", glow: "rgba(255,214,150,0.14)", metal: "#8f9aa2", accent: "#9aa4ad" },
    { gem: "#a8bcc8", glow: "rgba(255,214,150,0.20)", metal: "#a5b0b8", accent: "#c9a24a" },
    { gem: "#33c7c0", glow: "rgba(255,208,130,0.28)", metal: "#c3ced6", accent: "#e5b64a" },
    { gem: "#2fb6d6", glow: "rgba(255,200,105,0.36)", metal: "#dfe7ec", accent: "#ffcf4d" },
    { gem: "#e8455f", glow: "rgba(255,186,80,0.46)", metal: "#f0f6f9", accent: "#ffd75e" },
    { gem: "#ffd75e", glow: "rgba(255,214,120,0.68)", metal: "#ffffff", accent: "#ffcf4d" },
  ];
  return palette[t];
}

let _uid = 0;
function uid(prefix) {
  _uid += 1;
  return `${prefix}${_uid}`;
}

/* ─────────────── مواد مشتركة (نفس لوحة كل الأسلحة) ─────────────── */

function defsShared(t) {
  const g = uid("g");
  const steel = `${g}steel`;
  const gold = `${g}gold`;
  const grip = `${g}grip`;
  const glow = `${g}glow`;
  const soft = `${g}soft`;

  return {
    ids: { steel, gold, grip, glow, soft },
    markup: `
    <defs>
      <linearGradient id="${steel}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#ffffff"/>
        <stop offset="35%" stop-color="${t.metal}"/>
        <stop offset="62%" stop-color="#8e9aa3"/>
        <stop offset="100%" stop-color="#c7d1d8"/>
      </linearGradient>
      <linearGradient id="${gold}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#fff2c2"/>
        <stop offset="38%" stop-color="${t.accent}"/>
        <stop offset="72%" stop-color="#b8801f"/>
        <stop offset="100%" stop-color="#7d5410"/>
      </linearGradient>
      <linearGradient id="${grip}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#6b4630"/>
        <stop offset="45%" stop-color="#4a2d1c"/>
        <stop offset="100%" stop-color="#2d1a10"/>
      </linearGradient>
      <radialGradient id="${glow}" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0%" stop-color="${t.glow}"/>
        <stop offset="70%" stop-color="${t.glow}" stop-opacity="0.35"/>
        <stop offset="100%" stop-color="${t.glow}" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="${soft}" x1="0" y1="1" x2="1" y2="0">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.9"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </linearGradient>
    </defs>`,
  };
}

/** هالة خلفية تزيد مع المرتبة */
function aura(tier, ids) {
  const r = [0, 0, 16, 22, 27, 33][tier];
  if (!r) return "";
  return `<circle cx="50" cy="54" r="${r + 12}" fill="url(#${ids.glow})"/>`;
}

/** شرارات: تظهر من المرتبة 4 */
function sparkles(tier) {
  if (tier < 4) return "";
  const n = tier === 4 ? 5 : 9;
  let out = "";
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.6;
    const rad = 34 + (i % 3) * 5;
    const x = 50 + Math.cos(a) * rad;
    const y = 52 + Math.sin(a) * rad * 0.85;
    const s = 1.1 + (i % 2) * 0.7;
    out += `<g opacity="${0.5 + (i % 3) * 0.16}"><path d="M${x} ${y - s * 2.4} L${x + s} ${y} L${x} ${y + s * 2.4} L${x - s} ${y} Z" fill="#fff3c4"/></g>`;
  }
  return out;
}

/* ─────────────── زخارف الحارس والمقبض (مشتركة) ─────────────── */

function guardOrnament(tier, ids) {
  if (tier < 3) return "";
  return `
    <path d="M12 74 C6 70 4 62 8 56 C10 62 16 66 20 68 Z" fill="url(#${ids.gold})" opacity="0.95"/>
    <path d="M46 100 C52 104 60 104 66 100 C60 102 52 102 46 100 Z" fill="url(#${ids.gold})" opacity="0.9"/>`;
}

function gemShape(tier, ids, cx, cy, r) {
  const c = weaponTierColors(tier);
  const shine = `<ellipse cx="${cx - r * 0.3}" cy="${cy - r * 0.35}" rx="${r * 0.34}" ry="${r * 0.22}" fill="#ffffff" opacity="0.85"/>`;
  return `
    <path d="M${cx} ${cy - r} L${cx + r * 0.86} ${cy} L${cx} ${cy + r} L${cx - r * 0.86} ${cy} Z"
      fill="${c.gem}" stroke="#5a3a0e" stroke-width="0.9"/>
    ${shine}`;
}

/* ═══════════════════════ 1) السيف البدوي (w1) ═══════════════════════ */

function drawScimitar(tier, ids) {
  const grip = tier >= 3
    ? `<path d="M27 92 L13 104" stroke="url(#${ids.grip})" stroke-width="8" stroke-linecap="round"/>
       <path d="M27 92 L13 104" stroke="#c9a24a" stroke-width="1" stroke-dasharray="2 3" opacity="0.85"/>`
    : `<path d="M27 92 L13 104" stroke="url(#${ids.grip})" stroke-width="8" stroke-linecap="round"/>`;

  return `
    ${grip}
    <!-- النصل -->
    <path d="M32 88 C 52 70 68 44 84 14 C 76 40 60 66 44 91 Z"
      fill="url(#${ids.steel})" stroke="#5d6b74" stroke-width="0.8"/>
    <!-- لمعة الحَدّ -->
    <path d="M34 89 C 54 71 70 45 84 14 C 79 41 64 66 47 90 Z"
      fill="#ffffff" opacity="${tier >= 3 ? 0.42 : 0.26}"/>
    <!-- النقش -->
    ${tier >= 2 ? `<path d="M40 84 C 56 67 69 43 80 21" stroke="#6d7a84" stroke-width="1.1" fill="none" opacity="0.75"/>
      <path d="M43 86 C 58 69 70 47 78 26" stroke="#ffffff" stroke-width="0.7" fill="none" opacity="0.5"/>` : ""}
    <!-- حَدّ ذهبي -->
    ${tier >= 3 ? `<path d="M32 88 C 52 70 68 44 84 14" stroke="url(#${ids.gold})" stroke-width="2.2" fill="none"/>` : ""}
    <!-- الحارس -->
    <path d="M14 76 L44 98 L40 102 L10 80 Z" fill="url(#${ids.gold})" stroke="#7a5312" stroke-width="1"/>
    <circle cx="27" cy="89" r="${tier >= 2 ? 4.2 : 3.2}" fill="url(#${ids.gold})" stroke="#7a5312" stroke-width="0.9"/>
    ${gemShape(tier, ids, 27, 89, tier >= 4 ? 2.6 : 2)}
    <!-- الصَّدَمة -->
    <circle cx="12" cy="106" r="5" fill="url(#${ids.gold})" stroke="#7a5312" stroke-width="1"/>
    ${tier >= 5 ? `<path d="M8 103 L10 99 L12 103 L14 99 L16 103" fill="none" stroke="#fff3c4" stroke-width="1.2"/>` : ""}
    ${guardOrnament(tier, ids)}`;
}

/* ═══════════════════════ 2) القوس الطويل (w2) ═══════════════════════ */

function drawBow(tier, ids, flaming) {
  const limb = flaming ? "#8c2b12" : "#5a3418";
  const limbLight = flaming ? "#ff8a3d" : "#a5713c";
  return `
    <!-- القوس -->
    <path d="M24 16 C 8 44 8 68 26 96" fill="none" stroke="${limb}" stroke-width="7" stroke-linecap="round"/>
    <path d="M24 16 C 8 44 8 68 26 96" fill="none" stroke="${limbLight}" stroke-width="2.4" stroke-linecap="round" opacity="0.85"/>
    ${tier >= 3 ? `<path d="M24 16 C 8 44 8 68 26 96" fill="none" stroke="url(#${ids.gold})" stroke-width="1.1" stroke-dasharray="3 4"/>` : ""}
    <!-- طرفا القوس -->
    <circle cx="24" cy="16" r="3.4" fill="url(#${ids.gold})" stroke="#7a5312" stroke-width="0.8"/>
    <circle cx="26" cy="96" r="3.4" fill="url(#${ids.gold})" stroke="#7a5312" stroke-width="0.8"/>
    ${flaming ? `<path d="M24 16 C 18 10 22 4 27 8 C 31 3 36 9 31 15" fill="#ffb44d" opacity="0.9"/>
                 <path d="M26 96 C 20 102 24 108 29 104 C 33 109 38 103 33 97" fill="#ff8a3d" opacity="0.9"/>` : ""}
    <!-- الوتر -->
    <path d="M24 16 C 44 52 44 60 26 96" fill="none" stroke="#efe6cf" stroke-width="1.1" opacity="0.85"/>
    <!-- المقبض -->
    <path d="M33 47 L45 57" stroke="url(#${ids.grip})" stroke-width="9" stroke-linecap="round"/>
    <path d="M31 45 L47 59" stroke="url(#${ids.gold})" stroke-width="2" stroke-linecap="round" opacity="0.9"/>
    ${gemShape(tier, ids, 39, 52, tier >= 4 ? 3 : 2.3)}
    <!-- النصل/الريشة -->
    <path d="M46 30 L88 14 L62 46 Z" fill="url(#${ids.steel})" stroke="#5d6b74" stroke-width="0.8"/>
    <path d="M50 34 L82 18 L62 42 Z" fill="#ffffff" opacity="0.4"/>
    ${tier >= 2 ? `<path d="M54 31 L74 23" stroke="#6d7a84" stroke-width="1" opacity="0.7"/>` : ""}
    ${tier >= 5 ? `<path d="M46 30 L88 14 L62 46 Z" fill="none" stroke="url(#${ids.gold})" stroke-width="1.6"/>` : ""}`;
}

/* ═══════════════════════ 3) الرمح الحديدي (w3) ═══════════════════════ */

function drawSpear(tier, ids) {
  return `
    <!-- القناة -->
    <path d="M16 100 L74 26" stroke="#5a3418" stroke-width="6.5" stroke-linecap="round"/>
    <path d="M16 100 L74 26" stroke="#a5713c" stroke-width="2" stroke-linecap="round" opacity="0.7"/>
    ${tier >= 3 ? `<path d="M20 96 L70 30" stroke="url(#${ids.gold})" stroke-width="1.1" stroke-dasharray="3 5" opacity="0.9"/>` : ""}
    <!-- رأس الرمح -->
    <path d="M72 28 C 78 20 86 12 92 8 C 88 18 82 28 76 34 Z" fill="url(#${ids.steel})" stroke="#5d6b74" stroke-width="0.8"/>
    <path d="M74 28 C 80 20 86 13 91 9 C 87 19 82 27 77 32 Z" fill="#ffffff" opacity="0.45"/>
    ${tier >= 4 ? `<path d="M72 28 C 78 20 86 12 92 8" stroke="url(#${ids.gold})" stroke-width="1.6" fill="none"/>` : ""}
    <!-- حلقة ذهبية -->
    <path d="M64 32 L74 42" stroke="url(#${ids.gold})" stroke-width="4" stroke-linecap="round"/>
    ${gemShape(tier, ids, 69, 37, tier >= 4 ? 2.6 : 2)}
    <!-- نهاية القناة -->
    <circle cx="15" cy="101" r="4.4" fill="url(#${ids.gold})" stroke="#7a5312" stroke-width="1"/>
    ${tier >= 5 ? `<path d="M12 98 L15 94 L18 98" fill="none" stroke="#fff3c4" stroke-width="1.1"/>` : ""}
    ${tier >= 3 ? `<path d="M42 70 L56 84 L52 88 L38 74 Z" fill="url(#${ids.gold})" opacity="0.9"/>` : ""}`;
}

/* ═══════════════════════ 4) السيف الدمشقي (w4) ═══════════════════════ */

function drawDamascus(tier, ids) {
  const waves = tier >= 2
    ? `<g opacity="0.55" stroke="#7d8892" stroke-width="0.8" fill="none">
         <path d="M36 82 C 50 68 62 48 74 26"/>
         <path d="M40 85 C 54 70 66 50 78 28"/>
       </g>`
    : "";
  return `
    <path d="M28 94 L12 106" stroke="url(#${ids.grip})" stroke-width="8.5" stroke-linecap="round"/>
    <path d="M28 94 L12 106" stroke="#c9a24a" stroke-width="1" stroke-dasharray="2 3" opacity="0.8"/>
    <!-- نصل عريض -->
    <path d="M34 88 C 52 72 68 46 86 12 C 80 40 64 68 48 92 Z" fill="url(#${ids.steel})" stroke="#5d6b74" stroke-width="0.9"/>
    ${waves}
    <path d="M36 89 C 54 73 70 47 86 12 C 80 42 66 68 50 91 Z" fill="#ffffff" opacity="${tier >= 3 ? 0.4 : 0.24}"/>
    ${tier >= 3 ? `<path d="M34 88 C 52 72 68 46 86 12" stroke="url(#${ids.gold})" stroke-width="2.4" fill="none"/>` : ""}
    <!-- حارس مجنّح -->
    <path d="M12 76 C 4 68 4 58 10 52 C 12 60 18 66 24 70 Z" fill="url(#${ids.gold})" stroke="#7a5312" stroke-width="1"/>
    <path d="M44 96 C 52 102 62 102 70 96 C 62 99 52 99 44 96 Z" fill="url(#${ids.gold})" stroke="#7a5312" stroke-width="1"/>
    <path d="M16 78 L46 100 L42 104 L12 82 Z" fill="url(#${ids.gold})" stroke="#7a5312" stroke-width="1"/>
    ${gemShape(tier, ids, 29, 91, tier >= 4 ? 3 : 2.4)}
    <circle cx="11" cy="108" r="5" fill="url(#${ids.gold})" stroke="#7a5312" stroke-width="1"/>
    ${tier >= 5 ? `<path d="M7 105 L9 100 L11 105 L13 100 L15 105" fill="none" stroke="#fff3c4" stroke-width="1.2"/>` : ""}`;
}

/* ═══════════════════════ 5) القوس الناري (w5) ═══════════════════════ */

function drawFireBow(tier, ids) {
  const t = Math.max(tier, 2);
  return `
    <path d="M26 14 C 6 42 6 70 28 98" fill="none" stroke="#6d2a10" stroke-width="8" stroke-linecap="round"/>
    <path d="M26 14 C 6 42 6 70 28 98" fill="none" stroke="#ff9a3c" stroke-width="3" stroke-linecap="round" opacity="0.9"/>
    <path d="M26 14 C 10 42 10 68 28 98" fill="none" stroke="#ffe08a" stroke-width="1.1" opacity="0.8"/>
    <!-- ألسنة لهب -->
    <path d="M26 14 C 16 6 22 -2 30 4 C 36 -4 46 6 36 16 Z" fill="#ff8a3d" opacity="0.95"/>
    <path d="M28 98 C 18 106 24 112 32 106 C 38 114 48 104 38 96 Z" fill="#ff7a2d" opacity="0.95"/>
    <path d="M26 14 C 20 10 24 5 30 9 C 34 4 40 10 33 16 Z" fill="#ffe08a"/>
    <path d="M28 98 C 22 102 26 107 32 103 C 36 108 42 102 35 97 Z" fill="#ffe08a"/>
    <!-- الوتر -->
    <path d="M26 14 C 46 54 46 60 28 98" fill="none" stroke="#ffe9b8" stroke-width="1.1" opacity="0.8"/>
    <!-- المقبض -->
    <path d="M35 46 L47 57" stroke="url(#${ids.grip})" stroke-width="9" stroke-linecap="round"/>
    <path d="M33 44 L49 59" stroke="url(#${ids.gold})" stroke-width="2.2" stroke-linecap="round"/>
    ${gemShape(tier, ids, 41, 51, 3)}
    <!-- ريشة نارية -->
    <path d="M48 28 L90 12 L64 46 Z" fill="url(#${ids.steel})" stroke="#7a3a1a" stroke-width="0.9"/>
    <path d="M52 32 L84 16 L64 42 Z" fill="#ffd06a" opacity="0.75"/>
    ${tier >= 4 ? `<path d="M48 28 L90 12 L64 46 Z" fill="none" stroke="url(#${ids.gold})" stroke-width="1.8"/>` : ""}
    <g opacity="0.75">
      <circle cx="58" cy="22" r="1.6" fill="#ffe9b8"/>
      <circle cx="70" cy="34" r="1.3" fill="#ffe9b8"/>
      <circle cx="52" cy="38" r="1.1" fill="#ffe9b8"/>
    </g>`;
}

/* ═══════════════════════ 6) فأس المعركة (w6) ═══════════════════════ */

function drawAxe(tier, ids) {
  return `
    <path d="M18 100 L76 24" stroke="#5a3418" stroke-width="7" stroke-linecap="round"/>
    <path d="M18 100 L76 24" stroke="#a5713c" stroke-width="2.2" stroke-linecap="round" opacity="0.7"/>
    ${tier >= 3 ? `<path d="M22 96 L72 28" stroke="url(#${ids.gold})" stroke-width="1.1" stroke-dasharray="3 5"/>` : ""}
    <!-- رأس الفأس -->
    <path d="M64 12 C 82 14 92 30 88 44 C 80 34 72 30 62 30 Z" fill="url(#${ids.steel})" stroke="#5d6b74" stroke-width="0.9"/>
    <path d="M66 15 C 80 18 87 30 85 40 C 78 32 72 29 64 28 Z" fill="#ffffff" opacity="0.4"/>
    ${tier >= 2 ? `<path d="M68 20 C 78 24 84 32 85 40" stroke="#6d7a84" stroke-width="1" fill="none" opacity="0.7"/>` : ""}
    ${tier >= 4 ? `<path d="M64 12 C 82 14 92 30 88 44" stroke="url(#${ids.gold})" stroke-width="1.8" fill="none"/>` : ""}
    <!-- جِراب ذهبي -->
    <ellipse cx="66" cy="34" rx="7" ry="9" fill="url(#${ids.gold})" stroke="#7a5312" stroke-width="1" transform="rotate(35 66 34)"/>
    ${gemShape(tier, ids, 66, 34, 2.6)}
    <!-- نهاية -->
    <circle cx="17" cy="101" r="4.6" fill="url(#${ids.gold})" stroke="#7a5312" stroke-width="1"/>
    ${tier >= 5 ? `<path d="M14 98 L17 93 L20 98" fill="none" stroke="#fff3c4" stroke-width="1.2"/>` : ""}`;
}

/* ═══════════════════════ المُصدِّر العام ═══════════════════════ */

const DRAWERS = {
  w1: drawScimitar,
  w2: (t, ids) => drawBow(t, ids, false),
  w3: drawSpear,
  w4: drawDamascus,
  w5: drawFireBow,
  w6: drawAxe,
};

/**
 * يرسم السلاح كاملاً كوسم SVG جاهز للحقن في HTML.
 * @param {string} weaponId w1..w6
 * @param {number} level 0..5
 * @param {{size?:number, className?:string}} opts
 */
export function weaponArtSVG(weaponId, level = 0, opts = {}) {
  const tier = weaponTier(level);
  const draw = DRAWERS[weaponId] || drawScimitar;
  const { ids, markup } = defsShared(weaponTierColors(tier));
  const size = opts.size ? ` width="${opts.size}" height="${opts.size}"` : "";
  const cls = opts.className ? ` class="${opts.className}"` : "";
  return `<svg${cls}${size} viewBox="0 0 100 112" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true">
    ${markup}
    ${aura(tier, ids)}
    ${draw(tier, ids)}
    ${sparkles(tier)}
  </svg>`;
}

export function isKnownWeapon(weaponId) {
  return ICON_IDS.includes(weaponId);
}

export default { weaponArtSVG, weaponTier, weaponTierName, weaponTierColors, isKnownWeapon };
