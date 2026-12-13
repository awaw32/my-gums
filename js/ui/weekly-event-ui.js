// ═══════════════════════════════════════════════════════════════════
//  🏆 مسابقة الأسبوع: حدث مختلف كل أسبوع (صيد، مبارزة، غارات، زعيم) بترتيب
//  مؤقت وصناديق مراحل. العرض فقط: الخادم (server/logic/retention/weeklyEvent.js)
//  يحسب النقاط ويمنح الجوائز ويرسل جوائز المراتب بالبريد عند نهاية الأسبوع.
// ═══════════════════════════════════════════════════════════════════

import { bundleText, timeLeft } from "./retention-ui.js";

const REASONS = {
  not_ready: "لم تبلغ نقاط هذا الصندوق بعد",
  already_claimed: "استلمته من قبل",
};

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function rankLabel(r) {
  return r.from === r.to ? `المرتبة ${r.from}` : `المراتب ${r.from} إلى ${r.to}`;
}

export class WeeklyEventUI {
  constructor(ui, world) {
    this.ui = ui;
    this.world = world;
    this.state = null;
  }

  send(obj) { this.world?._sendWS?.(obj); }
  notify(text) { this.ui?.showNotification?.(text); }
  get claimable() { return !!window._retentionUI?.summary?.weeklyClaimable; }

  /** بطاقة مختصرة أعلى صفحة الأحداث (تُملأ حين تصل الحالة) */
  cardHtml() {
    const s = this.state;
    if (!s) { this.send({ type: "weekly_event_get" }); return `<div class="we-mini" data-we-open="1"><b>🏆 مسابقة الأسبوع</b><small>⏳ جارٍ التحميل…</small></div>`; }
    return `<button type="button" class="we-mini" data-we-open="1">
      <span class="we-mini-ic">${s.theme.icon}</span>
      <span class="we-mini-main"><b>مسابقة الأسبوع: ${esc(s.theme.name)}</b>
        <small>نقاطك ${s.my.points}${s.my.rank ? ` · مرتبتك ${s.my.rank}` : ""} · ينتهي بعد ${timeLeft(s.endsAt - Date.now())}</small></span>
      ${this.claimable ? `<i class="rt-dot on"></i>` : ""}<span class="we-mini-go">افتح</span>
    </button>`;
  }

  open() {
    document.getElementById("we-overlay")?.remove();
    const el = document.createElement("div");
    el.id = "we-overlay";
    el.className = "rt-overlay";
    el.innerHTML = `
      <div class="rt-card we-card" role="dialog" aria-label="مسابقة الأسبوع">
        <div class="rt-head">
          <span class="rt-title">مسابقة الأسبوع</span>
          <button class="rt-close" type="button" data-act="close" aria-label="إغلاق">✕</button>
        </div>
        <div class="rt-body" id="we-body"><div class="rt-loading">⏳ جارٍ التحميل…</div></div>
      </div>`;
    document.body.appendChild(el);
    el.addEventListener("click", (e) => {
      if (e.target === el) { el.remove(); return; }
      const b = e.target.closest("[data-act]");
      if (!b || b.disabled) return;
      if (b.dataset.act === "close") el.remove();
      else if (b.dataset.act === "claim") { b.disabled = true; this.send({ type: "weekly_event_claim", index: Number(b.dataset.i) }); }
    });
    this.send({ type: "weekly_event_get" });
    this.render();
  }

  render() {
    const body = document.getElementById("we-body");
    const s = this.state;
    if (!body || !s) return;
    const maxNeed = s.milestones[s.milestones.length - 1]?.need || 1;
    const pct = Math.min(100, Math.round((s.my.points / maxNeed) * 100));
    const me = this.world?.username || window.localStorage?.getItem?.("player_username") || "";
    body.innerHTML = `
      <div class="we-hero">
        <div class="we-hero-ic">${s.theme.icon}</div>
        <div class="we-hero-main"><b>${esc(s.theme.name)}</b><small>${esc(s.theme.desc)}</small>
          <small>⏳ ينتهي بعد ${timeLeft(s.endsAt - Date.now())}</small></div>
      </div>
      <div class="we-how">${s.theme.how.map((h) => `<span>${esc(h)}</span>`).join("")}</div>
      <div class="we-my">
        <div><small>نقاطك</small><b>${s.my.points}</b></div>
        <div><small>مرتبتك</small><b>${s.my.rank || "—"}</b></div>
        <div><small>المتسابقون</small><b>${s.my.players}</b></div>
      </div>
      <div class="rt-xp we-xp"><div class="rt-xp-fill" style="width:${pct}%"></div><span>${s.my.points}/${maxNeed}</span></div>
      <div class="we-ms">${s.milestones.map((m, i) => `
        <div class="nb-task ${m.got ? "claimed" : m.ready ? "ready" : ""}">
          <div class="nb-t-main"><b>صندوق ${i + 1}: ${m.need} نقطة</b><small>${bundleText(m.reward)}</small></div>
          ${m.got ? `<span class="mb-claimed">✅</span>` : `<button type="button" class="mb-btn gold" data-act="claim" data-i="${i}" ${m.ready ? "" : "disabled"}>استلم</button>`}
        </div>`).join("")}</div>
      <div class="we-sec">الترتيب الآن</div>
      <div class="we-board">${s.board.length ? s.board.map((r) => `
        <div class="we-row ${r.username === me ? "me" : ""}"><span class="we-rk">${r.rank <= 3 ? ["🥇", "🥈", "🥉"][r.rank - 1] : r.rank}</span>
          <span class="we-nm">${esc(r.username)}</span><b>${r.points}</b></div>`).join("") : `<div class="mb-empty">لا أحد في الترتيب بعد. كن الأول!</div>`}</div>
      <div class="we-sec">جوائز نهاية الأسبوع (تصلك بالبريد)</div>
      <div class="we-rewards">${s.rankRewards.map((r) => `<div class="we-rw"><b>${rankLabel(r)}</b><small>${bundleText(r.reward)}</small></div>`).join("")}</div>
      <div class="rt-note">الأسبوع القادم: ${s.next.icon} ${esc(s.next.name)}. ${esc(s.next.desc)}.</div>`;
  }

  /** حدّث صفحة الأحداث إن كانت مفتوحة */
  refreshCard() {
    const box = document.getElementById("we-mini-box");
    if (box) box.innerHTML = this.cardHtml();
  }

  onMessage(msg) {
    switch (msg.type) {
      case "weekly_event_state":
        this.state = msg;
        this.render();
        this.refreshCard();
        break;
      case "weekly_event_ready":
        this.notify("🏆 صندوق جديد جاهز في مسابقة الأسبوع");
        window._retentionUI?.send?.({ type: "retention_summary" });
        break;
      case "weekly_event_claim_response":
        if (msg.state) this.state = msg.state;
        if (!msg.ok) this.notify(`⚠️ ${REASONS[msg.reason] || "تعذّر"}`);
        else {
          window._retentionUI?.applyGrant?.(msg.granted);
          window._retentionUI?.celebrate?.(`🏆 صندوق مسابقة الأسبوع: ${bundleText(msg.granted)}`);
          window._retentionUI?.send?.({ type: "retention_summary" });
        }
        this.render();
        this.refreshCard();
        break;
    }
  }
}
