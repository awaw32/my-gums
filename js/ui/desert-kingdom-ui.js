"use strict";

/**
 * ══════════════════════════════════════════════════════════════════
 *  واجهات ملك الصحراء الكبرى — طبقة العرض
 * ══════════════════════════════════════════════════════════════════
 *
 *  تستبدل هذه الوحدة *بناء* شاشات التنقل الخمس فقط:
 *    أراضي · حرب · الترقية · المرتبة · التحالف
 *  بأسلوب واجهات «ملك البحر» (إطار عاجي/ذهبي، بطاقات مصوّرة،
 *  زر «الدخول» الأصفر، شريط موارد داكن، لوحة مبنى سفلية).
 *
 *  ⚠️ لا تلمس هذه الوحدة أي منطق لعب أو حركة:
 *     pathfinding.js · world-interaction.js · engine.js · main.js
 *  كل ما تفعله هو HTML/CSS + استدعاء الدوال القائمة نفسها
 *  (village.upgrade، economy.spend، enterExtraction، shopBuy...).
 */

import { formatNumber, RESOURCE_TYPES } from "../economy.js";
import { weaponTier, weaponTierName } from "../combat/weapon-art.js";
import { WEAPON_COMBAT_STATS } from "../combat-engine.js";
import { computeLandsGuide } from "./lands-guide.js";
import { computeToday, openTodayPanel } from "./today-panel.js";
import { MENU_ICON_IMG } from "./art-icons.js";
import { needAttr, setNeed } from "./resource-sources.js";
import { SOLDIER_ROLES, UNIT_UNLOCKS, sanitizeFormation } from "../army.js";

const RES_ICON = {
  gold: "🪙",
  cash: "💵",
  gems: "💎",
  hammers: "🔨",
  scrolls: "📜",
  food: "🌾",
  artifacts: "🏺",
  desertGem: "💠",
};

/* ───────────── مفردات مشتركة ───────────── */

function titleBar(text) {
  return `
    <div class="dk-title-bar">
      <span class="dk-title-diamond"></span>
      <span class="dk-title-text">${text}</span>
      <span class="dk-title-diamond"></span>
    </div>`;
}

function resIconHtml(key) {
  const src = RES_IMG[key];
  if (src) return `<img class="dk-res-img" src="${src}" alt="">`;
  return RES_ICON[key] || "•";
}

function costList(cost) {
  return Object.entries(cost || {})
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `<span class="dk-cost-item">${resIconHtml(k)} ${formatNumber(v)}</span>`)
    .join("");
}

function sceneURI(svgInner) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 170" preserveAspectRatio="xMidYMid slice">${svgInner}</svg>`;
  return `url('data:image/svg+xml,${encodeURIComponent(svg)}')`;
}

/**
 * 📐 هندسة الأحواض لكل قرية داخل صورة خلفيتها.
 * القيم نِسَب مئوية من الصورة نفسها، حتى يبقى كل مبنى داخل حوضه على أي مقاس شاشة.
 *   x, y = مركز الحوض (٪)   ·   w, h = مقاس الحوض (٪)
 */
/**
 * 📐 أماكن المنصّات الخمس ثابتة في كل القرى (نِسَب مئوية من لوحة الخلفية 1080×1920، x,y = مركز المنصّة).
 * المنصّات في النصف السفلي (بين 38% و80% من الارتفاع) ليبقى الأعلى فارغًا للعملات والقائمة،
 * والأسفل لشريط الشات والتنقل. كل خلفية تُرسم بمنصّاتها في هذه الأماكن (الدليل:
 * docs/village-plots-guide.png)، فيتغير شكل الخلفية والمباني ولا تتغير الأماكن.
 */
const STANDARD_PLOTS = {
  b1: { x: 50, y: 58.5, w: 40, h: 13 }, // الوسط
  b2: { x: 75, y: 44, w: 40, h: 13 },   // أعلى اليمين
  b3: { x: 25, y: 44, w: 40, h: 13 },   // أعلى اليسار
  b4: { x: 75, y: 73, w: 40, h: 13 },   // أسفل اليمين
  b5: { x: 25, y: 73, w: 40, h: 13 },   // أسفل اليسار
};
// خلفية الواحة (لوحة صاحب المشروع 11 ديسمبر) منصّاتها أعلى قليلًا من الأماكن الموحّدة: مقيسة بالبكسل
const WADI_PLOTS = {
  b1: { x: 50.0, y: 57.0, w: 41, h: 12.6 }, // الوسط (بين الجسرين)
  b2: { x: 75.2, y: 41.0, w: 41, h: 12.6 }, // أعلى اليمين
  b3: { x: 24.5, y: 37.0, w: 41, h: 12.6 }, // أعلى اليسار
  b4: { x: 75.4, y: 72.5, w: 41, h: 12.6 }, // أسفل اليمين
  b5: { x: 24.6, y: 69.6, w: 41, h: 12.6 }, // أسفل اليسار
};
const VILLAGE_PLOT_GEOM = {
  wadi: WADI_PLOTS,
  palace_ruins: STANDARD_PLOTS,
  mountain: STANDARD_PLOTS,
  plains: STANDARD_PLOTS,
  throne: STANDARD_PLOTS,
};

// حجم الرسم الفعلي لمنصّة: الأصغر بين ارتفاعها وعرضها (اللوحة 1080×1920، والصور مربعة تقريبًا)
const plotArtSize = (g) => Math.min(g.h, g.w * (1080 / 1920));

// حجم المبنى من عرض المنصّة (وسيطها في القرية × 0.62): يملأ وسطها بهامش حوله في كل القرى
function uniformArtH(plots) {
  const ws = Object.values(plots).map((g) => g.w).sort((a, b) => a - b);
  if (!ws.length) return 13;
  const mid = ws.length >> 1;
  const median = ws.length % 2 ? ws[mid] : (ws[mid - 1] + ws[mid]) / 2;
  return median * (1080 / 1920) * 0.62;
}

/** يضبط لوحة الخريطة على مقاس المساحة المتاحة تماماً (بلا قصّ ولا فراغ) */
function layoutLandsCanvas() {
  const stage = document.getElementById("dk-lands-stage");
  const canvas = document.getElementById("dk-lands-canvas");
  if (!stage || !canvas) return;
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  if (!w || !h) return;
  // cover: نملأ المساحة بالكامل مع الحفاظ على نسبة صورة الخلفية 1080×1920
  const s = Math.max(w / 1080, h / 1920);
  const cw = Math.round(1080 * s);
  const ch = Math.round(1920 * s);
  canvas.style.width = cw + "px";
  canvas.style.height = ch + "px";
  canvas.style.left = Math.round((w - cw) / 2) + "px";
  canvas.style.top = Math.round((h - ch) / 2) + "px";
  nudgeLandsBuildings();
}

/**
 * شرائح المهام تعوم فوق الخريطة، فكانت تغطي اسمَي الصف العلوي من المباني
 * (مخزن الموارد / مخيم الجنود) فيظهر الاسم مقصوصاً من الأعلى. نُزيح المبنى
 * المتعارض للأسفل بمقدار الفرق (بحد أقصى 24px) — إزاحة لا تُدرك بصرياً
 * وتحفظ الاسم كاملاً. تُستدعى بعد كل تخطيط أو إعادة رسم أو طيّ للأيقونات.
 */
function nudgeLandsBuildings() {
  const hud = document.getElementById("dk-hud-block");
  const box = document.getElementById("lands-buildings");
  if (!hud || !box) return;
  const hidden = hud.classList.contains("dk-collapsed");
  const hudBottom = hidden ? 0 : hud.getBoundingClientRect().bottom;
  box.querySelectorAll(".dk-building").forEach((el) => {
    el.style.setProperty("--dk-nudge-y", "0px");
    if (hidden || !hudBottom) return;
    const plate = el.querySelector(".dk-b-plate");
    if (!plate) return;
    const top = plate.getBoundingClientRect().top;
    if (!top) return;
    const dy = Math.max(0, Math.min(24, Math.ceil(hudBottom + 6 - top)));
    if (dy > 0) el.style.setProperty("--dk-nudge-y", dy + "px");
  });
}
/* ══════════════════════════════════════════════════════════════════
 *  💰 المحفظة — كل عملة مستخدمة فعلاً في اللعبة، ومكانها الواحد
 * ══════════════════════════════════════════════════════════════════
 *  كانت water و salt مذكورتين هنا كـ«بلا أي مسار لعب»؛ الآن لهما مسار
 *  كامل: مضخة الماء تنتج الماء، والتحلية تحوّله ملحًا، والملح يدخل في
 *  وصفات التدبير/التنقية، واحتلال الواحة يتكلف ماءً.
 */
const WALLET_GROUPS = [
  {
    title: "العملات الأساسية",
    keys: ["cash", "gold", "gems", "food"],
  },
  {
    title: "موارد الترقية النادرة",
    keys: ["hammers", "scrolls", "desertGem", "artifacts"],
  },
  {
    title: "موارد الحياة والصناعة",
    keys: ["water", "salt", "leather", "copper", "herbs"],
  },
];

/** أين تُكتسب وتُنفَق كل عملة — مُستخرَج من مواضع الإنفاق الحقيقية في الكود */
const RES_NOTES = {
  cash: { earn: "مكافآت الحرب · المهام · الصناديق", spend: "ترقية المباني · الأبحاث · الأسلحة" },
  gold: { earn: "الموارد · الحرب · الترقية اليومية", spend: "ترقية المباني · الأراضي · الأبحاث" },
  gems: { earn: "المهام · الإنجازات · الشراء", spend: "تسريع · نجوم الأسلحة · نقل القرية" },
  food: { earn: "مزرعة الطعام في القرى", spend: "تغذية الجيش · الترقيات" },
  hammers: { earn: "المهام · الصناديق · القصة", spend: "ترقية المباني فوراً" },
  scrolls: { earn: "المهام · القصة · السباق", spend: "أبحاث المعرفة · تسريع" },
  desertGem: { earn: "الحرب · الصناديق النادرة", spend: "الأبحاث · نجوم الأسلحة" },
  artifacts: { earn: "الصناديق · الأحداث", spend: "الأسلحة · السوق" },
  // 🐺 مصدر حقيقي: قتل الذئاب/العقارب/اللصوص + إنتاج مخيم الجنود
  leather: { earn: "قتل الذئاب والعقارب · مخيم الجنود", spend: "وصفة تدبير الجلود" },
  // ⛏️ مصدر حقيقي: قتل وحوش الجبل + منجم الذهب
  copper: { earn: "وحوش الجبل · منجم الذهب", spend: "وصفة تنقية النحاس" },
  // 🌿 مصدر حقيقي: الواحات المحتلة (نمو تلقائي) + قتل الصيادين
  herbs: { earn: "الواحات المحتلة · الصيادين", spend: "الباندج · جرعة العلاج" },
  water: { earn: "مضخة الماء (مبنى القرية) · الواحة", spend: "احتلال الواحات · تحلية الملح" },
  salt: { earn: "تحلية الماء (10 💧 → 2 🧂)", spend: "تدبير الجلود · تنقية النحاس" },
};

/** صور العملات الحقيقية (نفس المستخدمة في الشريط العلوي) */
const RES_IMG = {
  cash: "assets/images/resources/money_32.png",
  gold: "assets/images/resources/gold_32.png",
  gems: "assets/images/resources/gems_32.png",
  food: "assets/images/resources/food_32.png",
  hammers: "assets/images/resources/hammers_32.png",
  scrolls: "assets/images/resources/scrolls_32.png",
  artifacts: "assets/images/resources/artifacts_32.png",
  desertGem: "assets/images/resources/desertgem_32.png",
  leather: "assets/images/resources/leather_32.png",
  copper: "assets/images/resources/copper_32.png",
  herbs: "assets/images/resources/herbs_32.png",
  water: "assets/images/resources/water_32.png",
  salt: "assets/images/resources/salt_32.png",
};
function walletValue(eco, key) {
  const v = eco ? eco[key] : 0;
  return formatNumber(Number(v) || 0);
}

function renderWalletBody(ui) {
  const eco = ui && ui.economy;
  return WALLET_GROUPS.map((g) => {
    const cards = g.keys
      .filter((k) => RESOURCE_TYPES[k])
      .map((k) => {
        const meta = RESOURCE_TYPES[k];
        const note = RES_NOTES[k] || { earn: "—", spend: "—" };
        return `
          <div class="dk-wallet-card" data-res="${k}">
            <div class="dk-wallet-ico" style="--rc:${meta.color}">${RES_IMG[k] ? `<img src="${RES_IMG[k]}" alt="" loading="lazy">` : meta.icon}</div>
            <div class="dk-wallet-main">
              <div class="dk-wallet-name">${meta.name}</div>
              <div class="dk-wallet-flow">
                <span class="up">▲ ${note.earn}</span>
                <span class="down">▼ ${note.spend}</span>
              </div>
            </div>
            <div class="dk-wallet-val">${walletValue(eco, k)}</div>
          </div>`;
      })
      .join("");
    return `<div class="dk-wallet-group"><div class="dk-wallet-title">${g.title}</div>${cards}</div>`;
  }).join("");
}

