/**
 * =============================================================================
 *  🎙️ الشات الصوتي للحزب — WebRTC نظير لنظير (server/logic/voiceSignal.js)
 * =============================================================================
 *  الصوت يذهب مباشرة بين أجهزة الأعضاء، والخادم يمرر رسائل الإعداد فقط.
 *  الداخل الجديد يرسل «عرضًا» لكل من في الغرفة، ومن فيها يرد بـ«جواب».
 *  حتى 6 أشخاص (شبكة كاملة: كل جهاز يتصل بالبقية).
 * =============================================================================
 */

export const VOICE_ICE_SERVERS = [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }];

export class VoiceChat {
  /**
   * @param {(msg:object)=>void} send يرسل عبر WebSocket اللعبة
   * @param {{RTCPeerConnection?:any, getUserMedia?:Function, createAudio?:Function, onChange?:Function}} [env]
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
    this.onChange = env.onChange || (() => {});
    this.active = false;
    this.muted = false;
    this.stream = null;
    /** @type {Map<string, {pc:any, audio:any}>} */
    this.peers = new Map();
  }

  get supported() {
    return !!this.RTC && typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
  }

  /** فتح الميكروفون والانضمام لغرفة الحزب */
  async start() {
    if (this.active) return true;
    this.stream = await this.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    this.active = true;
    this.muted = false;
    this.send({ type: "voice_join" });
    this.onChange(this.state());
    return true;
  }

  stop() {
    if (!this.active) return;
    this.send({ type: "voice_leave" });
    for (const name of [...this.peers.keys()]) this._close(name);
    this.stream?.getTracks?.().forEach((t) => t.stop());
    this.stream = null;
    this.active = false;
    this.onChange(this.state());
  }

  toggleMute() {
    if (!this.active) return this.muted;
    this.muted = !this.muted;
    this.stream?.getAudioTracks?.().forEach((t) => { t.enabled = !this.muted; });
    this.onChange(this.state());
    return this.muted;
  }

  state() {
    return { active: this.active, muted: this.muted, peers: [...this.peers.keys()] };
  }

  _pc(name) {
    let p = this.peers.get(name);
    if (p) return p.pc;
    const pc = new this.RTC({ iceServers: VOICE_ICE_SERVERS });
    p = { pc, audio: null };
    this.peers.set(name, p);
    this.stream?.getTracks?.().forEach((t) => pc.addTrack(t, this.stream));
    pc.onicecandidate = (e) => {
      if (e.candidate) this.send({ type: "voice_signal", to: name, data: { kind: "ice", candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate } });
    };
    pc.ontrack = (e) => {
      if (!p.audio) p.audio = this.createAudio();
      p.audio.srcObject = e.streams?.[0] || null;
      p.audio.play?.()?.catch?.(() => {});
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") this._close(name);
    };
    this.onChange(this.state());
    return pc;
  }

  _close(name) {
    const p = this.peers.get(name);
    if (!p) return;
    try { p.pc.close(); } catch { /* مغلق مسبقًا */ }
    if (p.audio) { p.audio.srcObject = null; p.audio.remove?.(); }
    this.peers.delete(name);
    this.onChange(this.state());
  }

  async _offer(name) {
    const pc = this._pc(name);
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
        const pc = this._pc(from);
        await pc.setRemoteDescription({ type: "offer", sdp: data.sdp });
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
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
