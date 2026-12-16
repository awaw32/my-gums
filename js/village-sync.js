// 🏗️ طلبات مباني القرية إلى الخادم (server/logic/villageServer.js).
// البناء والترقية والانتقال تُطلب أولًا، وتُطبق على الجهاز فقط بعد موافقة الخادم
// الذي يخصم التكلفة بنفسه. إن قال الخادم «لا يكفي» (حفظ المال لم يصله بعد)
// نحفظ ونعيد المحاولة مرة واحدة.

const TIMEOUT_MS = 8000;
const RETRY_AFTER_MS = 1500;

export const VILLAGE_FAIL_TEXT = {
  offline: "🌐 لا اتصال بالخادم — حاول بعد لحظة",
  timeout: "⏳ لم يرد الخادم — حاول مجددًا",
  insufficient: "💰 الموارد غير كافية",
  level_required: "⭐ مستواك لا يكفي بعد",
  village_incomplete: "🏗️ ابنِ كل مباني القرية أولًا",
  max_level: "✅ المبنى بأقصى مستوى",
  not_built: "🏗️ ابنِ المبنى أولًا",
  wrong_village: "🔄 قريتك على الخادم مختلفة — أعد فتح اللعبة",
};

export class VillageSync {
  constructor({ send, isOnline, save } = {}) {
    this._send = send;
    this._isOnline = isOnline || (() => true);
    this._save = save || (() => {});
    this._pending = new Map();
    this._n = 0;
  }

  /** يرسل طلبًا؛ onOk(msg) بعد الموافقة، onFail(reason, msg) عند الرفض */
  request(action, payload, onOk, onFail) {
    if (typeof this._send !== "function" || !this._isOnline()) {
      onFail?.("offline");
      return null;
    }
    const reqId = `v${++this._n}_${Date.now() % 1e7}`;
    const p = { action, payload, onOk, onFail, retried: false };
    p.timer = setTimeout(() => this._finish(reqId, { ok: false, reason: "timeout" }), TIMEOUT_MS);
    this._pending.set(reqId, p);
    this._send({ type: "village_action", action, reqId, ...payload });
    return reqId;
  }

  onResponse(msg) {
    const p = this._pending.get(msg?.reqId);
    if (!p) return;
    if (!msg.ok && msg.reason === "insufficient" && !p.retried) {
      p.retried = true;
      clearTimeout(p.timer);
      this._save();
      setTimeout(() => {
        if (!this._pending.has(msg.reqId)) return;
        p.timer = setTimeout(() => this._finish(msg.reqId, { ok: false, reason: "timeout" }), TIMEOUT_MS);
        this._send({ type: "village_action", action: p.action, reqId: msg.reqId, ...p.payload });
      }, RETRY_AFTER_MS);
      return;
    }
    this._finish(msg.reqId, msg);
  }

  _finish(reqId, msg) {
    const p = this._pending.get(reqId);
    if (!p) return;
    this._pending.delete(reqId);
    clearTimeout(p.timer);
    if (msg.ok) p.onOk?.(msg);
    else p.onFail?.(msg.reason, msg);
  }
}
