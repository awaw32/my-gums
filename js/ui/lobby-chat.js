// ═══════════════════════════════════════════════════════════════════
//  💬 شات لوبي الحرب: شريط فوق أزرار «النمط / ابدأ / الأسلحة» يعرض آخر رسالة،
//  ولمسه يفتح لوحة الشات (العام + الفريق). لمس اسم لاعب يفتح بطاقته
//  (ادعُ لفريقك / اطلب الانضمام لفريقه / أضف صديقًا / راسله) من js/ui/social-ui.js،
//  والخادم يقرر حالة الدعوة (server/logic/teamInvite.js).
//  الرسائل نفسها من ذاكرة الشات في GameUI (ui._chatMessageCache)، وكل رسالة جديدة
//  تُطلق الحدث "dk-chat" على window (js/ui/ui-core.js addChatMessage).
//  z-index 1500: فوق اللوبي (300) وتحت بطاقة اللاعب (2300).
// ═══════════════════════════════════════════════════════════════════

import { openDm } from "./dm-chat.js";

const ENT = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
/** الخادم يهرّب الاسم والرسالة؛ نعرضهما نصًّا (textContent) فنفك التهريب أولًا */
export function unesc(s) {
  return String(s ?? "").replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENT[m] || m);
}

const escHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** رسائل القناة: العام يعرض العام فقط (لا همس ولا قبيلة)، والفريق رسائل الفريق */
export function lobbyChatMessages(cache, channel = "general", limit = 40) {
  const list = Array.isArray(cache) ? cache : [];
  return list.filter((m) => m && m.username && (m.channel || "general") === channel).slice(-limit);
}

/** شريط الشات في اللوبي (HTML) */
export function lobbyChatStripHtml(ui) {
  const last = lobbyChatMessages(ui?._chatMessageCache, "general", 1)[0];
  const preview = last ? `<b data-no-tr>${escHtml(unesc(last.username))}:</b> ${escHtml(unesc(last.msg))}` : "اكتب في الشات وادعُ لاعبين لفريقك";
  return `<button type="button" class="wl-chat" data-act="wl-chat" aria-label="افتح الشات">
    <span class="wl-chat-ico" aria-hidden="true">💬</span><span class="wl-chat-last">${preview}</span><span class="wl-chat-go">الشات</span></button>`;
}

export function closeLobbyChat() {
  const el = document.getElementById("lobby-chat");
  el?._lcCleanup?.();
  el?.remove();
}

/** يفتح لوحة الشات فوق اللوبي */
export function openLobbyChat(ui) {
  closeLobbyChat();
  const world = ui?.world;
  const me = world?.username || "";
  let channel = "general";
  const root = document.createElement("div");
  root.id = "lobby-chat";
  root.className = "lc";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "الشات");
  root.innerHTML = `<div class="lc-in">
    <div class="lc-head"><b>💬 الشات</b>
      <div class="lc-tabs" role="tablist">
        <button type="button" class="lc-tab on" data-ch="general" role="tab">العام</button>
        <button type="button" class="lc-tab" data-ch="party" role="tab">الفريق</button>
        <button type="button" class="lc-tab" data-act="lc-dm">💌 خاص<b class="lc-dn"></b></button>
      </div>
      <button type="button" class="lc-x" data-act="lc-close" aria-label="إغلاق">✕</button></div>
    <div class="lc-tip">المس اسم لاعب لتدعوه لفريقك أو تضيفه صديقًا</div>
    <div class="lc-list" aria-live="polite"></div>
    <form class="lc-form"><input class="lc-input" type="text" maxlength="200" autocomplete="off" placeholder="اكتب رسالة…"><button type="submit" class="lc-send">إرسال</button></form>
  </div>`;
  document.body.appendChild(root);
  const list = root.querySelector(".lc-list");
  const input = root.querySelector(".lc-input");

  const render = () => {
    if (!root.isConnected) return;
    const inParty = !!world?.partyCode;
    root.querySelector('.lc-tab[data-ch="party"]').disabled = !inParty;
    if (channel === "party" && !inParty) channel = "general";
    root.querySelectorAll(".lc-tab").forEach((t) => t.classList.toggle("on", t.dataset.ch === channel));
    root.querySelector(".lc-dn").textContent = world?._dm?.unread ? ` ${world._dm.unread}` : "";
    const msgs = lobbyChatMessages(ui?._chatMessageCache, channel);
    list.innerHTML = "";
    if (!msgs.length) {
      const e = document.createElement("div");
      e.className = "lc-empty";
      e.textContent = channel === "party" ? "لا رسائل في فريقك بعد" : "لا رسائل بعد، ابدأ أنت!";
      list.appendChild(e);
    }
    for (const m of msgs) {
      const name = unesc(m.username);
      const row = document.createElement("div");
      row.className = "lc-msg";
      const who = document.createElement(name === me ? "span" : "button");
      who.className = `lc-name${name === me ? " me" : ""}`;
      who.setAttribute("data-no-tr", "");
      who.textContent = name;
      if (name !== me) { who.type = "button"; who.dataset.name = name; who.title = "بطاقة اللاعب"; }
      const txt = document.createElement("span");
      txt.className = "lc-text";
      txt.textContent = unesc(m.msg);
      row.append(who, txt);
      list.appendChild(row);
    }
    list.scrollTop = list.scrollHeight;
  };

  const onChat = () => render();
  window.addEventListener("dk-chat", onChat);
  const unsubs = ["partyCode", "dm"].map((k) => world?.store?.on?.(k, render));
  root._lcCleanup = () => { window.removeEventListener("dk-chat", onChat); unsubs.forEach((u) => u?.()); };

  root.addEventListener("click", (e) => {
    if (e.target === root) { closeLobbyChat(); return; }
    if (e.target.closest('[data-act="lc-dm"]')) { openDm(world); return; }
    const tab = e.target.closest(".lc-tab");
    if (tab && !tab.disabled) { channel = tab.dataset.ch; render(); return; }
    if (e.target.closest('[data-act="lc-close"]')) { closeLobbyChat(); return; }
    const n = e.target.closest(".lc-name[data-name]");
    if (n) world?.openPlayerCardByName?.(n.dataset.name);
  });
  root.querySelector(".lc-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || !world?.sendChat?.(channel, text)) return; // لم تُرسل: تبقى في الخانة
    input.value = "";
    ui?.achievements?.updateProgress?.("chat_messages", 1);
  });
  render();
  return root;
}
