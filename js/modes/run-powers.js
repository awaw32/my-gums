/**
 * 🎴 «اختر قوة من ثلاث»: قوى الجولة الواحدة في الحشد والكهف.
 *
 *  - بعد كل موجة أو طابق تُعرض ثلاث قوى مختلفة، ويختار اللاعب واحدة تبقى حتى نهاية الجولة.
 *  - القوة نفسها تُختار حتى ثلاث نجوم، وكل نجمة أقوى. لا شيء منها يُحفظ بعد الجولة.
 *  - الأثر يُقرأ من الدوال أدناه: الضرر في js/damage.js، والدم في js/vitals.js، والضربة
 *    والسرعة في js/world.js، وما يحدث لحظة الضربة أو السقوط في js/modes/run-power-effects.js.
 *  - لا أثر لها خارج الحشد والكهف: من لا يملك mode.powers مضاعفاته كلها 1.
 *
 *  صحة الوحوش وضرباتها تُضبط على اللاعب بلا قواه، وإلا ألغت الوحوش أثر ما اختاره.
 */

const ICON = "assets/images/ui/icons/";
const EMOJI = "assets/images/ui/emoji/";
const pct = (v) => `${Math.round(v * 100)}%`;
const isBow = (w) => w?._equippedWeapon === "w2" || w?._equippedWeapon === "w5";

/**
 * kind: atk (هجوم) · def (صمود) · util (عون)
 * vals: قيمة كل نجمة · name/icon/text قد تكون دالة لتناسب سلاح البطل
 * when: شرط الظهور · instant: تقع فورًا ولا نجوم لها
 */
export const RUN_POWERS = {
  fire: {
    kind: "atk", vals: [{ chance: 0.35, dps: 0.12 }, { chance: 0.5, dps: 0.16 }, { chance: 0.65, dps: 0.2 }],
    name: (w) => (isBow(w) ? "سهام نارية" : "نصل ملتهب"),
    icon: (w) => (isBow(w) ? EMOJI + "fire.png" : "assets/images/items/fire_sword.png"),
    text: (v) => `فرصة ${pct(v.chance)} أن تشتعل فريستك 3 ثوانٍ`,
  },
  fist: { kind: "atk", vals: [0.18, 0.34, 0.5], name: "زند المحارب", icon: EMOJI + "fist.png", text: (v) => `ضربات بطلك أقوى ${pct(v)}` },
  haste: { kind: "atk", vals: [0.16, 0.3, 0.42], name: "سرعة البرق", icon: ICON + "lightning.webp", text: (v) => `بطلك يضرب أسرع ${pct(v)}` },
  falcon: { kind: "atk", vals: [0.08, 0.14, 0.2], name: "عين الصقر", icon: ICON + "falcon.webp", text: (v) => `فرصة الضربة الحرجة تزيد ${pct(v)}` },
  storm: {
    kind: "atk", vals: [{ every: 5, share: 0.6 }, { every: 4, share: 0.8 }, { every: 3, share: 1 }],
    name: "عاصفة الرمل", icon: ICON + "sandstorm.webp",
    text: (v) => `كل ${v.every} ضربات تنفجر عاصفة تصيب من حول فريستك`,
  },
  banner: { kind: "atk", vals: [{ dmg: 0.4, hp: 0.3 }, { dmg: 0.8, hp: 0.6 }, { dmg: 1.2, hp: 0.9 }], name: "راية القبيلة", icon: ICON + "red_flag.webp", text: (v) => `جنودك أقوى ${pct(v.dmg)} ودمهم أكثر ${pct(v.hp)}` },
  blood: { kind: "def", vals: [0.015, 0.022, 0.03], name: "سرقة الدم", icon: ICON + "blood.webp", text: (v) => `كل ضربة تعيد لك ${(v * 100).toFixed(1)}% من دمك` },
  heart: { kind: "def", vals: [0.3, 0.55, 0.8], name: "قلب الجمل", icon: ICON + "camel2.webp", text: (v) => `دم بطلك أكثر ${pct(v)}` },
  shield: { kind: "def", vals: [0.18, 0.3, 0.4], name: "درع الرمال", icon: ICON + "shield_ornate.webp", text: (v) => `الضربات عليك أخف ${pct(v)}` },
  cactus: { kind: "def", vals: [0.5, 0.8, 1.2], name: "شوك الصبار", icon: ICON + "cactus.webp", text: (v) => `من يضربك يرتد عليه ${pct(v)} من ضربتك` },
  gazelle: { kind: "def", vals: [{ move: 0.1, dodge: 5 }, { move: 0.18, dodge: 9 }, { move: 0.26, dodge: 13 }], name: "خفة الغزال", icon: ICON + "winged_sandal.webp", text: (v) => `أسرع ${pct(v.move)} وتتفادى ${v.dodge}% من الضربات` },
  zeal: { kind: "util", vals: [0.3, 0.6, 1], name: "همّة القتال", icon: ICON + "star_trail.webp", text: (v) => `ضربتك القاضية تُشحن أسرع ${pct(v)}`, when: (_r, ctx) => !!ctx.ult },
  pouch: { kind: "util", vals: [0.25, 0.5, 0.75], name: "كنز القافلة", icon: ICON + "pouch.webp", text: (v) => `ذهب الوحوش أكثر ${pct(v)}` },
  horn: { kind: "util", vals: [0.3], instant: true, name: "نداء النجدة", icon: ICON + "herald_horn.webp", text: (v) => `يعود جنودك كلهم الآن، ويُشفى ${pct(v)} من دمك`, when: (_r, ctx) => ctx.soldiers <= 5 || ctx.hpRatio < 0.6 },
  genie: { kind: "def", vals: [0.5], epic: true, weight: 0.45, name: "جنّي المصباح", icon: ICON + "jinn.webp", text: () => `إن سقطت ينهضك مرة واحدة بنصف دمك`, when: (run) => run.picks >= 2 },
};

