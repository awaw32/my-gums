/**
 * 👝 صرّة الغنائم: سطر صغير أعلى الخريطة يبيّن ما جمعته في هذه الطلعة، ويزيد لحظة
 * الالتقاط. في الغارة يعرض المحمول وسعة الحقيبة. (كان ما تجمعه لا يظهر له رقم على
 * الخريطة إطلاقًا: شريط الموارد في شاشة الأراضي وحدها.)
 */
import { rewardParts } from "../map-events.js";
import { piecesText } from "../map-treasure.js";

const KEYS = ["cash", "gold", "salt", "copper"];
let shown = "";

/** بداية طلعة أو جولة جديدة */
export function resetPouch(w) {
  if (w) w._pouch = Object.fromEntries(KEYS.map((k) => [k, 0]));
}

/** يضيف ما جُمع للتو */
export function addToPouch(w, reward = {}) {
  if (!w) return;
  if (!w._pouch) resetPouch(w);
  for (const k of KEYS) w._pouch[k] += Math.max(0, Math.floor(Number(reward[k]) || 0));
}

/** نص الصرّة ("" = لا شيء يُعرض بعد) */
export function pouchText(w) {
  const mode = w?._activeMode;
  if (typeof mode?.pouchLabel === "function") return mode.pouchLabel();
  const map = piecesText(w); // 🗺️ قطع خريطة الكنز
  return [...(w?._pouch ? rewardParts(w._pouch) : []), ...(map ? [map] : [])].join("  ");
}

/** يُستدعى كل إطار: يكتب في الصفحة عند تغيّر النص فقط */
export function drawPouch(w) {
  if (typeof document === "undefined" || !document.body) return;
  const text = w.mode === "battle_royale" ? "" : pouchText(w);
  let el = document.getElementById("loot-pouch");
  if (text === shown && el) return;
  if (!el) {
    if (!text) return;
    el = document.createElement("div");
    el.id = "loot-pouch";
    document.body.appendChild(el);
  }
  shown = text;
  el.textContent = text;
  el.classList.toggle("show", !!text);
  el.classList.remove("bump");
  if (text) {
    void el.offsetWidth;
    el.classList.add("bump");
  }
}
