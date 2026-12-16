// ═══════════════════════════════════════════════════════════════════
//  🌱 بداية قوية: حدث الأسبوع الأول للاعب الجديد. 7 أيام × 3 مهام، وكنز كبير
//  لمن يُكمل 15 مهمة. العرض فقط: الخادم (server/logic/retention/newbieEvent.js)
//  يحسب التقدم ويمنح الجوائز.
// ═══════════════════════════════════════════════════════════════════

import { bundleText, timeLeft } from "./retention-ui.js";
import { artImg, REWARD_IMG, BANNER_IMG } from "./art-icons.js";

const REASONS = {
  locked: "يُفتح هذا اليوم لاحقًا",
  incomplete: "لم تكتمل بعد",
  already_claimed: "استلمتها من قبل",
  ended: "انتهى الحدث",
};

/** أول يوم مفتوح فيه شيء للاستلام، وإلا اليوم الحالي */
export function pickDay(state) {
  if (!state?.days) return 1;
  const d = state.days.find((x) => x.unlocked && x.tasks.some((t) => t.done && !t.claimed));
  return d ? d.day : state.dayNow || 1;
}

export class NewbieUI {
  constructor(ui, world) {
    this.ui = ui;
    this.world = world;
    this.state = null;
    this.day = 1;
  }

  send(obj) { this.world?._sendWS?.(obj); }
  notify(text) { this.ui?.showNotification?.(text); }
  get summary() { return window._retentionUI?.summary?.newbie || null; }

  open() {
    document.getElementById("nb-overlay")?.remove();
    const el = document.createElement("div");
    el.id = "nb-overlay";
    el.className = "rt-overlay";
    el.innerHTML = `
      <div class="rt-card nb-card" role="dialog" aria-label="بداية قوية">
        <div class="rt-head">
          <span class="rt-title">بداية قوية: أسبوعك الأول</span>
          <button class="rt-close" type="button" data-act="close" aria-label="إغلاق">✕</button>
        </div>
        <div class="dk-page-banner rt-banner" style="background-image:url('${BANNER_IMG.newbie}')" aria-hidden="true"></div>
        <div class="rt-body" id="nb-body"><div class="rt-loading">⏳ جارٍ التحميل…</div></div>
      </div>`;
    document.body.appendChild(el);
    el.addEventListener("click", (e) => {
      if (e.target === el) { el.remove(); return; }
      const b = e.target.closest("[data-act]");
      if (!b || b.disabled) return;
      if (b.dataset.act === "close") el.remove();
      else if (b.dataset.act === "day") { this.day = Number(b.dataset.day) || 1; this.render(); }
      else if (b.dataset.act === "claim") { b.disabled = true; this.send({ type: "newbie_claim", id: b.dataset.id }); }
    });
    this.send({ type: "newbie_get" });
    this.render();
  }

  render() {
    const body = document.getElementById("nb-body");
    const s = this.state;
    if (!body || !s) return;
    if (!s.eligible) { body.innerHTML = `<div class="mb-empty">🌱 انتهى حدث الأسبوع الأول.</div>`; return; }
    const d = s.days.find((x) => x.day === this.day) || s.days[0];
    const pct = Math.min(100, Math.round((s.claimedCount / s.finalNeed) * 100));
    body.innerHTML = `
      <div class="nb-days">${s.days.map((x) => {
        const ready = x.unlocked && x.tasks.some((t) => t.done && !t.claimed);
        const all = x.tasks.every((t) => t.claimed);
        return `<button type="button" class="nb-day ${x.day === d.day ? "active" : ""} ${x.unlocked ? "" : "locked"} ${all ? "done" : ""}" data-act="day" data-day="${x.day}">
          <small>اليوم</small><b>${all ? "✓" : x.unlocked ? x.day : "🔒"}</b>${ready ? `<i class="rt-dot on"></i>` : ""}</button>`;
      }).join("")}</div>
      ${d.unlocked ? "" : `<div class="rt-warn">🔒 يُفتح بعد ${timeLeft(d.unlocksAt - Date.now())} · يمكنك التقدم في مهامه من الآن</div>`}
      <div class="nb-tasks">${d.tasks.map((t) => `
        <div class="nb-task ${t.claimed ? "claimed" : t.done ? "ready" : ""}">
          <div class="nb-t-main"><b>${t.text}</b>
            <div class="rt-xp"><div class="rt-xp-fill" style="width:${Math.round((t.cur / t.goal) * 100)}%"></div><span>${t.cur}/${t.goal}</span></div>
            <small>${bundleText(d.reward)}</small></div>
          ${t.claimed ? `<span class="mb-claimed">✅</span>` : `<button type="button" class="mb-btn gold" data-act="claim" data-id="${t.id}" ${t.done && d.unlocked ? "" : "disabled"}>استلم</button>`}
        </div>`).join("")}</div>
      <div class="nb-final ${s.finalClaimed ? "claimed" : ""}">
        <div class="nb-f-ic">${artImg(REWARD_IMG.chest_legendary, "💰", "nb-f-img")}</div>
        <div class="nb-f-main"><b>كنز الأسبوع الأول</b>
          <div class="rt-xp"><div class="rt-xp-fill" style="width:${pct}%"></div><span>${s.claimedCount}/${s.finalNeed} مهمة</span></div>
          <small>${bundleText(s.finalReward)}</small></div>
        ${s.finalClaimed ? `<span class="mb-claimed">✅</span>` : `<button type="button" class="mb-btn red" data-act="claim" data-id="final" ${s.claimedCount >= s.finalNeed ? "" : "disabled"}>افتح</button>`}
      </div>
      <div class="rt-note">⏳ ينتهي الحدث بعد ${timeLeft(s.endsAt - Date.now())}. كل يوم يفتح 3 مهام جديدة، والمهام القديمة تبقى حتى النهاية.</div>`;
  }

  onMessage(msg) {
    switch (msg.type) {
      case "newbie_state":
        this.state = msg;
        if (this._firstOpen !== false) { this.day = pickDay(msg); this._firstOpen = false; }
        this.render();
        break;
      case "newbie_done":
        for (const t of msg.tasks || []) this.notify(`🌱 مهمة البداية اكتملت: ${t}`);
        window._retentionUI?.send?.({ type: "retention_summary" });
        break;
      case "newbie_claim_response":
        if (msg.state) this.state = msg.state;
        if (!msg.ok) this.notify(`⚠️ ${REASONS[msg.reason] || "تعذّر"}`);
        else {
          window._retentionUI?.applyGrant?.(msg.granted);
          window._retentionUI?.celebrate?.(`${msg.id === "final" ? "💰 كنز الأسبوع الأول" : "🌱 جائزة البداية"}: ${bundleText(msg.granted)}`);
          window._retentionUI?.send?.({ type: "retention_summary" });
        }
        this.render();
        break;
    }
  }
}
