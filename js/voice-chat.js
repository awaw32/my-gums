/**
 * =============================================================================
 *  🎙️ صوت الفريق — WebRTC نظير لنظير (server/logic/voiceSignal.js)
 * =============================================================================
 *  الصوت يذهب مباشرة بين أجهزة الأعضاء، والخادم يمرر رسائل الإعداد فقط.
 *  الداخل الجديد يرسل «عرضًا» لكل من في الغرفة، ومن فيها يرد بـ«جواب».
 *  حتى 6 أشخاص (شبكة كاملة: كل جهاز يتصل بالبقية).
 *
 *  قواعد الخصوصية:
 *  - الانضمام = استماع فقط. لا يُطلب الميكروفون إلا حين يختار اللاعب التحدث.
 *  - لكل سياق حالة ميكروفون منفصلة: «اللوبي» (لوحة الفريق) و«اللعب» (الخريطة/النمط).
 *    اللوبي يبدأ مكتومًا، واللعب يبدأ «اضغط وتحدث». «مفتوح» لا يُحفظ بين الجلسات.
 *  - السياق «مخفي» (لا يوجد أي زر صوت ظاهر) يكتم الميكروفون دائمًا.
 *  - المغادرة تغلق كل اتصال، توقف الميكروفون، وتزيل عناصر الصوت ومقاييس المستوى.
 *
 *  المسار الصوتي: كل اتصال له transceiver صوتي «إرسال واستقبال» من البداية،
 *  فيُضاف الميكروفون لاحقًا بـ replaceTrack بلا إعادة تفاوض.
 * =============================================================================
 */

export const VOICE_ICE_SERVERS = [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }];
export const MIC_MODES = ["muted", "ptt", "open"];
export const VOICE_CONTEXTS = ["lobby", "game", "hidden"];
const DEFAULT_MODES = { lobby: "muted", game: "ptt" };
const PREFS_KEY = "dk_voice_modes";
const SPEAK_LEVEL = 0.02;   // مستوى RMS يُعدّ كلامًا (بعد كبت الضوضاء)
const SPEAK_HOLD_MS = 450;  // يبقى المؤشر مضاءً قليلًا بعد آخر مقطع
const METER_MS = 120;

/** مقياس مستوى صوت لبث (WebAudio)؛ يعيد null إن لم يتوفر */
function defaultMeterFactory() {
  let ctx = null;
  const factory = (stream) => {
    const AC = typeof window !== "undefined" ? (window.AudioContext || window.webkitAudioContext) : null;
    if (!AC || !stream) return null;
    try {
      ctx = ctx && ctx.state !== "closed" ? ctx : new AC();
      ctx.resume?.().catch?.(() => {});
      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      const buf = new Uint8Array(an.fftSize);
      return {
        level() {
          an.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
          return Math.sqrt(sum / buf.length);
        },
        close() { try { src.disconnect(); } catch { /* مفصول */ } },
      };
    } catch { return null; }
  };
  factory.dispose = () => { try { ctx?.close?.(); } catch { /* مغلق */ } ctx = null; };
  return factory;
}

function readPrefs(storage) {
  try {
    const p = JSON.parse(storage?.getItem?.(PREFS_KEY) || "{}");
    const out = { ...DEFAULT_MODES };
    for (const k of ["lobby", "game"]) {
      // «مفتوح» لا يُستعاد: كل جلسة صوت تبدأ بلا ميكروفون مفتوح
      if (p[k] === "ptt" || p[k] === "muted") out[k] = p[k];
    }
    return out;
  } catch { return { ...DEFAULT_MODES }; }
}

