/**
 * 🎵 موسيقى الصحراء التفاعلية — تُولَّد لحظيًا (بلا ملفات):
 *  - طبقة هادئة دائمة على الخريطة: ريح ودندنة منخفضة ونقرة عود بين حين وآخر.
 *  - طبقة قتال تشتد مع «حرارة» المعركة: إيقاع طبلة (مقسوم) ولحن على مقام الحجاز.
 * يجدولها مُجدول بنظرة مسبقة قصيرة، وتتوقف وحدها إن لم تُستدعَ tick لثانية ونصف.
 */
import { noise, tone } from "./combat-synth.js";

// مقام الحجاز على «ري»: ري مي♭ فا# صول لا سي♭ دو ري
const HIJAZ = [146.83, 155.56, 185.0, 196.0, 220.0, 233.08, 261.63, 293.66, 311.13, 369.99, 392.0];
// المقسوم على 8 ثُمنيات: D = دُم، T = تَك، . = صمت
const MAQSUM = ["D", "T", ".", "T", "D", ".", "T", "."];
const MAQSUM_FILL = ["D", "T", "t", "T", "D", "t", "T", "t"];
const LOOKAHEAD = 0.25;

/**
 * 🎼 مزاج الموسيقى لكل مكان: نفس المقام بإيقاع وطبقة وحرارة دنيا مختلفة
 *  - village: هدوء القرية والقوائم (عود أكثر، بلا طبول)
 *  - map: الخريطة المفتوحة (تحمى مع القتال)
 *  - horde: حشد لا يتوقف (طبول دائمة وسرعة أعلى)
 *  - extraction: ترقّب (نبض خفيف ونغمة أخفض)
 *  - cave: كهف مظلم (أبطأ وأعمق)
 */
export const MUSIC_MOODS = {
  village: { bpm: 84, heatFloor: 0, pitch: 1, pluckBars: 2, wind: 0 }, // لا ريح في الأراضي: الريح صوت الخريطة
  map: { bpm: 92, heatFloor: 0, pitch: 1, pluckBars: 4, wind: 0.5 },
  horde: { bpm: 104, heatFloor: 0.45, pitch: 1, pluckBars: 4, wind: 0.4 },
  extraction: { bpm: 96, heatFloor: 0.12, pitch: 0.89, pluckBars: 4, wind: 0.45 },
  cave: { bpm: 76, heatFloor: 0, pitch: 0.75, pluckBars: 3, wind: 0.25 },
};

/** مزاج معروف أو «map» */
export function moodOf(name) {
  return MUSIC_MOODS[name] ? name : "map";
}

export class DesertMusic {
  constructor(ctx, out) {
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.0001;
    this.bus.connect(out);
    this.calm = ctx.createGain();
    this.calm.gain.value = 0.55;
    this.calm.connect(this.bus);
    this.war = ctx.createGain();
    this.war.gain.value = 0.0001;
    this.war.connect(this.bus);
    this.heat = 0;
    this._warLevel = 0;
    this._step = 0;
    this._next = 0;
    this._timer = null;
    this._wind = null;
    this._drone = [];
    this._phrase = [];
    this.mood = "map";
    this._windGain = null;
  }

  setMood(name) {
    const m = moodOf(name);
    if (m === this.mood) return;
    this.mood = m;
    if (this._windGain) this._windGain.gain.setTargetAtTime(MUSIC_MOODS[m].wind, this.ctx.currentTime, 1.2);
  }

  get running() { return !!this._timer; }

  start() {
    if (this._timer) return;
    const c = this.ctx, t = c.currentTime;
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setTargetAtTime(1, t, 0.8);
    this._startWind();
    this._startDrone();
    this._next = t + 0.1;
    this._step = 0;
    this._timer = setInterval(() => this._schedule(), 60);
  }

  /** @param {{fast?: boolean}} [o] fast = خروج من الخريطة: صمت خلال ربع ثانية */
  stop({ fast = false } = {}) {
    if (!this._timer) return;
    clearInterval(this._timer);
    this._timer = null;
    const t = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setTargetAtTime(0.0001, t, fast ? 0.06 : 0.4);
    const kill = [this._wind, ...this._drone].filter(Boolean);
    this._wind = null;
    this._windGain = null;
    this._drone = [];
    for (const n of kill) { try { n.stop(t + (fast ? 0.4 : 2)); } catch { /* أُوقف مسبقًا */ } }
  }

  setHeat(h) {
    const v = Math.max(0, Math.min(1, h || 0));
    this.heat = v;
    const t = this.ctx.currentTime;
    this.war.gain.setTargetAtTime(v > 0.03 ? 0.25 + 0.75 * v : 0.0001, t, v > this._warLevel ? 0.15 : 1.2);
    this.calm.gain.setTargetAtTime(0.55 - 0.3 * v, t, 0.8);
    this._warLevel = v;
  }

