"use strict";

/**
 * =============================================================================
 *  🏁 شاشة نهاية النمط: انتصار أو هزيمة
 * =============================================================================
 *  - الانتصار: راية ذهبية، والغنائم بصورها وأعدادها أسفلها.
 *  - الهزيمة: من قتلك (لاعب باسمه أو وحش)، ما خسرته وما احتفظت به، وأزرار
 *    «قوِّ نفسك» (الأسلحة، الجيش، المعرفة) تذهب مباشرة إلى الصفحة.
 *  - دائمًا: «العودة للأراضي» أو «العب مجددًا» (شاشة التجهيز للنمط نفسه).
 * =============================================================================
 */

import { shareText, resultMessage } from "../share.js";
import { goTo, DESTINATIONS } from "./goto.js";

export const RES_IMG = {
  gold: "assets/images/resources/gold_32.png",
  cash: "assets/images/resources/money_32.png",
  gems: "assets/images/resources/gems_32.png",
  relics: "assets/images/resources/artifacts_32.png",
  rare: "assets/images/resources/desertgem_32.png",
  xp: "assets/images/resources/scrolls_32.png",
  power: "assets/images/resources/power_32.png",
  bandage: "assets/images/items/bandage.png",
};

const BOOST_IMG = {
  weapons: "assets/images/items/fire_sword.png",
  army: "assets/images/upgrades/army.png",
  knowledge: "assets/images/upgrades/knowledge.png",
};