function openWallet(ui) {
  let sheet = document.getElementById("dk-wallet-sheet");
  if (!sheet) {
    sheet = document.createElement("div");
    sheet.id = "dk-wallet-sheet";
    sheet.className = "dk-wallet-sheet";
    sheet.innerHTML = `
      <div class="dk-wallet-panel">
        <div class="dk-wallet-head">
          <span>💰 المحفظة والمخزون المالي</span>
          <button type="button" class="dk-wallet-x" aria-label="إغلاق">✕</button>
        </div>
        <div class="dk-wallet-body" id="dk-wallet-body"></div>
        <div class="dk-wallet-foot" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span>كل عملة هنا لها مصدر ومصروف فعليان في اللعب</span>
          <button type="button" id="dk-logout-btn" class="dk-btn-ghost" style="padding:4px 10px;font-size:0.75rem;">🚪 خروج</button>
        </div>
      </div>`;
    document.body.appendChild(sheet);
    sheet.querySelector(".dk-wallet-x").addEventListener("click", () => closeWallet());
    const logoutBtn = sheet.querySelector("#dk-logout-btn");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", () => {
        if (typeof window.dkLogout === "function") window.dkLogout();
      });
    }
    sheet.addEventListener("click", (e) => {
      if (e.target === sheet) closeWallet();
    });
  }
  sheet.querySelector("#dk-wallet-body").innerHTML = renderWalletBody(ui);
  sheet.classList.add("is-open");
}

/**
 * 💪 تفصيل «من أين قوتك» — يُعرض داخل المحفظة فقط (الشريط العلوي يبقى صفّين)
 * يعتمد على power-score.js الذي أصبح المصدر الوحيد لقيمة القوة.
 */
function renderPowerBreakdown(_ui) {
  const w = window;
  const score = w._powerBreakdown;
  if (!score || !score.components) return "";
  const rows = score.components
    .filter((c) => c.points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, 7)
    .map((c) => {
      const pct = score.total > 0 ? Math.round((c.points / score.total) * 100) : 0;
      return `
        <div class="dk-pw-row">
          <span class="dk-pw-ico">${c.icon || "•"}</span>
          <span class="dk-pw-name">${c.label}</span>
          <span class="dk-pw-bar"><i style="width:${pct}%"></i></span>
          <span class="dk-pw-val">${formatNumber(c.points)}</span>
        </div>`;
    })
    .join("");
  const penalty = score.multiplier < 1
    ? `<div class="dk-pw-note">⚠️ عقوبة PvP: قوتك ×${score.multiplier.toFixed(2)} — تتعافى تدريجيًا</div>`
    : "";
  return `
    <div class="dk-pw-head">💪 قوتك — ${formatNumber(score.total)} <span>UPS</span></div>
    ${rows}
    ${penalty}`;
}

function closeWallet() {
  const s = document.getElementById("dk-wallet-sheet");
  if (s) s.classList.remove("is-open");
}

/** تحديث لوحة «من أين قوتك» دون إعادة فتح المحفظة (يناديها main.js) */
window._refreshWalletPower = (ui) => {
  const el = document.getElementById("dk-wallet-power");
  if (el) el.innerHTML = renderPowerBreakdown(ui);
};

/** يزرع زر المحفظة في شريط الموارد العلوي (مرة واحدة) */
function mountWalletButton(ui) {
  const bar =
    document.querySelector("#top-bar .top-row-primary") ||
    document.getElementById("top-bar");
  if (!bar || document.getElementById("dk-wallet-btn")) return;
  const btn = document.createElement("button");
  btn.id = "dk-wallet-btn";
  btn.type = "button";
  btn.className = "dk-wallet-btn";
  btn.title = "المحفظة — كل العملات";
  btn.setAttribute("aria-label", "المحفظة");
  btn.innerHTML = `<span class="dk-wallet-bag">💰</span>`;
  btn.addEventListener("click", () => {
    if (document.getElementById("dk-wallet-sheet")?.classList.contains("is-open")) closeWallet();
    else openWallet(ui);
  });
  bar.appendChild(btn);
}
/** مشاهد أنماط الحرب، مرسومة بنفس لوحة اللعبة */
const SCENES = {
  extraction: sceneURI(`
    <defs>
      <linearGradient id="s1" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#ffd08a"/><stop offset="45%" stop-color="#f2a04a"/>
        <stop offset="100%" stop-color="#c9713a"/>
      </linearGradient>
    </defs>
    <rect width="320" height="170" fill="url(#s1)"/>
    <circle cx="248" cy="46" r="26" fill="#fff2c4" opacity="0.85"/>
    <path d="M0 118 C60 100 110 132 170 118 C230 104 275 128 320 116 L320 170 L0 170 Z" fill="#b9783c"/>
    <path d="M0 138 C70 122 120 148 190 136 C250 126 290 144 320 136 L320 170 L0 170 Z" fill="#8f5525"/>
    <g fill="#5a3418" opacity="0.9">
      <path d="M120 106 l14 0 l-2 -10 l-3 0 l0 -6 l-4 0 l0 6 l-3 0 z"/>
      <path d="M96 112 l12 0 l-2 -9 l-2 0 l0 -5 l-4 0 l0 5 l-2 0 z"/>
    </g>
    <g fill="#6b4a24">
      <rect x="60" y="96" width="26" height="16" rx="3"/>
      <path d="M60 96 q13 -12 26 0 z" fill="#8a5b25"/>
    </g>
    <g fill="#ffe08a">
      <circle cx="74" cy="92" r="3"/><circle cx="82" cy="88" r="2.2"/><circle cx="66" cy="86" r="2"/>
    </g>`),
  horde: sceneURI(`
    <defs>
      <linearGradient id="s2" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#7d2b23"/><stop offset="50%" stop-color="#c25a2c"/>
        <stop offset="100%" stop-color="#e08a44"/>
      </linearGradient>
    </defs>
    <rect width="320" height="170" fill="url(#s2)"/>
    <circle cx="96" cy="52" r="22" fill="#ffd9a0" opacity="0.55"/>
    <path d="M0 0 L70 0 L48 170 L0 170 Z" fill="#4a1f18" opacity="0.85"/>
    <path d="M320 0 L250 0 L276 170 L320 170 Z" fill="#4a1f18" opacity="0.85"/>
    <path d="M0 132 C60 118 120 144 180 130 C240 118 290 138 320 130 L320 170 L0 170 Z" fill="#8a4425"/>
    <g stroke="#3a1a12" stroke-width="3" stroke-linecap="round">
      <path d="M120 126 L128 96"/><path d="M150 130 L158 100"/><path d="M186 128 L194 98"/><path d="M214 132 L222 104"/>
    </g>
    <g fill="#2c120d">
      <circle cx="128" cy="92" r="4"/><circle cx="158" cy="96" r="4"/><circle cx="194" cy="94" r="4"/><circle cx="222" cy="100" r="4"/>
      <path d="M118 140 q10 -14 20 0 z"/><path d="M148 144 q10 -14 20 0 z"/><path d="M184 142 q10 -14 20 0 z"/>
    </g>`),
  cave: sceneURI(`
    <defs>
      <linearGradient id="s3" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#2b2233"/><stop offset="60%" stop-color="#4a2c22"/>
        <stop offset="100%" stop-color="#1b1210"/>
      </linearGradient>
      <radialGradient id="f3" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0%" stop-color="#ffb347" stop-opacity="0.9"/>
        <stop offset="100%" stop-color="#ffb347" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="320" height="170" fill="url(#s3)"/>
    <path d="M0 0 L0 170 L46 170 C60 120 60 60 30 0 Z" fill="#140e0c"/>
    <path d="M320 0 L320 170 L268 170 C256 118 258 58 288 0 Z" fill="#140e0c"/>
    <path d="M92 170 C96 118 130 92 160 92 C192 92 226 118 230 170 Z" fill="#0d0908"/>
    <ellipse cx="118" cy="120" rx="42" ry="42" fill="url(#f3)"/>
    <ellipse cx="212" cy="118" rx="38" ry="38" fill="url(#f3)"/>
    <g fill="#ffe08a">
      <circle cx="118" cy="116" r="4"/><circle cx="212" cy="114" r="3.6"/>
    </g>
    <g fill="#5ee0d8" opacity="0.9">
      <path d="M150 150 l6 -14 l6 14 z"/><path d="M172 152 l5 -11 l5 11 z"/>
    </g>`),
  royale: sceneURI(`
    <defs>
      <linearGradient id="s4" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#3b1d3f"/><stop offset="55%" stop-color="#a8462e"/>
        <stop offset="100%" stop-color="#e2a35a"/>
      </linearGradient>
    </defs>
    <rect width="320" height="170" fill="url(#s4)"/>
    <ellipse cx="160" cy="132" rx="150" ry="40" fill="#c0392b" opacity="0.28"/>
    <ellipse cx="160" cy="132" rx="96" ry="26" fill="none" stroke="#ffd36b" stroke-width="3" stroke-dasharray="8 6"/>
    <path d="M0 140 C70 126 120 150 190 138 C250 128 290 146 320 138 L320 170 L0 170 Z" fill="#8f5525"/>
    <g fill="#2c120d">
      <path d="M126 128 l6 -22 l6 22 z"/><circle cx="132" cy="102" r="4"/>
      <path d="M182 130 l6 -22 l6 22 z"/><circle cx="188" cy="104" r="4"/>
      <path d="M154 124 l6 -24 l6 24 z"/><circle cx="160" cy="96" r="4.4"/>
    </g>
    <g fill="#ffe08a"><path d="M150 84 l4 -8 l3 6 l3 -6 l4 8 z"/></g>`),
};

/* ══════════════════════════════════════════════════════════════════
   1) شاشة أراضي — خريطة + شرائح مهام + مباني ثابتة + لوحة سفلية
   ══════════════════════════════════════════════════════════════════ */

function buildLandsScreen() {
  const div = document.createElement("div");
  div.className = "lands-page dk-lands";
  div.innerHTML = `
    <div class="dk-lands-vignette"></div>



    <div class="dk-hud-block" id="dk-hud-block">
      <div class="dk-icon-row" id="dk-icon-row"></div>
    </div>


    <div class="dk-lands-stage" id="dk-lands-stage">
      <div class="dk-lands-canvas" id="dk-lands-canvas">
        <div class="dk-lands-bg" id="lands-bg"></div>
        <div class="dk-lands-vignette"></div>
        <div id="lands-buildings" class="dk-lands-buildings"></div>
      </div>
    </div>

    <!-- القرية في الوسط وزر القائمة على يسارها -->
    <div class="dk-village-row">
      <div id="lands-village-info" class="dk-village-pill"></div>
      <button class="dk-hud-toggle" id="dk-hud-toggle" type="button" aria-expanded="true" title="إخفاء/إظهار الأيقونات">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <path d="M6 15 L12 9 L18 15" fill="none" stroke="currentColor" stroke-width="2.6"
          stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <span class="dk-hud-toggle-label">القائمة</span>
      <span class="dk-hud-toggle-dot dk-hidden"></span>
    </button>
    </div>

    <!-- 🧭 «ماذا تبقّى لك»: خطوات القرية بالترتيب، تحت شريط العملات -->
    <div class="dk-guide" id="dk-guide" aria-label="ماذا تبقّى لك"></div>

    <!-- 💬 آخر رسالة في الشات (عام، تحالف، خاص) فوق أزرار التنقل -->
    <button type="button" class="dk-chat-strip" id="dk-chat-strip" aria-label="الشات"></button>
    <button id="lands-next-village-btn" class="dk-cta dk-hidden" style="position:relative;z-index:6;align-self:center;margin:6px 0 8px"></button>
    <div id="lands-toast" class="dk-toast hidden"></div>
  `;
  return div;
}

/**
 * كل عناصر القائمة المنسدلة — استُوعبت من القائمة القديمة (☰) بعد إزالتها.
 * `id`   → شاشة تُفتح مباشرة عبر ui.showScreen.
 * `proxy` → زر وظيفي قائم (يُشغَّل بالنقر عليه) حفاظاً على ربطه في main.js.
 * أُسقطت العناصر بلا معنى في القصة: المظاهر · إحصائياتي · العب مع صديق.
 */
