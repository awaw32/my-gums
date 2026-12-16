/**
 * 🚪 screen-transition.js — باب القصر بين الشاشات الكبرى
 *
 * عند الدخول إلى الخريطة أو أي نمط (وعند الرجوع منها إلى القرية) كانت الشاشة تقفز
 * فجأة. الآن يظهر باب القصر مغلقًا فوق الشاشة الجديدة، وعليه شعار اللعبة وحلقة
 * التحميل (ولوحة النمط واسمه عند دخول نمط)، ثم ينفتح المصراعان كاشفين ما خلفه.
 *
 * - الرسومات من لوحة صاحب المشروع (16 ديسمبر): ORNAMENT_IMG و MODE_LOADING_ART.
 * - لا يحجب اللعب: الطبقة لا تلتقط اللمس، وتزول وحدها بعد ~1.3 ثانية.
 * - من فعّل «تقليل الحركة» في جهازه لا يرى الباب إطلاقًا.
 */
import { ORNAMENT_IMG, MODE_LOADING_ART } from "./art-icons.js";

/** اسم كل نمط على لوحة الدخول + سطر قصير تحته */
export const MODE_GATE_INFO = {
  cave: { title: "كهف الاستكشاف", sub: "انزل طابقًا بعد طابق… والظلام أشد" },
  extraction: { title: "نمط الاستخراج", sub: "اجمع الكنوز واخرج قبل أن يُغلق المخرج" },
  horde: { title: "نمط الحشد", sub: "اصمد أمام الموجات مع رفاقك" },
  royale: { title: "المعركة الملكية", sub: "العاصفة تضيق… آخر من يبقى هو الملك" },
  arena: { title: "الساحة", sub: "بطل في مواجهة بطل" },
  campaign: { title: "الخريطة المفتوحة", sub: "قُد جيشك عبر الكثبان" },
};

const HOLD_MS = 650; // الباب مغلق مع اللوحة
const OPEN_MS = 560; // مدة انفتاح المصراعين
let active = null;

function reducedMotion() {
  try { return !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches; } catch { return false; }
}

/**
 * يُظهر الباب مغلقًا ثم يفتحه.
 * @param {{mode?: keyof MODE_GATE_INFO | null, hold?: number}} [opts]
 * @returns {HTMLElement|null} الطبقة (أو null إن لم تُعرض)
 */
export function playGateReveal({ mode = null, hold = HOLD_MS } = {}) {
  if (typeof document === "undefined" || !document.body) return null;
  if (reducedMotion()) return null;
  active?.remove();
  const info = mode ? MODE_GATE_INFO[mode] : null;
  const art = mode ? MODE_LOADING_ART[mode] : null;
  const el = document.createElement("div");
  el.className = "dk-gate" + (info ? " has-card" : "");
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = `
    <div class="dk-gate-door dk-gate-left" style="background-image:url('${ORNAMENT_IMG.door_left}')"></div>
    <div class="dk-gate-door dk-gate-right" style="background-image:url('${ORNAMENT_IMG.door_right}')"></div>
    <div class="dk-gate-center">
      ${info ? `
        <div class="dk-gate-card">
          ${art ? `<img class="dk-gate-art" src="${art}" alt="" draggable="false">` : ""}
          <div class="dk-gate-copy"><b>${info.title}</b><small>${info.sub}</small></div>
        </div>` : ""}
      <div class="dk-gate-seal">
        <img class="dk-gate-ring" src="${ORNAMENT_IMG.ring}" alt="" draggable="false">
        <img class="dk-gate-crest" src="${ORNAMENT_IMG.crest}" alt="" draggable="false">
      </div>
    </div>`;
  document.body.appendChild(el);
  active = el;
  const t = Math.max(0, hold);
  setTimeout(() => el.classList.add("is-open"), t);
  setTimeout(() => {
    el.remove();
    if (active === el) active = null;
  }, t + OPEN_MS + 80);
  return el;
}

/** النمط الحالي للعالم كما يُعرض على لوحة الدخول */
export function gateModeFor(world) {
  if (!world) return "campaign";
  const m = world._activeMode?.modeName;
  if (m && MODE_GATE_INFO[m]) return m;
  if (world.mode === "battle_royale") return "royale";
  return "campaign";
}
