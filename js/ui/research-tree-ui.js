"use strict";

/**
 * =============================================================================
 *  🌳 شجرة البحوث المرئية (صفحة المعرفة)
 * =============================================================================
 *  جذر «خيمة الحكيم» تتفرع منه ثلاثة فروع (عسكري، اقتصادي، سري). كل عقدة
 *  دائرة بمستواها (2/20)، والخط بينها يضيء عندما تُفتح العقدة التالية. لمس
 *  عقدة يفتح بطاقتها: الأثر الآن وبعد الترقية، الكلفة، والوقت، وزر البحث.
 *  بحث واحد في كل وقت، يكتمل بعد مدته أو فورًا بالجواهر.
 * =============================================================================
 */

import { RESEARCH_DEFS, researchDuration, finishNowGems } from "../research-tree.js";
import { RESOURCE_TYPES, formatNumber } from "../economy.js";
import { needOrDisabled } from "./resource-sources.js";

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** 45ث · 3د 20ث · 1س 5د */
export function formatDuration(sec) {
  const s = Math.max(0, Math.ceil(sec));
  if (s < 60) return `${s}ث`;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  if (h > 0) return m ? `${h}س ${m}د` : `${h}س`;
  return r ? `${m}د ${r}ث` : `${m}د`;
}

const EFFECT_LABEL = {
  defensePercent: "دفاع", moveSpeedPercent: "سرعة", endurancePercent: "تحمّل", goldProduction: "إنتاج الذهب",
  crystalProduction: "فرصة جوهرة الصحراء", buildSpeed: "سرعة البناء", dodgePercent: "تفادي",
  xpBonusPercent: "خبرة", gemProduction: "إنتاج الجواهر",
};

function effectText(skill, level) {
  return Object.entries(skill.effectPerLevel).map(([k, v]) => `${EFFECT_LABEL[k] || k} +${v * level}%`).join(" · ");
}

/** حالة العقدة للرسم */
function nodeState(rt, catId, skill) {
  const lvl = rt.getLevel(catId, skill.id);
  if (rt.active?.cat === catId && rt.active?.skill === skill.id) return "active";
  if (!rt.isCategoryUnlocked(catId)) return "locked";
  if (skill.requires && rt.getLevel(catId, skill.requires) < 1) return "locked";
  if (lvl >= skill.maxLevel) return "max";
  return lvl > 0 ? "done" : "avail";
}

export function renderResearchTreeView(ui, container) {
  const rt = ui.researchTree;
  if (!container || !rt) return;
  clearInterval(container._rtTimer);
  const academy = rt.academyLevel || 0;
  const a = rt.active;
  const aDef = a ? rt.getSkillDef(a.cat, a.skill) : null;
  const eff = rt.getEffects();
  const effChips = Object.entries(eff).filter(([, v]) => v > 0)
    .map(([k, v]) => `<span class="rt-eff">${EFFECT_LABEL[k] || k} +${v}%</span>`).join("");

  const cols = Object.values(RESEARCH_DEFS).map((cat) => {
    const unlocked = rt.isCategoryUnlocked(cat.id);
    const skills = Object.values(cat.skills);
    const nodes = skills.map((sk, i) => {
      const st = nodeState(rt, cat.id, sk);
      const lvl = rt.getLevel(cat.id, sk.id);
      const lit = i > 0 && rt.getLevel(cat.id, skills[i - 1].id) > 0;
      return `${i > 0 ? `<i class="rt-link${lit ? " lit" : ""}"></i>` : ""}
        <button type="button" class="rt-node st-${st}" data-cat="${cat.id}" data-skill="${sk.id}">
          <span class="rt-orb"><span class="rt-ic">${st === "locked" ? "🔒" : esc(sk.icon || "📜")}</span></span>
          <span class="rt-lv">${lvl}/${sk.maxLevel}</span>
          <span class="rt-name">${esc(sk.name)}</span>
        </button>`;
    }).join("");
    return `<div class="rt-col${unlocked ? "" : " off"}">
      <i class="rt-link rt-stem lit"></i>
      <div class="rt-cat">${esc(cat.icon)} ${esc(cat.name.replace("البحوث ", ""))}</div>
      ${!unlocked ? `<div class="rt-cat-lock">🔒 إعادة الميلاد ${cat.prestigeRequired}</div>` : ""}
      ${nodes}
    </div>`;
  }).join("");

  container.innerHTML = `
    <div class="rt" data-no-emoji>
      <div class="rt-top">
        <div class="rt-root">
          <span class="rt-root-orb">🧙</span>
          <div><b>خيمة الحكيم Lv.${academy}</b><small>سقف كل بحث: المستوى ${academy * 2}${academy === 0 ? " · ابنِ خيمة الحكيم في مباني المملكة" : ""}</small></div>
        </div>
        ${a && aDef ? `
          <div class="rt-active">
            <div class="rt-active-row"><span>${esc(aDef.icon || "🔬")} قيد البحث: <b>${esc(aDef.name)}</b> ← Lv.${rt.getLevel(a.cat, a.skill) + 1}</span><b class="rt-left" id="rt-left"></b></div>
            <div class="rt-bar"><i id="rt-fill"></i></div>
            <button type="button" class="rt-finish" id="rt-finish"></button>
            ${a.helpReq
              ? `<div class="rt-help-on">🤝 مساعدات القبيلة: ${a.helps || 0}/10</div>`
              : `<button type="button" class="rt-help-btn" id="rt-help">🤝 اطلب مساعدة القبيلة</button>`}
          </div>` : `<div class="rt-idle">🔬 لا بحث جارٍ · المس عقدة لتبدأ</div>`}
        ${effChips ? `<div class="rt-effs">${effChips}</div>` : ""}
      </div>
      <div class="rt-tree">
        <div class="rt-trunk"></div>
        <div class="rt-cols">${cols}</div>
      </div>
    </div>`;

  container.querySelectorAll(".rt-node").forEach((b) => {
    b.addEventListener("click", () => openResearchNode(ui, b.dataset.cat, b.dataset.skill, () => renderResearchTreeView(ui, container)));
  });

  if (a) {
    const paint = () => {
      if (!container.isConnected || !rt.active) { clearInterval(container._rtTimer); return; }
      const left = rt.remainingMs();
      const fill = container.querySelector("#rt-fill");
      const leftEl = container.querySelector("#rt-left");
      const fin = container.querySelector("#rt-finish");
      if (fill) fill.style.width = `${Math.min(100, 100 - (left / (rt.active.total || 1)) * 100)}%`;
      if (leftEl) leftEl.textContent = `⏳ ${formatDuration(left / 1000)}`;
      if (fin) fin.textContent = `💎 أنهِ الآن (${finishNowGems(left)})`;
    };
    paint();
    container._rtTimer = setInterval(paint, 500);
    container.querySelector("#rt-help")?.addEventListener("click", (e) => {
      e.currentTarget.disabled = true;
      window._helpUI?.requestHelp?.();
    });
    container.querySelector("#rt-finish")?.addEventListener("click", () => {
      const r = rt.finishNow();
      if (!r.ok) {
        ui.showNotification?.(r.gems ? `💎 تحتاج ${r.gems} جواهر` : r.reason);
        return;
      }
      ui.showNotification?.(`🔬 اكتمل «${r.done?.name}» ← المستوى ${r.done?.level}`);
      ui.updateTopBar?.();
      ui._onSave?.();
      renderResearchTreeView(ui, container);
    });
  }
}