// نقطة التنبيه تظهر فقط حين يوجد فعلًا ما يُستلم أو يُتابع (كانت ثابتة دائمًا)
function hasClaimableAchievement(ui) {
  const all = ui.achievements?.getAll?.() || [];
  return all.some(a => a.completed && !a.claimed);
}
function hasDailyReward(ui) {
  const dl = ui.dailyLogin;
  return !!dl && dl.lastClaimDate !== new Date().toDateString();
}
function hasActiveEvent(ui) {
  return (ui.events?.getActiveEvents?.() || []).length > 0;
}

// minLevel: الأيقونة تظهر حين تصبح مفيدة (فتح تدريجي) بدل 11 أيقونة من اليوم الأول.
// عند ظهورها أول مرة تحمل شارة «جديد» حتى يفتحها اللاعب.
const QUICK_LINKS = [
  { action: openTodayPanel, key: "today", icon: "📅", label: "اليوم", dot: (ui) => computeToday(ui).hasReady, minLevel: 2 },
  { id: "quests", icon: "📜", label: "المهام" },
  // 🎟️🐉⚔️📖 مركز الأحداث (js/ui/retention-ui.js) — النقطة من ملخص الخادم
  { action: () => window._retentionUI?.open("season"), key: "season_pass", icon: "🎟️", label: "الموسم", dot: () => !!window._retentionUI?.summary?.seasonClaimable, minLevel: 2 },
  { action: () => window._retentionUI?.open("boss"), key: "world_boss", icon: "🐉", label: "الزعيم", dot: () => { const s = window._retentionUI?.summary || {}; return !!(s.bossAttacks || s.bossPending); }, minLevel: 3 },
  { action: () => window._retentionUI?.open("album"), key: "album", icon: "📖", label: "الألبوم", dot: () => !!window._retentionUI?.summary?.albumClaimable, minLevel: 3 },
  { action: () => window._retentionUI?.open("tribe"), key: "tribe_war", icon: "⚔️", label: "حرب القبائل", dot: () => !!window._retentionUI?.summary?.tribePending, minLevel: 5 },
  { proxy: "hero-toggle-btn", icon: "🦸", label: "البطل" },
  { id: "inventory", icon: "📦", label: "المخزون" },
  { id: "daily", icon: "🏛️", label: "مجلس الشيوخ", dot: hasDailyReward },
  { id: "achievements", icon: "🏆", label: "الإنجازات", dot: hasClaimableAchievement, minLevel: 3 },
  { id: "progression_guide", icon: "🧭", label: "دليل التطور", minLevel: 4 },
  { id: "events_panel", icon: "🎊", label: "الأحداث", dot: hasActiveEvent, minLevel: 5 },
  { id: "market", icon: "🏪", label: "السوق", minLevel: 6 },
  { id: "oases", icon: "🌴", label: "الواحات", minLevel: 8 },
  { id: "prestige_panel", icon: "🔄", label: "إعادة الميلاد", dot: (ui) => !!ui.prestige?.canPrestige, minLevel: 90,
    show: (ui) => (ui.prestige?.level || 0) > 0 },
  { id: "settings", icon: "⚙️", label: "الإعدادات" },
];

const SEEN_KEY = "dk_icons_seen";
function seenIcons() {
  try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || "[]")); } catch { return new Set(); }
}
function markIconSeen(key) {
  const s = seenIcons();
  if (s.has(key)) return;
  s.add(key);
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...s])); } catch { /* بلا تخزين */ }
}
const linkKey = (l) => l.id || l.proxy || l.key;

/** أسماء الأيقونات التي تُفتح عند هذا المستوى بالضبط (لإشعار «فُتح») */
export function iconsUnlockedAt(level) {
  return QUICK_LINKS.filter((l) => l.minLevel === level).map((l) => `${l.icon} ${l.label}`);
}

/** الأيقونات المفتوحة الآن (تُصدَّر للاختبار) */
export function visibleQuickLinks(ui) {
  const lvl = Number(ui?.economy?.level) || 1;
  return QUICK_LINKS.filter((l) => !l.minLevel || lvl >= l.minLevel || (l.show && l.show(ui)));
}

function renderQuickLinks(ui) {
  const row = document.getElementById("dk-icon-row");
  if (!row) return;
  const links = visibleQuickLinks(ui);
  const seen = seenIcons();
  // أول تشغيل: كل ما يظهر الآن يُعدّ مرئيًا (الشارة للأيقونات التي تُفتح لاحقًا فقط)
  if (!localStorage.getItem(SEEN_KEY)) {
    links.forEach((l) => seen.add(linkKey(l)));
    try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seen])); } catch { /* بلا تخزين */ }
  }
  let anyDot = false;
  row.innerHTML = links.map((l, i) => {
    const dot = typeof l.dot === "function" && l.dot(ui);
    const isNew = !seen.has(linkKey(l));
    if (dot || isNew) anyDot = true;
    return `
    <button class="dk-icon-btn" type="button" data-idx="${i}">
      <span class="dk-icon-frame">${MENU_ICON_IMG[l.key || l.id || l.proxy] ? `<img class="dk-icon-img dk-icon-art" src="${MENU_ICON_IMG[l.key || l.id || l.proxy]}" alt="" draggable="false">` : l.icon}</span>
      ${dot ? `<span class="dk-icon-dot"></span>` : ""}
      ${isNew ? `<span class="dk-icon-new">جديد</span>` : ""}
      <span class="dk-icon-label">${l.label}</span>
    </button>`;
  }).join("");
  document.querySelector(".dk-hud-toggle-dot")?.classList.toggle("dk-hidden", !anyDot);

  row.querySelectorAll(".dk-icon-btn").forEach(btn => {
    const link = links[Number(btn.dataset.idx)];
    btn.addEventListener("click", () => {
      markIconSeen(linkKey(link));
      btn.querySelector(".dk-icon-new")?.remove();
      if (link.id) ui.showScreen(link.id);
      else if (link.action) link.action(ui);
      else if (link.proxy) document.getElementById(link.proxy)?.click();
    });
  });
}
/**
 * 🧭 «ماذا تبقّى لك» — حتى 3 مربعات متسلسلة (بناء ← ترقية ← انتقال) من
 * js/ui/lands-guide.js. المربع الذي تحققت شروطه يختفي، والخطوة الحالية مميزة.
 */
function renderMissionChips(ui) {
  const row = document.getElementById("dk-guide");
  if (!row || !ui.village) return;
  row._ui = ui;
  const steps = computeLandsGuide({ village: ui.village, economy: ui.economy, storyManager: window._storyManager });
  const sig = JSON.stringify(steps);
  if (row._sig === sig) return;
  row._sig = sig;
  row.style.display = steps.length ? "" : "none";
  row.innerHTML = steps.map((c, i) => `
    <button type="button" class="dk-guide-card${i === 0 ? " is-current" : ""}${c.ready ? " is-ready" : ""}${c.locked ? " is-locked" : ""}" data-idx="${i}">
      <span class="dk-guide-step">${c.step}</span>
      <span class="dk-guide-head">
        <span class="dk-guide-icon">${c.icon}</span>
        <span class="dk-guide-title">${c.title}</span>
      </span>
      <span class="dk-guide-need">${c.need}</span>
      <span class="dk-guide-track">
        <span class="dk-guide-fill" style="width:${c.pct}%"></span>
        <span class="dk-guide-val">${c.val}</span>
      </span>
    </button>`).join("");

  row.querySelectorAll(".dk-guide-card").forEach(el => {
    const c = steps[Number(el.dataset.idx)];
    el.addEventListener("click", () => {
      const a = c.action || {};
      if (a.type === "building" && a.id) ui._onLandsBuildingClick(a.id);
      else if (a.type === "upgrade" && a.id) ui._openLandsUpgradeModal(a.id);
      else if (a.type === "campaign") ui.showNotification?.(c.need);
      else if (a.type === "move") {
        const nextBtn = document.getElementById("lands-next-village-btn");
        if (!c.locked && typeof nextBtn?.onclick === "function") nextBtn.onclick();
        else ui.showNotification?.(c.need);
      }
    });
  });
}

// الموارد والقوة تتغير باستمرار (إنتاج المباني، غنائم): تحديث خفيف كل ثانيتين
// ما دامت شاشة أراضي ظاهرة؛ لا يُعاد الرسم إلا إن تغيّر المحتوى فعلًا
if (typeof window !== "undefined" && !window._dkGuideTimer) {
  window._dkGuideTimer = setInterval(() => {
    const row = document.getElementById("dk-guide");
    if (row?._ui && row.offsetParent) renderMissionChips(row._ui);
  }, 2000);
}

function renderLandsBuildings(ui) {
  const container = document.getElementById("lands-buildings");
  if (!container || !ui.village) return;

  const ARROW = `<svg viewBox="0 0 24 28" xmlns="http://www.w3.org/2000/svg">
      <path d="M12 1 L23 13 L16 13 L16 27 L8 27 L8 13 L1 13 Z"
        fill="#ffe08a" stroke="#a76d0e" stroke-width="1.6"/>
    </svg>`;

  container.innerHTML = "";

  for (const b of ui.village.buildings) {
    const st = ui._landsState?.[b.id] || { state: "locked", level: 1 };
    const imgSet = b.img || { empty: "", building: "", built: "" };
    const isBuilt = st.state === "built";
    const isLocked = st.state === "locked";
    const canUp = isBuilt && b.level < b.maxLevel && b.canUpgrade(ui.economy);
    const pct = isBuilt ? Math.min(100, Math.round((b.level / b.maxLevel) * 100)) : 0;

    let art;
    const isConstructing = st.state === "building" || b.state === "building";
    if (isBuilt && !isConstructing) {
      art = imgSet.built
        ? `<img src="${imgSet.built}" alt="${b.name}" loading="lazy" onerror="this.style.display='none'">`
        : `<div class="dk-b-empty">${b.icon || "🏛️"}</div>`;
    } else if (isConstructing) {
      const secs = Math.max(1, Math.ceil(b.constructTimer || 10));
      art = `
        <img class="dk-b-construct-img" src="assets/images/building-construction.png" alt="${b.name}" loading="lazy" onerror="this.style.display='none'">
        <div class="dk-b-dust" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
        <span class="dk-b-timer">⏱️ ${secs}ث</span>`;
    } else {
      // مبنى مهدوم مع زر «بناء» واضح بدل المربع الأسود والقفل
      art = `
        <img class="dk-b-ruin-img" src="assets/images/building-ruins.png" alt="${b.name}" loading="lazy" onerror="this.style.display='none'">
        <span class="dk-b-build-pill">بناء</span>`;
    }

    const villagePlots = VILLAGE_PLOT_GEOM[ui.village.currentVillageId] || {};
    const g = villagePlots[b.id] || { x: 100 - (b.x ?? 50), y: b.y ?? 50, w: 34, h: 13 };
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "dk-building"
      + (isLocked ? " dk-building-ruin" : "")
      + (isConstructing ? " dk-building-constructing" : "");
    btn.style.left = g.x + "%";
    btn.style.top = g.y + "%";
    btn.style.width = g.w + "%";
    btn.style.height = g.h + "%";
    // كل مباني القرية بحجم رسم واحد يتناسب مع منصّاتها، والقاعدة ثابتة على منصّتها
    btn.style.setProperty("--dk-art-scale", (uniformArtH(villagePlots) / plotArtSize(g)).toFixed(3));
    btn.dataset.id = b.id;
    btn.innerHTML = `
      <div class="dk-b-art">
        ${art}
        ${canUp ? `<div class="dk-b-arrow">${ARROW}</div>` : ""}
        ${isBuilt && b.level < b.maxLevel ? `<div class="dk-b-ring" style="--p:${pct}%"></div>` : ""}
      </div>
      <div class="dk-b-plate">
        <span class="dk-b-name">${b.name}</span>
        ${isBuilt ? `<span class="dk-b-level">${b.level}</span>` : ""}
      </div>`;
    btn.addEventListener("click", () => ui._onLandsBuildingClick(b.id));
    container.appendChild(btn);
  }
  // بعد غرس المباني: إزاحة أي اسم يتعارض مع شرائح المهام
  requestAnimationFrame(nudgeLandsBuildings);

  // شريط القرية
  const infoEl = document.getElementById("lands-village-info");
  const villageData = ui.village.currentVillage;
  if (infoEl && villageData) {
    const progress = ui.village.getProgress();
    const vIdx = (ui.village.villages?.findIndex(v => v.id === ui.village.currentVillageId) ?? 0) + 1;
    infoEl.innerHTML = `
      <span class="dk-vp-icon">${villageData.icon || "🏝️"}</span>
      <span>القرية ${vIdx} — ${villageData.name}</span>
      <span class="dk-vp-count">${progress.built}/${progress.total}</span>`;
  }

  const nextBtn = document.getElementById("lands-next-village-btn");
  if (nextBtn) {
    const next = ui.village.nextVillage;
    const isComplete = ui.village.isVillageComplete();
    const storyManager = window._storyManager;
    const allMaxed = ui.village.buildings.length > 0 && ui.village.buildings.every(b => b.level >= (b.maxLevel || 1));
    const isBossDefeated = !storyManager?.isBossPending?.() || !!(storyManager?.currentChapterData && storyManager.bossDefeated?.[storyManager.currentChapterData.id]);
    const bossPending = !allMaxed && !isBossDefeated && !!(storyManager && storyManager.currentChapterData?.village === ui.village.currentVillageId && storyManager.isBossPending());
    const showBtn = !!(next && isComplete);
    nextBtn.classList.toggle("dk-hidden", !showBtn);
    nextBtn.classList.toggle("hidden", !showBtn);

    if (showBtn) {
      const canMove = ui.village.canMoveToNext() && !bossPending;
      let blockMsg = "";
      if (bossPending) {
        const bossName = storyManager.currentBoss?.name || "زعيم الفصل";
        blockMsg = `⚔️ اهزم ${bossName} أولاً`;
      } else if (ui.economy.level < next.levelRequired && !allMaxed) {
        blockMsg = `🔒 يتطلب المستوى ${next.levelRequired}`;
      } else if (!ui.village.canMoveToNext()) {
        const costParts = Object.entries(next.moveCost || {})
          .filter(([, v]) => v > 0)
          .map(([k, v]) => `${RES_ICON[k] || "•"} ${formatNumber(v)}`)
          .join(" + ");
        blockMsg = `🔒 الانتقال (${costParts})`;
      }

      nextBtn.classList.toggle("dk-btn-locked", !canMove);
      nextBtn.textContent = canMove ? `🚀 الانتقال إلى ${next.name}` : blockMsg;
      nextBtn.onclick = () => {
        if (!canMove) {
          ui.showNotification(blockMsg);
          return;
        }
        if (storyManager && storyManager.canCompleteChapter()) storyManager.completeChapter();
        if (ui.village.moveToNext()) {
          ui._landsInitialized = false;
          ui._initLandsPage();
          ui._markDirty?.();
          ui._onSave?.();
          window._onScreenSave?.(true);
          ui.showNotification(`🎉 تم الانتقال إلى ${ui.village.currentVillage.name}!`);
        }
      };
    }
  }

  layoutLandsCanvas();
  bindHudToggle();
  renderMissionChips(ui);
  renderQuickLinks(ui);
  ui._refreshQuickLinkDots = () => renderQuickLinks(ui);
}

