// ═══════════════════════════════════════════════════════════════════
//  🤝 مساعدة القبيلة: اطلب مساعدة على بحثك الجاري، وساعد أعضاء قبيلتك.
//  كل مساعدة تقطع 3% من مدة البحث (دقيقة على الأقل)، حتى 10 مساعدات.
//  العرض فقط: الخادم (server/logic/allianceHelp.js) يقصّر الوقت ويمنح الذهب.
// ═══════════════════════════════════════════════════════════════════

import { escapeHtml } from "../dom-utils.js";
import { bundleText } from "./retention-ui.js";

const REASONS = {
  no_tribe: "انضم إلى قبيلة أولًا",
  no_research: "لا بحث جارٍ لتطلب المساعدة عليه",
  already_requested: "طلبت المساعدة على هذا البحث",
  nothing: "لا أحد يحتاج مساعدة الآن",
  slow_down: "تمهّل قليلًا",
};

/** «12د» «1س 5د» */
export function shortLeft(ms) {
  const m = Math.max(1, Math.ceil(ms / 60000));
  return m >= 60 ? `${Math.floor(m / 60)}س ${m % 60}د` : `${m}د`;
}

export class HelpUI {
  constructor(ui, world) {
    this.ui = ui;
    this.world = world;
    this.requests = [];
    this.inTribe = false;
    if (typeof setTimeout !== "undefined") {
      setTimeout(() => this.send({ type: "help_list" }), 4000);
      // الطلبات تتغير مع الوقت: تحديث خفيف كل دقيقتين
      setInterval(() => this.send({ type: "help_list" }), 120000);
    }
  }

  send(obj) { this.world?._sendWS?.(obj); }
  notify(text) { this.ui?.showNotification?.(text); }
  get count() { return this.requests.length; }

  requestHelp() { this.send({ type: "help_request" }); }

  open() {
    document.getElementById("hp-overlay")?.remove();
    const el = document.createElement("div");
    el.id = "hp-overlay";
    el.className = "rt-overlay";
    el.innerHTML = `
      <div class="rt-card hp-card" role="dialog" aria-label="مساعدة القبيلة">
        <div class="rt-head">
          <span class="rt-title">🤝 مساعدة القبيلة</span>
          <button class="rt-close" type="button" data-act="close" aria-label="إغلاق">✕</button>
        </div>
        <div class="rt-body" id="hp-body"></div>
      </div>`;
    document.body.appendChild(el);
    el.addEventListener("click", (e) => {
      if (e.target === el) { el.remove(); return; }
      const b = e.target.closest("[data-act]");
      if (!b || b.disabled) return;
      if (b.dataset.act === "close") el.remove();
      else if (b.dataset.act === "help") { b.disabled = true; this.send({ type: "help_give", target: b.dataset.name }); }
      else if (b.dataset.act === "help-all") { b.disabled = true; this.send({ type: "help_give", target: "*" }); }
    });
    this.send({ type: "help_list" });
    this.render();
  }

  render() {
    const body = document.getElementById("hp-body");
    if (!body) return;
    if (!this.inTribe) { body.innerHTML = `<div class="mb-empty">🛡️ انضم إلى قبيلة لتساعد أعضاءها ويساعدوك.</div>`; return; }
    const note = `<div class="rt-note">كل مساعدة تقصّر بحث صاحبها 3% من مدته (دقيقة على الأقل)، وتكسب أنت ذهبًا (حتى 30 مساعدة يوميًا). اطلب المساعدة لبحثك من شجرة البحث.</div>`;
    if (!this.requests.length) { body.innerHTML = `${note}<div class="mb-empty">✨ لا أحد يحتاج مساعدة الآن.</div>`; return; }
    body.innerHTML = `${note}
      <div class="mb-acts"><button type="button" class="mb-btn gold" data-act="help-all">🤝 ساعد الجميع (${this.requests.length})</button></div>
      ${this.requests.map((r) => `
        <div class="ar-opp">
          <div class="ar-opp-lg">${r.icon || "🔬"}</div>
          <div class="ar-opp-main"><b data-no-tr>${escapeHtml(r.username)}</b>
            <small>يبحث: ${escapeHtml(r.what)} · ⏳ ${shortLeft(r.leftMs)}</small>
            <div class="mb-bar"><i style="width:${Math.round((r.helps / r.max) * 100)}%"></i></div>
            <small>${r.helps}/${r.max} مساعدات</small></div>
          <div class="ar-opp-acts"><button type="button" class="mb-btn gold" data-act="help" data-name="${escapeHtml(r.username)}">🤝 ساعد</button></div>
        </div>`).join("")}`;
  }

  onMessage(msg) {
    switch (msg.type) {
      case "help_list":
        this.inTribe = !!msg.inTribe;
        this.requests = Array.isArray(msg.requests) ? msg.requests : [];
        this.ui?._refreshQuickLinkDots?.();
        this.render();
        break;
      case "help_new":
        this.notify(`🤝 ${msg.from} يطلب مساعدتك في بحث «${msg.what}»`);
        this.send({ type: "help_list" });
        break;
      case "help_received": {
        const m = Math.max(1, Math.round((msg.cutMs || 0) / 60000));
        this.notify(msg.completed ? `🤝 ${msg.by} ساعدك فاكتمل بحثك!` : `🤝 ${msg.by} ساعدك: −${m}د من وقت البحث`);
        break;
      }
      case "help_result":
        if (!msg.ok) { this.notify(`⚠️ ${REASONS[msg.reason] || "تعذّر"}`); break; }
        if (msg.action === "help_request") this.notify("🤝 أُرسل طلبك لأعضاء القبيلة");
        else {
          if (msg.granted) window._retentionUI?.applyGrant?.(msg.granted);
          this.notify(`🤝 ساعدت ${msg.helped}${msg.granted ? ` · ${bundleText(msg.granted)}` : ""}`);
        }
        break;
    }
  }
}
