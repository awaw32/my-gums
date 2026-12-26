"use strict";

/**
 * 🎁 هدية الترحيب — أول دقائق اللاعب الجديد.
 * بعد اكتمال أول مبنى تظهر مرة واحدة لكل حساب: تُريه ما وصله فعلًا
 * (جواهر الترحيب يمنحها الخادم عند التسجيل) ومكافآت خطواته الأولى القادمة،
 * ثم تدله على أول هدف في «ماذا تبقّى لك» وتبرزه.
 * عرض فقط: لا تمنح شيئًا بنفسها (الخادم هو مصدر المكافآت).
 */
import { escapeHtml } from "../dom-utils.js";

export const WELCOME_GEMS = 20; // يطابق server/routes/api.js
export const FIRST_STEP_REWARDS = [
  { icon: "⚔️", text: "أول تدريب للجيش", reward: "+300 💵" },
  { icon: "🗡️", text: "أول وحش تهزمه", reward: "+20 💎" },
  { icon: "🛡️", text: "أول سلاح تجهّزه", reward: "+500 💵 +10 💎" },
];

const KEY = (name) => `dk_welcome_gift_${name || "guest"}`;

/** تظهر لمن لم يرها، وما زال في أول مستوياته */
export function shouldShowWelcomeGift({ username, level, storage } = {}) {
  if ((Number(level) || 1) > 3) return false;
  try { return !storage?.getItem(KEY(username)); } catch { return false; }
}

export function showWelcomeGift(ui, { username } = {}) {
  if (typeof document === "undefined") return false;
  const storage = typeof localStorage !== "undefined" ? localStorage : null;
  if (!shouldShowWelcomeGift({ username, level: ui?.economy?.level, storage })) return false;
  if (document.getElementById("welcome-gift")) return false;
  try { storage?.setItem(KEY(username), "1"); } catch { /* بلا تخزين */ }

  const firstGoal = document.querySelector("#dk-guide .dk-guide-card .dk-guide-title")?.textContent || "";
  const el = document.createElement("div");
  el.id = "welcome-gift";
  el.className = "rt-overlay welcome-gift";
  el.innerHTML = `
    <div class="rt-card" role="dialog" aria-label="هدية الترحيب">
      <button class="rt-close" type="button" aria-label="إغلاق">✕</button>
      <div class="wg-icon" aria-hidden="true">🎁</div>
      <div class="wg-title">بنيت أول مبنى!</div>
      <div class="wg-sub">وصلتك هدية الترحيب</div>
      <div class="wg-rewards"><span class="wg-reward">💎 ${WELCOME_GEMS}</span></div>
      <div class="wg-next">
        <b>🎯 مكافآت خطواتك الأولى:</b><br>
        ${FIRST_STEP_REWARDS.map((s) => `${s.icon} ${s.text}: <b>${s.reward}</b>`).join("<br>")}
        ${firstGoal ? `<br><br><b>هدفك التالي:</b> ${escapeHtml(firstGoal)}` : ""}
        <br><br>⚔️ من «حرب» تصطاد الوحوش لترفع قوتك.<br>☰ في «القائمة» المهام والبطل والمخزون.
      </div>
      <button class="action-btn wg-go" type="button">⚔️ لنبدأ!</button>
    </div>`;
  const close = () => {
    el.remove();
    const card = document.querySelector("#dk-guide .dk-guide-card");
    if (card) {
      card.classList.add("dk-guide-pulse");
      setTimeout(() => card.classList.remove("dk-guide-pulse"), 4200);
    }
  };
  el.querySelector(".rt-close").onclick = close;
  el.querySelector(".wg-go").onclick = close;
  el.addEventListener("click", (e) => { if (e.target === el) close(); });
  document.body.appendChild(el);
  import("../celebrations.js").then((m) => m.confettiBurst(window.__dkLowPerf ? 8 : 16)).catch(() => {});
  try { window._audio?.sfxTreasureOpen?.(); } catch { /* الصوت اختياري */ }
  return true;
}