/** زر إخفاء/إظهار صفّ الأيقونات وشرائح المهام — يبقى محفوظاً بين الجلسات */
function bindHudToggle() {
  const btn = document.getElementById("dk-hud-toggle");
  const block = document.getElementById("dk-hud-block");
  if (!btn || !block) return;

  const apply = (hidden) => {
    block.classList.toggle("dk-collapsed", hidden);
    btn.classList.toggle("is-collapsed", hidden);
    btn.setAttribute("aria-expanded", String(!hidden));
    layoutLandsCanvas();
  };

  apply(localStorage.getItem("dk_hud_hidden") === "1");

  if (btn._dkBound) return;
  btn._dkBound = true;
  btn.addEventListener("click", () => {
    const next = !block.classList.contains("dk-collapsed");
    apply(next);
    localStorage.setItem("dk_hud_hidden", next ? "1" : "0");
  });
}

if (typeof window !== "undefined" && !window._dkResizeBound) {
  window._dkResizeBound = true;
  window.addEventListener("resize", () => layoutLandsCanvas());
  window.addEventListener("orientationchange", () => setTimeout(layoutLandsCanvas, 250));
}

/* ─────────── لوحة المبنى السفلية ─────────── */

function closeBuildingSheet() {
  const el = document.getElementById("dk-building-sheet");
  if (el) el.remove();
  document.body.style.overflow = "";
  if (window._dkAutoTimer) {
    clearInterval(window._dkAutoTimer);
    window._dkAutoTimer = null;
  }
}

function openBuildingSheet(ui, id) {
  if (!ui.village) return;
  const b = ui.village.buildings.find(x => x.id === id);
  if (!b) return;
  const st = ui._landsState?.[id];
  if (st && st.state !== "built") return;

  closeBuildingSheet();

  const overlay = document.createElement("div");
  overlay.className = "dk-sheet-overlay";
  overlay.id = "dk-building-sheet";
  overlay.innerHTML = `
    <div class="dk-sheet" role="dialog" aria-label="${b.name}">
      <div class="dk-sheet-title">
        <span class="dk-title-diamond"></span>${b.name}<span class="dk-title-diamond"></span>
      </div>
      <div class="dk-sheet-body">
        <div class="dk-sheet-top">
          <div class="dk-level-badge" id="dk-sheet-level">LV${b.level}</div>
          <div class="dk-sheet-name">${b.name}<span class="dk-sheet-desc">${b.description || ""}</span></div>
          <button class="dk-auto-toggle" id="dk-auto-btn" type="button">
            <span class="dk-auto-dot">AUTO</span><span id="dk-auto-label">تعطيل</span>
          </button>
        </div>
        <div class="dk-sheet-mid">
          <div class="dk-sheet-art" id="dk-sheet-art"></div>
          <div class="dk-sheet-stats">
            <div class="dk-stars" id="dk-sheet-stars"></div>
            <div class="dk-up-track">
              <div class="dk-up-fill" id="dk-up-fill"></div>
              <span class="dk-up-gain">+1</span>
            </div>
            <div class="dk-sheet-costs" id="dk-sheet-costs"></div>
          </div>
        </div>
        <div class="dk-sheet-actions">
          <div class="dk-qty" id="dk-qty">
            <button type="button" data-q="10">x10</button>
            <button type="button" data-q="1" class="on">x1</button>
          </div>
          <button class="dk-cta dk-cta-green" id="dk-up-btn" type="button"></button>
        </div>
        <div class="dk-sheet-note dk-hidden" id="dk-sheet-note"></div>
      </div>
    </div>`;
  // ⚠️ تُغرس في body لا داخل .dk-lands: #screen-content يملك z-index:1 فيُنشئ
  // سياق تكديس يحبس كل أبنائه تحته، فكانت اللوحة تظهر خلف شريط التنقل.
  // الإغلاق مضمون عبر closeBuildingSheet() الذي يُستدعى عند كل تنقل.
  document.body.appendChild(overlay);
  document.body.style.overflow = "hidden";

  let qty = 1;
  let auto = false;

  const paint = () => {
    const lvl = b.level;
    const maxed = lvl >= b.maxLevel;
    document.getElementById("dk-sheet-level").textContent = `LV${lvl}`;

    const starsEl = document.getElementById("dk-sheet-stars");
    if (starsEl) {
      const span = Math.max(1, Math.round(b.maxLevel / 5));
      let html = "";
      for (let i = 1; i <= 5; i++) {
        const on = lvl >= i * span || (i === 5 && maxed);
        html += `<span class="${on ? "on" : ""}">★</span>`;
      }
      starsEl.innerHTML = html;
    }

    const fill = document.getElementById("dk-up-fill");
    if (fill) fill.style.width = `${maxed ? 100 : Math.round((lvl / b.maxLevel) * 100)}%`;

    const costs = b.currentUpgradeCost || {};
    const costsEl = document.getElementById("dk-sheet-costs");
    if (costsEl) {
      if (maxed) {
        costsEl.innerHTML = `<span class="dk-cost-item" style="color:#4f9c2f">⭐ المستوى الأقصى</span>`;
      } else {
        const items = Object.entries(costs).map(([k, v]) => {
          const ok = ui.economy.canAfford(k, v * qty);
          return `<span class="dk-cost-item ${ok ? "" : "bad"}">${resIconHtml(k)} ${formatNumber(v * qty)}</span>`;
        }).join("");
        costsEl.innerHTML = `<span class="dk-cost-item">⏱️ ${b.constructDuration || 0}s</span>${items}`;
      }
    }

    const artEl = document.getElementById("dk-sheet-art");
    if (artEl) {
      const src = b.img?.built || "";
      artEl.innerHTML = src
        ? `<img src="${src}" alt="${b.name}" onerror="this.style.display='none'">`
        : `<span style="font-size:2.2rem">${b.icon || "🏛️"}</span>`;
    }

    const btn = document.getElementById("dk-up-btn");
    if (btn) {
      if (maxed) {
        btn.textContent = "المستوى الأقصى";
        btn.disabled = true;
      } else {
        const affordable = Object.entries(costs).every(([k, v]) => ui.economy.canAfford(k, v * qty));
        btn.innerHTML = `الترقية ${costList(
          Object.fromEntries(Object.entries(costs).map(([k, v]) => [k, v * qty]))
        )}`;
        // لا نعطّله: الضغط بلا موارد يفتح «من أين أجلب الناقص» (resource-sources.js)
        btn.disabled = false;
        setNeed(btn, ui.economy, costs, qty);
        btn.dataset.needTitle = `ترقية ${b.name}`;
        void affordable;
      }
    }

    const note = document.getElementById("dk-sheet-note");
    if (note) {
      const noteText = maxed
        ? ""
        : Object.entries(costs).some(([k, v]) => !ui.economy.canAfford(k, v * qty))
          ? "الموارد غير كافية — اضغط «الترقية» لترى من أين تجلبها"
          : "";
      note.textContent = noteText;
      note.classList.toggle("dk-hidden", !noteText);
    }
  };

  const doUpgrade = () => {
    let done = 0;
    for (let i = 0; i < qty; i++) {
      if (b.level >= b.maxLevel) break;
      if (!b.upgrade(ui.economy)) break;
      done++;
    }
    if (done > 0) {
      if (st) st.level = b.level;
      if (ui.village && typeof ui.village.snapshotVillageLevels === "function") {
        ui.village.snapshotVillageLevels();
      }
      ui.updateTopBar?.();
      ui._markDirty?.();
      ui._onSave?.();
      window._onScreenSave?.(true);
      ui._renderLandsBuildings();
      renderMissionChips(ui);
      window._audio?.playSound?.("buy");
      paint();
      ui.showNotification?.(`⬆️ ${b.name} → المستوى ${b.level}`);
    } else {
      const note = document.getElementById("dk-sheet-note");
      if (note) {
        note.textContent = b.level >= b.maxLevel ? "" : "الموارد غير كافية";
        note.classList.toggle("dk-hidden", !note.textContent);
      }
    }
  };

  document.getElementById("dk-up-btn").addEventListener("click", doUpgrade);

  document.querySelectorAll("#dk-qty button").forEach(btn => {
    btn.addEventListener("click", () => {
      qty = Number(btn.dataset.q) || 1;
      document.querySelectorAll("#dk-qty button").forEach(x => x.classList.toggle("on", x === btn));
      paint();
    });
  });

  const autoBtn = document.getElementById("dk-auto-btn");
  autoBtn.addEventListener("click", () => {
    auto = !auto;
    document.getElementById("dk-auto-label").textContent = auto ? "مفعّل" : "تعطيل";
    autoBtn.style.filter = auto ? "brightness(1.12)" : "";
    if (auto) {
      doUpgrade();
      window._dkAutoTimer = setInterval(() => {
        const maxed = b.level >= b.maxLevel;
        const afford = Object.entries(b.currentUpgradeCost || {})
          .every(([k, v]) => ui.economy.canAfford(k, v));
        if (maxed || !afford) {
          clearInterval(window._dkAutoTimer);
          window._dkAutoTimer = null;
          auto = false;
          document.getElementById("dk-auto-label").textContent = "تعطيل";
          autoBtn.style.filter = "";
          return;
        }
        doUpgrade();
      }, 1200);
    } else if (window._dkAutoTimer) {
      clearInterval(window._dkAutoTimer);
      window._dkAutoTimer = null;
    }
  });

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeBuildingSheet();
  });

  paint();
}

/* ══════════════════════════════════════════════════════════════════
   2) شاشة حرب — بطاقات مصوّرة كبيرة
   ══════════════════════════════════════════════════════════════════ */