export const PICK_COUNT = 3;
export const FREE_REROLLS = 1;

export function createRunPowers() {
  return { ranks: {}, offer: null, picks: 0, rerolls: FREE_REROLLS, strikes: 0, genieUsed: false };
}

const runOf = (w) => w?._activeMode?.powers || null;
export const rankOf = (run, id) => run?.ranks[id] || 0;

/** قيمة القوة عند نجمتها الحالية، أو null إن لم تُختر */
export function powerValue(w, id) {
  const r = rankOf(runOf(w), id);
  return r ? RUN_POWERS[id].vals[r - 1] : null;
}

/** بطاقة للعرض: { id, rank, name, icon, text, kind, epic, instant, upgrade } */
export function cardOf(w, run, id) {
  const p = RUN_POWERS[id];
  const have = p.instant ? 0 : rankOf(run, id);
  const rank = have + 1;
  const val = (x) => (typeof x === "function" ? x(w) : x);
  return {
    id, rank, max: p.vals.length, kind: p.kind, epic: !!p.epic, instant: !!p.instant, upgrade: have > 0,
    name: val(p.name), icon: val(p.icon), text: p.text(p.vals[rank - 1]),
  };
}

function offerContext(w, ult) {
  const L = w?.leader || {};
  return {
    ult,
    soldiers: (w?.armyUnits || []).filter((u) => u.hp > 0).length,
    hpRatio: L.maxHp > 0 ? L.hp / L.maxHp : 1,
  };
}

/**
 * ثلاث قوى مختلفة: واحدة هجوم وواحدة صمود على الأقل، وما اختاره من قبل أقرب للظهور
 * كي تُبنى القوة نفسها. ult: هل الضربة القاضية مفتوحة لسلاحه.
 */