export class VoiceChat {
  /**
   * @param {(msg:object)=>void} send يرسل عبر WebSocket اللعبة
   * @param {{RTCPeerConnection?:any, getUserMedia?:Function, createAudio?:Function, createMeter?:Function,
   *   onChange?:Function, storage?:Storage|null, setInterval?:Function, clearInterval?:Function, now?:Function}} [env]
   */
  constructor(send, env = {}) {
    this.send = send;
    this.RTC = env.RTCPeerConnection || (typeof RTCPeerConnection !== "undefined" ? RTCPeerConnection : null);
    this.getUserMedia = env.getUserMedia || ((c) => navigator.mediaDevices.getUserMedia(c));
    this.createAudio = env.createAudio || (() => {
      const a = document.createElement("audio");
      a.autoplay = true;
      a.setAttribute("playsinline", "");
      a.style.display = "none";
      document.body.appendChild(a);
      return a;
    });
    this.createMeter = env.createMeter || defaultMeterFactory();
    this.onChange = env.onChange || (() => {});
    this.storage = env.storage !== undefined ? env.storage : (typeof localStorage !== "undefined" ? localStorage : null);
    this._setInterval = env.setInterval || ((f, ms) => setInterval(f, ms));
    this._clearInterval = env.clearInterval || ((id) => clearInterval(id));
    this._now = env.now || (() => Date.now());

    this.active = false;
    this.context = "hidden";
    this.modes = readPrefs(this.storage);
    this.pttHeld = false;
    /** «مفتوح» مع كتم سريع بلمسة: يبقى الوضع مفتوحًا لكن لا يخرج الصوت */
    this.hushed = false;
    this.stream = null;
    this.micTrack = null;
    this._micPending = null;
    this._localMeter = null;
    this._meterTimer = null;
    this._speakUntil = new Map();
    this.speaking = new Set();
    /** @type {Map<string, {pc:any, sender:any, audio:any, meter:any}>} */
    this.peers = new Map();
  }

  get supported() {
    return !!this.RTC && typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
  }

  /** حالة الميكروفون في السياق الحالي */
  get mode() {
    return this.context === "hidden" ? "muted" : this.modes[this.context];
  }

  /** هل يخرج صوت الميكروفون الآن فعلًا؟ */
  get transmitting() {
    if (!this.active || !this.micTrack || this.context === "hidden") return false;
    const m = this.modes[this.context];
    return (m === "open" && !this.hushed) || (m === "ptt" && this.pttHeld);
  }

  state() {
    return {
      active: this.active,
      context: this.context,
      mode: this.mode,
      modes: { ...this.modes },
      transmitting: this.transmitting,
      pttHeld: this.pttHeld,
      hushed: this.hushed,
      micReady: !!this.micTrack,
      muted: !this.transmitting,
      peers: [...this.peers.keys()],
      speaking: [...this.speaking],
    };
  }

  _emit() { this.onChange(this.state()); }

  /** الانضمام لصوت الفريق: استماع فقط، بلا ميكروفون */
  async start() {
    if (this.active) return true;
    if (!this.RTC) throw new Error("no_webrtc");
    this.active = true;
    this.pttHeld = false;
    this.hushed = false;
    this.send({ type: "voice_join" });
    this._startMeters();
    this._emit();
    return true;
  }

  /** مغادرة الصوت وتنظيف كل شيء (اتصالات، ميكروفون، عناصر صوت، مقاييس) */
  stop() {
    const was = this.active;
    if (was) this.send({ type: "voice_leave" });
    this.active = false;
    for (const name of [...this.peers.keys()]) this._close(name, { silent: true });
    this._stopMic();
    this._stopMeters();
    this.createMeter.dispose?.();
    this.pttHeld = false;
    if (this.modes.lobby === "open") this.modes.lobby = "muted";
    if (this.modes.game === "open") this.modes.game = "muted";
    if (was) this._emit();
  }

  /** يختار حالة الميكروفون للسياق الحالي (أو لسياق محدد) */
  async setMode(mode, ctx = this.context) {
    if (!MIC_MODES.includes(mode) || ctx === "hidden" || !this.modes[ctx]) return false;
    if (mode !== "muted" && this.active && !this.micTrack) {
      try {
        await this._ensureMic();
      } catch (e) {
        this.modes[ctx] = "muted";
        this._apply();
        throw e;
      }
    }
    this.modes[ctx] = mode;
    this.hushed = false;
    if (mode !== "ptt") this.pttHeld = false;
    this._savePrefs();
    this._apply();
    return true;
  }