const WAR_MODES = [
  {
    id: "extraction",
    title: "استخراج",
    sub: "وحوش الصحراء — اجمع الذهب وسلّمه قبل نفاد الوقت",
    scene: `url(assets/images/ui/war/extraction.webp), ${SCENES.extraction}`,
    alert: false,
  },
  {
    id: "horde",
    title: "حشد",
    sub: "موجات متصاعدة من قطّاع الطرق — اصمد حتى الموجة 20",
    scene: `url(assets/images/ui/war/horde.webp), ${SCENES.horde}`,
    alert: true,
  },
  {
    id: "cave",
    title: "كهف",
    sub: "أنفاق مظلمة وكنوز نادرة — خذ ضوءك معك",
    scene: `url(assets/images/ui/war/cave.webp), ${SCENES.cave}`,
    alert: false,
  },
  {
    // المعركة الملكية كانت تُفتح من قائمة الأيقونات وحدها، بعيدًا عن بقية أنماط القتال
    id: "royale",
    title: "المعركة الملكية",
    sub: "المنطقة تضيق — كن آخر من يبقى أو اهرب من نقطة الإخلاء",
    scene: `url(assets/images/ui/war/royale.webp), ${SCENES.royale}`,
    alert: false,
  },
];

function buildWarScreen() {
  const div = document.createElement("div");
  div.className = "screen-panel dk-screen";
  div.innerHTML = `
    ${titleBar("حرب")}
    <div id="war-season-card" class="war-season-card"></div>
    <div id="war-party-bar" class="war-party-bar"></div>
    <div id="war-mode-details">
      ${WAR_MODES.map(m => `
        <div class="dk-card dk-war-card war-mode-btn" data-mode="${m.id}">
          <div class="dk-card-art" style="background-image:${m.scene}">
            ${m.alert ? `<span class="dk-alert">!</span>` : ""}
            <div class="dk-card-text">
              <div class="dk-card-title">${m.title}</div>
              <div class="dk-card-sub">${m.sub}</div>
              <div class="dk-card-best" id="war-best-${m.id}"></div>
            </div>
            <button class="dk-cta dk-card-cta" type="button" id="war-start-${m.id}">الدخول</button>
          </div>
        </div>`).join("")}
    </div>
    <div class="dk-campaign">
      <div class="dk-campaign-title">⚜️ الغزو القبلي</div>
      <div id="war-tribal-content"></div>
    </div>
  `;
  return div;
}

/* ══════════════════════════════════════════════════════════════════
   3) شاشة الترقية — شبكة بطاقات
   ══════════════════════════════════════════════════════════════════ */

/**
 * لا نعيد بناء شاشة الترقية من الصفر: صفحاتها الفرعية (شجرة المعرفة،
 * نافذة تفاصيل الترقية) مبنيّة بالكامل داخل الشاشة
 * الأصلية وموصولة بدوالّ تُخاطب معرّفاتها. نكتفي بتزيينها: عنوان كبير
 * بنمط اللعبة + شبكة بطاقتين في الصف.
 */
function decoratePromotionScreen(div) {
  div.classList.add("dk-screen");
  const header = div.querySelector("#promo-header");
  if (header) {
    header.insertAdjacentHTML("beforebegin", titleBar("الترقية"));
    header.remove();
  }
  const grid = div.querySelector("#promo-hub-grid");
  if (grid) grid.classList.add("dk-grid-2");
  return div;
}

function renderPromotionHub(ui) {
  const hubGrid = document.getElementById("promo-hub-grid");
  if (!hubGrid) return;
  hubGrid.innerHTML = "";

  const armies = ui.army;
  const unitLvl = armies?.unitLevel || 1;
  const weapons = armies?.weapons || [];
  const ownedWeapons = weapons.filter(w => w.owned);
  const topWeapon = ownedWeapons.slice().sort((a, b) => b.level - a.level)[0] || null;
  const knowledgeLvl = ui.upgradeTree?.getLevel?.("knowledge") ?? 0;

  const tiles = [
    {
      id: "weapons", icon: weaponArtImg(topWeapon?.id || "w1", topWeapon?.level ?? 1, { className: "dk-wa-tile" }),
      label: "الأسلحة", note: "مكتبة الأسلحة الأسطورية",
      badge: String(ownedWeapons.length), badgeCls: "green",
    },
    {
      id: "army-yard", icon: `<img class="dk-tile-hero-img" src="assets/images/army/royal_guard_96.png" alt="ساحة الجيش" loading="lazy" draggable="false">`, label: "ساحة الجيش", note: "تدريب وتطوير الجنود",
      badge: String(unitLvl), badgeCls: "red",
    },
    {
      id: "knowledge", icon: "📜", label: "المعرفة", note: "شجرة العلوم والتطوير",
      badge: String(knowledgeLvl), badgeCls: "green",
    },
    {
      // 🏛️ كانت هذه المباني الخمسة معرّفة على الخادم بلا أي واجهة ترسل ترقيتها
      id: "kingdom", icon: "🏛️", label: "مباني المملكة", note: "بيت الزعيم والثكنات والخزانة",
      badge: String(Object.values(ui.economy?.buildings || {}).reduce((s, v) => s + (Number(v) || 0), 0)),
      badgeCls: "green",
    },
    {
      id: "invest", icon: "💰", label: "الاستثمار",
      note: "قوافل وآبار تُدرّ نقدًا كل ساعة",
      badge: String(Object.values(ui.investments?.levels || {}).reduce((s, v) => s + (Number(v) || 0), 0)),
      badgeCls: "green",
    },
    {
      id: "shop", icon: "🛒", label: "المتجر", note: "شراء بنود وموارد",
      badge: "", badgeCls: "",
    },
  ];

  for (const c of tiles) {
    const el = document.createElement("div");
    el.className = "dk-tile";
    el.innerHTML = `
      ${c.badge ? `<span class="dk-tile-badge ${c.badgeCls}">${c.badge}</span>` : ""}
      <div class="dk-tile-art">${c.icon}</div>
      <div class="dk-tile-label">${c.label}</div>
      <div class="dk-tile-note">${c.note}</div>`;
    el.addEventListener("click", () => {
      if (c.id === "weapons") ui._openWeaponsLibrary();
      else if (c.id === "army-yard") ui._openArmyYard();
      else if (c.id === "shop") ui._openShop();
      else if (c.id === "kingdom") ui._openKingdomBuildings();
      else if (c.id === "invest") ui._openInvestments();
      else {
        ui._promoSubPage = c.id;
        ui.renderPromotion();
      }
    });
    hubGrid.appendChild(el);
  }

  // كان هنا «شريط الموسم» (مؤقّت ثابت مزيّف يفتح المعرفة) و«القطع الأسطورية»
  // (تفتح مكتبة الأسلحة): مكرّران لبطاقتي المعرفة والأسلحة ويظهران مقطوعين
  // على الجوال، فأُزيلا. نحذف أي نسخة قديمة بقيت في DOM.
  document.getElementById("dk-season-strip")?.remove();
  document.getElementById("dk-legendary-card")?.remove();
}

/* ══════════════════════════════════════════════════════════════════
   4) مكتبة الأسلحة — فنّ موحّد + معاينة شكل الترقية
   ══════════════════════════════════════════════════════════════════ */

/* ══════════════════════════════════════════════════════════════════
 *  🗡️ صور الأسلحة — رسم احترافي (raster) + طبقة مظهر لكل نجمة
 * ══════════════════════════════════════════════════════════════════
 *  لكل سلاح صورة مرسومة عالية الدقة في assets/images/weapons/.
 *  اختلاف الشكل بين النجوم لا يأتي من صورة أخرى، بل من طبقة مظهر
 *  تُبنى حول الصورة وتتصاعد مع المستوى:
 *    0 نجمة  → معتم، بلا وهج (سلاح مُهمَل)
 *    1 نجمة  → لمعان فولاذي عادي
 *    2 نجمة  → وهج فيروزي + نقش
 *    3 نجمة  → إطار ذهبي + نقش مذهّب
 *    4 نجمة  → هالة برتقالية + شرارات
 *    5 نجوم  → أسطوري: أشعة ذهبية دوّارة + تاج + وميض
 */
const _WEAPON_TIER_LABEL = ["مُهمَل", "بدوي", "مُحسَّن", "مُذهَّب", "أسطوري", "أسطوري+"];

export function weaponArtImg(weaponId, level = 0, opts = {}) {
  const tier = Math.max(0, Math.min(5, Math.round(Number(level) || 0)));
  const id = /^w[1-6]$/.test(weaponId) ? weaponId : "w1";
  const cls = opts.className ? ` ${opts.className}` : "";
  return `<span class="dk-wa${cls}" data-tier="${tier}" data-wid="${id}">
      <span class="dk-wa-rays" aria-hidden="true"></span>
      <span class="dk-wa-halo" aria-hidden="true"></span>
      <img class="dk-wa-img" src="assets/images/weapons/${id}.webp" alt="" loading="lazy" draggable="false">
      <span class="dk-wa-trim" aria-hidden="true"></span>
      <span class="dk-wa-sparks" aria-hidden="true"></span>
      ${tier >= 5 ? `<span class="dk-wa-crown" aria-hidden="true">♛</span>` : ""}
    </span>`;
}
/* ══════════════════════════════════════════════════════════════════
 *  💪 ساحة الجيش — تصميم كامل: قوة · كتائب · ترقيات · أسلحة
 * ══════════════════════════════════════════════════════════════════
 *  تُبنى في نفس الحاوية #army-yard-content التي يملكها نظام الترقية،
 *  وتحافظ على أزرار الترقية الأصلية (upgradeUnits / upgradeTraining).
 */
const SOLDIER_CARDS = [
  { id: "warrior", name: "مقاتل", icon: "🗡️", img: "assets/images/army/warrior_scimitar_96.png", dmg: 5, range: 25, hp: 40, tint: "#c0692f" },
  { id: "archer", name: "قناص", icon: "🏹", img: "assets/images/army/archer_desert_96.png", dmg: 3, range: 60, hp: 25, tint: "#2e8f6f" },
  { id: "shield", name: "درع", icon: "🛡️", img: "assets/images/army/shield_bearer_96.png", dmg: 2, range: 20, hp: 70, tint: "#4a6fa5" },
  { id: "cavalry", name: "فارس", icon: "🐎", img: "assets/images/army/horse_lancer_96.png", dmg: 6, range: 28, hp: 55, tint: "#8a4b1c" },
  { id: "scout", name: "كشّاف", icon: "🦅", img: "assets/images/army/bedouin_scout_96.png", dmg: 3, range: 30, hp: 22, tint: "#b08a3a" },
  { id: "siege", name: "مهندس حصار", icon: "💣", img: "assets/images/army/siege_engineer_96.png", dmg: 14, range: 120, hp: 30, tint: "#5a4636" },
];
const CARD_BY_ID = Object.fromEntries(SOLDIER_CARDS.map((u) => [u.id, u]));

/** 🪖 تشكيلة الجنود الثمانية: اضغط خانة لتبديل دورها بين الأدوار المفتوحة */
function formationHtml(army) {
  const f = sanitizeFormation(army.formation, army.unitLevel || 1);
  return `
    <div class="dk-ay-title">🪖 تشكيلة جنودك <span class="dk-ay-count">اضغط خانة لتبديلها</span></div>
    <div class="dk-ay-slots">
      ${f.map((r, i) => {
        const u = CARD_BY_ID[r];
        return `<button type="button" class="dk-ay-slot" data-slot="${i}" style="--tint:${u.tint}">
          <img src="${u.img}" alt="" draggable="false"><span>${u.name}</span></button>`;
      }).join("")}
    </div>`;
}

function bar(pct, tint) {
  return `<div class="dk-ay-bar"><i style="width:${Math.max(0, Math.min(100, pct))}%;background:${tint}"></i></div>`;
}

