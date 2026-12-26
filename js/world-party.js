export function injectPartyMethods(WorldMap) {
  WorldMap.prototype.createParty = function () {
    this._sendWS({ type: "party_create" });
  };

  WorldMap.prototype.joinParty = function (code) {
    this._sendWS({ type: "party_join", partyCode: code });
  };

  WorldMap.prototype._onPartyCreated = function (code) {
    this.partyCode = code;
    if (this.store) this.store.set('notification', { text: `👥 أُنشئ فريقك (الكود ${code})`, t: Date.now() });
    if (this.store) this.store.set('partyCode', code);
  };

  WorldMap.prototype._onPartyMemberJoined = function (username, code) {
    this.partyCode = code;
    if (this.store) {
      this.store.set('partyCode', code);
      this.store.set('notification', { text: `👥 ${username} انضم إلى فريقك!`, t: Date.now() });
    }
  };

  WorldMap.prototype._onPartyJoinFailed = function (reason) {
    if (this.store) this.store.set('notification', { text: `❌ ${reason || 'تعذّر الانضمام للفريق'}`, t: Date.now() });
  };
}

// ═══════════════════════════════════════════════════════════════════
//  👥 حالة الحزب، المغادرة، الدعوات، البحث السريع، ورفاق اللعب الأخيرون
// ═══════════════════════════════════════════════════════════════════
const MATES_KEY = "dk_recent_mates";
const MATES_MAX = 10;
const QUICK_TIMEOUT_MS = 30000;

export function getRecentMates() {
  try {
    const list = JSON.parse(localStorage.getItem(MATES_KEY) || "[]");
    return Array.isArray(list) ? list.filter((m) => m && typeof m.name === "string") : [];
  } catch { return []; }
}

/** يضيف أسماء رفاق الحزب (عدا اللاعب نفسه) لأعلى القائمة */
export function rememberMates(names, me, now = Date.now()) {
  const fresh = (names || []).filter((n) => n && n !== me);
  if (!fresh.length) return getRecentMates();
  const rest = getRecentMates().filter((m) => !fresh.includes(m.name));
  const list = [...fresh.map((name) => ({ name, at: now })), ...rest].slice(0, MATES_MAX);
  try { localStorage.setItem(MATES_KEY, JSON.stringify(list)); } catch { /* تخزين ممتلئ */ }
  return list;
}

