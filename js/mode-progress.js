"use strict";

/**
 * =============================================================================
 *  🏆 تقدم أنماط الحرب وتحدياتها اليومية
 * =============================================================================
 *  لكل نمط (استخراج / حشد / كهف) سجله الخاص:
 *   - عدد الجولات وأفضل رقم (أكثر ذهب مُسلَّم، أعلى موجة، أعمق طابق)
 *   - الاستخراج: مستوى وخبرة وتطويرات (حقيبة، سرعة، مكافأة التسليم) تبقى بين الجولات
 *  وكل يوم 3 تحديات، واحد لكل نمط. التقدم يُحسب هنا، والمكافأة يمنحها الخادم
 *  من جدول ثابت (server/logic/pveModeRewards.js → MODE_CHALLENGES) مرة في اليوم.
 *  يُحفظ داخل بيانات الشنطة (loadout.progress) فلا يحتاج مفتاح حفظ جديد.
 * =============================================================================
 */

export const EXTRACTION_UPGRADES = {
  bagSize: { name: "الحقيبة", icon: "🎒", desc: "+100 ذهب محمول", base: 80 },
  speed: { name: "السرعة", icon: "👟", desc: "+12 سرعة", base: 120 },
  depositReward: { name: "مكافأة التسليم", icon: "💰", desc: "+25% عند التسليم", base: 160 },
  armor: { name: "الدرع", icon: "🛡️", desc: "+15% صحة القائد", base: 150 },
};
export const EXTRACTION_UPGRADE_MAX = 10;

// يطابق MODE_CHALLENGES في الخادم (المعرّف والهدف). المكافأة يحددها الخادم.
export const CHALLENGE_POOL = {
  extraction: [
    { id: "ext_deliver_300", stat: "deposited", target: 300, text: "سلّم 300 ذهب في جولة استخراج واحدة" },
    { id: "ext_deliver_800", stat: "deposited", target: 800, text: "سلّم 800 ذهب في جولة استخراج واحدة" },
    { id: "ext_trips_4", stat: "trips", target: 4, text: "أكمل 4 رحلات تسليم في جولة واحدة" },
  ],
  horde: [
    { id: "horde_wave_5", stat: "wave", target: 5, text: "اصمد حتى الموجة 5 في الحشد" },
    { id: "horde_wave_10", stat: "wave", target: 10, text: "اصمد حتى الموجة 10 في الحشد" },
    { id: "horde_kills_40", stat: "kills", target: 40, text: "اقتل 40 وحشًا في جولة حشد واحدة" },
  ],
  cave: [
    { id: "cave_depth_2", stat: "depth", target: 2, text: "انزل إلى الطابق 2 في الكهف" },
    { id: "cave_depth_4", stat: "depth", target: 4, text: "انزل إلى الطابق 4 في الكهف" },
    { id: "cave_rare_1", stat: "rare", target: 1, text: "اعثر على جوهرة نادرة في الكهف" },
  ],
};

export const MODE_GUIDES = {
  extraction: [
    "🪙 اقتل الوحوش المسالمة واجمع ذهبها في حقيبتك.",
    "📍 سلّم الذهب في الدائرة الخضراء قبل انتهاء 6 دقائق.",
    "💀 إن هُزمت تخسر الذهب المحمول، فسلّم كثيرًا.",
  ],
  horde: [
    "🌊 موجات وحوش تزداد قوة كل مرة.",
    "⚔️ ابقَ حيًا أطول وقت ممكن، وكل موجة ترفع المكافأة.",
    "✨ بعد كل موجة اختر قوة من ثلاث تبقى معك حتى نهاية الجولة، وكررها لترفع نجومها.",
    "👑 كل 5 موجات يظهر زعيم.",
  ],
  cave: [
    "🕯️ الكهف مظلم وفيه برك حمم تحرقك، فابتعد عنها.",
    "✨ بعد كل طابق اختر قوة من ثلاث تبقى معك حتى نهاية الرحلة.",
    "🎁 افتح الصناديق: بعضها يحوي جوهرة نادرة.",
    "🚪 اخرج من الباب أسفل الخريطة بعد أن تجد جوهرة أو تهزم الحارس.",
  ],
};

const MODES = ["extraction", "horde", "cave"];