/** بطاقة العقدة: الأثر الآن وبعد، الكلفة، الوقت، وزر البحث */
export function openResearchNode(ui, catId, skillId, onChange) {
  const rt = ui.researchTree;
  const sk = rt?.getSkillDef(catId, skillId);
  if (!sk || typeof document === "undefined") return;
  document.getElementById("rt-sheet")?.remove();
  const lvl = rt.getLevel(catId, skillId);
  const isMax = lvl >= sk.maxLevel;
  const check = rt.canUpgrade(catId, skillId);
  const cost = rt.computeCost(catId, skillId) || {};
  const dur = researchDuration(lvl);
  const short = !check.allowed && /غير كافٍ/.test(check.reason || "");
  const costHtml = Object.entries(cost).map(([k, v]) => {
    const have = Math.floor(ui.economy?.resources?.[k] || 0);
    return `<span class="rt-cost ${have >= v ? "ok" : "bad"}">${RESOURCE_TYPES[k]?.icon || "•"} ${formatNumber(v)}</span>`;
  }).join("");
  let btn;
  if (isMax) btn = `<button type="button" class="rt-go" disabled>⭐ أقصى مستوى</button>`;
  else if (check.allowed) btn = `<button type="button" class="rt-go" id="rt-start">🔬 ابدأ البحث · ⏳ ${formatDuration(dur)}</button>`;
  else if (short) btn = `<button type="button" class="rt-go need" ${needOrDisabled(ui.economy, cost, `بحث ${sk.name}`)}>🔬 الموارد غير كافية · من أين؟</button>`;
  else btn = `<button type="button" class="rt-go" disabled>${esc(check.reason || "🔒 مقفل")}</button>`;

  const el = document.createElement("div");
  el.id = "rt-sheet";
  el.className = "res-source-overlay";
  el.setAttribute("data-no-emoji", "");
  el.innerHTML = `
    <div class="rso-card rt-card">
      <button type="button" class="rso-x" data-close aria-label="إغلاق">✕</button>
      <div class="rt-card-head">
        <span class="rt-orb big"><span class="rt-ic">${esc(sk.icon || "📜")}</span></span>
        <div><b>${esc(sk.name)}</b><small>المستوى ${lvl}/${sk.maxLevel}</small></div>
      </div>
      <div class="rt-desc">${esc(sk.effectDesc)}</div>
      <div class="rt-compare">
        <div><small>الآن</small><b>${lvl > 0 ? esc(effectText(sk, lvl)) : "—"}</b></div>
        ${isMax ? "" : `<span>➜</span><div class="next"><small>بعد البحث</small><b>${esc(effectText(sk, lvl + 1))}</b></div>`}
      </div>
      ${isMax ? "" : `<div class="rt-costs">${costHtml}<span class="rt-cost">⏳ ${formatDuration(dur)}</span></div>`}
      ${btn}
    </div>`;
  document.body.appendChild(el);
  el.addEventListener("click", (e) => {
    if (e.target === el || e.target.closest("[data-close]")) el.remove();
  });
  el.querySelector("#rt-start")?.addEventListener("click", () => {
    if (!rt.upgrade(catId, skillId)) return;
    el.remove();
    ui.updateTopBar?.();
    ui._onSave?.();
    globalThis.window?._audio?.playSound?.("buy");
    ui.showNotification?.(`🔬 بدأ بحث «${sk.name}» · ⏳ ${formatDuration(dur)}`);
    onChange?.();
  });
}