function renderArmyYard(ui) {
  const c = document.getElementById("army-yard-content");
  if (!c) return;
  const army = ui.army;
  if (!army) {
    c.innerHTML = `<div class="dk-empty">النظام العسكري غير متاح</div>`;
    return;
  }
  const eco = ui.economy;
  const unitLvl = army.unitLevel || 1;
  const maxUnit = army.maxUnitLevel || 100;
  const trainLvl = army.trainingLevel || 1;
  const maxTrain = army.maxTrainingLevel || 20;
  const unitCost = army.unitUpgradeCost || 0;
  const trainCost = army.trainingUpgradeCost || 0;
  const canUnit = unitLvl < maxUnit && eco.canAfford("cash", unitCost);
  const canTrain = trainLvl < maxTrain && eco.canAfford("gold", trainCost);
  const unitP = Math.round(army.unitPower || 0);
  const wpnP = Math.round(army.weaponPower || 0);
  const totalP = Math.round(army.totalArmyPower || 0);
  const maxU = army.getMaxUnits ? army.getMaxUnits(army.barracksLevel) : 0;

  const weapons = army.weapons || [];
  const equippedId = ui.world?._equippedWeapon || "";

  c.innerHTML = `
    <!-- القوة العسكرية -->
    <div class="dk-ay-hero">
      <div class="dk-ay-hero-label">القوة العسكرية الإجمالية</div>
      <div class="dk-ay-hero-val">${formatNumber(totalP)} <span>👊</span></div>
      <div class="dk-ay-hero-split">
        <div class="dk-ay-split">
          <span>وحدات</span><b>${formatNumber(unitP)}</b>
          <div class="dk-ay-bar"><i style="width:${totalP ? Math.round(unitP / totalP * 100) : 0}%;background:#3f9b46"></i></div>
        </div>
        <div class="dk-ay-split">
          <span>أسلحة</span><b>${formatNumber(wpnP)}</b>
          <div class="dk-ay-bar"><i style="width:${totalP ? Math.round(wpnP / totalP * 100) : 0}%;background:#c98f28"></i></div>
        </div>
      </div>
      <div class="dk-ay-hero-foot">سعة الكتائب ${army.unitsCount || 0} / ${maxU}</div>
    </div>

    <!-- الكتائب -->
    <div class="dk-ay-title">⚔️ كتائب الجيش</div>
    <div class="dk-ay-units">
      ${SOLDIER_CARDS.map(u => {
        const need = UNIT_UNLOCKS[u.id] || 1;
        const locked = unitLvl < need;
        return `
        <div class="dk-ay-unit ${locked ? "locked" : ""}" style="--tint:${u.tint}" data-no-emoji>
          ${locked ? `<div class="dk-ay-lock">🔒 جنود Lv.${need}</div>` : ""}
          <div class="dk-ay-unit-ic"><img src="${u.img}" alt="${u.name}" loading="lazy" draggable="false"></div>
          <div class="dk-ay-unit-name">${u.name}</div>
          <div class="dk-ay-unit-stats">
            <span>⚔ ${u.dmg}</span><span>🎯 ${u.range}</span><span>❤ ${u.hp}</span>
          </div>
          ${SOLDIER_ROLES[u.id]?.desc ? `<div class="dk-ay-unit-desc">${SOLDIER_ROLES[u.id].desc}</div>` : ""}
        </div>`;
      }).join("")}
    </div>
    ${formationHtml(army)}

    <!-- الترقيات -->
    <div class="dk-ay-title">🎖️ تطوير القوة</div>
    <div class="dk-ay-ups">
      <div class="dk-ay-up">
        <div class="dk-ay-up-head"><span>مستوى الجنود</span><b>Lv.${unitLvl}</b></div>
        ${bar((unitLvl / maxUnit) * 100, "#3f9b46")}
        <div class="dk-ay-up-row"><span>القوة</span><b>👊 ${formatNumber(unitP)}</b></div>
        <div class="dk-ay-up-row"><span>التكلفة</span><b>💵 ${formatNumber(unitCost)}</b></div>
        <button class="dk-ay-btn ${canUnit ? "" : "off"}" id="ay-unit-btn" ${unitLvl >= maxUnit ? "disabled" : canUnit ? "" : needAttr(eco, { cash: unitCost }) + ' data-need-title="ترقية الجنود"'}>
          ${unitLvl >= maxUnit ? "★ الأقصى" : canUnit ? "▲ ترقية" : "مال غير كافٍ · من أين؟"}
        </button>
      </div>
      <div class="dk-ay-up">
        <div class="dk-ay-up-head"><span>مستوى التدريب</span><b>Lv.${trainLvl}</b></div>
        ${bar((trainLvl / maxTrain) * 100, "#c98f28")}
        <div class="dk-ay-up-row"><span>مضاعف القوة</span><b>×${(1 + trainLvl * 0.05).toFixed(2)}</b></div>
        <div class="dk-ay-up-row"><span>التكلفة</span><b>🪙 ${formatNumber(trainCost)}</b></div>
        <button class="dk-ay-btn ${canTrain ? "" : "off"}" id="ay-train-btn" ${trainLvl >= maxTrain ? "disabled" : canTrain ? "" : needAttr(eco, { gold: trainCost }) + ' data-need-title="تطوير التدريب"'}>
          ${trainLvl >= maxTrain ? "★ الأقصى" : canTrain ? "▲ تطوير" : "ذهب غير كافٍ · من أين؟"}
        </button>
      </div>
    </div>

    <!-- الأسلحة -->
    <div class="dk-ay-title">🗡️ ترسانة الأسلحة <span class="dk-ay-count">${weapons.filter(w => w.owned).length}/${weapons.length}</span></div>
    <div class="dk-ay-weapons">
      ${weapons.map(w => `
        <button class="dk-ay-wpn ${w.owned ? "" : "locked"} ${w.id === equippedId ? "on" : ""}" data-wid="${w.id}" type="button">
          ${weaponArtImg(w.id, w.level, { className: "dk-wa-md" })}
          <span class="dk-ay-wpn-name">${w.name}</span>
          <span class="dk-ay-wpn-stars">${"★".repeat(w.level)}${"☆".repeat(Math.max(0, 5 - w.level))}</span>
        </button>`).join("")}
    </div>
  `;

  document.getElementById("ay-unit-btn")?.addEventListener("click", () => {
    const prevLvl = army.unitLevel;
    const cost = army.unitUpgradeCost;
    if (army.upgradeUnits()) {
      window._dkServerActions?.syncArmyUnits?.(prevLvl, cost, () => {
        renderArmyYard(ui);
        ui.updateTopBar?.();
      });
      renderArmyYard(ui);
      ui.updateTopBar?.();
      ui.showNotification?.(`⬆️ مستوى الجنود → ${army.unitLevel}`);
    }
  });
  document.getElementById("ay-train-btn")?.addEventListener("click", () => {
    const prevLvl = army.trainingLevel;
    const cost = army.trainingUpgradeCost;
    if (army.upgradeTraining()) {
      window._dkServerActions?.syncArmyTraining?.(prevLvl, cost, () => {
        renderArmyYard(ui);
        ui.updateTopBar?.();
      });
      renderArmyYard(ui);
      ui.updateTopBar?.();
      ui.showNotification?.(`⬆️ مستوى التدريب → ${army.trainingLevel}`);
    }
  });
  c.querySelectorAll(".dk-ay-slot").forEach((btn) => {
    btn.addEventListener("click", () => {
      const i = Number(btn.dataset.slot);
      const role = army.cycleFormationSlot(i);
      // الجنود المرافقون يُعاد تكوينهم فورًا خارج الأنماط
      const w = ui.world;
      if (w?.armyUnits && !w._activeMode && w.armyUnits.length) w.initArmyUnits(w.armyUnits.length);
      ui._onSave?.();
      ui.showNotification?.(`🪖 الخانة ${i + 1} ← ${CARD_BY_ID[role].name}`);
      renderArmyYard(ui);
    });
  });
  c.querySelectorAll(".dk-ay-wpn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.getElementById("army-yard-overlay")?.remove();
      document.body.style.overflow = "";
      if (typeof ui._openWeaponsLibrary === "function") ui._openWeaponsLibrary();
    });
  });
}
function renderWeaponsLibrary(ui) {
  const container = document.getElementById("weapon-grid");
  if (!container) return;

  const eco = ui.economy;
  const weapons = ui.army?.weapons || [];
  const houseLevel = ui._landsState?.["b1"]?.level || 1;
  const equippedId = ui.world?._equippedWeapon || "";
  const owned = weapons.filter(w => w.owned);

  const head = `
    <div class="dk-card" style="padding:10px 12px;margin-bottom:6px">
      <div style="display:flex;justify-content:space-around;text-align:center;margin-bottom:8px">
        <div><div class="dk-weapon-sub">المملوكة</div><div style="font-weight:900;color:#8a2b1c">${owned.length}/${weapons.length}</div></div>
        <div><div class="dk-weapon-sub">القوة</div><div style="font-weight:900;color:#8a5a12">+${Math.round(owned.reduce((s, w) => s + w.power, 0))}</div></div>
        <div><div class="dk-weapon-sub">الرصيد</div><div style="font-weight:900;color:#2f7a2a">${eco.cashFormatted ?? formatNumber(eco.cash || 0)}</div></div>
      </div>
      <button id="dk-weapons-inv-btn" type="button" style="width:100%;padding:8px 12px;background:linear-gradient(180deg,#FAF3E0,#F3E5C8);border:1.5px solid #C8A25A;border-radius:10px;font-weight:800;color:#2B1D0E;font-size:0.85rem;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;box-shadow:0 2px 4px rgba(0,0,0,0.06);">
        <span>📦</span> <span>المخزون — مواد وقطع ترقية الأسلحة</span>
      </button>
    </div>`;

  container.innerHTML = head + weapons.map(w => {
    const isMaxed = w.level >= w.maxLevel;
    const lockedByLevel = houseLevel < w.requireLevel;
    const canBuy = !w.owned && !lockedByLevel && eco.canAfford("cash", w.cashPrice);
    const canUpg = w.owned && !isMaxed && w.canUpgrade(eco, houseLevel);
    const nextLevel = Math.min(w.maxLevel, w.level + 1);
    const tier = weaponTier(w.level);
    const nextTier = weaponTier(nextLevel);
    const def = WEAPON_COMBAT_STATS[w.id] || { baseDamage: 4, damagePerLevel: 3 };
    const curDmg = Math.floor((def.baseDamage + Math.floor(def.damagePerLevel * w.level / 2)) * (1 + w.level * 0.15));
    const nextDmg = Math.floor((def.baseDamage + Math.floor(def.damagePerLevel * nextLevel / 2)) * (1 + nextLevel * 0.15));

    return `
      <div class="dk-weapon-card" data-wid="${w.id}">
        <div class="dk-weapon-art">${weaponArtImg(w.id, w.level)}</div>
        <div>
          <div class="dk-weapon-name">${w.name}</div>
          <div class="dk-weapon-sub">${w.desc || ""}</div>
          <div class="dk-weapon-stars">${
            Array.from({ length: w.maxLevel }, (_, i) =>
              `<span class="${i < w.level ? "on" : ""}">★</span>`).join("")
          }</div>
          <span class="dk-weapon-tier">${weaponTierName(w.level)} · ${w.level}/${w.maxLevel}</span>
        </div>

        ${w.owned && !isMaxed ? `
        <div class="dk-tier-preview">
          <div class="dk-tp-side">
            <span class="dk-tp-label">الآن</span>
            ${weaponArtImg(w.id, w.level, { className: "dk-wa-sm" })}
            <b class="dk-tp-power">👊 ${Math.round(w.power)}</b>
            <span style="font-size:0.75rem;font-weight:800;color:#8a2b1c;">⚔️ ${curDmg} DMG</span>
          </div>
          <span class="dk-tp-arrow">➜</span>
          <div class="dk-tp-side after">
            <span class="dk-tp-label">بعد الترقية</span>
            ${weaponArtImg(w.id, nextLevel, { className: "dk-wa-sm" })}
            <b class="dk-tp-power">👊 ${Math.round(w.basePower * (1 + nextLevel * 0.5))}</b>
            <span style="font-size:0.75rem;font-weight:800;color:#2f7a2a;">⚔️ ${nextDmg} DMG</span>
          </div>
          ${nextTier > tier ? `<span class="dk-tp-new">★ شكل جديد</span>` : ""}
        </div>` : ""}

        <div class="dk-weapon-actions">
          ${!w.owned ? `
            <button class="dk-mini-btn ${canBuy ? "" : "ghost"}" data-act="buy" data-wid="${w.id}" ${canBuy ? "" : lockedByLevel ? "disabled" : needAttr(eco, { cash: w.cashPrice }) + ` data-need-title="شراء ${w.name}"`}>
              ${lockedByLevel ? `🔒 يحتاج بيت الزعيم Lv.${w.requireLevel}` : canBuy ? `شراء · ${formatNumber(w.cashPrice)} 💵` : "مال غير كافٍ · من أين؟"}
            </button>
          ` : `
            ${w.id !== equippedId
              ? `<button class="dk-mini-btn" data-act="equip" data-wid="${w.id}">تجهيز</button>`
              : `<button class="dk-mini-btn ghost" data-act="unequip" data-wid="${w.id}">إلغاء التجهيز</button>`}
            ${isMaxed
              ? `<button class="dk-mini-btn ghost" disabled>★ الأقصى</button>`
              : (() => {
                  const need = canUpg ? "" : needAttr(eco, w.getUpgradeCosts() || {});
                  return `<button class="dk-mini-btn green" data-act="upgrade" data-wid="${w.id}" ${canUpg ? "" : need ? need + ` data-need-title="ترقية ${w.name}"` : "disabled"}>
                   ${canUpg ? `ترقية · ${formatNumber(w.getUpgradeCosts().cash)} 💵 ${w.getUpgradeCosts().gems} 💎` : need ? "موارد غير كافية · من أين؟" : "🔒 ارفع مكتبة القطع"}
                 </button>`;
                })()}
          `}
        </div>
      </div>`;
  }).join("");

  const invBtn = container.querySelector("#dk-weapons-inv-btn");
  if (invBtn) {
    invBtn.addEventListener("click", () => openWeaponsInventoryModal(ui));
  }

  const byAct = {
    buy: (wid) => window.shopBuy?.("buy_" + wid),
    equip: (wid) => window.shopBuy?.("equip_" + wid),
    unequip: () => window.shopBuy?.("unequip"),
    upgrade: (wid) => window.shopBuy?.(wid),
  };

  container.querySelectorAll("[data-act]").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const act = btn.dataset.act;
      const wid = btn.dataset.wid;
      btn.disabled = true;
      try {
        byAct[act]?.(wid);
      } finally {
        renderWeaponsLibrary(ui);
        ui.updateTopBar?.();
      }
    });
  });
}