export function injectPartyExtras(WorldMap) {
  WorldMap.prototype.leaveParty = function () {
    this._sendWS({ type: "party_leave" });
  };

  // 🏕️ لوبي الفريق (server/logic/partyLobby.js)
  WorldMap.prototype.setPartyReady = function (ready) {
    if (this.partyCode) this._sendWS({ type: "party_ready", ready: !!ready });
  };
  /** 🧍 اختيار شخصية البطل (مستقلة عن السلاح): تظهر فورًا، والخادم يحفظها ويبثها للآخرين */
  WorldMap.prototype.setHero = function (heroId) {
    const id = String(heroId || "");
    this._heroId = id;
    this.store?.set?.("heroId", id);
    this._sendWS({ type: "set_hero", heroId: id });
  };
  WorldMap.prototype.setPartyMode = function (mode) {
    if (this.partyCode && mode) this._sendWS({ type: "party_set_mode", mode });
  };
  WorldMap.prototype.setPartyOpen = function (open) {
    if (this.partyCode) this._sendWS({ type: "party_open", open: !!open });
  };
  WorldMap.prototype.recruitForParty = function () {
    if (this.partyCode) this._sendWS({ type: "party_recruit" });
  };
  WorldMap.prototype.requestOpenParties = function () {
    this._sendWS({ type: "party_open_list" });
  };
  WorldMap.prototype._onPartyOpenList = function (list) {
    this._partyOpenList = Array.isArray(list) ? list.slice(0, 10) : [];
    this.store?.set?.("partyOpenList", JSON.stringify(this._partyOpenList));
  };

  WorldMap.prototype.inviteToParty = function (name) {
    if (name) this._sendWS({ type: "party_invite", to: name });
  };
  /** 🙋 «هل أستطيع الانضمام لفريقك؟» لمن هو في فريق آخر (server/logic/teamInvite.js) */
  WorldMap.prototype.askToJoinParty = function (name) {
    if (name) this._sendWS({ type: "party_join_ask", to: name });
  };
  WorldMap.prototype._onPartyJoinAsked = function (from, count, max) {
    if (!from) return;
    showInviteToast(from, {
      title: "🙋 طلب انضمام",
      text: ` يريد الانضمام إلى فريقك${count && max ? ` (${count}/${max})` : ""}`,
      onAccept: () => this._sendWS({ type: "party_join_ask_reply", from, accept: true }),
      onDecline: () => this._sendWS({ type: "party_join_ask_reply", from, accept: false }),
    });
  };

  // 🎁 هدية صديق يومية (server/logic/friendGifts.js)
  WorldMap.prototype.requestGiftStatus = function () {
    this._sendWS({ type: "friend_gift_status" });
  };
  WorldMap.prototype.sendFriendGift = function (name) {
    if (name) this._sendWS({ type: "friend_gift_send", to: name });
  };
  WorldMap.prototype._onGiftState = function (msg) {
    this._giftState = { mates: msg.mates || [], sentTo: msg.sentTo || [], sendsLeft: msg.sendsLeft ?? 0 };
    if (this.store) this.store.set("friendGifts", { ...this._giftState, t: Date.now() });
  };
  WorldMap.prototype._onGiftResponse = function (msg) {
    this._onGiftState(msg);
    const why = { already_sent: "أهديته اليوم", send_limit: "انتهت هدايا اليوم", receiver_full: "صندوق هداياه ممتلئ اليوم", not_mate: "تهدي أصدقاءك فقط" };
    const text = msg.ok ? `🎁 أرسلت هدية إلى ${msg.to}` : `❌ ${why[msg.reason] || "تعذّر الإهداء"}`;
    if (this.store) this.store.set("notification", { text, t: Date.now() });
  };
  WorldMap.prototype._onGiftReceived = function (msg) {
    for (const [res, amt] of Object.entries(msg.reward || {})) this.economy?.addRaw?.(res, amt);
    if (this.store) this.store.set("notification", { text: `🎁 ${msg.from} أهداك ${msg.reward?.gold || 0} ذهب!`, t: Date.now() });
  };

  WorldMap.prototype.requestPartyState = function () {
    this._sendWS({ type: "party_state_req" });
  };

  WorldMap.prototype._onPartyState = function (code, members, looks, lobby) {
    const prevCode = this.partyCode;
    this.partyCode = code || null;
    this.partyMembers = Array.isArray(members) ? members : [];
    // 🛡️ سلاح كل عضو (لمظهره في لوبي الفريق)
    this.partyLooks = code && looks && typeof looks === "object" ? looks : {};
    // 🏕️ حالة اللوبي من الخادم: القائد، النمط، الجاهزون، المقاعد المفتوحة
    // countdown = ميلي ثانية متبقية عند الإرسال؛ نحوّلها لوقت نهاية بساعة هذا الجهاز
    this.partyLobby = code && lobby && typeof lobby === "object"
      ? { ...lobby, cdEnd: lobby.countdown > 0 ? Date.now() + Number(lobby.countdown) : 0 } : null;
    if (code) rememberMates(this.partyMembers, this.username);
    if (this.store) {
      if (prevCode !== this.partyCode) this.store.set("partyCode", this.partyCode);
      this.store.set("partyMembers", this.partyMembers.slice());
      this.store.set("partyLooks", JSON.stringify(this.partyLooks));
      this.store.set("partyLobby", JSON.stringify(this.partyLobby));
    }
  };

  WorldMap.prototype._onPartyInvite = function (from, code) {
    if (!from || !code) return;
    showInviteToast(from, {
      onAccept: () => {
        this.joinParty(code);
        // 👥 لوبي الفريق (الأعضاء + الدردشة + الصوت) يفتح مباشرة بعد القبول
        if (!this._activeMode) import("./ui/social-ui.js").then((m) => setTimeout(() => m.openFriendsSheet(this), 400)).catch(() => {});
      },
      onDecline: () => this._sendWS({ type: "party_invite_decline", from, code }),
    });
  };

  /** تعذّرت الدعوة: السبب، وتعود الأزرار كما كانت؛ ومن هو في فريق آخر تُفتح بطاقته وفيها «اطلب الانضمام» */
  WorldMap.prototype._onPartyInviteFailed = function (msg) {
    this.store?.set("notification", { text: `❌ ${msg.reason || "تعذّرت الدعوة"}`, t: Date.now() });
    this.store?.set("teamInvite", Date.now());
    if (msg.status === "ask_join" && msg.to) this.openPlayerCardByName?.(msg.to);
  };

  WorldMap.prototype._onPartyInviteDeclined = function (by) {
    this.store?.set("teamInvite", Date.now());
    if (by && this.store) this.store.set("notification", { text: `🙅 ${by} اعتذر عن دعوة الفريق`, t: Date.now() });
  };

  WorldMap.prototype.quickMatch = function (mode) {
    this._quickMatch = { mode, since: Date.now() };
    this._sendWS({ type: "party_quick_match", mode });
    if (this.store) this.store.set("quickMatch", { ...this._quickMatch, waiting: 1 });
    clearTimeout(this._quickMatchTimer);
    this._quickMatchTimer = setTimeout(() => {
      if (!this._quickMatch) return;
      this.cancelQuickMatch();
      if (this.store) this.store.set("notification", { text: "⏳ لا يوجد لاعبون يبحثون الآن — جرّب مجددًا أو ادعُ صديقًا", t: Date.now() });
    }, QUICK_TIMEOUT_MS);
  };

  WorldMap.prototype.cancelQuickMatch = function () {
    clearTimeout(this._quickMatchTimer);
    this._quickMatch = null;
    this._sendWS({ type: "party_quick_cancel" });
    if (this.store) this.store.set("quickMatch", null);
  };

  WorldMap.prototype._onQuickMatchWaiting = function (mode, waiting) {
    if (this.store && this._quickMatch) this.store.set("quickMatch", { ...this._quickMatch, waiting });
  };

  WorldMap.prototype._onQuickMatchFound = function (mode, code, members) {
    clearTimeout(this._quickMatchTimer);
    this._quickMatch = null;
    this._onPartyState(code, members);
    if (this.store) {
      this.store.set("quickMatch", null);
      const others = (members || []).filter((n) => n !== this.username).join("، ");
      this.store.set("notification", { text: `⚡ وُجد فريق! تلعب الآن مع ${others}`, t: Date.now() });
    }
    document.getElementById("party-overlay")?.remove();
    // دخول النمط معًا (الحشد يصبح تعاونيًا بكود الحزب، والغارة تجعلكم حلفاء)
    if (!this._activeMode && this._ui?._enterModeDirect) {
      setTimeout(() => this._ui._enterModeDirect(mode), 1200);
    }
  };
}

