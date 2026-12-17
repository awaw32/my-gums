"use strict";

/**
 * =============================================================================
 *  🧭 «من أين أجلب المورد؟»
 * =============================================================================
 *  كل زر ترقية لا تكفيه الموارد يبقى قابلًا للضغط ويحمل data-need (المورد
 *  الناقص وكميته). ضغطه يفتح نافذة تعرض كل مورد ناقص، وكم معك منه، ومن أين
 *  يُجلب، مع زر «اذهب» ينقلك إلى المكان مباشرة. المصادر هنا مطابقة لجدول
 *  الموارد في docs/DEVELOPER_GUIDE-ECONOMY.md (القسم 2).
 * =============================================================================
 */

import { RESOURCE_TYPES, formatNumber } from "../economy.js";
import { goTo, DESTINATIONS } from "./goto.js";

/** أسماء مفاتيح تكاليف قديمة ← مفتاح المورد في الاقتصاد */
const KEY_ALIAS = { artifact: "artifacts", money: "cash" };

export const RESOURCE_IMG = {
  cash: "assets/images/resources/money_32.png",
  gold: "assets/images/resources/gold_32.png",
  gems: "assets/images/resources/gems_32.png",
  hammers: "assets/images/resources/hammers_32.png",
  scrolls: "assets/images/resources/scrolls_32.png",
  food: "assets/images/resources/food_32.png",
  artifacts: "assets/images/resources/artifacts_32.png",
  desertGem: "assets/images/resources/desertgem_32.png",
  water: "assets/images/resources/water_32.png",
  salt: "assets/images/resources/salt_32.png",
  leather: "assets/images/resources/leather_32.png",
  copper: "assets/images/resources/copper_32.png",
  herbs: "assets/images/resources/herbs_32.png",
};

/** المصادر مرتبة من الأسرع: { dest, text } — dest مفتاح من DESTINATIONS */
export const RESOURCE_SOURCES = {
  cash: [
    { dest: "map", text: "اصطد الوحوش في الخريطة المفتوحة" },
    { dest: "territories", text: "اجمع دخل مباني قريتك وارفعها" },
    { dest: "invest", text: "استثمر مالك ليعود بربح" },
    { dest: "market", text: "بِع ذهبًا أو جواهر في السوق" },
  ],
  gold: [
    { dest: "extraction", text: "سلّم الذهب في نمط الاستخراج (الأسرع)" },
    { dest: "horde", text: "اصمد موجات أكثر في الحشد" },
    { dest: "cave", text: "انزل أعمق في الكهف واخرج بالآثار" },
    { dest: "kingdom", text: "خزانة الموارد تنتج ذهبًا كل دقيقة" },
  ],
  gems: [
    { dest: "quests", text: "أكمل المهام اليومية" },
    { dest: "achievements", text: "استلم مكافآت الإنجازات" },
    { dest: "map", text: "اهزم الزعماء في الخريطة" },
  ],
  hammers: [
    { dest: "map", text: "وحوش الخريطة تُسقط المطارق والزعيم يُسقط أكثر" },
    { dest: "territories", text: "ورشة السلاح في الأطلال، وساحة التدريب في الواحة" },
    { dest: "market", text: "قايض الذهب بالمطارق في السوق (تبويب الصرف)" },
    { dest: "quests", text: "مكافآت المهام" },
    { dest: "map", text: "صناديق الكنز في الخريطة" },
    { dest: "horde", text: "قتلى الحشد والكهف والاستخراج بفرصة صغيرة" },
    { dest: "daily", text: "مكافأة الدخول اليومي" },
  ],
  scrolls: [
    { dest: "map", text: "وحوش الخريطة تُسقط المخطوطات والزعيم يُسقطها دائمًا" },
    { dest: "territories", text: "مكتبة المخطوطات في الأطلال، وخيمة القائد في الواحة" },
    { dest: "market", text: "قايض الذهب بالمخطوطات في السوق (تبويب الصرف)" },
    { dest: "quests", text: "مكافآت المهام والقصة" },
    { dest: "map", text: "صناديق الكنز والزعماء في الخريطة" },
  ],
  food: [
    { dest: "territories", text: "مزرعة الطعام ومخيم الجنود في قريتك" },
    { dest: "oasis", text: "الواحات المحتلة" },
  ],
  artifacts: [
    { dest: "map", text: "الزعماء وصناديق الكنز" },
    { dest: "events_panel", text: "الأحداث" },
  ],
  desertGem: [
    { dest: "map", text: "كل زعيم يُسقط من 1 إلى 5" },
    { dest: "knowledge", text: "بحوث «التجارة» تزيد فرصتها" },
    { dest: "events_panel", text: "الأحداث" },
  ],
  water: [
    { dest: "territories", text: "مضخة الماء في قريتك" },
    { dest: "oasis", text: "الواحات" },
  ],
  salt: [{ dest: "inventory", text: "التحلية: 10 ماء ← 2 ملح" }],
  leather: [{ dest: "map", text: "اصطد الذئاب والعقارب واللصوص" }],
  copper: [
    { dest: "map", text: "وحوش الجبل والفرسان" },
    { dest: "territories", text: "منجم الذهب في قريتك" },
  ],
  herbs: [{ dest: "oasis", text: "الواحات المحتلة تنتج أعشابًا" }],
};