export function rollOffer(w, run, { ult = false, rand = Math.random } = {}) {
  const ctx = offerContext(w, ult);
  const pool = Object.keys(RUN_POWERS).filter((id) => {
    const p = RUN_POWERS[id];
    if (!p.instant && rankOf(run, id) >= p.vals.length) return false;
    return !p.when || p.when(run, ctx);
  });
  const weight = (id) => (RUN_POWERS[id].weight || 1) * (rankOf(run, id) ? 1.6 : 1);
  const out = [];
  const draw = (filter) => {
    const from = pool.filter((id) => !out.includes(id) && filter(RUN_POWERS[id]));
    let r = rand() * from.reduce((s, id) => s + weight(id), 0);
    for (const id of from) { r -= weight(id); if (r < 0) return out.push(id); }
    return from.length ? out.push(from[from.length - 1]) : 0;
  };
  draw((p) => p.kind === "atk");
  draw((p) => p.kind === "def");
  while (out.length < PICK_COUNT && draw(() => true)) { /* بقية البطاقات */ }
  // ترتيب عشوائي: لا يعرف مكان الهجوم من الصمود
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** يثبّت الاختيار. يعيد معرّف القوة أو null */
export function takePower(run, index) {
  const id = run?.offer?.[index];
  if (!id) return null;
  if (!RUN_POWERS[id].instant) run.ranks[id] = rankOf(run, id) + 1;
  run.offer = null;
  run.picks++;
  return id;
}

/** ما يُختار إن انتهى الوقت: ترقية لما عنده، وإلا الأولى */
export function defaultPick(run) {
  const i = (run?.offer || []).findIndex((id) => rankOf(run, id) > 0);
  return Math.max(0, i);
}

// ───────────────────────────── شدة الجولة ─────────────────────────────

/**
 * 📈 قوة وحوش الموجة (صحة وضربة): أول الموجات أخف كي تُبنى القوى، ثم تشتد فوق ما كانت.
 * كان الحشد بشدته كاملة من الموجة الأولى فتنتهي الجولة قبل أن يختار اللاعب قوتين.
 * ⚠️ مطابقة لـ waveStrength في server/logic/coopHorde.js (tests/run-powers.test.js).
 */
export function waveStrength(wave) {
  const n = Math.max(1, wave || 1) - 1;
  return 0.4 + n * 0.035 + n * n * 0.0055;
}

/** 🕯️ الكهف كذلك: يبدأ أخف، ويعود إلى شدته القديمة في الطابق الرابع ثم يزيد */
export function depthStrength(depth) {
  const n = Math.max(1, depth || 1) - 1;
  return 0.5 + n * 0.11 + n * n * 0.012;
}

// ───────────────────────────── الأثر ─────────────────────────────

export const powerDamageMult = (w) => 1 + (powerValue(w, "fist") || 0);
export const powerArmyDamageMult = (w) => 1 + (powerValue(w, "banner")?.dmg || 0);
export const powerArmyHpMult = (w) => 1 + (powerValue(w, "banner")?.hp || 0);
export const powerHpMult = (w) => 1 + (powerValue(w, "heart") || 0);
export const powerDodge = (w) => powerValue(w, "gazelle")?.dodge || 0;
export const powerMoveMult = (w) => 1 + (powerValue(w, "gazelle")?.move || 0);
export const powerIntervalMult = (w) => 1 / (1 + (powerValue(w, "haste") || 0));
export const powerCrit = (w) => powerValue(w, "falcon") || 0;
export const powerGoldMult = (w) => 1 + (powerValue(w, "pouch") || 0);
export const powerChargeMult = (w) => 1 + (powerValue(w, "zeal") || 0);
/** والبطاقات مفتوحة لا يؤذيه شيء (حمم الكهف مثلًا): الشاشة تحجب حركته */
export const powerTakenMult = (w) => (runOf(w)?.offer ? 0 : 1 - (powerValue(w, "shield") || 0));