  /** زر الكتم السريع: مكتوم ⇄ مفتوح (أو يلغي «اضغط وتحدث» إلى مكتوم) */
  async toggleMute() {
    if (!this.active || this.context === "hidden") return true;
    const m = this.modes[this.context];
    await this.setMode(m === "open" ? "muted" : "open");
    return !this.transmitting;
  }

  /** كتم/إعادة سريع بلمسة واحدة في وضع «مفتوح» (لا يغيّر الوضع المختار) */
  toggleHush() {
    if (!this.active || this.context === "hidden" || this.modes[this.context] !== "open") return false;
    this.hushed = !this.hushed;
    this._apply();
    return this.hushed;
  }

  /** «اضغط وتحدث»: يبدأ عند الضغط ويتوقف عند الرفع */
  async pttDown() {
    if (!this.active || this.context === "hidden" || this.modes[this.context] !== "ptt") return false;
    this.pttHeld = true;
    if (!this.micTrack) {
      try { await this._ensureMic(); } catch (e) { this.pttHeld = false; this._apply(); throw e; }
    }
    this._apply();
    return this.transmitting;
  }

  pttUp() {
    if (!this.pttHeld) return;
    this.pttHeld = false;
    this._apply();
  }

  /** أين يرى اللاعب أزرار الصوت الآن: lobby | game | hidden */
  setContext(ctx) {
    if (!VOICE_CONTEXTS.includes(ctx) || ctx === this.context) return;
    this.context = ctx;
    this.pttHeld = false;
    // الكتم السريع يبقى عند تبديل الشاشة: لا يُفتح صوتك وحده بعد أن كتمته
    this._apply();
  }

  _savePrefs() {
    try {
      const keep = {};
      for (const k of ["lobby", "game"]) keep[k] = this.modes[k] === "open" ? "muted" : this.modes[k];
      this.storage?.setItem?.(PREFS_KEY, JSON.stringify(keep));
    } catch { /* تخزين ممتلئ */ }
  }

  _apply() {
    if (this.micTrack) this.micTrack.enabled = this.transmitting;
    if (!this.transmitting) this._speakUntil.delete("");
    this._emit();
  }

  async _ensureMic() {
    if (this.micTrack) return this.micTrack;
    if (!this._micPending) {
      this._micPending = (async () => {
        const stream = await this.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
        if (!this.active) { stream?.getTracks?.().forEach((t) => t.stop()); throw new Error("voice_left"); }
        const track = stream.getAudioTracks?.()[0] || null;
        if (!track) throw new Error("no_mic");
        track.enabled = false;
        this.stream = stream;
        this.micTrack = track;
        for (const p of this.peers.values()) this._attachMic(p);
        this._localMeter = this.createMeter(stream);
        return track;
      })().finally(() => { this._micPending = null; });
    }
    return this._micPending;
  }

  _stopMic() {
    this.stream?.getTracks?.().forEach((t) => t.stop());
    this._localMeter?.close?.();
    this._localMeter = null;
    this.stream = null;
    this.micTrack = null;
  }

  _attachMic(p) {
    if (!this.micTrack || !p.sender) return;
    p.sender.replaceTrack?.(this.micTrack)?.catch?.(() => {});
  }

  _startMeters() {
    if (this._meterTimer) return;
    this._meterTimer = this._setInterval(() => this._tickMeters(), METER_MS);
  }

  _stopMeters() {
    if (this._meterTimer) this._clearInterval(this._meterTimer);
    this._meterTimer = null;
    this._speakUntil.clear();
    this.speaking = new Set();
  }