const EXTRA_DEST = {
  quests: { icon: "📋", label: "المهام" },
  achievements: { icon: "🏅", label: "الإنجازات" },
  daily: { icon: "🎁", label: "الدخول اليومي" },
  inventory: { icon: "🎒", label: "المخزون" },
  events_panel: { icon: "🎉", label: "الأحداث" },
};
for (const [k, v] of Object.entries(EXTRA_DEST)) if (!DESTINATIONS[k]) DESTINATIONS[k] = v;

/** @returns {Array<{res:string, need:number, have:number, missing:number}>} */
export function missingResources(economy, cost, qty = 1) {
  const out = [];
  if (!economy || !cost) return out;
  for (const [k, v] of Object.entries(cost)) {
    const res = KEY_ALIAS[k] || k;
    const need = Math.ceil((Number(v) || 0) * qty);
    if (need <= 0) continue;
    const have = Math.floor(economy.resources?.[res] || 0);
    if (!economy.canAfford(res, need)) out.push({ res, need, have, missing: Math.max(1, need - have) });
  }
  return out;
}

/** القيمة لخاصية data-need على زر ترقية (فارغة إن كانت الموارد كافية) */
export function needAttr(economy, cost, qty = 1) {
  const m = missingResources(economy, cost, qty);
  if (!m.length) return "";
  const data = Object.fromEntries(m.map((x) => [x.res, x.need]));
  return ` data-need='${JSON.stringify(data).replace(/'/g, "&#39;")}'`;
}

/** خصائص زر ترقية لا يُضغط الآن: data-need إن نقصت موارد، وإلا disabled */
export function needOrDisabled(economy, cost, title = "") {
  const attr = needAttr(economy, cost);
  if (!attr) return "disabled";
  return title ? `${attr} data-need-title="${String(title).replace(/"/g, "&quot;")}"` : attr;
}

/** يضبط data-need على زر موجود (للأزرار التي تُحدَّث دون إعادة رسم) */
export function setNeed(btn, economy, cost, qty = 1) {
  if (!btn) return false;
  const m = missingResources(economy, cost, qty);
  if (m.length) btn.dataset.need = JSON.stringify(Object.fromEntries(m.map((x) => [x.res, x.need])));
  else delete btn.dataset.need;
  btn.classList.toggle("need-res", m.length > 0);
  return m.length > 0;
}

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function showResourceSources(ui, cost, { title = "الموارد غير كافية" } = {}) {
  if (typeof document === "undefined") return null;
  const eco = ui?.economy;
  const missing = missingResources(eco, cost);
  if (!missing.length) return null;
  document.getElementById("res-source-overlay")?.remove();
  const el = document.createElement("div");
  el.id = "res-source-overlay";
  el.className = "res-source-overlay";
  el.innerHTML = `
    <div class="rso-card" role="dialog" aria-label="${esc(title)}">
      <button type="button" class="rso-x" data-close aria-label="إغلاق">✕</button>
      <div class="rso-title">${esc(title)}</div>
      <div class="rso-sub">هذا ما ينقصك، ومن أين تجلبه</div>
      ${missing.map((m) => {
        const t = RESOURCE_TYPES[m.res] || { name: m.res, icon: "•" };
        const pct = Math.min(100, Math.round((m.have / m.need) * 100));
        const srcs = RESOURCE_SOURCES[m.res] || [{ dest: "map", text: "اجمعه من الخريطة" }];
        return `
        <div class="rso-res">
          <div class="rso-head">
            <img src="${RESOURCE_IMG[m.res] || ""}" alt="" onerror="this.style.display='none'">
            <div class="rso-name"><b>${esc(t.name)}</b><small>ينقصك <span class="rso-miss">${formatNumber(m.missing)}</span> · معك ${formatNumber(m.have)} من ${formatNumber(m.need)}</small></div>
          </div>
          <div class="rso-bar"><i style="width:${pct}%"></i></div>
          ${srcs.map((s) => {
            const d = DESTINATIONS[s.dest] || { icon: "➡️", label: s.dest };
            return `<div class="rso-src"><span class="rso-src-ic">${d.icon}</span><span class="rso-src-t"><b>${esc(d.label)}</b><small>${esc(s.text)}</small></span>
              <button type="button" class="rso-go" data-go="${esc(s.dest)}">اذهب</button></div>`;
          }).join("")}
        </div>`;
      }).join("")}
    </div>`;
  document.body.appendChild(el);
  el.addEventListener("click", (e) => {
    if (e.target === el || e.target.closest("[data-close]")) { el.remove(); return; }
    const b = e.target.closest("[data-go]");
    if (b) { el.remove(); goTo(ui, b.dataset.go); }
  });
  return el;
}

