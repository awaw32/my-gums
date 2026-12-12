/**
 * 🔊 عيّنات صوت حقيقية مسجّلة (Kenney، رخصة CC0 — assets/audio/sfx/LICENSE.txt).
 * الأصوات المركّبة وحدها كانت تبدو «بلاستيكية»: صليل السيوف وضرب الأجساد وحوافر الخيل
 * تحتاج تسجيلًا حقيقيًا. الوصفات في combat-synth.js تطبق العيّنة فوق طبقتها المركّبة،
 * وإن لم تُحمّل العيّنة بعد (أول ثوانٍ أو انقطاع) تبقى الطبقة المركّبة وحدها.
 */

const BASE = "assets/audio/sfx/";

/** المجموعات: كل تشغيل يختار ملفًا عشوائيًا منها كي لا تتكرر الضربة نفسها */
export const SAMPLE_GROUPS = {
  clang: ["clang1", "clang2", "clang3"],   // سيف على سيف/درع
  plate: ["plate1", "plate2"],              // ارتطام معدن ثقيل (درع، فأس)
  slash: ["slash1", "slash2"],              // نصل يقطع
  draw: ["draw1", "draw2", "draw3"],        // استلال السيوف عند الهجوم
  body: ["body1", "body2"],                 // ضربة على جسد
  chop: ["chop1"],                          // ضربة فأس/هراوة
  gallop: ["gallop"],                       // حلقة عدو الخيل (تُكرر)
};

const _buffers = new Map(); // name → AudioBuffer
let _loadingFor = null;

/** يبدأ تحميل كل العيّنات مرة لكل سياق صوت (صغيرة: ~120KB كلها) */
export function preloadSamples(ctx) {
  if (!ctx || _loadingFor === ctx || typeof fetch !== "function") return;
  _loadingFor = ctx;
  const names = new Set(Object.values(SAMPLE_GROUPS).flat());
  for (const name of names) {
    fetch(BASE + name + ".mp3")
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((ab) => new Promise((res, rej) => {
        // صيغة الاستدعاء القديمة تعمل على Safari القديم أيضًا
        const p = ctx.decodeAudioData(ab, res, rej);
        if (p && typeof p.then === "function") p.then(res, rej);
      }))
      .then((buf) => { if (buf) _buffers.set(name, buf); })
      .catch(() => { /* بلا عيّنة: تبقى الطبقة المركّبة */ });
  }
}

export function sampleBuffer(group) {
  const list = SAMPLE_GROUPS[group];
  if (!list) return null;
  const ready = list.filter((n) => _buffers.has(n));
  if (!ready.length) return null;
  return _buffers.get(ready[Math.floor(Math.random() * ready.length)]);
}

/**
 * يشغّل عيّنة من مجموعة عند الوقت t. rate < 1 = أثقل وأعمق.
 * يرجع false إن لم تجهز العيّنة بعد.
 */
export function sample(ctx, out, t, group, { vol = 0.8, rate = 1, jitter = 0.08, offset = 0 } = {}) {
  const buf = sampleBuffer(group);
  if (!buf || !ctx) return false;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = Math.max(0.4, rate * (1 + (Math.random() * 2 - 1) * jitter));
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(g).connect(out);
  src.start(t, offset);
  return true;
}

/** للاختبارات فقط */
export function _setBufferForTest(name, buf) {
  if (buf) _buffers.set(name, buf); else _buffers.delete(name);
}
