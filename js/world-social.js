// ═══════════════════════════════════════════════════════════════════
//  🤝 الأصدقاء، البحث عن اللاعبين، بطاقة اللاعب، ورقم الهوية
//  كل القوائم والحالات من الخادم (server/logic/friends.js)؛ العميل يطلب ويعرض.
//  تُحفظ آخر حالة في store بالمفاتيح:
//    friends · playerSearch · playerCard · myPid · friendBadge
// ═══════════════════════════════════════════════════════════════════

import { removeWarLobby } from "./dom-utils.js";

const FRIEND_ERRORS = {
  invalid_target: "لاعب غير صحيح",
  not_found: "لم نجد هذا اللاعب",
  already_friends: "أنتما صديقان بالفعل",
  already_sent: "أرسلت له طلبًا من قبل",
  my_list_full: "قائمة أصدقائك ممتلئة",
  their_list_full: "قائمة أصدقائه ممتلئة",
  too_many_sent: "لديك طلبات كثيرة معلّقة",
  their_requests_full: "طلباته ممتلئة الآن",
  no_request: "الطلب لم يعد موجودًا",
  not_friends: "ليس في أصدقائك",
  you_blocked: "حظرت هذا اللاعب. ألغِ الحظر أولًا",
  not_accepting: "لا يستقبل طلباتك",
  block_list_full: "قائمة الحظر ممتلئة",
  slow_down: "تمهّل قليلًا",
};

export function friendErrorText(reason) {
  return FRIEND_ERRORS[reason] || "تعذّر تنفيذ الطلب";
}

/** يعرض الرقم مقسومًا للقراءة: 4821 7730 */
export function formatPid(pid) {
  const s = String(Number(pid) || "");
  return s.length === 8 ? `${s.slice(0, 4)} ${s.slice(4)}` : s;
}

export const PARTY_MODES = [
  { mode: "horde", icon: "🌊", label: "الحشد معًا" },
  { mode: "extraction", icon: "🪙", label: "غارة الذهب" },
];

export const PARTY_CHAT_MAX = 40;
/** أطول بقليل من حد الخادم (رسالة كل ثانية) */
export const CHAT_GAP_MS = 1100;
const FRIENDS_POLL_MS = 8000;

/** بصمة القائمة بلا «آخر ظهور» للمتصلين: التحديث الدوري لا يعيد الرسم إن لم يتغير شيء */
const friendsKey = (m) => JSON.stringify([m.friends, m.incoming, m.outgoing, m.max, m.blocked], (k, v) => (k === "lastActive" ? undefined : v));

