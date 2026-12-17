/**
 * 💰 ui-invest.js — واجهة الاستثمار (طبقة عرض فقط)
 *
 * كل الأرقام تأتي من js/investments.js — لا حساب اقتصاد هنا (دستور القسم 1.2).
 * تُزرع في document.body بطبقة z-index 1200 (فوق الشريط السفلي) كما في
 * `_openKingdomBuildings`.
 */
import { INVESTMENT_DEFS, INVESTMENT_IDS, investmentPaybackHours, CAP_HOURS } from "../investments.js";

const RES_ICON = { cash: "💵", gold: "🪙", food: "🍖", water: "💧", salt: "🧂" };

function nf(n) {
  const v = Number(n) || 0;
  if (v >= 1e6) return (v / 1e6).toFixed(2) + "M";
  if (v >= 1e4) return (v / 1e3).toFixed(1) + "K";
  if (v >= 1000) return v.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return String(Math.floor(v));
}

function yieldText(hourly) {
  return Object.entries(hourly || {})
    .filter(([, v]) => v > 0)
    .map(([res, v]) => `${RES_ICON[res] || res} ${nf(v)}/س`)
    .join(" · ");
}

function costText(cost) {
  if (!cost) return "—";
  return Object.entries(cost)
    .map(([res, v]) => `${RES_ICON[res] || res} ${nf(v)}`)
    .join(" · ");
}

const CARD_CSS = `
.iv-card{display:flex;gap:10px;align-items:flex-start;padding:11px 12px;border-radius:14px;
  background:linear-gradient(180deg,#fffcf2,#f3e2bd);
  border:1.5px solid #d9b46a;margin-bottom:9px;box-shadow:0 2px 6px rgba(60,35,8,.1)}
.iv-card.iv-locked{opacity:.75}
.iv-card.iv-full{border-color:#c88f22;box-shadow:0 0 0 2px rgba(233,185,73,.45)}
.iv-icon{font-size:1.5rem;line-height:1;flex:0 0 auto}
.iv-main{flex:1 1 auto;min-width:0}
.iv-name{font-weight:800;color:#3a2312;font-size:.95rem;display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.iv-lvl{font-size:.72rem;font-weight:700;color:#fff6dd;background:#8a5a10;border-radius:9px;padding:1px 7px}
.iv-desc{font-size:.72rem;color:#6b4a22;margin-top:2px;line-height:1.45}
.iv-row{font-size:.75rem;color:#4a2e10;margin-top:5px;display:flex;gap:10px;flex-wrap:wrap}
.iv-pend{font-size:.75rem;color:#2e7d32;margin-top:4px;font-weight:700}
.iv-warn{font-size:.72rem;color:#a8291a;font-weight:700;margin-top:4px}
.iv-actions{display:flex;flex-direction:column;gap:6px;flex:0 0 auto}
.iv-btn{border:none;border-radius:11px;padding:7px 11px;font-weight:800;font-size:.76rem;cursor:pointer;
  font-family:inherit;white-space:nowrap}
.iv-btn-buy{background:linear-gradient(180deg,#e9c477,#c99a3f);color:#241505}
.iv-btn-buy:disabled{background:#d9ccb4;color:#7a6a52;cursor:not-allowed}
.iv-btn-collect{background:linear-gradient(180deg,#6b4018,#4a2a10);color:#ffe9a8;border:1px solid #c9a24a}
.iv-btn-collect:disabled{background:#e9dcc2;color:#8a7a62;border-color:#cdbb98;cursor:not-allowed}
.iv-top{display:flex;gap:8px;margin-bottom:11px}
.iv-stat{flex:1;background:#fff8e8;border:1.5px solid #d9b46a;
  border-radius:12px;padding:8px;text-align:center}
.iv-stat b{display:block;color:#7a3a08;font-size:.95rem;margin-top:2px}
.iv-stat span{font-size:.68rem;color:#6b4a22}
`;