/* ══════════════════════════════════════════════════════════════════
   5) حقن كل ذلك في GameUI
   ══════════════════════════════════════════════════════════════════ */

/** الشريط العلوي عائم (absolute) فوق الخريطة. في بقية الشاشات كان يغطي عنوان الشاشة
 *  وأول سطر منها؛ نقيس ارتفاعه الفعلي (يتغير بعدد الصفوف) ونحجز مكانه عبر متغير CSS. */
function trackTopBarHeight() {
  const apply = () => {
    const bar = document.getElementById("top-bar");
    if (!bar) return;
    const h = Math.ceil(bar.getBoundingClientRect().height);
    if (h > 0) document.documentElement.style.setProperty("--dk-topbar-h", `${h}px`);
  };
  apply();
  const bar = document.getElementById("top-bar");
  if (bar && typeof ResizeObserver !== "undefined") new ResizeObserver(apply).observe(bar);
  else window.addEventListener("resize", apply);
}

export function injectDesertKingdomUI(GameUI) {
  GameUI.prototype.buildTerritoriesScreen = buildLandsScreen;

  GameUI.prototype.renderTerritories = function () {
    const container = document.getElementById("lands-buildings");
    if (!container) return;
    if (!this._landsInitialized) this._initLandsPage();
    else {
      this._renderLandsBuildings();
    }
  };

  GameUI.prototype._renderLandsBuildings = function () {
    renderLandsBuildings(this);
  };

  GameUI.prototype._renderDkMissionChips = function () {
    renderMissionChips(this);
  };

  const originalOpen = GameUI.prototype._openLandsUpgradeModal;
  GameUI.prototype._openLandsUpgradeModal = function (id) {
    const st = this._landsState?.[id];
    if (!this.village || !st || st.state !== "built") {
      return originalOpen?.call(this, id);
    }
    openBuildingSheet(this, id);
  };

  GameUI.prototype.buildWarScreen = buildWarScreen;

  const originalPromotionBuild = GameUI.prototype.buildPromotionScreen;
  GameUI.prototype.buildPromotionScreen = function () {
    return decoratePromotionScreen(originalPromotionBuild.call(this));
  };

  GameUI.prototype._renderPromotionHub = function () {
    renderPromotionHub(this);
  };
  GameUI.prototype._renderWeaponsLibraryPage = function () {
    renderWeaponsLibrary(this);
  };

  // 💪 ساحة الجيش: تصميم كامل بدل البطاقات الفارغة القديمة
  GameUI.prototype._renderArmyYardPage = function () {
    renderArmyYard(this);
  };

  GameUI.prototype.buildRankingScreen = function () {
    const div = document.createElement("div");
    div.className = "screen-panel dk-screen";
    div.innerHTML = `
      ${titleBar("المرتبة")}
      <div id="ranking-list"></div>`;
    return div;
  };

  GameUI.prototype.buildAllianceScreen = function () {
    const div = document.createElement("div");
    div.className = "screen-panel dk-screen";
    div.innerHTML = `
      ${titleBar("التحالف")}
      <div id="alliance-content"></div>`;
    return div;
  };

  // حراسة: إغلاق اللوحة السفلية عند تغيير الشاشة
  // 💰 زر المحفظة في الشريط العلوي + تحديث حيّ لقيمها + ملف اللاعب عند الضغط على الأفاتار
  const originalUpdateTopBar = GameUI.prototype.updateTopBar;
  GameUI.prototype.updateTopBar = function () {
    const out = originalUpdateTopBar.call(this);
    mountWalletButton(this);
    mountAvatarProfile(this);
    const body = document.getElementById("dk-wallet-body");
    if (body) body.innerHTML = renderWalletBody(this);
    // تسمية كل عدّاد في الشريط العلوي باسم عملته (كانت أيقونات بلا اسم)
    const labelMap = {
      "gold-display": "gold",
      "cash-display": "cash",
      "food-display": "food",
      "gems-display": "gems",
    };
    for (const [id, key] of Object.entries(labelMap)) {
      const el = document.getElementById(id);
      const pill = el && el.closest(".top-res, .res-pill, .res-item");
      if (pill && RESOURCE_TYPES[key]) pill.title = RESOURCE_TYPES[key].name;
    }
    return out;
  };

  trackTopBarHeight();

  const originalShowScreen = GameUI.prototype.showScreen;
  GameUI.prototype.showScreen = function (name) {
    if (name !== "territories") closeBuildingSheet();
    closeWallet();
    closeProfileModal();
    window._onScreenSave?.();
    // الخريطة تمتد خلف شريط التنقل (بلا فراغ أسفل الشاشة)
    document.body.classList.toggle("dk-lands-mode", name === "territories");
    const out = originalShowScreen.call(this, name);
    // ↩️ شاشات القائمة (المهام، السوق، الدليل...) لم يكن لها زر رجوع في رأسها
    if (NAV_SCREENS.has(name)) this._lastNavScreen = name;
    updatePageHead(this, name);
    if (name === "territories") {
      renderChatStrip(this);
      requestAnimationFrame(() => layoutLandsCanvas());
      setTimeout(layoutLandsCanvas, 120);
    }
    return out;
  };
  GameUI.prototype._onChatUpdate = function () { renderChatStrip(this); };
}

/* 💬 شريط الشات في «أراضي»: آخر ما كُتب في أي قناة، والضغط يفتح الشات كاملًا */
const CHAT_CHANNEL_LABEL = { general: "🌍 عام", alliance: "👑 التحالف", whisper: "🤫 خاص" };

function renderChatStrip(ui) {
  const strip = document.getElementById("dk-chat-strip");
  if (!strip) return;
  const list = ui._chatMessageCache || [];
  const last = list[list.length - 1];
  const tag = document.createElement("span");
  tag.className = "dk-chat-tag";
  const body = document.createElement("span");
  body.className = "dk-chat-line";
  if (last) {
    strip.dataset.channel = last.channel || "general";
    tag.textContent = CHAT_CHANNEL_LABEL[last.channel] || CHAT_CHANNEL_LABEL.general;
    const who = document.createElement("b");
    who.textContent = `${last.username}: `;
    body.append(who, document.createTextNode(last.msg));
  } else {
    strip.dataset.channel = "general";
    tag.textContent = "💬 الشات";
    body.textContent = "لا رسائل بعد، اضغط لتكتب أول رسالة";
  }
  const open = document.createElement("span");
  open.className = "dk-chat-open";
  open.textContent = "💬";
  strip.replaceChildren(tag, body, open);
  if (!strip._bound) {
    strip._bound = true;
    strip.addEventListener("click", () => {
      const panel = document.getElementById("chat-panel");
      if (!panel) return;
      const ch = strip.dataset.channel;
      document.querySelector(`.chat-tab[data-channel="${ch}"]`)?.click();
      panel.classList.remove("hidden");
      document.getElementById("chat-input")?.focus();
    });
  }
}

const NAV_SCREENS = new Set(["territories", "promotion", "war", "alliance", "ranking"]);

/* 🏷️ رأس الصفحة: اسمها في المنتصف وزر رجوع، بلا شريط العملات (يظهر في «أراضي» فقط) */
const PAGE_TITLES = {
  war: "حرب", promotion: "الترقية", alliance: "التحالف", ranking: "المرتبة",
  achievements: "الإنجازات", inventory: "المخزن", events_panel: "الأحداث", prestige_panel: "المجد",
  daily: "المكافأة اليومية", oases: "الواحات", quests: "المهام", mystats: "إحصائياتي",
  settings: "الإعدادات", market: "السوق", cosmetics_shop: "متجر المظاهر", progression_guide: "دليل التقدم",
  challenges: "التحديات",
};

function updatePageHead(ui, name) {
  let head = document.getElementById("dk-page-head");
  if (name === "territories") { head?.classList.remove("show"); return; }
  if (!head) {
    head = document.createElement("div");
    head.id = "dk-page-head";
    head.innerHTML = `
      <button type="button" class="dk-page-back" aria-label="رجوع"><span class="dk-page-back-arrow">➜</span></button>
      <div class="dk-page-title"><span class="dk-title-diamond"></span><span class="dk-page-title-text"></span><span class="dk-title-diamond"></span></div>
      <span class="dk-page-spacer"></span>`;
    document.body.appendChild(head);
  }
  const root = ui.els?.content?.firstElementChild;
  const own = root?.querySelector(".dk-title-bar .dk-title-text")?.textContent?.trim();
  head.querySelector(".dk-page-title-text").textContent = own || PAGE_TITLES[name] || "";
  const target = NAV_SCREENS.has(name) ? "territories" : (ui._lastNavScreen || "territories");
  head.querySelector(".dk-page-back").onclick = () => ui.showScreen(target);
  head.classList.add("show");
}

/* ═════════════ ملف اللاعب عند الضغط على دائرة الأفاتار ═════════════ */

const PROFILE_STORAGE_KEY = "dk_player_profile_v1";
const AVATAR_OPTIONS = {
  male: ["🧙", "🧔", "🤴", "🥷", "⚔️", "🛡️", "🐪", "🦅"],
  female: ["🧕", "👸", "🧙‍♀️", "🏹", "✨", "👑", "🌙", "💎"],
};

function escProfileHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c] || c));
}

function getPlayerDisplayId(username) {
  const s = String(username || "guest");
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `DK-${(h >>> 0).toString(36).toUpperCase().padStart(6, "0").slice(0, 6)}`;
}

function getProfilePrefs() {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        gender: parsed.gender === "female" ? "female" : "male",
        avatar: typeof parsed.avatar === "string" && parsed.avatar ? parsed.avatar : "🧙",
      };
    }
  } catch { /* تجاهل */ }
  return { gender: "male", avatar: "🧙" };
}

function saveProfilePrefs(prefs) {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(prefs));
  } catch { /* تجاهل */ }
  const avatarEl = document.getElementById("top-avatar");
  if (avatarEl && prefs.avatar) avatarEl.textContent = prefs.avatar;
}

function mountAvatarProfile(ui) {
  const avatarEl = document.getElementById("top-avatar");
  if (!avatarEl) return;
  const prefs = getProfilePrefs();
  if (avatarEl.textContent !== prefs.avatar) avatarEl.textContent = prefs.avatar;
  if (avatarEl.dataset.profileBound === "1") return;
  avatarEl.dataset.profileBound = "1";
  avatarEl.title = "ملف القائد";
  avatarEl.setAttribute("role", "button");
  avatarEl.setAttribute("tabindex", "0");
  avatarEl.addEventListener("click", () => openProfileModal(ui));
  avatarEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openProfileModal(ui);
    }
  });
}

function closeProfileModal() {
  document.getElementById("dk-profile-overlay")?.remove();
}

