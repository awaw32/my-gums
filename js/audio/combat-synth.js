/**
 * 🔊 أصوات القتال المركّبة — كل صوت يُبنى لحظيًا من ضوضاء ومذبذبات (بلا ملفات صوت).
 * كل وصفة: (ctx, out, t, s) حيث s مقياس الحجم (1 عادي، أكبر = أثقل وأعمق).
 */

let _noise = null;
function noiseBuf(ctx) {
  if (!_noise || _noise.sampleRate !== ctx.sampleRate) {
    const len = Math.floor(ctx.sampleRate * 1.2);
    _noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = _noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  return _noise;
}

import { sample } from "./sample-bank.js";

const EPS = 0.0001;

/** نفحة ضوضاء مُرشّحة (احتكاك، صفير هواء، ارتطام) */
export function noise(ctx, out, t, { dur, type = "bandpass", f0, f1 = f0, q = 1, vol = 0.5, attack = 0.002 }) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf(ctx);
  const flt = ctx.createBiquadFilter();
  flt.type = type;
  flt.Q.value = q;
  flt.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) flt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(EPS, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(EPS, t + dur);
  src.connect(flt).connect(g).connect(out);
  src.start(t, Math.random() * 0.6);
  src.stop(t + dur + 0.03);
}

/** نغمة بانزلاق تردد (ضربة عميقة، رنين معدن، صرخة) */
export function tone(ctx, out, t, { f0, f1 = f0, dur, type = "sine", vol = 0.3, attack = 0.003, lp = 0 }) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(EPS, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(EPS, t + dur);
  let node = osc;
  if (lp) {
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = lp;
    node = osc.connect(f);
  }
  node.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + dur + 0.03);
}

/** رنين معدني: عدة توافقيات غير متناغمة تخفت بسرعات مختلفة */
function ring(ctx, out, t, base, dur, vol) {
  const ratios = [1, 2.76, 5.4, 8.93];
  ratios.forEach((r, i) => tone(ctx, out, t, { f0: base * r, dur: dur / (1 + i * 0.6), vol: vol / (1 + i), type: "sine", attack: 0.001 }));
}

/** دقّة جسم: «ثمب» منخفض يُعطي الضربة وزنها */
function thump(ctx, out, t, s, vol = 0.55) {
  tone(ctx, out, t, { f0: 150 / s, f1: 48 / s, dur: 0.16 * s, vol, type: "sine" });
  noise(ctx, out, t, { dur: 0.06, type: "lowpass", f0: 900 / s, vol: vol * 0.6 });
}

const STING = [293.66, 311.13, 369.99, 392, 440, 466.16, 523.25, 587.33];
function streakSting(c, o, t, tier) {
  const n = 2 + tier;
  for (let i = 0; i < n; i++) {
    const f = STING[Math.min(STING.length - 1, i + tier - 1)];
    tone(c, o, t + i * 0.07, { f0: f, dur: i === n - 1 ? 0.45 : 0.12, vol: 0.14, type: "triangle" });
  }
  tone(c, o, t, { f0: 110, f1: 50, dur: 0.25, vol: 0.4 });
  if (tier >= 3) noise(c, o, t, { dur: 0.5, type: "highpass", f0: 4000, vol: 0.12, attack: 0.01 });
}