  _startWind() {
    const c = this.ctx;
    const src = c.createBufferSource();
    const len = c.sampleRate * 4;
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = last * 0.985 + (Math.random() * 2 - 1) * 0.06; d[i] = last; }
    src.buffer = buf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 420;
    f.Q.value = 0.7;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoAmt = c.createGain();
    lfoAmt.gain.value = 220;
    lfo.connect(lfoAmt).connect(f.frequency);
    const g = c.createGain();
    g.gain.value = MUSIC_MOODS[this.mood]?.wind ?? 0.5;
    this._windGain = g;
    src.connect(f).connect(g).connect(this.calm);
    src.start();
    lfo.start();
    this._wind = src;
    this._drone.push(lfo);
  }

  _startDrone() {
    const c = this.ctx;
    for (const [f, type, v] of [[73.42, "sine", 0.1], [110, "triangle", 0.035], [73.6, "sine", 0.06]]) {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const g = c.createGain();
      g.gain.value = v;
      const lp = c.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 400;
      o.connect(lp).connect(g).connect(this.calm);
      o.start();
      this._drone.push(o);
    }
  }

  /** نقرة عود: مثلثية + منشارية خلف مرشح يُغلق بسرعة */
  _pluck(out, t, f, vol = 0.12, dur = 0.7) {
    const c = this.ctx;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(f * 8, t);
    lp.frequency.exponentialRampToValueAtTime(f * 1.5, t + dur * 0.6);
    lp.connect(g).connect(out);
    for (const [type, det, v] of [["triangle", 0, 1], ["sawtooth", 3, 0.35]]) {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = det;
      const og = c.createGain();
      og.gain.value = v;
      o.connect(og).connect(lp);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }

  _drum(kind, t, vel) {
    const c = this.ctx, out = this.war;
    if (kind === "D") {
      tone(c, out, t, { f0: 120, f1: 52, dur: 0.32, vol: 0.55 * vel });
      noise(c, out, t, { dur: 0.04, type: "lowpass", f0: 600, vol: 0.2 * vel });
    } else if (kind === "T") {
      noise(c, out, t, { dur: 0.07, type: "bandpass", f0: 3200, q: 1.8, vol: 0.32 * vel });
      tone(c, out, t, { f0: 420, f1: 300, dur: 0.05, vol: 0.12 * vel, type: "triangle" });
    } else if (kind === "t") {
      noise(c, out, t, { dur: 0.04, type: "highpass", f0: 5000, vol: 0.12 * vel });
    }
  }

  _schedule() {
    const c = this.ctx;
    if (c.state !== "running") return;
    const mood = MUSIC_MOODS[this.mood] || MUSIC_MOODS.map;
    const h = Math.max(this.heat, mood.heatFloor);
    const p = mood.pitch;
    const bpm = mood.bpm + 28 * h;
    const eighth = 60 / bpm / 2;
    if (this._next < c.currentTime - 0.5) this._next = c.currentTime + 0.05;
    while (this._next < c.currentTime + LOOKAHEAD) {
      const t = this._next;
      const s = this._step;
      const inBar = s % 8;
      const bar = Math.floor(s / 8);
      // 🥁 الإيقاع (يُسمع فقط حين تحمى المعركة)
      if (h > 0.03) {
        const pat = h > 0.6 ? MAQSUM_FILL : MAQSUM;
        const k = pat[inBar];
        if (k !== ".") this._drum(k, t, 0.6 + 0.4 * h);
      }
      // 🎻 لحن الحجاز في القتال: جملة قصيرة كل مقطعين
      if (h > 0.25 && inBar === 0 && bar % 2 === 0) this._phrase = this._makePhrase(h);
      if (h > 0.25 && this._phrase.length && (inBar % 2 === 0 || h > 0.7)) {
        const f = this._phrase.shift();
        if (f) this._pluck(this.war, t, f * p, 0.09 + 0.05 * h, 0.5);
      }
      // 🪕 نقرة عود هادئة في أوقات السلم
      if (h < 0.25 && inBar === 0 && bar % mood.pluckBars === 0) {
        const root = Math.random() < 0.7 ? HIJAZ[0] : HIJAZ[4];
        this._pluck(this.calm, t, root * p, 0.1, 1.4);
        if (Math.random() < 0.5) this._pluck(this.calm, t + eighth * 3, HIJAZ[Math.random() < 0.5 ? 3 : 2] * p, 0.06, 1.0);
      }
      this._next += eighth;
      this._step++;
    }
  }

  _makePhrase(h) {
    const len = h > 0.7 ? 8 : 4;
    let idx = 4 + Math.floor(Math.random() * 3);
    const out = [];
    for (let i = 0; i < len; i++) {
      out.push(HIJAZ[idx]);
      idx = Math.max(0, Math.min(HIJAZ.length - 1, idx + (Math.random() < 0.55 ? -1 : 1) * (Math.random() < 0.8 ? 1 : 2)));
    }
    out[out.length - 1] = HIJAZ[0] * (Math.random() < 0.5 ? 1 : 2);
    return out;
  }
}