export function injectSocialMethods(WorldMap) {
  const notify = (w, text) => w.store?.set("notification", { text, t: Date.now() });

  WorldMap.prototype.requestFriends = function () {
    this._sendWS({ type: "friends_state_req" });
  };
  WorldMap.prototype.friendAction = function (type, name) {
    if (!name) return;
    this._sendWS({ type, to: name });
  };
  WorldMap.prototype.searchPlayers = function (q) {
    const query = String(q || "").trim();
    if (!query) { this.store?.set("playerSearch", { q: "", list: [], t: Date.now() }); return; }
    this._sendWS({ type: "player_search", q: query });
  };
  WorldMap.prototype.requestPlayerCard = function (name) {
    if (name) this._sendWS({ type: "player_card_req", to: name });
  };
  /** «ابدأ معًا»: يدخل كل أعضاء الفريق نفس النمط (من الخادم) */
  WorldMap.prototype.startPartyMode = function (mode) {
    if (!this.partyCode) return;
    this._sendWS({ type: "party_start_mode", mode });
  };

  // 💬 دردشة الفريق: قناة "party" في الخادم (أعضاء الحزب فقط). تُمسح عند تغيّر الفريق.
  WorldMap.prototype.sendPartyChat = function (text) {
    return !!this.partyCode && this.sendChat("party", text);
  };
  /**
   * يرسل رسالة شات لأي قناة. يعيد false إن لم تُرسل (فارغة، أسرع من رسالة في الثانية،
   * أو بلا اتصال) كي تبقى الرسالة في خانة الكتابة بدل أن تضيع.
   */
  WorldMap.prototype.sendChat = function (channel, text, target = "") {
    const message = String(text || "").trim().slice(0, 200);
    if (!message) return false;
    if (this.netSync && !this.netSync.isConnected) { notify(this, "⚠️ لا يوجد اتصال الآن، حاول بعد لحظات"); return false; }
    const t = Date.now();
    if (t - (this._chatSentAt || 0) < CHAT_GAP_MS) { notify(this, "⏳ تمهّل ثانية بين رسالة وأخرى"); return false; }
    this._chatSentAt = t;
    this._sendWS({ type: "chat", channel, message, ...(target ? { target } : {}) });
    return true;
  };
  WorldMap.prototype._onChatFailed = function (msg) {
    notify(this, `❌ لم تصل رسالتك: ${msg.reason || "حاول مجددًا"}`);
  };

  // 💌 الرسائل الخاصة (server/logic/directChat.js ← js/ui/dm-chat.js)
  WorldMap.prototype.requestDmList = function () { this._sendWS({ type: "dm_list_req" }); };
  WorldMap.prototype.requestDm = function (name) { if (name) this._sendWS({ type: "dm_open", with: name }); };
  WorldMap.prototype._onDm = function (msg) {
    if (msg.type === "dm_history") { this.store?.set("dmHistory", { ...msg, list: msg.list || [], at: Date.now() }); return; }
    const first = !this._dm;
    this._dm = { list: msg.list || [], unread: Number(msg.unread) || 0 };
    this.store?.set("dm", { ...this._dm, at: Date.now() });
    if (first && this._dm.unread) notify(this, `💌 لديك ${this._dm.unread} رسالة خاصة لم تقرأها`);
  };

  /** 🟢 يحدّث تواجد الأصدقاء ما دامت اللوحة مفتوحة (كانت تبقى على حالتها لحظة الفتح) */
  WorldMap.prototype.watchFriends = function (panel) {
    if (!panel || panel._friendsPoll) return;
    panel._friendsPoll = setInterval(() => {
      if (!panel.isConnected) { clearInterval(panel._friendsPoll); panel._friendsPoll = null; return; }
      if (!document.hidden) this.requestFriends();
    }, FRIENDS_POLL_MS);
  };
  WorldMap.prototype.partyChatLog = function () {
    const log = this._partyChat;
    return log && log.code === this.partyCode ? log.list : [];
  };
  WorldMap.prototype._onPartyChat = function (msg) {
    if (!this.partyCode || !msg?.username) return;
    if (!this._partyChat || this._partyChat.code !== this.partyCode) this._partyChat = { code: this.partyCode, list: [] };
    const list = this._partyChat.list;
    list.push({ username: msg.username, message: msg.message, t: Date.now() });
    if (list.length > PARTY_CHAT_MAX) list.splice(0, list.length - PARTY_CHAT_MAX);
    this.store?.set("partyChat", { code: this.partyCode, n: list.length, t: Date.now() });
  };
  // 🎧 من في صوت الفريق الآن (حتى لو لم تنضم أنت)
  WorldMap.prototype._onVoiceRoster = function (members) {
    this._voiceRoster = Array.isArray(members) ? members.filter((n) => typeof n === "string") : [];
    this.store?.set("voiceRoster", this._voiceRoster.join(","));
  };

  WorldMap.prototype.isBlocked = function (name) {
    return !!this._friends?.blocked?.includes(name);
  };
  /** يخفي ما ظهر من رسائل المحظور في الشات ودردشة الفريق (الجديد يمنعه الخادم) */
  WorldMap.prototype._hideChatOf = function (name) {
    this._ui?.dropChatOf?.(name);
    if (this._partyChat) {
      this._partyChat.list = this._partyChat.list.filter((m) => m.username !== name);
      this.store?.set("partyChat", { code: this._partyChat.code, n: this._partyChat.list.length, t: Date.now() });
    }
  };

  /** بعد تغيّر علاقة: نحدّث نتائج البحث والبطاقة المفتوحة لنفس اللاعب */
  WorldMap.prototype._refreshRelations = function (name) {
    const ps = this.store?.get?.("playerSearch");
    if (ps?.q && ps.list?.some((p) => p.username === name)) this.searchPlayers(ps.q);
    const card = this.store?.get?.("playerCard");
    if (card && card.username === name) this.requestPlayerCard(name);
  };

  WorldMap.prototype._onSocial = function (msg) {
    const s = this.store;
    switch (msg.type) {
      case "my_pid":
        this.myPid = Number(msg.pid) || 0;
        s?.set("myPid", this.myPid);
        break;
      case "friends_state": {
        const key = friendsKey(msg);
        if (this._friends && key === this._friendsKey) break;
        this._friendsKey = key;
        this._friends = {
          friends: msg.friends || [], incoming: msg.incoming || [], outgoing: msg.outgoing || [],
          max: msg.max || 100, blocked: msg.blocked || [], t: Date.now(),
        };
        if (msg.pid) { this.myPid = Number(msg.pid); s?.set("myPid", this.myPid); }
        s?.set("friends", this._friends);
        s?.set("friendBadge", this._friends.incoming.length);
        break;
      }
      case "friend_requests_pending":
        s?.set("friendBadge", Number(msg.count) || 0);
        if (msg.count) notify(this, `🤝 لديك ${msg.count} طلب صداقة جديد`);
        break;
      case "friend_result": {
        s?.set("friendResult", { ...msg, t: Date.now() });
        if (!msg.ok) { notify(this, `❌ ${friendErrorText(msg.reason)}`); break; }
        const texts = {
          sent: `✉️ أُرسل طلب الصداقة إلى ${msg.to}`,
          accepted: `🤝 أصبحت أنت و${msg.to} أصدقاء!`,
          declined: "تم رفض الطلب",
          cancelled: "أُلغي الطلب",
          blocked: `🚫 حظرت ${msg.to}: لن تصلك رسائله ولا دعواته`,
          unblocked: `✅ ألغيت حظر ${msg.to}`,
          removed: `أُزيل ${msg.to} من أصدقائك`,
        };
        if (msg.status === "blocked") this._hideChatOf(msg.to);
        if (texts[msg.status]) notify(this, texts[msg.status]);
        this._refreshRelations(msg.to);
        break;
      }
      case "friend_request_received":
        notify(this, `🤝 ${msg.from} يريد أن يصبح صديقك`);
        s?.set("friendBadge", (Number(s?.get?.("friendBadge")) || 0) + 1);
        this._refreshRelations(msg.from);
        break;
      case "friend_accepted":
        notify(this, `🤝 ${msg.by} قبل طلب صداقتك!`);
        this._refreshRelations(msg.by);
        break;
      case "friend_online":
        if (this._friends?.friends?.some((f) => f.username === msg.username)) {
          notify(this, `🟢 صديقك ${msg.username} دخل اللعبة`);
          this.requestFriends();
        }
        break;
      case "player_search_result":
        s?.set("playerSearch", { q: msg.q, list: msg.list || [], t: Date.now() });
        break;
      case "player_card":
        s?.set("playerCard", { ...msg, t: Date.now() });
        break;
      case "party_mode_start": {
        const mode = PARTY_MODES.find((m) => m.mode === msg.mode);
        if (!mode) break;
        notify(this, `🚀 ${msg.by === this.username ? "يبدأ فريقك" : `${msg.by} بدأ`}: ${mode.label}`);
        document.getElementById("party-overlay")?.remove();
        removeWarLobby();
        if (!this._activeMode && this._ui?._enterModeDirect) setTimeout(() => this._ui._enterModeDirect(msg.mode), 900);
        break;
      }
    }
  };
}

export const SOCIAL_MSG_TYPES = new Set([
  "my_pid", "friends_state", "friend_requests_pending", "friend_result", "friend_request_received",
  "friend_accepted", "friend_online", "player_search_result", "player_card", "party_mode_start",
]);
