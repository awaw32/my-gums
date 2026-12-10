/**
 * =============================================================================
 *  🌐 طبقة الترجمة: العربية (الأصل) والإنجليزية
 * =============================================================================
 *  النصوص مكتوبة بالعربية داخل الكود. بدل لمس كل ملف، تترجم هذه الطبقة ما
 *  يظهر للاعب لحظة ظهوره:
 *    - كل نص في الصفحة وخصائص title وplaceholder وaria-label وdata-label
 *      (MutationObserver يلتقط ما يُرسم لاحقًا)
 *    - النصوص المرسومة على الـ canvas (fillText / strokeText / measureText)
 *  الترجمة بالمقاطع: كل سلسلة كلمات عربية متصلة تُبحث في القاموس كما هي،
 *  والأرقام والرموز والأسماء حولها تبقى كما هي. ما ليس في القاموس يبقى عربيًا.
 *  القاموس: js/i18n-en.js، ويُولَّد مقاطعه scripts/i18n-runs.mjs.
 * =============================================================================
 */

/** القاموس يُحمَّل فقط عند اختيار الإنجليزية، فلا يدفع لاعب العربية حجمه */
let EN = {};

const LANG_KEY = "dk_lang";
const LETTERS = "ء-غـ-ٰٟ-ۓ";
/** نفس تعريف المقطع في scripts/i18n-runs.mjs */
export const RUN_RE = new RegExp(`[${LETTERS}]+(?:[ \\u00A0]+[${LETTERS}]+)*`, "g");
const HAS_AR = new RegExp(`[${LETTERS}]`);
const ATTRS = ["title", "placeholder", "aria-label", "data-label"];

let lang = "ar";
try { lang = (typeof localStorage !== "undefined" && localStorage.getItem(LANG_KEY)) || "ar"; } catch { /* بلا تخزين */ }

export function getLang() {
  return lang;
}

/** تبديل اللغة: يُحفظ ثم تُعاد تهيئة الصفحة (أبسط وأضمن من ترجمة عكسية) */
export function setLang(next, { reload = true } = {}) {
  lang = next === "en" ? "en" : "ar";
  try { localStorage.setItem(LANG_KEY, lang); } catch { /* بلا تخزين */ }
  if (reload && typeof location !== "undefined") location.reload();
}

/** مقطع مركّب في الكود (مثل «ابنِ» + اسم مبنى): أطول تطابق من اليسار كلمةً كلمة */
function splitRun(run, dict) {
  const w = run.split(/[ \u00A0]+/);
  if (w.length < 2) return run;
  const out = [];
  for (let i = 0; i < w.length;) {
    let j = w.length;
    for (; j > i; j--) {
      const hit = dict[w.slice(i, j).join(" ")];
      if (hit !== undefined) { out.push(hit); break; }
    }
    if (j > i) i = j; else out.push(w[i++]);
  }
  return out.join(" ");
}

/** ترجمة نص واحد حسب اللغة الحالية (أو قاموس آخر للاختبار) */
export function tr(text, dict, force = false) {
  dict = dict || EN;
  if ((!force && lang !== "en") || typeof text !== "string" || !HAS_AR.test(text)) return text;
  return text
    .replace(RUN_RE, (run) => dict[run] ?? splitRun(run, dict))
    .replace(/،/g, ",")
    .replace(/؛/g, ";")
    .replace(/؟/g, "?")
    .replace(/[«»]/g, '"');
}

const done = typeof WeakMap !== "undefined" ? new WeakMap() : null;

/** عنصر بعلامة data-no-tr (مثل زر «العربية») يبقى كما هو */
const skip = (el) => !!el?.closest?.("[data-no-tr]");

function translateText(node) {
  const v = node.nodeValue;
  if (!v || done?.get(node) === v || !HAS_AR.test(v) || skip(node.parentElement)) return;
  const out = tr(v);
  done?.set(node, out);
  if (out !== v) node.nodeValue = out;
}

function translateAttrs(el) {
  for (const a of ATTRS) {
    const v = el.getAttribute?.(a);
    if (v && HAS_AR.test(v)) {
      const out = tr(v);
      if (out !== v) el.setAttribute(a, out);
    }
  }
}

export function translateTree(root) {
  if (!root) return;
  if (root.nodeType === 3) { translateText(root); return; }
  if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
  const tag = root.nodeName;
  if (tag === "SCRIPT" || tag === "STYLE" || tag === "TEXTAREA") return;
  if (root.nodeType === 1) translateAttrs(root);
  const walker = root.ownerDocument?.createTreeWalker
    ? root.ownerDocument.createTreeWalker(root, 1 | 4)
    : document.createTreeWalker(root, 1 | 4);
  let n = walker.nextNode();
  while (n) {
    if (n.nodeType === 3) {
      const p = n.parentNode?.nodeName;
      if (p !== "SCRIPT" && p !== "STYLE" && p !== "TEXTAREA") translateText(n);
    } else translateAttrs(n);
    n = walker.nextNode();
  }
}

function patchCanvas() {
  const P = typeof CanvasRenderingContext2D !== "undefined" ? CanvasRenderingContext2D.prototype : null;
  if (!P || P._dkI18n) return;
  P._dkI18n = true;
  const cache = new Map();
  const t = (s) => {
    if (typeof s !== "string" || !HAS_AR.test(s)) return s;
    let v = cache.get(s);
    if (v === undefined) {
      v = tr(s);
      if (cache.size > 5000) cache.clear();
      cache.set(s, v);
    }
    return v;
  };
  for (const fn of ["fillText", "strokeText", "measureText"]) {
    const orig = P[fn];
    P[fn] = function (text, ...rest) { return orig.call(this, t(text), ...rest); };
  }
}

/** يُستدعى مرة عند بدء الصفحة */
export async function installI18n() {
  if (typeof document === "undefined") return;
  const html = document.documentElement;
  if (lang !== "en") return;
  try { EN = (await import("./i18n-en.js")).default; } catch { return; }
  html.lang = "en";
  html.dir = "ltr";
  html.classList.add("lang-en");
  document.title = tr(document.title);
  patchCanvas();
  const start = () => {
    translateTree(document.body);
    const mo = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === "characterData") translateText(m.target);
        else if (m.type === "attributes") translateAttrs(m.target);
        else for (const n of m.addedNodes) translateTree(n);
      }
    });
    mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  };
  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
}
