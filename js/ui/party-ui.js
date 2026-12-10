// ═══════════════════════════════════════════════════════════════════
//  👥 واجهة الحزب — "العب مع صديق"
//  إنشاء حزب بكود، انضمام بكود، مشاركة عبر واتساب/نسخ
//  تعتمد على نظام الحزب في world-party.js + worldHandler.js
// ═══════════════════════════════════════════════════════════════════

import { getRecentMates } from "../world-party.js";

let _storeUnsubs = [];

function escHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function openPartyModal(world) {
  closePartyModal();
  const overlay = document.createElement("div");
  overlay.id = "party-overlay";
  overlay.className = "party-overlay";
  overlay.innerHTML = buildContent(world);
  document.body.appendChild(overlay);
  wireEvents(overlay, world);

  // تحديث تفاعلي عند وصول كود الحزب/الأعضاء/حالة البحث من السيرفر
  if (world.store) {
    const rerender = () => {
      const el = document.getElementById("party-overlay");
      if (el) {
        el.innerHTML = buildContent(world);
        wireEvents(el, world);
      }
    };
    _storeUnsubs = ["partyCode", "partyMembers", "quickMatch"].map((k) => world.store.on(k, rerender));
  }
  world.requestPartyState?.();
}

export function closePartyModal() {
  _storeUnsubs.forEach((u) => typeof u === "function" && u());
  _storeUnsubs = [];
  document.getElementById("party-overlay")?.remove();
}

function buildContent(world) {
  const code = world.partyCode;
  const connected = world.netSync && world.netSync.isConnected;
  const codeSection = code
    ? `
      <div class="party-code-box">
        <div class="party-code-label">كود حزبك — شاركه مع أصدقائك:</div>
        <div class="party-code-value" id="party-code-value">${escHtml(code)}</div>
        <div class="party-share-row">
          <button class="party-share-btn party-wa-btn" id="party-share-wa">💬 شارك عبر واتساب</button>
          <button class="party-share-btn" id="party-copy-code">📋 نسخ الكود</button>
        </div>
        <div class="party-hint">أي صديق يُدخل هذا الكود ينضم لحزبك — وتلعبون الحشد معًا وتكونون حلفاء في غارة الذهب والمعركة الملكية 🔥</div>
        ${membersHtml(world)}
        <button class="party-leave-btn" id="party-leave-btn">🚪 مغادرة الحزب</button>
      </div>`
    : `
      <button class="party-main-btn" id="party-create-btn2" ${connected ? "" : "disabled"}>➕ إنشاء حزب جديد</button>
      ${connected ? "" : '<div class="party-hint">⚠️ تحتاج اتصالاً بالخادم — ادخل الخريطة أولاً</div>'}`;

  return `
    <div class="party-card">
      <button class="party-close" id="party-close-btn">✕</button>
      <div class="party-icon">👥</div>
      <h2 class="party-title">العب مع أصدقائك</h2>
      ${codeSection}
      ${quickHtml(world, connected)}
      <div class="party-divider">أو انضم لحزب صديق</div>
      <div class="party-join-row">
        <input type="text" id="party-join-input2" class="party-join-input" placeholder="أدخل الكود..." maxlength="6" autocomplete="off">
        <button class="party-main-btn party-join-btn2" id="party-join-btn2" ${connected ? "" : "disabled"}>انضمام</button>
      </div>
      ${matesHtml(world, connected)}
    </div>
  `;
}

function membersHtml(world) {
  const members = world.partyMembers || [];
  if (!members.length) return "";
  const me = world.username;
  return `<div class="party-members"><div class="party-members-title">الأعضاء (${members.length})</div>${members
    .map((n) => `<span class="party-member${n === me ? " me" : ""}">${n === me ? "⭐" : "🧑"} ${escHtml(n)}</span>`)
    .join("")}</div>`;
}

const QUICK_MODES = [
  { mode: "horde", label: "🌊 الحشد معًا" },
  { mode: "extraction", label: "🪙 غارة الذهب" },
];

function quickHtml(world, connected) {
  const q = world._quickMatch;
  if (q) {
    const name = QUICK_MODES.find((m) => m.mode === q.mode)?.label || q.mode;
    return `<div class="party-quick searching">
      <div class="party-quick-title">⏳ نبحث لك عن فريق: ${name}</div>
      <div class="party-hint">ستدخلون النمط تلقائيًا عند العثور على لاعب</div>
      <button class="party-share-btn" id="party-quick-cancel">إلغاء البحث</button>
    </div>`;
  }
  return `<div class="party-quick">
    <div class="party-quick-title">⚡ بحث سريع عن فريق</div>
    <div class="party-share-row">${QUICK_MODES.map(
      (m) => `<button class="party-share-btn party-quick-btn" data-mode="${m.mode}" ${connected ? "" : "disabled"}>${m.label}</button>`
    ).join("")}</div>
  </div>`;
}

function matesHtml(world, connected) {
  const inParty = new Set(world.partyMembers || []);
  const mates = getRecentMates().filter((m) => !inParty.has(m.name)).slice(0, 6);
  if (!mates.length) return "";
  return `<div class="party-divider">رفاق لعبت معهم</div>
    <div class="party-mates">${mates
      .map((m) => `<div class="party-mate"><span>🧑 ${escHtml(m.name)}</span>
        <button class="party-share-btn party-invite-btn" data-name="${escHtml(m.name)}" ${connected ? "" : "disabled"}>✉️ ادعُ</button></div>`)
      .join("")}</div>`;
}

function wireEvents(overlay, world) {
  overlay.querySelector("#party-close-btn")?.addEventListener("click", closePartyModal);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) closePartyModal(); });

  overlay.querySelector("#party-create-btn2")?.addEventListener("click", (e) => {
    e.target.disabled = true;
    e.target.textContent = "⏳ جاري الإنشاء...";
    world.createParty?.();
  });

  overlay.querySelector("#party-join-btn2")?.addEventListener("click", () => {
    const input = overlay.querySelector("#party-join-input2");
    const code = (input?.value || "").trim().toUpperCase();
    if (code.length >= 4) world.joinParty?.(code);
  });

  overlay.querySelector("#party-leave-btn")?.addEventListener("click", () => world.leaveParty?.());
  overlay.querySelector("#party-quick-cancel")?.addEventListener("click", () => world.cancelQuickMatch?.());
  overlay.querySelectorAll(".party-quick-btn").forEach((b) =>
    b.addEventListener("click", () => world.quickMatch?.(b.dataset.mode)));
  overlay.querySelectorAll(".party-invite-btn").forEach((b) =>
    b.addEventListener("click", () => {
      world.inviteToParty?.(b.dataset.name);
      b.disabled = true;
      b.textContent = "✅ أُرسلت";
    }));

  overlay.querySelector("#party-share-wa")?.addEventListener("click", () => {
    const code = world.partyCode;
    if (!code) return;
    const text = encodeURIComponent(
      `🏜️ تعال العب معي "ملك الصحراء"!\n👥 كود الحزب: ${code}\n🎮 ${window.location.origin}`
    );
    window.open(`https://wa.me/?text=${text}`, "_blank");
  });

  overlay.querySelector("#party-copy-code")?.addEventListener("click", (e) => {
    const code = world.partyCode;
    if (!code) return;
    navigator.clipboard?.writeText(code).then(() => {
      e.target.textContent = "✅ نُسخ!";
      setTimeout(() => { e.target.textContent = "📋 نسخ الكود"; }, 1500);
    }).catch(() => {});
  });
}