export function injectInvestMethods(GameUI) {

GameUI.prototype._openInvestments = function () {
  const existing = document.getElementById("iv-overlay");
  if (existing) existing.remove();
  const inv = window._investments;
  if (!inv) {
    this.showNotification("⚠️ نظام الاستثمار غير جاهز");
    return;
  }

  let paintTimer = null;

  const overlay = document.createElement("div");
  overlay.id = "iv-overlay";
  overlay.style.cssText =
    "position:fixed;inset:0;z-index:1200;display:flex;align-items:center;justify-content:center;" +
    "background:rgba(43,29,14,0.55);padding:14px";
  const card = document.createElement("div");
  card.style.cssText =
    "max-width:470px;width:100%;max-height:88vh;overflow-y:auto;-webkit-overflow-scrolling:touch;" +
    "overscroll-behavior:contain;background:linear-gradient(180deg,#fffaf0,#f3e4c3);" +
    "border:2px solid #c9a24a;border-radius:20px;padding:16px;box-shadow:0 10px 30px rgba(43,29,14,.35)";
  card.innerHTML = `
    <style>${CARD_CSS}</style>
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
      <div style="font-weight:900;font-size:1.1rem;color:#3a2312">💰 الاستثمار</div>
      <button type="button" id="iv-close-btn" class="kb-close" aria-label="إغلاق">✕</button>
    </div>
    <div style="font-size:.74rem;color:#6b4a22;margin-bottom:10px;line-height:1.5">
      أصول تُدرّ دخلًا كل ساعة — حتى أثناء غيابك (سقف ${CAP_HOURS} ساعات).
    </div>
    <div class="iv-top" id="iv-summary"></div>
    <div id="iv-list"></div>
    <button type="button" id="iv-collect-all" class="iv-btn iv-btn-collect"
      style="width:100%;margin-top:6px;padding:10px">🫙 اجمع كل الأصول</button>`;
  overlay.appendChild(card);
  document.body.appendChild(overlay);

  const close = () => {
    if (paintTimer) clearInterval(paintTimer);
    overlay.remove();
  };
  card.querySelector("#iv-close-btn").addEventListener("click", close);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });

  const paint = () => {
    const list = card.querySelector("#iv-list");
    const summary = card.querySelector("#iv-summary");
    if (!list || !summary) return;

    const hourly = inv.getHourly();
    const pendingAll = inv.getPending();
    const pendingCash = Math.floor(pendingAll.cash || 0);

    summary.innerHTML = `
      <div class="iv-stat"><span>الدخل كل ساعة</span><b>${yieldText(hourly) || "—"}</b></div>
      <div class="iv-stat"><span>جاهز للجمع</span><b>${RES_ICON.cash} ${nf(pendingCash)}</b></div>`;

    list.innerHTML = INVESTMENT_IDS.map((id) => {
      const def = INVESTMENT_DEFS[id];
      const lvl = inv.getLevel(id);
      const maxed = lvl >= def.maxLevel;
      const lock = inv.lockReason(id);
      const cost = inv.costOf(id);
      const perLevel = Object.entries(def.hourly).map(([r, v]) => `${RES_ICON[r] || r} ${nf(v)}/س`).join(" · ");
      const pending = inv.getPending(id);
      const pendingText = Object.entries(pending)
        .filter(([, v]) => v >= 1)
        .map(([r, v]) => `${RES_ICON[r] || r} ${nf(v)}`)
        .join(" · ");
      const full = inv.isFull(id);
      const payback = lvl > 0 ? investmentPaybackHours(id, lvl + 1) : investmentPaybackHours(id, 1);
      const block = lock || inv.blockReason(id);
      const canBuy = !block;
      return `
        <div class="iv-card${lock ? " iv-locked" : ""}${full ? " iv-full" : ""}">
          <div class="iv-icon">${def.icon}</div>
          <div class="iv-main">
            <div class="iv-name">${def.name}<span class="iv-lvl">${lvl}/${def.maxLevel}</span></div>
            <div class="iv-desc">${def.desc}</div>
            <div class="iv-row"><span>لكل مستوى: ${perLevel}</span></div>
            ${lvl > 0 ? `<div class="iv-row"><span>الإجمالي الآن: ${yieldText(
              Object.fromEntries(Object.entries(def.hourly).map(([r, v]) => [r, v * lvl]))
            )}</span></div>` : ""}
            ${pendingText ? `<div class="iv-pend">🫙 ${pendingText}${full ? " — ممتلئ، اجمع!" : ""}</div>` : ""}
            ${block ? `<div class="iv-warn">${lock ? "🔒 " : "⚠️ "}${block}</div>` : ""}
            ${lvl > 0 && !maxed ? `<div class="iv-row"><span>استرداد الترقية القادمة ≈ ${payback.toFixed(1)} ساعة</span></div>` : ""}
          </div>
          <div class="iv-actions">
            <button type="button" class="iv-btn iv-btn-collect" data-collect="${id}"
              ${Object.values(pending).some((v) => v >= 1) ? "" : "disabled"}>اجمع</button>
            <button type="button" class="iv-btn iv-btn-buy" data-invest="${id}"
              ${maxed || !canBuy ? "disabled" : ""}>${maxed ? "✅" : costText(cost)}</button>
          </div>
        </div>`;
    }).join("");

    list.querySelectorAll("[data-invest]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.invest;
        const prevLevel = inv.getLevel(id);
        const res = inv.invest(id);
        if (res.ok) {
          this.showNotification(`💰 ${INVESTMENT_DEFS[id].name} → المستوى ${res.level}`);
          if (window._dkServerActions?.syncInvestBuy) {
            window._dkServerActions.syncInvestBuy(id, prevLevel, res.cost, () => {
              this.updateTopBar();
              paint();
            });
          } else if (typeof this._onSave === "function") {
            this._onSave();
          }
          this.updateTopBar();
        } else {
          this.showNotification(`❌ ${res.reason}`);
        }
        paint();
      });
    });

    list.querySelectorAll("[data-collect]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.collect;
        const res = inv.collect(id);
        if (res.ok) {
          const txt = Object.entries(res.gained)
            .map(([r, v]) => `${RES_ICON[r] || r} ${nf(v)}`)
            .join(" · ");
          this.showNotification(`✅ حصلت ${txt}`);
          if (window._dkServerActions?.syncInvestCollect) {
            window._dkServerActions.syncInvestCollect(id, () => {
              this.updateTopBar();
              paint();
            });
          } else if (typeof this._onSave === "function") {
            this._onSave();
          }
          this.updateTopBar();
        }
        paint();
      });
    });
  };

  card.querySelector("#iv-collect-all").addEventListener("click", () => {
    const res = inv.collectAll();
    if (res.count > 0) {
      const txt = Object.entries(res.gained)
        .map(([r, v]) => `${RES_ICON[r] || r} ${nf(v)}`)
        .join(" · ");
      this.showNotification(`✅ حصلت ${txt}`);
      if (window._dkServerActions?.syncInvestCollect) {
        window._dkServerActions.syncInvestCollect(null, () => {
          this.updateTopBar();
          paint();
        });
      } else if (typeof this._onSave === "function") {
        this._onSave();
      }
      this.updateTopBar();
    } else {
      this.showNotification("🫙 لا شيء للجمع بعد");
    }
    paint();
  });

  paint();
  // تحديث حي للخزنة كل ثانية (الأصول تتوالد أثناء فتح الشاشة)
  paintTimer = setInterval(paint, 1000);
};

} // end injectInvestMethods