function todayKey(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function hashStr(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function defaultModeState() {
  return {
    extraction: { plays: 0, bestDeposited: 0, level: 1, xp: 0, upgrades: { bagSize: 1, speed: 1, depositReward: 1, armor: 1 } },
    horde: { plays: 0, bestWave: 0, bestKills: 0 },
    cave: { plays: 0, bestDepth: 0, rareFound: 0 },
  };
}

const num = (v, min, max, d) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : d;
};

export class ModeProgress {
  constructor() {
    this.modes = defaultModeState();
    this.daily = { date: "", progress: {}, claimed: [] };
  }

  get(mode) { return this.modes[mode]; }

  isFirstTime(mode) { return (this.modes[mode]?.plays || 0) === 0; }

  // ── الاستخراج: تطويرات دائمة ──
  getUpgradeCost(type) {
    const def = EXTRACTION_UPGRADES[type];
    const lvl = this.modes.extraction.upgrades[type] || 1;
    if (!def || lvl >= EXTRACTION_UPGRADE_MAX) return 0;
    return def.base * lvl;
  }

  /** يشتري تطويرًا بالذهب (إنفاق فقط، لا يمنح موارد). يعيد true عند النجاح */
  buyUpgrade(type, economy) {
    const cost = this.getUpgradeCost(type);
    if (!cost || !economy || (economy.resources?.gold ?? economy.gold ?? 0) < cost) return false;
    economy.addRaw("gold", -cost);
    this.modes.extraction.upgrades[type] = (this.modes.extraction.upgrades[type] || 1) + 1;
    return true;
  }

  // ── التحديات اليومية ──
  _ensureDay(now) {
    const key = todayKey(now);
    if (this.daily.date !== key) this.daily = { date: key, progress: {}, claimed: [] };
    return key;
  }

  getDailyChallenges(now = new Date()) {
    const key = this._ensureDay(now);
    return MODES.map((mode) => {
      const pool = CHALLENGE_POOL[mode];
      const c = pool[hashStr(`${key}:${mode}`) % pool.length];
      const progress = Math.min(c.target, this.daily.progress[c.id] || 0);
      return { ...c, mode, progress, done: progress >= c.target, claimed: this.daily.claimed.includes(c.id) };
    });
  }

  /** يسجّل نتيجة جولة ويحدّث الأرقام القياسية وتقدم التحديات. يعيد التحديات المكتملة حديثًا */
  recordRun(mode, stats = {}, now = new Date()) {
    const m = this.modes[mode];
    if (!m) return [];
    m.plays = (m.plays || 0) + 1;
    if (mode === "extraction") m.bestDeposited = Math.max(m.bestDeposited || 0, stats.deposited || 0);
    if (mode === "horde") {
      m.bestWave = Math.max(m.bestWave || 0, stats.wave || 0);
      m.bestKills = Math.max(m.bestKills || 0, stats.kills || 0);
    }
    if (mode === "cave") {
      m.bestDepth = Math.max(m.bestDepth || 0, stats.depth || 0);
      m.rareFound = (m.rareFound || 0) + (stats.rare || 0);
    }
    return this.trackStats(mode, stats, now);
  }

  /** تقدم أثناء الجولة (بدون احتساب جولة) */
  trackStats(mode, stats = {}, now = new Date()) {
    const newlyDone = [];
    for (const c of this.getDailyChallenges(now)) {
      if (c.mode !== mode || c.done) continue;
      const v = stats[c.stat] || 0;
      if (v > (this.daily.progress[c.id] || 0)) this.daily.progress[c.id] = v;
      if ((this.daily.progress[c.id] || 0) >= c.target) newlyDone.push(c);
    }
    return newlyDone;
  }

  markClaimed(id) {
    if (!this.daily.claimed.includes(id)) this.daily.claimed.push(id);
  }

  getSaveData() {
    return { modes: JSON.parse(JSON.stringify(this.modes)), daily: JSON.parse(JSON.stringify(this.daily)) };
  }

  loadState(data) {
    if (!data || typeof data !== "object") return;
    const d = defaultModeState();
    const s = data.modes || {};
    const e = s.extraction || {};
    d.extraction.plays = num(e.plays, 0, 1e6, 0);
    d.extraction.bestDeposited = num(e.bestDeposited, 0, 1e7, 0);
    d.extraction.level = num(e.level, 1, 200, 1);
    d.extraction.xp = num(e.xp, 0, 1e9, 0);
    for (const k of Object.keys(d.extraction.upgrades)) {
      d.extraction.upgrades[k] = num(e.upgrades?.[k], 1, EXTRACTION_UPGRADE_MAX, 1);
    }
    const h = s.horde || {};
    d.horde = { plays: num(h.plays, 0, 1e6, 0), bestWave: num(h.bestWave, 0, 1000, 0), bestKills: num(h.bestKills, 0, 1e6, 0) };
    const c = s.cave || {};
    d.cave = { plays: num(c.plays, 0, 1e6, 0), bestDepth: num(c.bestDepth, 0, 100, 0), rareFound: num(c.rareFound, 0, 1e6, 0) };
    this.modes = d;
    const dl = data.daily || {};
    this.daily = {
      date: typeof dl.date === "string" ? dl.date.slice(0, 10) : "",
      progress: {},
      claimed: Array.isArray(dl.claimed) ? dl.claimed.filter((x) => typeof x === "string").slice(0, 10) : [],
    };
    if (dl.progress && typeof dl.progress === "object") {
      for (const [k, v] of Object.entries(dl.progress).slice(0, 10)) this.daily.progress[String(k).slice(0, 40)] = num(v, 0, 1e7, 0);
    }
  }
}