/** ثواني بقاء دعوة الفريق على الشاشة قبل أن تُعتبر مرفوضة */
export const INVITE_TIMEOUT_S = 25;

/**
 * ✉️ نافذة دعوة الفريق عند المدعو: من دعاك، وزرّا «قبول» و«رفض» واضحان، وعدّاد.
 * الرفض (أو انتهاء الوقت) يُبلغ صاحب الدعوة.
 */
export function showInviteToast(from, { onAccept, onDecline, title: titleText = "👥 دعوة للفريق", text = " يدعوك للانضمام إلى فريقه" } = {}) {
  document.getElementById("party-invite-toast")?.remove();
  const el = document.createElement("div");
  el.id = "party-invite-toast";
  el.className = "party-invite-toast";
  el.setAttribute("role", "alertdialog");
  const title = document.createElement("div");
  title.className = "party-invite-title";
  title.textContent = titleText;
  const txt = document.createElement("div");
  txt.className = "party-invite-text";
  const who = document.createElement("b");
  who.textContent = from;
  who.setAttribute("data-no-tr", "");
  txt.append(who, document.createTextNode(text));
  const row = document.createElement("div");
  row.className = "party-invite-row";
  const yes = document.createElement("button");
  yes.type = "button";
  yes.className = "party-invite-join";
  yes.textContent = "✅ قبول";
  const no = document.createElement("button");
  no.type = "button";
  no.className = "party-invite-no";
  no.textContent = "✕ رفض";
  const bar = document.createElement("div");
  bar.className = "party-invite-timer";
  bar.style.animationDuration = `${INVITE_TIMEOUT_S}s`;
  let done = false;
  const finish = (accepted) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    el.remove();
    if (accepted) onAccept?.(); else onDecline?.();
  };
  yes.addEventListener("click", () => finish(true));
  no.addEventListener("click", () => finish(false));
  row.append(yes, no);
  el.append(title, txt, row, bar);
  document.body.appendChild(el);
  try { navigator.vibrate?.(60); } catch { /* لا اهتزاز */ }
  const timer = setTimeout(() => finish(false), INVITE_TIMEOUT_S * 1000);
  return el;
}