/** من أين ترفع قوتك — حين يمنعك وحش أقوى منك من البناء */
export const POWER_SOURCES = [
  { dest: "army", text: "ارفع مستوى الجنود وطوّر التدريب" },
  { dest: "weapons", text: "اشترِ سلاحًا أقوى أو رقِّ سلاحك" },
  { dest: "knowledge", text: "أبحاث القتال ترفع الضرر والصحة" },
  { dest: "map", text: "اصطد الوحوش لترفع مستواك" },
];

export function showPowerSources(ui, need, have, { title = "قوتك غير كافية" } = {}) {
  if (typeof document === "undefined") return null;
  document.getElementById("res-source-overlay")?.remove();
  const n = Math.ceil(Number(need) || 0), h = Math.floor(Number(have) || 0);
  const pct = n > 0 ? Math.min(100, Math.round((h / n) * 100)) : 100;
  const el = document.createElement("div");
  el.id = "res-source-overlay";
  el.className = "res-source-overlay";
  el.innerHTML = `
    <div class="rso-card" role="dialog" aria-label="${esc(title)}">
      <button type="button" class="rso-x" data-close aria-label="إغلاق">✕</button>
      <div class="rso-title">${esc(title)}</div>
      <div class="rso-sub">ارفع قوتك ثم ارجع وقاتل الحارس</div>
      <div class="rso-res">
        <div class="rso-head"><span style="font-size:1.6rem">⚔️</span>
          <div class="rso-name"><b>القوة</b><small>ينقصك <span class="rso-miss">${formatNumber(Math.max(1, n - h))}</span> · معك ${formatNumber(h)} من ${formatNumber(n)}</small></div>
        </div>
        <div class="rso-bar"><i style="width:${pct}%"></i></div>
        ${POWER_SOURCES.map((s) => {
          const d = DESTINATIONS[s.dest] || { icon: "➡️", label: s.dest };
          return `<div class="rso-src"><span class="rso-src-ic">${d.icon}</span><span class="rso-src-t"><b>${esc(d.label)}</b><small>${esc(s.text)}</small></span>
            <button type="button" class="rso-go" data-go="${esc(s.dest)}">اذهب</button></div>`;
        }).join("")}
      </div>
    </div>`;
  document.body.appendChild(el);
  el.addEventListener("click", (e) => {
    if (e.target === el || e.target.closest("[data-close]")) { el.remove(); return; }
    const b = e.target.closest("[data-go]");
    if (b) { el.remove(); goTo(ui, b.dataset.go); }
  });
  return el;
}

/** مستمع واحد للعبة كلها: أي زر يحمل data-need يفتح النافذة بدل الترقية */
export function installNeedResHandler(ui) {
  if (typeof document === "undefined" || document._needResInstalled) return;
  document._needResInstalled = true;
  document.addEventListener("click", (e) => {
    const btn = e.target?.closest?.("[data-need]");
    if (!btn) return;
    let cost;
    try { cost = JSON.parse(btn.dataset.need); } catch { return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    showResourceSources(ui, cost, { title: btn.dataset.needTitle || "الموارد غير كافية" });
  }, true);
}
