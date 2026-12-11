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

  WorldMap.prototype.inviteToParty = function (name) {
    if (name) this._sendWS({ type: "party_invite", to: name });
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

  WorldMap.prototype._onPartyState = function (code, members) {
    const prevCode = this.partyCode;
    this.partyCode = code || null;
    this.partyMembers = Array.isArray(members) ? members : [];
    if (code) rememberMates(this.partyMembers, this.username);
    if (this.store) {
      if (prevCode !== this.partyCode) this.store.set("partyCode", this.partyCode);
      this.store.set("partyMembers", this.partyMembers.slice());
    }
  };

  WorldMap.prototype._onPartyInvite = function (from, code) {
    if (!from || !code) return;
    showInviteToast(from, () => this.joinParty(code));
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

function showInviteToast(from, onJoin) {
  document.getElementById("party-invite-toast")?.remove();
  const el = document.createElement("div");
  el.id = "party-invite-toast";
  el.className = "party-invite-toast";
  const txt = document.createElement("span");
  txt.textContent = `👥 ${from} يدعوك للعب في فريقه`;
  const join = document.createElement("button");
  join.className = "party-invite-join";
  join.textContent = "انضم للفريق";
  const no = document.createElement("button");
  no.className = "party-invite-no";
  no.textContent = "✕";
  join.addEventListener("click", () => { onJoin(); el.remove(); });
  no.addEventListener("click", () => el.remove());
  el.append(txt, join, no);
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 20000);
}
