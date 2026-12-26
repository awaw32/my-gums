// ═══════════════════════════════════════════════════════════════════
//  💌 الدردشة الخاصة: قائمة المحادثات ومحادثة لاعب واحد (server/logic/directChat.js)
//  تُفتح من: بطاقة اللاعب «راسله»، 💬 بجانب كل صديق، تبويب «خاص» في الشات وشات اللوبي.
//  الرسائل محفوظة على الخادم: الصديق غير المتصل يقرؤها عند دخوله.
//  z-index 2450: فوق اللوبي (300) ولوحة الأصدقاء (2400) وبطاقة اللاعب (2300)،
//  وتحت دعوات الفريق (9500) فتبقى الدعوة ظاهرة أثناء المحادثة.
// ═══════════════════════════════════════════════════════════════════

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

/** وقت قصير: الساعة لليوم، والتاريخ لما قبله */
export function dmTime(t, now = Date.now()) {
  const d = new Date(Number(t) || 0);
  const same = new Date(now).toDateString() === d.toDateString();
  return same ? d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : `${d.getDate()}/${d.getMonth() + 1}`;
}

/** 🚫 حظر لاعب (بعد تأكيد) أو إلغاء حظره */
export function toggleBlock(world, name) {
  if (!name) return;
  if (world?.isBlocked?.(name)) { world.friendAction?.("friend_unblock", name); return; }
  world?._ui?.showConfirmDialog?.({
    icon: "🚫", title: `حظر ${name}؟`,
    desc: "لن تصلك رسائله ولا دعواته ولا طلبات صداقته، وتُزال الصداقة بينكما إن وُجدت. لا يصله إشعار بذلك.",
    okLabel: "حظر", onConfirm: () => world.friendAction?.("friend_block", name),
  });
}

/** اسم من محادثته مفتوحة أمامي الآن (فلا إشعار لرسالته) */
export function openDmName() {
  return (typeof document !== "undefined" && document.getElementById("dm-sheet")?.dataset.with) || "";
}

export function closeDm() {
  const root = document.getElementById("dm-sheet");
  root?._dmCleanup?.();
  root?.remove();
}

/**
 * @param {object} world
 * @param {string} [name] لاعب محدد؛ بلا اسم تُعرض قائمة المحادثات
 */
export function openDm(world, name = "") {
  closeDm();
  if (!world) return null;
  const root = el("div", "lc dm");
  root.id = "dm-sheet";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "الرسائل الخاصة");
  const box = el("div", "lc-in");
  const head = el("div", "lc-head");
  const body = el("div", "lc-list");
  body.setAttribute("aria-live", "polite");
  const form = el("form", "lc-form");
  const input = el("input", "lc-input");
  Object.assign(input, { type: "text", maxLength: 200, autocomplete: "off", placeholder: "رسالة خاصة…" });
  const send = el("button", "lc-send", "إرسال");
  send.type = "submit";
  form.append(input, send);
  box.append(head, body, form);
  root.appendChild(box);
  document.body.appendChild(root);

  const closeBtn = () => {
    const x = el("button", "lc-x", "✕");
    x.type = "button"; x.dataset.act = "close"; x.setAttribute("aria-label", "إغلاق");
    return x;
  };

  const paintList = () => {
    form.hidden = true;
    head.replaceChildren(el("b", "", "💌 الرسائل الخاصة"), el("span", "dm-gap"), closeBtn());
    const list = world._dm?.list || [];
    body.replaceChildren(...list.map((c) => {
      const row = el("button", `dm-row${c.unread ? " new" : ""}`);
      row.type = "button"; row.dataset.with = c.with;
      const who = el("b", "", c.with); who.setAttribute("data-no-tr", "");
      const last = el("small", "", `${c.mine ? "أنت: " : ""}${c.last || ""}`); last.setAttribute("data-no-tr", "");
      const mid = el("span", "dm-mid"); mid.append(who, last);
      row.append(el("span", `dm-dot${c.online ? " on" : ""}`), mid, el("span", "dm-t", dmTime(c.t)));
      if (c.unread) row.append(el("span", "dm-n", String(c.unread)));
      return row;
    }));
    if (!list.length) body.replaceChildren(el("div", "lc-empty", "لا رسائل خاصة بعد. اضغط 💬 بجانب صديقك لتراسله."));
  };

  const paintChat = () => {
    const blocked = !!world.isBlocked?.(name);
    form.hidden = blocked;
    const h = world.store?.get?.("dmHistory");
    const ready = h && h.with === name;
    const back = el("button", "lc-x", "➜");
    back.type = "button"; back.dataset.act = "back"; back.setAttribute("aria-label", "كل الرسائل");
    const who = el("button", "lc-name", name);
    who.type = "button"; who.dataset.act = "card"; who.setAttribute("data-no-tr", "");
    const blockBtn = el("button", "dm-block", blocked ? "إلغاء الحظر" : "🚫 حظر");
    blockBtn.type = "button"; blockBtn.dataset.act = "block";
    head.replaceChildren(back, who, el("small", `dm-st${ready && h.online ? " on" : ""}`, ready ? (h.online ? "● متصل" : "غير متصل، تصله عند دخوله") : ""), el("span", "dm-gap"), blockBtn, closeBtn());
    if (blocked) { body.replaceChildren(el("div", "lc-empty", "🚫 حظرت هذا اللاعب، فلا رسائل بينكما")); return; }
    if (!ready) { body.replaceChildren(el("div", "lc-empty", "⏳")); return; }
    body.replaceChildren(...h.list.map((m) => {
      const b = el("div", `dm-msg${m.mine ? " me" : ""}`);
      const t = el("span", "", m.m); t.setAttribute("data-no-tr", "");
      b.append(t, el("small", "", dmTime(m.t)));
      return b;
    }));
    if (!h.list.length) body.replaceChildren(el("div", "lc-empty", "ابدأ المحادثة برسالة"));
    body.scrollTop = body.scrollHeight;
  };

  const paint = () => { if (root.isConnected) (name ? paintChat : paintList)(); };
  const go = (n) => {
    name = n;
    root.dataset.with = n;
    if (n) world.requestDm?.(n); else world.requestDmList?.();
    paint();
    if (n) setTimeout(() => input.focus(), 50);
  };
  const unsubs = ["dm", "dmHistory", "friends"].map((k) => world.store?.on?.(k, paint));
  root._dmCleanup = () => unsubs.forEach((u) => u?.());

  root.addEventListener("click", (e) => {
    if (e.target === root) { closeDm(); return; }
    const row = e.target.closest(".dm-row");
    if (row) { go(row.dataset.with); return; }
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "close") closeDm();
    else if (act === "back") go("");
    else if (act === "block") toggleBlock(world, name);
    else if (act === "card") { const n = name; closeDm(); world.openPlayerCardByName?.(n); }
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (world.sendChat?.("whisper", input.value, name)) input.value = "";
  });
  go(name);
  return root;
}