  /** يقرأ مستويات الصوت ويحدّث «من يتكلم» ("" = أنا) */
  _tickMeters() {
    if (!this.active) return;
    const t = this._now();
    const hear = (key, meter) => {
      const lv = meter?.level?.() || 0;
      if (lv >= SPEAK_LEVEL) this._speakUntil.set(key, t + SPEAK_HOLD_MS);
    };
    if (this.transmitting) hear("", this._localMeter);
    for (const [name, p] of this.peers) hear(name, p.meter);
    const now = new Set();
    for (const [k, until] of this._speakUntil) {
      if (until > t && (k === "" || this.peers.has(k))) now.add(k);
      else this._speakUntil.delete(k);
    }
    const same = now.size === this.speaking.size && [...now].every((k) => this.speaking.has(k));
    if (!same) { this.speaking = now; this._emit(); }
  }

  _pc(name, { offerer = false } = {}) {
    let p = this.peers.get(name);
    if (p) return p;
    const pc = new this.RTC({ iceServers: VOICE_ICE_SERVERS });
    p = { pc, sender: null, audio: null, meter: null };
    this.peers.set(name, p);
    if (offerer) {
      const tr = pc.addTransceiver("audio", { direction: "sendrecv" });
      p.sender = tr?.sender || null;
      this._attachMic(p);
    }
    pc.onicecandidate = (e) => {
      if (e.candidate) this.send({ type: "voice_signal", to: name, data: { kind: "ice", candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate } });
    };
    pc.ontrack = (e) => {
      if (this.peers.get(name) !== p) return;
      const stream = e.streams?.[0] || (e.track && typeof MediaStream !== "undefined" ? new MediaStream([e.track]) : null);
      if (!p.audio) p.audio = this.createAudio();
      p.audio.srcObject = stream;
      p.audio.play?.()?.catch?.(() => {});
      p.meter?.close?.();
      p.meter = this.createMeter(stream);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") this._close(name);
    };
    this._emit();
    return p;
  }

  _close(name, { silent = false } = {}) {
    const p = this.peers.get(name);
    if (!p) return;
    this.peers.delete(name);
    try { p.pc.onicecandidate = null; p.pc.ontrack = null; p.pc.onconnectionstatechange = null; p.pc.close(); } catch { /* مغلق مسبقًا */ }
    p.meter?.close?.();
    if (p.audio) { try { p.audio.pause?.(); } catch { /* */ } p.audio.srcObject = null; p.audio.remove?.(); }
    this._speakUntil.delete(name);
    this.speaking.delete(name);
    if (!silent) this._emit();
  }

  async _offer(name) {
    const { pc } = this._pc(name, { offerer: true });
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.send({ type: "voice_signal", to: name, data: { kind: "offer", sdp: offer.sdp } });
  }

  /** رسائل الخادم */
  async handle(msg) {
    if (!this.active) return;
    if (msg.type === "voice_peers") {
      for (const name of msg.peers || []) await this._offer(name);
    } else if (msg.type === "voice_peer_left") {
      this._close(msg.username);
    } else if (msg.type === "voice_signal") {
      const { from, data } = msg;
      if (!from || !data) return;
      if (data.kind === "offer") {
        // عرض جديد من نفس الشخص (عاد للغرفة): نبدأ اتصالًا نظيفًا
        if (this.peers.has(from)) this._close(from, { silent: true });
        const p = this._pc(from);
        await p.pc.setRemoteDescription({ type: "offer", sdp: data.sdp });
        const tr = p.pc.getTransceivers?.().find((t) => t.receiver?.track?.kind === "audio" || t.mid !== null) || p.pc.getTransceivers?.()[0];
        if (tr) {
          try { tr.direction = "sendrecv"; } catch { /* متصفح قديم */ }
          p.sender = tr.sender || null;
          this._attachMic(p);
        }
        const answer = await p.pc.createAnswer();
        await p.pc.setLocalDescription(answer);
        this.send({ type: "voice_signal", to: from, data: { kind: "answer", sdp: answer.sdp } });
      } else if (data.kind === "answer") {
        const pc = this.peers.get(from)?.pc;
        if (pc) await pc.setRemoteDescription({ type: "answer", sdp: data.sdp });
      } else if (data.kind === "ice") {
        const pc = this.peers.get(from)?.pc;
        if (pc && data.candidate) await pc.addIceCandidate(data.candidate).catch(() => {});
      }
    }
  }
}