const MODE_NAMES = { extraction: "استخراج الذهب", horde: "الحشد", cave: "كهف الاستكشاف" };

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function formatCount(n) {
  const v = Math.floor(Number(n) || 0);
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M`;
  if (v >= 1e4) return `${(v / 1e3).toFixed(v >= 1e5 ? 0 : 1)}K`;
  return String(v);
}

function tile(it, cls = "") {
  const art = it.img
    ? `<img src="${esc(it.img)}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'),{textContent:'${esc(it.icon || "🎁")}'}))">`
    : `<span>${esc(it.icon || "🎁")}</span>`;
  return `<div class="me-tile ${cls} r-${esc(it.rarity || "common")}" title="${esc(it.label || "")}">
    <div class="me-tile-art">${art}</div>
    <div class="me-tile-n">${esc(formatCount(it.n))}</div>
    ${it.label ? `<div class="me-tile-label">${esc(it.label)}</div>` : ""}
  </div>`;
}

/**
 * @param {object} world WorldMap
 * @param {{won:boolean, mode:string, title?:string, sub?:string,
 *   killer?:{name:string, icon?:string, isPlayer?:boolean},
 *   rewards?:Array<{img?:string, icon?:string, n:number, label?:string, rarity?:string}>,
 *   lost?:Array, stats?:Array<{label:string, value:any}>, retry?:boolean}} opts
 */
/** سطر المشاركة: النمط والعنوان وأهم الأرقام */
export function shareLine(opts = {}) {
  const mode = MODE_NAMES[opts.mode] || "ملك الصحراء";
  const stats = (opts.stats || []).slice(0, 3).map((s) => `${s.label}: ${s.value}`).join(" · ");
  const head = opts.won ? `🏆 فزت في «${mode}»` : `⚔️ لعبت «${mode}»`;
  return [head + (opts.title ? ` — ${opts.title}` : ""), stats].filter(Boolean).join("\n");
}

export function showModeEndScreen(world, opts) {
  if (typeof document === "undefined") return null;
  document.getElementById("mode-end-overlay")?.remove();
  document.getElementById("mode-result-overlay")?.remove();
  document.getElementById("wipe-overlay")?.remove();
  const ui = world?._ui;
  const won = !!opts.won;
  const rewards = (opts.rewards || []).filter((r) => Number(r.n) > 0);
  const lost = (opts.lost || []).filter((r) => Number(r.n) > 0);
  const el = document.createElement("div");
  el.id = "mode-end-overlay";
  el.className = `mode-end-overlay ${won ? "won" : "lost"}`;
  el.setAttribute("data-no-emoji", ""); // إيموجي الجهاز هنا أوضح من صور المربعات
  const killer = opts.killer
    ? `<div class="me-killer">
        <div class="me-killer-ava ${opts.killer.isPlayer ? "pl" : "mon"}">${esc(opts.killer.icon || (opts.killer.isPlayer ? "⚔️" : "👹"))}</div>
        <div class="me-killer-txt"><small>${opts.killer.isPlayer ? "نهبك اللاعب" : "سقطت أمام"}</small><b>${esc(opts.killer.name)}</b></div>
      </div>`
    : "";
  const stats = (opts.stats || []).map((s) => `<span class="me-stat"><small>${esc(s.label)}</small><b>${esc(s.value)}</b></span>`).join("");
  const powers = (opts.powers || []).map((p) => `<span class="mh-power${p.epic ? " epic" : ""}" title="${esc(p.name)}"><img src="${esc(p.icon)}" alt="${esc(p.name)}">${p.epic ? "" : `<b>${"★".repeat(p.rank)}</b>`}</span>`).join("");
  const boost = won ? "" : `
    <div class="me-sec">💪 قوِّ نفسك للمرة القادمة</div>
    <div class="me-boost">${["weapons", "army", "knowledge"].map((d) => `
      <button type="button" class="me-boost-btn" data-go="${d}"><img src="${BOOST_IMG[d]}" alt="">${DESTINATIONS[d].label}</button>`).join("")}
    </div>`;
  el.innerHTML = `
    <div class="me-card">
      <div class="me-mode">${esc(MODE_NAMES[opts.mode] || "")}</div>
      <div class="me-flag" aria-hidden="true"><i class="me-pole"></i><i class="me-cloth"></i></div>
      <div class="me-ribbon"><span>${won ? "انتصار" : "هزيمة"}</span></div>
      ${opts.title ? `<div class="me-title">${esc(opts.title)}</div>` : ""}
      ${opts.sub ? `<div class="me-sub">${esc(opts.sub)}</div>` : ""}
      ${killer}
      ${stats ? `<div class="me-stats">${stats}</div>` : ""}
      ${powers ? `<div class="me-sec">✨ قوى جولتك</div><div class="me-powers">${powers}</div>` : ""}
      ${rewards.length ? `<div class="me-sec">${won ? "🎁 الغنائم" : "✅ احتفظت بـ"}</div><div class="me-tiles">${rewards.map((r) => tile(r)).join("")}</div>` : ""}
      ${lost.length ? `<div class="me-sec lost">💀 خسرت</div><div class="me-tiles">${lost.map((r) => tile(r, "lost")).join("")}</div>` : ""}
      ${!rewards.length && !lost.length ? `<div class="me-empty">${won ? "" : "لم تحمل شيئًا هذه المرة"}</div>` : ""}
      ${boost}
    </div>
    <div class="me-actions">
        <button type="button" class="me-btn me-home" data-go="territories">🏜️ العودة للأراضي</button>
        ${opts.retry === false ? "" : `<button type="button" class="me-btn me-retry" data-go="${esc(opts.mode)}">🔁 العب مجددًا</button>`}
    </div>
    ${won || stats ? `<button type="button" class="me-share" data-share>📤 شارك نتيجتك</button>` : ""}`;
  document.body.appendChild(el);
  el.addEventListener("click", (e) => {
    if (e.target.closest("[data-share]")) {
      shareText(resultMessage(shareLine(opts), world?.myPid)).then((r) => {
        if (r === "copied") ui?.showNotification?.("📋 نُسخت نتيجتك: الصقها لأصدقائك");
      });
      return;
    }
    const b = e.target.closest("[data-go]");
    if (!b) return;
    el.remove();
    goTo(ui, b.dataset.go);
  });
  globalThis.window?._audio?.playSound?.(won ? "victory" : "defeat");
  if (won) globalThis.window?.celebrate?.("mode_win", opts.title || "");
  return el;
}
