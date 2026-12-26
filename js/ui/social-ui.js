/**
 * 🤝 social-ui.js — الأصدقاء والفريق وبطاقة اللاعب على الخريطة
 *
 * - لوحة «الأصدقاء» (داخل شاشة التحالف، وكنافذة من زر 👥 في الخريطة):
 *   رقمك، البحث برقم الهوية أو الاسم، فريقك ودعوة الأصدقاء و«ابدأ معًا»،
 *   طلبات الصداقة، قائمة الأصدقاء (متصل/آخر ظهور) والهدية اليومية.
 * - بطاقة اللاعب: عند لمس لاعب في الخريطة: هجوم · أضف صديقًا · الملف · ادعُ للفريق.
 *
 * كل الحالات من الخادم (js/world-social.js ← server/logic/friends.js).
 */
import { shareText, inviteMessage } from "../share.js";
import { formatNumber, formatCompact } from "../economy.js";
import { avatarMarkup, esc, openPlayerProfile } from "./player-profile.js";
import { formatPid, PARTY_MODES } from "../world-social.js";
import { voiceLobbyHtml, paintVoiceLive, peerMuteBtn, togglePeerMute } from "./voice-ui.js";
import { openDm, toggleBlock } from "./dm-chat.js";
import { WEAPON_LOOKS } from "../combat/hero-weapon-look.js";
import { teamLobbyHtml, openPartiesHtml, animateLobbyHeroes, friendPresence, lobbyState } from "./team-lobby.js";
import { isTeammate, startRevive } from "../team-revive.js";

const compact = (n) => formatCompact(Math.floor(Number(n) || 0));
const FRAME_IRON = "assets/images/ui/profile/frame_iron.webp";
const FRAME_GOLD = "assets/images/ui/profile/frame_gold.webp";
const MODE_NAMES = { campaign: "في الخريطة", horde: "في الحشد", extraction: "في غارة الذهب", cave: "في الكهف", battle_royale: "في المعركة الملكية" };

export function hexAvatar(p, { gold = false } = {}) {
  return `<span class="rk-hex so-hex${gold ? "" : " is-iron"}">${avatarMarkup(p, { cls: "rk-av" })}<img class="rk-frame" src="${gold ? FRAME_GOLD : FRAME_IRON}" alt=""></span>`;
}

export function lastSeen(ts) {
  if (!ts) return "غير متصل";
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (mins < 60) return `آخر ظهور قبل ${Math.max(1, mins)} د`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `آخر ظهور قبل ${h} س`;
  return `آخر ظهور قبل ${Math.floor(h / 24)} يوم`;
}

function statusHtml(p) {
  const pr = friendPresence(p);
  if (pr.key === "lobby") return `<span class="so-on">🏕️ في لوبي فريق</span>`;
  if (p.online) return `<span class="so-on">${pr.key === "battle" ? "⚔️ في معركة" : "● متصل"}${p.mode && MODE_NAMES[p.mode] ? ` · ${MODE_NAMES[p.mode]}` : ""}</span>`;
  return `<span class="so-off">${lastSeen(p.lastActive)}</span>`;
}

// يطابق server/logic/invites.js
const MAX_REWARDED_INVITES = 20;
const INVITER_GEMS = 30;
const INVITE_LEVEL = 5;

function uiOf(world) { return world?._ui || null; }

/** 👥 ادعُ صديقًا: رابط دعوة وجائزة لكل صديق يصل المستوى 5 */
function inviteBoxHtml() {
  const inv = (typeof window !== "undefined" && window._invites) || {};
  const joined = Number(inv.n) || 0;
  const rewarded = Number(inv.rewarded) || 0;
  return `
      <section class="so-box so-invite">
        <div class="so-head"><span class="so-title">ادعُ أصدقاءك</span><span class="so-count">${rewarded}/${MAX_REWARDED_INVITES}</span></div>
        <div class="so-invite-txt">صديقك تصله هدية بداية ويصير صديقك تلقائيًا، وأنت تأخذ <b>${INVITER_GEMS} 💎</b> حين يصل المستوى ${INVITE_LEVEL}.${joined ? ` انضم برابطك: <b>${joined}</b>` : ""}</div>
        <button type="button" class="so-btn so-btn-gold so-invite-btn" data-act="invite-link">أرسل رابط الدعوة</button>
      </section>`;
}

function copyText(text, ui, label) {
  const done = () => ui?.showNotification?.(`📋 ${label}`);
  try {
    navigator.clipboard?.writeText(String(text)).then(done).catch(done);
  } catch { done(); }
}

/* ═══════════════════════ لوحة الأصدقاء والفريق ═══════════════════════ */