function openWeaponsInventoryModal(ui) {
  let modal = document.getElementById("dk-weapons-inv-modal");
  if (modal) modal.remove();

  const eco = ui?.economy;
  const inv = [
    { id: "artifacts", name: "القطع الأثرية", icon: "🏺", count: eco?.resources?.artifacts || 0, desc: "تُستخدم في تطوير وترقية الأسلحة الأسطورية", src: "غنائم المعارك والوحوش النادرة" },
    { id: "desertGem", name: "جوهرة الصحراء", icon: "💎", count: eco?.resources?.desertGem || 0, desc: "جوهرة نقية تصهر في السلاح لرفع نجومه وقوته", src: "الزعماء الكبار وإنجازات الفصول" },
    { id: "hammers", name: "مطارق الحداد", icon: "🔨", count: eco?.hammers || 0, desc: "صقل وتطوير الأسلحة والمباني فورياً", src: "ورشة السلاح ومكافآت المهام" },
    { id: "scrolls", name: "المخطوطات القديمة", icon: "📜", count: eco?.scrolls || 0, desc: "تعاويذ ترقية الأسلحة وبحوث المعرفة", src: "مكتبة المخطوطات والأطلال" },
    { id: "copper", name: "سبائك النحاس", icon: "⛏️", count: eco?.resources?.copper || 0, desc: "معدن أساسي لتقوية نصال ودروع الأسلحة", src: "مناجم الكهوف والغارات" },
    { id: "leather", name: "جلود وحوش الصحراء", icon: "🐺", count: eco?.resources?.leather || 0, desc: "مقابض وجِعاب الأسلحة", src: "صيد وحوش الصحراء ومخيم الجنود" },
    { id: "herbs", name: "أعشاب الصحراء", icon: "🌿", count: eco?.resources?.herbs || 0, desc: "خلطات دهن النصال وزيادة التأثير", src: "الواحات والجمع البري" },
    { id: "salt", name: "أملاح معدنية", icon: "🧂", count: eco?.resources?.salt || 0, desc: "تصليد المعادن ودعم الصناعة", src: "السبخات والقرى المتطورة" },
  ];

  modal = document.createElement("div");
  modal.id = "dk-weapons-inv-modal";
  modal.className = "dk-sheet-overlay";
  modal.innerHTML = `
    <div class="dk-sheet" role="dialog" aria-label="مخزون الأسلحة" style="max-height:85vh;overflow-y:auto;">
      <div class="dk-sheet-title" style="display:flex;justify-content:space-between;align-items:center;">
        <span>📦 مخزون قطع وتطوير الأسلحة</span>
        <button type="button" id="dk-w-inv-close" style="background:none;border:none;font-size:1.2rem;cursor:pointer;color:#2B1D0E;">✕</button>
      </div>
      <div style="padding:10px 14px;display:flex;flex-direction:column;gap:8px;">
        <div style="font-size:0.75rem;color:#5C4326;margin-bottom:4px;">كافة المواد والموارد الخاصة بصقل وترقية أسلحتك:</div>
        ${inv.map(item => `
          <div style="display:flex;align-items:center;justify-content:space-between;background:#FAF3E0;border:1.5px solid #C8A25A;border-radius:10px;padding:8px 12px;box-shadow:0 1px 3px rgba(0,0,0,0.06);">
            <div style="display:flex;align-items:center;gap:10px;">
              <span style="font-size:1.6rem;">${item.icon}</span>
              <div>
                <div style="font-weight:800;color:#2B1D0E;font-size:0.85rem;">${item.name}</div>
                <div style="font-size:0.68rem;color:#5C4326;">${item.desc}</div>
                <div style="font-size:0.62rem;color:#8a6020;">المصدر: ${item.src}</div>
              </div>
            </div>
            <div style="font-size:1.1rem;font-weight:900;color:#2B1D0E;background:#f3e5c8;border:1px solid #c9a24a;border-radius:8px;padding:3px 10px;min-width:44px;text-align:center;">
              ${formatNumber(item.count)}
            </div>
          </div>
        `).join("")}
      </div>
    </div>`;

  document.body.appendChild(modal);
  document.body.style.overflow = "hidden";
  modal.querySelector("#dk-w-inv-close")?.addEventListener("click", () => {
    modal.remove();
    document.body.style.overflow = "";
  });
  modal.addEventListener("click", (e) => {
    if (e.target === modal) {
      modal.remove();
      document.body.style.overflow = "";
    }
  });
}

function renderProfileHtml(ui, prefs, activeTab = "overview") {
  const eco = ui?.economy;
  const username = ui?.world?.username || localStorage.getItem("player_username") || "قائد الصحراء";
  const playerId = getPlayerDisplayId(username);
  const level = eco?.level ?? 1;
  const xp = Math.floor(eco?.xp || 0);
  const nextXp = Math.max(1, Math.floor(eco?.nextLevelXp || 100));
  const xpPct = Math.min(100, Math.round((xp / nextXp) * 100));
  const power = formatNumber(eco?.totalPower || 0);
  const kills = formatNumber(eco?.kills || 0);
  const brWins = formatNumber(ui?.world?.brWins || 0);
  const prestigeLvl = ui?.prestige?.level || 0;
  const villageName = ui?.village?.currentVillage?.name || "الواحة";
  const allianceName = ui?.allianceManager?.myAlliance?.name || "بدون قبيلة";
  const genderLabel = prefs.gender === "female" ? "أنثى 🧕" : "ذكر 🧔";

  const allAch = ui?.achievements?.getAll ? ui.achievements.getAll() : [];
  const unlockedAch = allAch.filter((a) => a.completed);
  const achTotal = allAch.length;
  const achCount = unlockedAch.length;

  const avatarChoices = (AVATAR_OPTIONS[prefs.gender] || AVATAR_OPTIONS.male)
    .map((av) => `<button type="button" class="dk-av-opt ${av === prefs.avatar ? "active" : ""}" data-avatar="${av}">${av}</button>`)
    .join("");

  const achBadges = unlockedAch.length
    ? unlockedAch.slice(0, 12).map((a) => `
        <div class="dk-prof-badge" title="${escProfileHtml(a.desc || a.title)}">
          <span class="dk-prof-badge-ico">${a.icon || "🏆"}</span>
          <span class="dk-prof-badge-txt">${escProfileHtml(a.title)}</span>
        </div>`).join("")
    : `<div class="dk-prof-empty">لا توجد إنجازات مفتوحة بعد — واصل التقدم في الصحراء!</div>`;

  const overviewSection = `
    <div class="dk-prof-stats">
      <div class="dk-prof-stat"><span>⚔️ القوة (UPS)</span><b>${power}</b></div>
      <div class="dk-prof-stat"><span>🏕️ القرية</span><b>${escProfileHtml(villageName)}</b></div>
      <div class="dk-prof-stat"><span>💀 القتلات</span><b>${kills}</b></div>
      <div class="dk-prof-stat"><span>👑 الباتل رويال</span><b>${brWins}</b></div>
      <div class="dk-prof-stat"><span>✨ إعادة الميلاد</span><b>${prestigeLvl}</b></div>
      <div class="dk-prof-stat"><span>🏆 الإنجازات</span><b>${achCount} / ${achTotal}</b></div>
    </div>

    <div class="dk-prof-section">
      <div class="dk-prof-sec-title">الجنس والصورة الرمزية</div>
      <div class="dk-prof-gender-row">
        <button type="button" class="dk-gender-btn ${prefs.gender === "male" ? "active" : ""}" data-gender="male">🧔 ذكر</button>
        <button type="button" class="dk-gender-btn ${prefs.gender === "female" ? "active" : ""}" data-gender="female">🧕 أنثى</button>
      </div>
      <div class="dk-prof-avatars">${avatarChoices}</div>
    </div>

    <div class="dk-prof-section">
      <div class="dk-prof-sec-head">
        <span class="dk-prof-sec-title">أبرز الإنجازات (${achCount}/${achTotal})</span>
        <button type="button" class="dk-prof-all-ach" id="dk-prof-open-ach">عرض الكل ←</button>
      </div>
      <div class="dk-prof-badges">${achBadges}</div>
    </div>
  `;

  const statsSection = `
    <div style="display:flex;flex-direction:column;gap:8px;padding-top:4px;">
      <div class="dk-prof-stats">
        <div class="dk-prof-stat"><span>⚔️ إجمالي القوة</span><b>${power}</b></div>
        <div class="dk-prof-stat"><span>💀 القتلى</span><b>${kills}</b></div>
        <div class="dk-prof-stat"><span>👑 انتصارات الحرب</span><b>${brWins}</b></div>
        <div class="dk-prof-stat"><span>🏕️ القرية الحالية</span><b>${escProfileHtml(villageName)}</b></div>
        <div class="dk-prof-stat"><span>🛡️ التحالف</span><b>${escProfileHtml(allianceName)}</b></div>
        <div class="dk-prof-stat"><span>✨ مرات إعادة الميلاد</span><b>${prestigeLvl}</b></div>
      </div>
      <div style="background:#FAF3E0;border:1.5px solid #C8A25A;border-radius:12px;padding:10px;margin-top:4px;">
        ${renderPowerBreakdown(ui)}
      </div>
    </div>
  `;

  return `
    <div class="dk-prof-card" role="dialog" aria-modal="true" aria-label="ملف اللاعب">
      <div class="dk-prof-head">
        <div class="dk-prof-avatar-lg">${prefs.avatar}</div>
        <div class="dk-prof-ident">
          <div class="dk-prof-name">${escProfileHtml(username)}</div>
          <div class="dk-prof-id-row">
            <span class="dk-prof-id" dir="ltr">#${playerId}</span>
            <button type="button" class="dk-prof-copy-btn" id="dk-prof-copy-id" data-copy-id="${escProfileHtml(username)}" data-pid="${playerId}">📋 نسخ ID</button>
          </div>
          <div class="dk-prof-sub">
            <span class="dk-prof-pill">المستوى ${level}</span>
            <span class="dk-prof-pill">${genderLabel}</span>
            <span class="dk-prof-pill">🛡️ ${escProfileHtml(allianceName)}</span>
          </div>
          <div class="dk-prof-xp">
            <div class="dk-prof-xp-bar"><div class="dk-prof-xp-fill" style="width:${xpPct}%"></div></div>
            <span>${formatNumber(xp)} / ${formatNumber(nextXp)} XP</span>
          </div>
        </div>
        <button type="button" class="dk-prof-close" id="dk-prof-close-btn" aria-label="إغلاق">✕</button>
      </div>

      <!-- تبويبات البروفايل: الملف الشخصي والإحصائيات -->
      <div style="display:flex;gap:6px;margin:8px 0;">
        <button type="button" class="dk-prof-tab-btn" data-ptab="overview" style="flex:1;padding:6px;border-radius:8px;font-weight:800;border:1.5px solid #C8A25A;background:${activeTab === 'overview' ? '#C8A25A' : '#FAF3E0'};color:${activeTab === 'overview' ? '#fff' : '#2B1D0E'};cursor:pointer;">👤 الملف الشخصي</button>
        <button type="button" class="dk-prof-tab-btn" data-ptab="stats" style="flex:1;padding:6px;border-radius:8px;font-weight:800;border:1.5px solid #C8A25A;background:${activeTab === 'stats' ? '#C8A25A' : '#FAF3E0'};color:${activeTab === 'stats' ? '#fff' : '#2B1D0E'};cursor:pointer;">📊 الإحصائيات والقوة</button>
      </div>

      ${activeTab === "stats" ? statsSection : overviewSection}
    </div>
  `;
}

function openProfileModal(ui) {
  closeWallet();
  closeProfileModal();
  const overlay = document.createElement("div");
  overlay.id = "dk-profile-overlay";
  overlay.className = "dk-prof-overlay";
  let curTab = "overview";

  const bindAndRender = () => {
    const prefs = getProfilePrefs();
    overlay.innerHTML = renderProfileHtml(ui, prefs, curTab);
    overlay.querySelector("#dk-prof-close-btn")?.addEventListener("click", closeProfileModal);
    overlay.querySelectorAll(".dk-prof-tab-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        curTab = btn.dataset.ptab || "overview";
        bindAndRender();
      });
    });
    overlay.querySelector("#dk-prof-copy-id")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const usernameToCopy = btn.dataset.copyId || "";
      const pid = btn.dataset.pid || "";
      const copyVal = usernameToCopy ? `${usernameToCopy} (#${pid})` : `#${pid}`;
      try {
        await navigator.clipboard?.writeText(usernameToCopy || pid);
      } catch { /* تجاهل */ }
      ui?.showNotification?.(`📋 تم نسخ معرّف اللاعب: ${copyVal}`);
    });
    overlay.querySelector("#dk-prof-open-ach")?.addEventListener("click", () => {
      closeProfileModal();
      ui?.showScreen?.("achievements");
    });
    overlay.querySelectorAll(".dk-gender-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const g = btn.dataset.gender === "female" ? "female" : "male";
        const cur = getProfilePrefs();
        const nextAv = AVATAR_OPTIONS[g].includes(cur.avatar) ? cur.avatar : AVATAR_OPTIONS[g][0];
        saveProfilePrefs({ gender: g, avatar: nextAv });
        bindAndRender();
      });
    });
    overlay.querySelectorAll(".dk-av-opt").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cur = getProfilePrefs();
        saveProfilePrefs({ ...cur, avatar: btn.dataset.avatar || cur.avatar });
        bindAndRender();
      });
    });
  };

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeProfileModal();
  });
  document.body.appendChild(overlay);
  bindAndRender();
}

export default { injectDesertKingdomUI };
