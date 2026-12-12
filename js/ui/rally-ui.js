// ═══════════════════════════════════════════════════════════════════
//  🚩 حشد القبيلة على الزعيم العالمي: نداء للأعضاء، عدّ تنازلي، ونتيجة مشتركة.
//  العرض فقط: الخادم (server/logic/rally.js) يجمع المنضمين ويطلق الهجوم.
// ═══════════════════════════════════════════════════════════════════

import { escapeHtml } from "../dom-utils.js";

const REASONS = {
  no_tribe: "انضم إلى قبيلة أولًا",
  not_allowed: "فتح الحشد للشيخ والمحاربين فقط",
  already_open: "في القبيلة حشد مفتوح الآن",
  boss_defeated: "الزعيم هُزم هذا الأسبوع",
  no_attacks_left: "انتهت ضرباتك المجانية على الزعيم اليوم",
  no_rally: "انتهى الحشد",
  already_joined: "أنت في الحشد",
  full: "الحشد مكتمل",
  slow_down: "تمهّل قليلًا",
};
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");

/** «1:05» */
export function clock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export class RallyUI {
  constructor(ui, world) {
    this.ui = ui;
    this.world = world;
    this.rally = null;
    this.canOpen = false;
    this._timer = null;
    if (typeof setTimeout !== "undefined") setTimeout(() => this.send({ type: "rally_get" }), 3500);
  }

  send(obj) { this.world?._sendWS?.(obj); }
  notify(text) { this.ui?.showNotification?.(text); }
  get me() { return this.world?.username || ""; }
  get joined() { return !!this.rally?.members?.includes(this.me); }

  /** قسم الحشد داخل تبويب الزعيم */
  panelHtml(boss) {
    if (!boss || boss.defeated) return "";
    const r = this.rally;
    if (r) {
      return `<div class="rl-panel">
        <div class="rl-title">🚩 حشد <span data-no-tr>${escapeHtml(r.leader)}</span> · ⏳ <b data-rally-clock>${clock(r.endsAt - Date.now())}</b></div>
        <div class="rl-sub">${r.members.length} مشارك · ضرر ×${r.mult.toFixed(1)}</div>
        ${this.joined ? `<div class="rl-ok">✅ أنت في الحشد</div>` : `<button type="button" class="rt-btn rt-btn-attack" data-act="rally-join">🚩 انضم للحشد</button>`}
      </div>`;
    }
    if (!this.canOpen) return `<div class="rt-note">🚩 حشد القبيلة: شيخ قبيلتك أو محاربوها يجمعونكم لضربة واحدة أقوى (+10% لكل عضو حتى +50%).</div>`;
    return `<div class="rl-panel">
      <div class="rl-title">🚩 احشد قبيلتك على الزعيم</div>
      <div class="rl-sub">دقيقتان لينضم الأعضاء، ثم تضربون معًا: +10% لكل عضو حتى +50%. كل منضم يستخدم ضربة مجانية.</div>
      <button type="button" class="rt-btn rt-btn-go" data-act="rally-open">🚩 افتح حشدًا</button>
    </div>`;
  }

  bind(root) {
    root?.querySelector('[data-act="rally-open"]')?.addEventListener("click", (e) => { e.currentTarget.disabled = true; this.send({ type: "rally_open" }); });
    root?.querySelector('[data-act="rally-join"]')?.addEventListener("click", (e) => { e.currentTarget.disabled = true; this.send({ type: "rally_join" }); });
  }

  _refreshViews() {
    if (document.getElementById("rt-overlay") && window._retentionUI?.tab === "boss") window._retentionUI.render?.();
    this._banner();
  }

  /** شريط النداء العائم لمن لم ينضم بعد */
  _banner() {
    const r = this.rally;
    let el = document.getElementById("rl-banner");
    if (!r || Date.now() > r.endsAt) { el?.remove(); clearInterval(this._timer); this._timer = null; return; }
    if (!el) {
      el = document.createElement("div");
      el.id = "rl-banner";
      el.className = "rl-banner";
      document.body.appendChild(el);
      el.addEventListener("click", (e) => {
        const b = e.target.closest("[data-act]");
        if (!b) return;
        if (b.dataset.act === "join") { b.disabled = true; this.send({ type: "rally_join" }); }
        else if (b.dataset.act === "hide") el.remove();
      });
    }
    el.innerHTML = `<span class="rl-b-ic">🚩</span>
      <span class="rl-b-main"><b><span data-no-tr>${escapeHtml(r.leader)}</span> يحشد القبيلة على الزعيم!</b>
      <small>${r.members.length} مشارك · ×${r.mult.toFixed(1)} · ⏳ <span data-rally-clock>${clock(r.endsAt - Date.now())}</span></small></span>
      ${this.joined ? `<span class="rl-ok">✅</span>` : `<button type="button" class="mb-btn red" data-act="join">انضم</button>`}
      <button type="button" class="rl-x" data-act="hide" aria-label="إخفاء">✕</button>`;
    if (!this._timer) {
      this._timer = setInterval(() => {
        if (!this.rally || Date.now() > this.rally.endsAt + 3000) { this.rally = null; this._refreshViews(); return; }
        document.querySelectorAll("[data-rally-clock]").forEach((n) => { n.textContent = clock(this.rally.endsAt - Date.now()); });
      }, 500);
    }
  }

  onMessage(msg) {
    switch (msg.type) {
      case "rally_state":
        this.rally = msg.rally || null;
        this.canOpen = !!msg.canOpen;
        this._refreshViews();
        break;
      case "rally_open":
      case "rally_update":
        this.rally = msg.rally || null;
        if (msg.type === "rally_open" && this.rally?.leader !== this.me) {
          try { window._audio?.playCombat?.("army-charge", { vol: 0.6 }); } catch { /* بلا صوت */ }
        }
        this._refreshViews();
        break;
      case "rally_result_ack":
        if (!msg.ok) this.notify(`⚠️ ${REASONS[msg.reason] || "تعذّر"}`);
        else if (msg.action === "rally_open") this.notify("🚩 فُتح الحشد! أمام القبيلة دقيقتان للانضمام");
        else this.notify("✅ انضممت إلى الحشد");
        if (msg.rally) this.rally = msg.rally;
        this._refreshViews();
        break;
      case "rally_result": {
        const mine = (msg.hits || []).find((h) => h.username === this.me);
        this.rally = null;
        this._refreshViews();
        if (mine) {
          this.ui?.showNotification?.(`🚩 ${msg.killed ? "سقط الزعيم!" : "ضربة الحشد"}: ${fmt(msg.total)} ضرر من ${msg.hits.length} · ضربتك ${fmt(mine.damage)}`);
          try { window._audio?.playCombat?.("clash", { vol: 1 }); } catch { /* بلا صوت */ }
          window._retentionUI?.send?.({ type: "world_boss_get" });
        }
        break;
      }
    }
  }
}