const STORE_KEYS = ["friends", "playerSearch", "partyCode", "partyMembers", "quickMatch", "friendGifts", "myPid", "partyChat", "voiceRoster", "voiceUI", "partyLooks", "partyLobby", "partyOpenList", "equippedWeapon", "teamInvite", "dm"];
const KEEP_INPUTS = ["so-search-input", "so-chat-input", "so-code-input"];

/**
 * يرسم لوحة الأصدقاء داخل عنصر، ويعيد رسمها مع كل تحديث من الخادم.
 * @param {HTMLElement} el
 * @param {object} world
 */
export function mountFriendsPanel(el, world) {
  if (!el) return;
  el._soUnsubs?.forEach((u) => typeof u === "function" && u());
  const st = el._soState || (el._soState = { q: "", showCode: false, chat: "" });
  const paint = () => {
    if (!el.isConnected) { el._soUnsubs?.forEach((u) => typeof u === "function" && u()); el._soUnsubs = []; return; }
    // إعادة الرسم لا تُضيّع ما يكتبه اللاعب (البحث أو دردشة الفريق)
    const act = document.activeElement;
    const keep = el.contains(act) ? KEEP_INPUTS.find((c) => act.classList?.contains(c)) : null;
    const caret = keep ? act.selectionStart : null;
    el.innerHTML = friendsPanelHtml(world, st);
    if (keep) {
      const inp = el.querySelector(`.${keep}`);
      inp?.focus();
      if (inp && caret !== null) inp.setSelectionRange(caret, caret);
    }
    const log = el.querySelector(".so-pchat-log");
    if (log) log.scrollTop = log.scrollHeight;
    if (window._voiceChat) paintVoiceLive(window._voiceChat.state(), world?.username);
    animateLobbyHeroes();
  };
  el._soPaint = paint;
  el._soUnsubs = world?.store ? STORE_KEYS.map((k) => world.store.on(k, paint)) : [];
  if (!el._soBound) {
    el._soBound = true;
    bindFriendsPanel(el, world, st);
  }
  paint();
  world?.requestFriends?.();
  world?.requestPartyState?.();
  if (!world?.partyCode) world?.requestOpenParties?.();
  world?.requestGiftStatus?.();
  world?.watchFriends?.(el);
}

function friendsPanelHtml(world, st) {
  const connected = !!world?.netSync?.isConnected;
  const data = world?._friends || { friends: [], incoming: [], outgoing: [], max: 100 };
  const me = world?.username || "";
  const pid = world?.myPid || 0;
  // الترتيب الذي طلبه صاحب المشروع: رقمك ← أصدقاؤك (والبحث) ← فريقك ← رابط الدعوة آخر شيء
  return `
    <div class="so-panel">
      ${connected ? "" : `<div class="so-warn">⚠️ لا يوجد اتصال بالخادم الآن. القوائم تظهر عند عودة الاتصال.</div>`}
      <section class="so-idcard">
        ${hexAvatar({ username: me, ...myAvatarPrefs() }, { gold: true })}
        <div class="so-id-who">
          <div class="so-id-name" data-no-tr>${esc(me || "—")}</div>
          <div class="so-id-lbl">رقمك في اللعبة</div>
          <div class="so-id-num" dir="ltr">${pid ? formatPid(pid) : "········"}</div>
        </div>
        <div class="so-id-btns">
          <button type="button" class="so-btn so-btn-gold" data-act="copy-id" ${pid ? "" : "disabled"}>نسخ</button>
          <button type="button" class="so-btn" data-act="share-id" ${pid ? "" : "disabled"}>شارك</button>
        </div>
      </section>

      ${data.incoming.length ? `
      <section class="so-box so-box-hot">
        <div class="so-head"><span class="so-title">طلبات الصداقة</span><span class="so-count">${data.incoming.length}</span></div>
        <div class="so-list">${data.incoming.map((p) => rowHtml(p, `
          <button type="button" class="so-btn so-btn-gold" data-act="accept" data-name="${esc(p.username)}">✓ قبول</button>
          <button type="button" class="so-btn so-btn-ghost" data-act="decline" data-name="${esc(p.username)}">✕</button>`)).join("")}</div>
      </section>` : ""}

      <section class="so-box so-friends">
        <div class="so-head">
          <span class="so-title">أصدقائي</span>
          <span class="so-count">${data.friends.length}/${data.max || 100}</span>
        </div>
        <form class="so-search" data-act="search">
          <input class="so-search-input" type="search" inputmode="search" maxlength="30" autocomplete="off"
            placeholder="ابحث أو أضف صديقًا برقمه أو اسمه" value="${esc(st.q)}">
          <button type="submit" class="so-btn so-btn-gold" ${connected ? "" : "disabled"}>بحث</button>
        </form>
        ${searchResultsHtml(world, st)}
        <button type="button" class="so-btn so-wide" data-act="dm-list">💌 الرسائل الخاصة${world?._dm?.unread ? ` <b class="so-dm-n">${world._dm.unread}</b>` : ""}</button>
        ${giftLine(world)}
        <div class="so-list">${data.friends.length
          ? data.friends.map((p) => rowHtml(p, friendActions(world, p, connected))).join("")
          : `<div class="so-empty">لا أصدقاء بعد. ابحث برقم صديقك أو المس أي لاعب في الخريطة واضغط «أضف صديقًا».</div>`}</div>
      </section>

      ${data.outgoing.length ? `
      <section class="so-box">
        <div class="so-head"><span class="so-title">طلبات أرسلتها</span><span class="so-count">${data.outgoing.length}</span></div>
        <div class="so-list">${data.outgoing.map((p) => rowHtml(p, `
          <button type="button" class="so-btn so-btn-ghost" data-act="cancel" data-name="${esc(p.username)}">إلغاء</button>`)).join("")}</div>
      </section>` : ""}

      ${teamHtml(world, st, connected)}

      ${data.blocked?.length ? `
      <section class="so-box so-blocked">
        <div class="so-head"><span class="so-title">المحظورون</span><span class="so-count">${data.blocked.length}</span></div>
        <div class="so-list">${data.blocked.map((n) => `<div class="so-row"><b class="so-row-main" data-no-tr>${esc(n)}</b><span class="so-acts"><button type="button" class="so-btn" data-act="unblock" data-name="${esc(n)}">إلغاء الحظر</button></span></div>`).join("")}</div>
      </section>` : ""}

      ${pid ? inviteBoxHtml() : ""}
    </div>`;
}

function myAvatarPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem("dk_player_profile_v1") || "{}");
    return { avatarV: Number(p.avatarV) || 0, avatarEmoji: p.avatar || "", gender: p.gender || "" };
  } catch { return {}; }
}

function rowHtml(p, actions) {
  return `
    <div class="so-row${p.online ? " is-on" : ""}">
      <button type="button" class="so-row-main" data-act="profile" data-name="${esc(p.username)}">
        ${hexAvatar(p)}
        <span class="so-who">
          <span class="so-name" data-no-tr>${esc(p.username)}</span>
          <span class="so-meta">${statusHtml(p)}</span>
          <span class="so-meta"><b>Lv ${formatNumber(p.level || 1)}</b> · <span class="so-pow">⚔ ${compact(p.power)}</span>${p.pid ? ` · <span dir="ltr">#${formatPid(p.pid)}</span>` : ""}</span>
        </span>
      </button>
      <span class="so-acts">${actions}</span>
    </div>`;
}

function friendActions(world, p, connected) {
  const inMyParty = (world?.partyMembers || []).includes(p.username);
  const gift = world?._giftState || { sentTo: [], sendsLeft: 0 };
  const sent = (gift.sentTo || []).includes(p.username);
  const invite = inMyParty
    ? `<span class="so-tag">👥 معك</span>`
    : `<button type="button" class="so-btn so-btn-gold" data-act="invite" data-name="${esc(p.username)}" ${connected && p.online ? "" : "disabled"}>✉️ ادعُ</button>`;
  const giftBtn = `<button type="button" class="so-btn so-btn-icon" data-act="gift" data-name="${esc(p.username)}" title="${sent ? "أُهدي اليوم" : "هدية يومية"}" ${connected && !sent && gift.sendsLeft > 0 ? "" : "disabled"}>${sent ? "✅" : "🎁"}</button>`;
  const more = `<button type="button" class="so-btn so-btn-icon so-btn-ghost" data-act="remove" data-name="${esc(p.username)}" title="إزالة من الأصدقاء">✕</button>`;
  const dm = `<button type="button" class="so-btn so-btn-icon" data-act="dm" data-name="${esc(p.username)}" title="راسله" aria-label="راسله">💬</button>`;
  return invite + dm + giftBtn + more;
}

function giftLine(world) {
  const gift = world?._giftState;
  if (!gift) return "";
  return `<div class="so-sub">🎁 أهدِ كل صديق ذهبًا مرة في اليوم · بقي لك اليوم <b>${Math.max(0, gift.sendsLeft)}</b></div>`;
}

function searchResultsHtml(world, st) {
  const res = world?.store?.get?.("playerSearch");
  if (!st.q || !res || res.q !== st.q.trim()) return st.q && st.searching ? `<div class="so-empty">⏳ نبحث...</div>` : "";
  if (!res.list.length) return `<div class="so-empty">لا يوجد لاعب بهذا الرقم أو الاسم</div>`;
  return `<div class="so-list">${res.list.map((p) => rowHtml(p, relationButton(p))).join("")}</div>`;
}

/**
 * 👥 زر الفريق في بطاقة اللاعب حسب حالته من الخادم (player_card.team، server/logic/teamInvite.js):
 * ادعُ لفريقك · اطلب الانضمام لفريقه · فريقه مكتمل · يلعب الآن · غير متصل · فريقك مكتمل · بانتظار الرد.
 * قبل وصول البطاقة يبقى «ادعُ» والخادم يرفض برسالة واضحة إن لم تصح الدعوة.
 */
export function teamButton(card) {
  const t = card?.team;
  const btn = (act, label) => `<button type="button" class="so-btn so-btn-big" data-act="${act}">${label}</button>`;
  const off = (label, why) => `<button type="button" class="so-btn so-btn-big" disabled title="${esc(why || "")}">${label}</button>`;
  const n = t && t.max ? ` ${Number(t.count) || 0}/${Number(t.max)}` : "";
  switch (t?.status) {
    case "self": return "";
    case "mate": return `<span class="so-tag so-btn-big">👥 في فريقك</span>`;
    case "ask_join": return btn("askjoin", `🙋 اطلب الانضمام لفريقه${n}`);
    case "full": return off(`🔒 فريقه مكتمل${n}`, t.reason);
    case "playing": return off("🎮 يلعب الآن", t.reason);
    case "offline": return off("💤 غير متصل", t.reason);
    case "blocked": return off("🚫 لا دعوة بينكما", t.reason);
    case "my_full": return off(`🔒 فريقك مكتمل${n}`, t.reason);
    case "invited": return off("⏳ بانتظار رده", t.reason);
    default: return btn("invite", "👥 ادعُ لفريقك");
  }
}

/** سبب تعطّل زر الفريق نصًّا تحت الأزرار (يلعب الآن في الحشد، فريقه مكتمل…) */
export function teamNote(card, inMyParty = false) {
  const t = card?.team;
  if (inMyParty || !t || t.ok || !t.reason || t.status === "self" || t.status === "mate") return "";
  return `<div class="so-card-note">👥 ${esc(t.reason)}</div>`;
}

export function relationButton(p, { big = false } = {}) {
  const n = esc(p.username);
  const cls = big ? " so-btn-big" : "";
  switch (p.relation) {
    case "self": return `<span class="so-tag">أنت</span>`;
    case "friend": return big
      ? `<button type="button" class="so-btn so-btn-ghost so-btn-big" data-act="unfriend" data-name="${n}">✓ صديق · إزالة</button>`
      : `<span class="so-tag so-tag-ok">✓ صديق</span>`;
    case "outgoing": return `<button type="button" class="so-btn so-btn-ghost${cls}" data-act="cancel" data-name="${n}">⏳ أُرسل الطلب</button>`;
    case "incoming": return `<button type="button" class="so-btn so-btn-gold${cls}" data-act="accept" data-name="${n}">✓ اقبل صداقته</button>`;
    default: return `<button type="button" class="so-btn so-btn-gold${cls}" data-act="add" data-name="${n}">➕ أضف صديقًا</button>`;
  }
}

/** سلاح العضو ونجومه: لي من حالتي المحلية (أحدث)، وللآخرين من party_state.looks */
export function memberWeapon(world, name) {
  if (name && name === world?.username) {
    const w = world._equippedWeapon || "";
    return { w: WEAPON_LOOKS[w] ? w : "", s: Math.max(1, world._weaponStarLevel || 1) };
  }
  const l = world?.partyLooks?.[name];
  return { w: WEAPON_LOOKS[l?.w] ? l.w : "", s: Math.max(1, Number(l?.s) || 1) };
}

function teamHtml(world, st, connected) {
  const code = world?.partyCode;
  const members = world?.partyMembers || [];
  const q = world?._quickMatch;
  let body;
  if (q) {
    const m = PARTY_MODES.find((x) => x.mode === q.mode);
    body = `<div class="so-searching">⏳ نبحث لك عن فريق: ${m ? `${m.icon} ${m.label}` : ""}<small>ستدخلون معًا تلقائيًا</small></div>
      <button type="button" class="so-btn so-btn-ghost so-wide" data-act="quick-cancel">إلغاء البحث</button>`;
  } else if (code && document.getElementById("war-lobby")) {
    // ⚔️ ساحة الحرب مفتوحة تحت هذه النافذة وفيها الأبطال والنمط والجاهزية: هنا قائمة بسيطة فقط
    body = compactTeamHtml(world, st, connected);
  } else if (code) {
    // 🏕️ اللوبي: مقاعد الأبطال وخطوات حتى البدء (js/ui/team-lobby.js)
    const roster = new Set(world?._voiceRoster || []);
    body = teamLobbyHtml(world, connected, {
      voiceHtml: voiceLobbyHtml(world, window._voiceChat, [...roster]),
      chatHtml: partyChatHtml(world, st, connected),
    });
  } else {
    body = `<div class="so-sub">العب الحشد أو غارة الذهب مع أصدقائك: الحشد تعاوني والغنائم لكل واحد منكم.</div>
      <div class="so-modes">${PARTY_MODES.map((m) => `<button type="button" class="so-btn so-mode" data-act="quick" data-mode="${m.mode}" ${connected ? "" : "disabled"}><span class="so-mode-l">${m.icon} ${m.label}</span><small>⚡ فريق سريع</small></button>`).join("")}</div>
      <div class="so-sub">أو اضغط «ادعُ» بجانب أي صديق متصل وسيُنشأ فريقك تلقائيًا.</div>
      ${openPartiesHtml(world, connected)}`;
  }
  const codeRow = st.showCode
    ? `<form class="so-search so-code" data-act="join-code">
        <input class="so-code-input" type="text" maxlength="6" autocomplete="off" placeholder="كود الفريق" dir="ltr" value="${esc(st.code || "")}">
        <button type="submit" class="so-btn so-btn-gold" ${connected ? "" : "disabled"}>انضمام</button>
      </form>
      ${code ? `<div class="so-sub">كود فريقك: <b dir="ltr" class="so-code-val">${esc(code)}</b> <button type="button" class="so-link" data-act="copy-code">نسخ</button></div>` : ""}`
    : `<button type="button" class="so-link" data-act="show-code">عندك كود فريق؟</button>`;
  return `
    <section class="so-box so-team">
      <div class="so-head"><span class="so-title">فريقك</span>${code ? `<span class="so-count">${members.length}/4</span>` : ""}</div>
      ${body}
      ${codeRow}
    </section>`;
}

/** فريقك كقائمة بسيطة: الاسم، السلاح، القائد/جاهز، ثم الدردشة وزر المغادرة */
function compactTeamHtml(world, st, connected) {
  const me = world?.username;
  const lb = lobbyState(world);
  const rows = (world?.partyMembers || []).map((name) => {
    const { w, s } = memberWeapon(world, name);
    const look = WEAPON_LOOKS[w];
    const state = lb.leader === name ? `<span class="so-tag so-tag-lead">👑 القائد</span>`
      : lb.ready.has(name) ? `<span class="so-tag so-tag-ok">✓ جاهز</span>` : `<span class="so-tag">يجهّز…</span>`;
    return `<div class="so-row so-mrow${name === me ? " me" : ""}">
      <button type="button" class="so-row-main" data-act="profile" data-name="${esc(name)}">
        ${hexAvatar({ username: name })}
        <span class="so-who"><span class="so-name" data-no-tr>${esc(name === me ? "أنت" : name)}</span>
        <span class="so-meta">${look ? `${look.cls} · ${"★".repeat(s)}` : "بلا سلاح"}</span></span>
      </button>
      <span class="so-acts">${name !== me && window._voiceChat?.active && (world?._voiceRoster || []).includes(name) ? peerMuteBtn(window._voiceChat, name) : ""}${state}</span>
    </div>`;
  }).join("");
  return `<div class="so-list">${rows}</div>
    ${partyChatHtml(world, st, connected)}
    <button type="button" class="so-btn so-btn-ghost so-wide" data-act="leave">اترك الفريق</button>`;
}

function partyChatHtml(world, st, connected) {
  const me = world?.username;
  const log = world?.partyChatLog?.() || [];
  const rows = log.length
    ? log.map((m) => `<div class="so-pmsg${m.username === me ? " me" : ""}"><b data-no-tr>${esc(m.username === me ? "أنت" : m.username)}:</b> <span data-no-tr>${esc(m.message)}</span></div>`).join("")
    : `<div class="so-empty">💬 اكتبوا هنا لتنسيق الدخول: من يجهّز؟ أي نمط؟</div>`;
  return `<div class="so-pchat">
    <div class="so-pchat-log" aria-live="polite">${rows}</div>
    <form class="so-search so-pchat-form" data-act="party-chat">
      <input class="so-chat-input" type="text" maxlength="200" autocomplete="off" enterkeyhint="send" placeholder="رسالة لفريقك" value="${esc(st.chat || "")}">
      <button type="submit" class="so-btn so-btn-gold" ${connected ? "" : "disabled"}>إرسال</button>
    </form>
  </div>`;
}

function bindFriendsPanel(el, world, st) {
  const ui = () => uiOf(world);
  let debounce = null;
  const runSearch = () => {
    st.searching = true;
    world?.searchPlayers?.(st.q);
  };
  el.addEventListener("input", (e) => {
    if (e.target.classList?.contains("so-chat-input")) { st.chat = e.target.value; return; }
    if (e.target.classList?.contains("so-code-input")) { st.code = e.target.value; return; }
    if (!e.target.classList?.contains("so-search-input")) return;
    st.q = e.target.value;
    clearTimeout(debounce);
    if (!st.q.trim()) { st.searching = false; world?.searchPlayers?.(""); return; }
    debounce = setTimeout(runSearch, 350);
  });
  el.addEventListener("submit", (e) => {
    e.preventDefault();
    const form = e.target;
    if (form.dataset.act === "search") { clearTimeout(debounce); runSearch(); }
    if (form.dataset.act === "party-chat") {
      const inp = form.querySelector(".so-chat-input");
      if (world?.sendPartyChat?.(inp?.value)) { st.chat = ""; if (inp) inp.value = ""; }
    }
    if (form.dataset.act === "join-code") {
      const code = (form.querySelector(".so-code-input")?.value || "").trim().toUpperCase();
      if (code.length >= 4) world?.joinParty?.(code);
    }
  });
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b || b.tagName === "FORM" || b.disabled) return;
    const name = b.dataset.name;
    switch (b.dataset.act) {
      case "copy-id": copyText(world?.myPid || "", ui(), `نُسخ رقمك: ${formatPid(world?.myPid)}`); break;
      case "share-id":
      case "invite-link":
        shareText(inviteMessage(world?.myPid)).then((r) => {
          if (r === "copied") ui()?.showNotification?.("📋 نُسخ رابط الدعوة: أرسله لصديقك");
        });
        break;
      case "profile": openPlayerProfile(ui(), name); break;
      case "add": world?.friendAction?.("friend_request", name); b.disabled = true; break;
      case "accept": world?.friendAction?.("friend_accept", name); b.disabled = true; break;
      case "decline": world?.friendAction?.("friend_decline", name); b.disabled = true; break;
      case "cancel": world?.friendAction?.("friend_cancel", name); b.disabled = true; break;
      case "remove":
        confirmUnfriend(world, name);
        break;
      case "dm": openDm(world, name); break;
      case "unblock": world?.friendAction?.("friend_unblock", name); b.disabled = true; break;
      case "dm-list": openDm(world); break;
      case "voice-pmute": togglePeerMute(world, name); break;
      case "invite": world?.inviteToParty?.(name); b.disabled = true; b.textContent = "✅ أُرسلت"; break;
      case "gift": world?.sendFriendGift?.(name); b.disabled = true; break;
      case "quick": world?.quickMatch?.(b.dataset.mode); el._soPaint?.(); break;
      case "quick-cancel": world?.cancelQuickMatch?.(); el._soPaint?.(); break;
      case "start": world?.startPartyMode?.(b.dataset.mode); b.disabled = true; break;
      case "leave": world?.leaveParty?.(); break;
      case "voice-join": world?._voiceUI?.join?.(); break;
      case "voice-leave": world?._voiceUI?.leave?.(); break;
      case "voice-mode": world?._voiceUI?.setMode?.(b.dataset.mode, "lobby"); break;
      case "voice-hush": world?._voiceUI?.hush?.("lobby"); break;
      case "lb-weapons": openWeaponsFromLobby(world); break;
      case "lb-ready": world?.setPartyReady?.(!b.classList.contains("on")); break;
      case "lb-mode": world?.setPartyMode?.(b.dataset.mode); break;
      case "lb-open": world?.setPartyOpen?.(b.getAttribute("aria-pressed") !== "true"); break;
      case "lb-recruit": world?.recruitForParty?.(); b.disabled = true; break;
      case "lb-join": world?.joinParty?.(b.dataset.code); b.disabled = true; break;
      case "lb-goto": el.querySelector(`.lb-step[data-step="${b.dataset.step}"]`)?.scrollIntoView?.({ behavior: "smooth", block: "center" }); break;
      case "show-code": st.showCode = true; el._soPaint?.(); break;
      case "copy-code": copyText(world?.partyCode || "", ui(), "نُسخ كود الفريق"); break;
    }
  });
}

/** إزالة صديق بعد تأكيد داخل اللعبة: تُزال الصداقة عند الطرفين */
function confirmUnfriend(world, name) {
  uiOf(world)?.showConfirmDialog?.({
    icon: "💔", title: `إزالة ${name}؟`, desc: "يُزال من قائمتك وتُزال من قائمته. يمكنكما إرسال طلب صداقة جديد لاحقًا.",
    okLabel: "إزالة", onConfirm: () => world?.friendAction?.("friend_remove", name),
  });
}

/** تغيير/ترقية السلاح من مكتبة الأسلحة (التجهيز هناك يبلغ الخادم فيُحدَّث اللوبي للجميع) */
function openWeaponsFromLobby(world) {
  const u = uiOf(world);
  closeFriendsSheet();
  u?._openWeaponsLibrary?.();
}

/** نافذة الأصدقاء فوق الخريطة (زر 👥) — نفس لوحة صفحة التحالف */
export function openFriendsSheet(world) {
  closeFriendsSheet();
  const overlay = document.createElement("div");
  overlay.id = "party-overlay";
  overlay.className = "so-overlay";
  overlay.innerHTML = `
    <div class="so-sheet" role="dialog" aria-modal="true" aria-label="الأصدقاء والفريق">
      <div class="so-sheet-head">
        <span class="so-sheet-title">الأصدقاء والفريق</span>
        <button type="button" class="so-x" data-close aria-label="إغلاق">✕</button>
      </div>
      <div class="so-sheet-body"></div>
    </div>`;
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay || e.target.closest("[data-close]")) closeFriendsSheet();
  });
  document.body.appendChild(overlay);
  mountFriendsPanel(overlay.querySelector(".so-sheet-body"), world);
}

export function closeFriendsSheet() {
  document.getElementById("party-overlay")?.remove();
}

/* ═══════════════════════ بطاقة اللاعب في الخريطة ═══════════════════════ */

let _cardUnsub = null;
/** نقرة الخلفية خلال هذه المدة من الفتح هي بقية لمسة الخريطة لا طلب إغلاق */
export const CARD_GHOST_CLICK_MS = 450;

export function closePlayerCard(world) {
  document.getElementById("so-card")?.remove();
  if (typeof _cardUnsub === "function") _cardUnsub();
  _cardUnsub = null;
  if (world) world._pvpTarget = null;
}

/**
 * يفتح بطاقة لاعب لمسه اللاعب في الخريطة.
 * @param {object} world
 * @param {object} target لاعب من world_players (username, army_power, x, y...)
 */
export function openPlayerCard(world, target) {
  if (!target?.username) return;
  closePlayerCard(world);
  world._pvpTarget = target;
  world.store?.set("playerCard", null);
  const el = document.createElement("div");
  el.id = "so-card";
  el.className = "so-card-wrap";
  document.body.appendChild(el);

  let acts = cardActions(world, target);
  const paint = () => {
    if (!el.isConnected) return;
    const info = world.store?.get?.("playerCard");
    const card = info && info.username === target.username ? info : null;
    acts = cardActions(world, target);
    el.innerHTML = playerCardHtml(world, target, card, acts);
  };
  _cardUnsub = world.store?.on?.("playerCard", paint) || null;
  // 📱 على الجوال تتبع لمسةَ الخريطة نقرةٌ (click) تصل بعد رفع الإصبع إلى ما تحته
  // الآن — أي خلفية هذه البطاقة نفسها — فكانت تُغلق فور فتحها ولا يراها اللاعب أبدًا
  const openedAt = performance.now();
  el.addEventListener("click", (e) => {
    // (وقد تقع على زر في البطاقة كـ«هجوم» إن كان تحت الإصبع: نتجاهل أي نقرة مبكرة)
    if (performance.now() - openedAt < CARD_GHOST_CLICK_MS) return;
    if (e.target === el) { closePlayerCard(world); return; }
    const b = e.target.closest("[data-act]");
    if (!b || b.disabled) return;
    const name = target.username;
    // 🎮 أزرار النمط والفريق (هاجم في الغارة، أعطِ باندج، أنعِش)
    if (b.dataset.act === "mode-attack" || b.dataset.act.startsWith("x")) {
      const a = b.dataset.act === "mode-attack" ? acts.attack : acts.extra[Number(b.dataset.act.slice(1))];
      closePlayerCard(world);
      a?.onClick?.();
      return;
    }
    switch (b.dataset.act) {
      case "close": closePlayerCard(world); break;
      case "attack": {
        const t = world._pvpTarget;
        closePlayerCard(world);
        world._pvpTarget = t;
        world._onPvPAttack?.();
        break;
      }
      case "profile": closePlayerCard(world); openPlayerProfile(uiOf(world), name); break;
      case "add": world.friendAction?.("friend_request", name); b.disabled = true; break;
      case "accept": world.friendAction?.("friend_accept", name); b.disabled = true; break;
      case "cancel": world.friendAction?.("friend_cancel", name); b.disabled = true; break;
      case "unfriend": confirmUnfriend(world, name); break;
      case "voice-pmute": togglePeerMute(world, name); paint(); break;
      case "invite": world.inviteToParty?.(name); b.disabled = true; b.textContent = "✅ أُرسلت الدعوة"; break;
      case "askjoin": world.askToJoinParty?.(name); b.disabled = true; b.textContent = "✅ أُرسل الطلب"; break;
      case "block": toggleBlock(world, name); break;
      case "chat": closePlayerCard(world); uiOf(world)?.openWhisper?.(name); break;
    }
  });
  paint();
  world.requestPlayerCard?.(target.username);
}

/**
 * أزرار البطاقة الخاصة بالنمط والفريق.
 * @returns {{modeOwned: boolean, attack: object|null, extra: Array<object>, note: string}}
 */
export function cardActions(world, target) {
  const m = world?._activeMode?.playerCardActions?.(target) || null;
  const acts = { modeOwned: !!m, attack: m?.attack || null, extra: [...(m?.extra || [])], note: m?.note || "" };
  // 💚 حليف ساقط من فريقك: إنعاشه أول زر (js/team-revive.js)
  if (target?.downed && isTeammate(world, target.username) && !world._teamDown) {
    acts.extra.unshift({ label: "💚 أنعِش حليفك", tone: "green", onClick: () => startRevive(world, target) });
    if (!acts.note) acts.note = "🆘 ساقط ينتظر إنعاشك · اقترب منه ثانية واحدة";
  }
  return acts;
}

function playerCardHtml(world, target, card, acts = cardActions(world, target)) {
  const p = { ...target, ...(card || {}) };
  const power = Number(card?.power ?? target.army_power) || 0;
  const myPower = Number(world.economy?.power) || 0;
  const teamMate = (world.partyMembers || []).includes(target.username);
  const block = world._pvpDisabled ? "الهجوم غير متاح هنا"
    : teamMate ? "👥 في فريقك — لا هجوم على فريقك"
    : target.downed ? "💀 ساقط — لا هجوم الآن"
    : (world._pvpBlockReason?.(target) || "");
  const ratio = myPower > 0 ? power / myPower : 1;
  const threat = ratio > 1.3 ? { cls: "hi", txt: "أقوى منك" } : ratio < 0.77 ? { cls: "lo", txt: "أضعف منك" } : { cls: "eq", txt: "قوة متقاربة" };
  const inMyParty = (world.partyMembers || []).includes(p.username);
  const rel = card ? relationButton({ username: p.username, relation: card.relation }, { big: true }) : `<button type="button" class="so-btn so-btn-big" disabled>⏳</button>`;
  return `
    <div class="so-card" role="dialog" aria-label="بطاقة اللاعب">
      <button type="button" class="so-x" data-act="close" aria-label="إغلاق">✕</button>
      <div class="so-card-top">
        ${hexAvatar(p, { gold: true })}
        <div class="so-who">
          <span class="so-card-name" data-no-tr>${esc(p.username)}</span>
          <span class="so-meta">${card?.pid ? `<span dir="ltr">ID ${formatPid(card.pid)}</span> · ` : ""}${card?.alliance ? `🛡️ ${esc(card.alliance)}` : "بدون قبيلة"}</span>
          <span class="so-meta">${card ? statusHtml(card) : ""}</span>
        </div>
      </div>
      <div class="so-card-stats">
        <div><b>${formatNumber(card?.level || target.level || 1)}</b><span>المستوى</span></div>
        <div><b>${compact(power)}</b><span>القوة</span></div>
        <div><b>${compact(card?.kills ?? target.kills ?? 0)}</b><span>القتلات</span></div>
        <div class="so-threat ${threat.cls}"><b>${threat.txt}</b><span>مقارنة بك</span></div>
      </div>
      <div class="so-card-acts">
        ${acts.extra.map((a, i) => `<button type="button" class="so-btn so-btn-big ${a.tone === "green" ? "so-btn-green" : a.tone === "red" ? "so-btn-red" : ""}" data-act="x${i}" ${a.disabled ? "disabled" : ""}>${esc(a.label)}</button>`).join("")}
        ${acts.modeOwned
    ? (acts.attack ? `<button type="button" class="so-btn so-btn-red so-btn-big" data-act="mode-attack" ${acts.attack.disabled ? "disabled" : ""}>${esc(acts.attack.label)}</button>` : "")
    : `<button type="button" class="so-btn so-btn-red so-btn-big" data-act="attack" ${block ? "disabled" : ""}>⚔️ هجوم</button>`}
        ${rel}
        ${inMyParty ? `<span class="so-tag so-btn-big">👥 في فريقك</span>${peerMuteBtn(window._voiceChat, p.username, { cls: "so-btn so-btn-big", label: true })}` : teamButton(card)}
        <button type="button" class="so-btn so-btn-big" data-act="chat">💬 راسله</button>
        <button type="button" class="so-btn so-btn-big" data-act="profile">👤 الملف</button>
        ${card && card.relation !== "self" ? `<button type="button" class="so-btn so-btn-ghost so-btn-big" data-act="block">${card.blocked ? "إلغاء الحظر" : "🚫 حظر"}</button>` : ""}
      </div>
      ${acts.note || (!acts.modeOwned && block) ? `<div class="so-card-note">${esc(acts.note || block)}</div>` : ""}
      ${teamNote(card, inMyParty)}
    </div>`;
}