export const RECIPES = {
  // 🍃 حفيف أوراق عند دخول شجيرة أو عشب طويل (js/map-scenery.js)
  "rustle": (c, o, t) => {
    for (let i = 0; i < 4; i++) {
      noise(c, o, t + i * 0.055, { dur: 0.08, type: "bandpass", f0: 3600 - i * 350, f1: 2400, q: 0.7, vol: 0.07, attack: 0.012 });
    }
  },
  // ── الضربات حسب نوع السلاح (أسماؤها = kind في HIT_STYLES) ──
  "hit-punch": (c, o, t, s) => {
    thump(c, o, t, s, 0.6);
    noise(c, o, t, { dur: 0.05, f0: 1800, q: 0.8, vol: 0.25 });
    sample(c, o, t, "body", { vol: 0.75, rate: 1.05 / s });
  },
  // ⚔️ ضربة السيف: صليل معدن حقيقي + قطع النصل + ثقل الجسد (كانت نفحة ضوضاء رفيعة)
  "hit-slash": (c, o, t, s) => {
    const real = sample(c, o, t, "clang", { vol: 0.85, rate: 1 / s });
    sample(c, o, t + 0.008, "slash", { vol: 0.55, rate: 1.1 / s });
    sample(c, o, t + 0.012, "body", { vol: 0.35, rate: 1.2 / s });
    noise(c, o, t, { dur: 0.13, type: "highpass", f0: 2500, f1: 5500, vol: real ? 0.12 : 0.32, attack: 0.004 });
    thump(c, o, t + 0.01, s, 0.45);
    ring(c, o, t + 0.005, 1450 / s, 0.3, real ? 0.05 : 0.09);
  },
  "hit-arrow": (c, o, t, s) => {
    noise(c, o, t, { dur: 0.04, f0: 3000, q: 2, vol: 0.3 });
    tone(c, o, t, { f0: 260 / s, f1: 90 / s, dur: 0.1, vol: 0.4, type: "triangle" });
  },
  "hit-thrust": (c, o, t, s) => {
    sample(c, o, t, "slash", { vol: 0.6, rate: 1.25 / s });
    sample(c, o, t + 0.01, "body", { vol: 0.55, rate: 1 / s });
    noise(c, o, t, { dur: 0.07, f0: 2200, f1: 900, q: 3, vol: 0.3 });
    thump(c, o, t + 0.015, s, 0.45);
    ring(c, o, t, 980 / s, 0.16, 0.06);
  },
  "hit-twin": (c, o, t, s) => {
    for (const d of [0, 0.075]) {
      const real = sample(c, o, t + d, "clang", { vol: 0.7, rate: (d ? 1.15 : 1) / s });
      noise(c, o, t + d, { dur: 0.1, type: "highpass", f0: 3500, f1: 7000, vol: real ? 0.12 : 0.28 });
      ring(c, o, t + d, (d ? 2100 : 1750) / s, 0.28, 0.08);
    }
    sample(c, o, t + 0.02, "slash", { vol: 0.45 });
    thump(c, o, t + 0.02, s, 0.35);
  },
  "hit-firearrow": (c, o, t, s) => {
    noise(c, o, t, { dur: 0.35, type: "lowpass", f0: 2600, f1: 400, vol: 0.45, attack: 0.006 });
    tone(c, o, t, { f0: 180 / s, f1: 55 / s, dur: 0.25, vol: 0.45, type: "sine" });
    for (let i = 0; i < 5; i++) noise(c, o, t + 0.05 + Math.random() * 0.25, { dur: 0.015, f0: 3000 + Math.random() * 3000, q: 4, vol: 0.18 });
  },
  "hit-cleave": (c, o, t, s) => {
    sample(c, o, t, "chop", { vol: 0.9, rate: 0.8 / s });
    sample(c, o, t + 0.01, "plate", { vol: 0.55, rate: 0.75 / s });
    sample(c, o, t + 0.02, "body", { vol: 0.6, rate: 0.8 / s });
    tone(c, o, t, { f0: 110 / s, f1: 32 / s, dur: 0.42 * s, vol: 0.7, type: "sine" });
    noise(c, o, t, { dur: 0.3, type: "lowpass", f0: 1400 / s, f1: 200, vol: 0.55 });
    noise(c, o, t + 0.03, { dur: 0.12, f0: 700, q: 1.5, vol: 0.3 });
  },
  "hit-bash": (c, o, t, s) => {
    sample(c, o, t, "plate", { vol: 0.8, rate: 0.9 / s });
    sample(c, o, t + 0.01, "body", { vol: 0.55, rate: 0.9 / s });
    thump(c, o, t, s, 0.5);
    ring(c, o, t, 520 / s, 0.2, 0.1);
  },
  "hit-claw": (c, o, t, s) => {
    for (const d of [0, 0.03, 0.06]) noise(c, o, t + d, { dur: 0.06, type: "highpass", f0: 1800 / s, f1: 3800 / s, vol: 0.22 });
    sample(c, o, t + 0.015, "body", { vol: 0.6, rate: 0.85 / s });
    thump(c, o, t + 0.02, s, 0.4);
  },
  "hit-shock": (c, o, t, s) => {
    tone(c, o, t, { f0: 90 / s, f1: 40 / s, dur: 0.3, vol: 0.4 });
    noise(c, o, t, { dur: 0.25, f0: 600, f1: 2400, q: 2, vol: 0.2 });
  },
  crit: (c, o, t) => {
    sample(c, o, t, "plate", { vol: 0.6, rate: 1.3 });
    ring(c, o, t + 0.02, 2400, 0.45, 0.12);
    tone(c, o, t, { f0: 70, f1: 35, dur: 0.3, vol: 0.45 });
  },

  // ── الإطلاق والتلويح ──
  "shoot-arrow": (c, o, t) => {
    tone(c, o, t, { f0: 210, f1: 150, dur: 0.14, vol: 0.22, type: "triangle", lp: 1200 });
    noise(c, o, t + 0.02, { dur: 0.12, f0: 1800, f1: 4200, q: 1.2, vol: 0.18 });
  },
  "shoot-firearrow": (c, o, t) => {
    tone(c, o, t, { f0: 200, f1: 140, dur: 0.14, vol: 0.2, type: "triangle", lp: 1200 });
    noise(c, o, t, { dur: 0.25, type: "lowpass", f0: 900, f1: 2600, vol: 0.3, attack: 0.04 });
  },
  swing: (c, o, t, s) => {
    noise(c, o, t, { dur: 0.18 * s, f0: 500 / s, f1: 2400 / s, q: 0.9, vol: 0.55, attack: 0.06 });
  },

  // ── الوحوش ──
  roar: (c, o, t, s) => {
    const f = 120 / s;
    tone(c, o, t, { f0: f * 1.3, f1: f * 0.7, dur: 0.55 * s, vol: 0.28, type: "sawtooth", attack: 0.06, lp: 700 / s });
    tone(c, o, t, { f0: f * 1.31, f1: f * 0.69, dur: 0.55 * s, vol: 0.2, type: "sawtooth", attack: 0.06, lp: 500 });
    noise(c, o, t, { dur: 0.5 * s, type: "lowpass", f0: 1100 / s, f1: 300, vol: 0.3, attack: 0.08 });
  },
  "roar-boss": (c, o, t) => {
    tone(c, o, t, { f0: 95, f1: 42, dur: 1.4, vol: 0.38, type: "sawtooth", attack: 0.12, lp: 520 });
    tone(c, o, t, { f0: 63, f1: 30, dur: 1.5, vol: 0.4, type: "sine", attack: 0.1 });
    noise(c, o, t, { dur: 1.3, type: "lowpass", f0: 900, f1: 180, vol: 0.4, attack: 0.15 });
  },
  death: (c, o, t, s) => {
    tone(c, o, t, { f0: 140 / s, f1: 60 / s, dur: 0.35 * s, vol: 0.22, type: "sawtooth", lp: 600 });
    noise(c, o, t + 0.12, { dur: 0.3, type: "lowpass", f0: 700, f1: 150, vol: 0.35, attack: 0.02 });
    thump(c, o, t + 0.14, s * 1.2, 0.4);
  },
  "death-boss": (c, o, t) => {
    tone(c, o, t, { f0: 80, f1: 25, dur: 1.6, vol: 0.55 });
    noise(c, o, t, { dur: 1.2, type: "lowpass", f0: 1200, f1: 90, vol: 0.5, attack: 0.03 });
    tone(c, o, t + 0.05, { f0: 110, f1: 45, dur: 1.0, vol: 0.25, type: "sawtooth", lp: 400 });
  },

  // ── لحظات المكافأة ──
  coin: (c, o, t) => {
    const f = 1900 + Math.random() * 500;
    tone(c, o, t, { f0: f, dur: 0.07, vol: 0.1, type: "triangle" });
    tone(c, o, t + 0.045, { f0: f * 1.5, dur: 0.16, vol: 0.08, type: "triangle" });
  },
  gem: (c, o, t) => {
    [1568, 2093, 2637, 3136].forEach((f, i) => tone(c, o, t + i * 0.05, { f0: f, dur: 0.35, vol: 0.07, type: "sine" }));
  },
  chest: (c, o, t) => {
    noise(c, o, t, { dur: 0.12, type: "lowpass", f0: 700, vol: 0.35 });
    tone(c, o, t, { f0: 180, f1: 120, dur: 0.12, vol: 0.3, type: "triangle" });
    [587.33, 739.99, 880].forEach((f, i) => tone(c, o, t + 0.1 + i * 0.07, { f0: f, dur: 0.3, vol: 0.1, type: "triangle" }));
  },
  "chest-rare": (c, o, t) => {
    noise(c, o, t, { dur: 0.12, type: "lowpass", f0: 700, vol: 0.35 });
    [587.33, 739.99, 880, 1174.66, 1479.98].forEach((f, i) => tone(c, o, t + 0.08 + i * 0.07, { f0: f, dur: 0.5, vol: 0.1, type: "triangle" }));
    noise(c, o, t + 0.3, { dur: 0.9, type: "highpass", f0: 6000, vol: 0.1, attack: 0.1 });
  },
  // سلسلة القتل: نغمات صاعدة على الحجاز، تطول وتعلو مع كل عتبة
  "streak-1": (c, o, t) => streakSting(c, o, t, 1),
  "streak-2": (c, o, t) => streakSting(c, o, t, 2),
  "streak-3": (c, o, t) => streakSting(c, o, t, 3),
  "streak-4": (c, o, t) => streakSting(c, o, t, 4),
  "boss-intro": (c, o, t) => {
    for (const d of [0, 0.32, 0.64]) tone(c, o, t + d, { f0: 95, f1: 45, dur: 0.38, vol: 0.55 });
    tone(c, o, t + 0.64, { f0: 146.8, dur: 1.2, vol: 0.12, type: "sawtooth", lp: 900, attack: 0.05 });
    tone(c, o, t + 0.64, { f0: 155.6, dur: 1.2, vol: 0.1, type: "sawtooth", lp: 900, attack: 0.05 });
  },
  "boss-fall": (c, o, t) => {
    tone(c, o, t, { f0: 70, f1: 28, dur: 1.4, vol: 0.6 });
    noise(c, o, t, { dur: 0.9, type: "lowpass", f0: 1600, f1: 120, vol: 0.4 });
    [293.66, 369.99, 440, 587.33].forEach((f, i) => tone(c, o, t + 0.35 + i * 0.09, { f0: f, dur: 1.1, vol: 0.09, type: "triangle" }));
  },
  // ⚔️ اشتباك جيشين: صليل عدة سيوف متداخلة مع ارتطام أجساد (يُستدعى لكل ضربة جندي)
  clash: (c, o, t, s) => {
    const real = sample(c, o, t, "clang", { vol: 0.75, rate: 1.05 / s, jitter: 0.15 });
    if (Math.random() < 0.6) sample(c, o, t + 0.03 + Math.random() * 0.05, "clang", { vol: 0.45, rate: 1.2 / s, jitter: 0.15 });
    if (Math.random() < 0.5) sample(c, o, t + 0.02, "body", { vol: 0.45, rate: 1.1 / s });
    if (!real) ring(c, o, t, 1500 + Math.random() * 600, 0.25, 0.09);
    thump(c, o, t + 0.01, s, 0.3);
  },
  // 📯 صيحة الهجوم: طبول حرب، بوق، هدير الجنود، واستلال السيوف
  "army-charge": (c, o, t) => {
    for (const d of [0, 0.22, 0.44]) {
      tone(c, o, t + d, { f0: 120, f1: 46, dur: 0.42, vol: 0.75 });
      noise(c, o, t + d, { dur: 0.12, type: "lowpass", f0: 600, vol: 0.45 });
    }
    // بوق: نغمتان منشاريتان متقاربتان مع فتح المرشّح تدريجيًا
    const hornT = t + 0.5;
    for (const [f, v] of [[146.83, 0.16], [147.6, 0.12], [220, 0.08]]) {
      const osc = c.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(f * 0.94, hornT);
      osc.frequency.exponentialRampToValueAtTime(f, hornT + 0.12);
      const lfo = c.createOscillator(); lfo.frequency.value = 5.2;
      const lg = c.createGain(); lg.gain.value = f * 0.012;
      lfo.connect(lg).connect(osc.frequency);
      const flt = c.createBiquadFilter(); flt.type = "lowpass";
      flt.frequency.setValueAtTime(400, hornT);
      flt.frequency.exponentialRampToValueAtTime(1800, hornT + 0.35);
      const g = c.createGain();
      g.gain.setValueAtTime(EPS, hornT);
      g.gain.exponentialRampToValueAtTime(v, hornT + 0.1);
      g.gain.setValueAtTime(v, hornT + 0.9);
      g.gain.exponentialRampToValueAtTime(EPS, hornT + 1.3);
      osc.connect(flt).connect(g).connect(o);
      osc.start(hornT); lfo.start(hornT);
      osc.stop(hornT + 1.35); lfo.stop(hornT + 1.35);
    }
    // هدير الجنود: ضوضاء على ترددات حروف «آآه» تتصاعد ثم تخبو
    for (const [f, q, v] of [[650, 4, 0.32], [1100, 5, 0.22], [2500, 6, 0.08], [380, 3, 0.2]]) {
      noise(c, o, t + 0.45, { dur: 1.6, f0: f * 0.9, f1: f * 1.08, q, vol: v, attack: 0.35 });
    }
    sample(c, o, t + 0.05, "draw", { vol: 0.7 });
    sample(c, o, t + 0.16, "draw", { vol: 0.55, rate: 0.9 });
    sample(c, o, t + 0.3, "draw", { vol: 0.5, rate: 1.1 });
  },
  kill: (c, o, t) => {
    tone(c, o, t, { f0: 660, dur: 0.12, vol: 0.2, type: "triangle" });
    tone(c, o, t + 0.07, { f0: 990, dur: 0.22, vol: 0.17, type: "triangle" });
  },
};
