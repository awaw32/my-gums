import { RECIPES } from "./audio/combat-synth.js";
import { DesertMusic } from "./audio/desert-music.js";

/** سكتة بعد الخروج من الخريطة قبل موسيقى القرية (ms) */
export const MENU_MUSIC_GAP_MS = 4000;
import { preloadSamples, sampleBuffer } from "./audio/sample-bank.js";

/** صدى ساحة واسع قصير: ضوضاء تخبو أسيًا (بلا ملف) يعطي الضربات «مكانًا» بدل الجفاف */
function makeImpulse(ctx, sec = 1.1, decay = 3.2) {
  const len = Math.floor(ctx.sampleRate * sec);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

/** نسبة أصوات اللعبة أثناء كلام زميل */
const VOICE_DUCK = { sfx: 0.4, music: 0.25 };

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.musicGain = null;
    this.sfxGain = null;
    this._initOnInteraction = () => this._init();
    document.addEventListener("pointerdown", this._initOnInteraction, { once: true });
    document.addEventListener("keydown", this._initOnInteraction, { once: true });
    document.addEventListener("pointerdown", () => {
      if (this.ctx && this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    });
    document.addEventListener("keydown", () => {
      if (this.ctx && this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    });
  }

  _init() {
    if (!this.ctx) {
      try {
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = this._level("music");
        this.musicGain.connect(this.ctx.destination);
        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = this._level("sfx");
        // ضاغط يمنع التشويه حين تتراكم ضربات كثيرة في لحظة واحدة
        this._limiter = this.ctx.createDynamicsCompressor();
        this._limiter.threshold.value = -14;
        this._limiter.ratio.value = 6;
        this._limiter.attack.value = 0.003;
        this._limiter.release.value = 0.15;
        this.sfxGain.connect(this._limiter).connect(this.ctx.destination);
        // 🏟️ إرسال صدى لأصوات القتال (يمر بمستوى المؤثرات نفسه)
        try {
          this._reverb = this.ctx.createConvolver();
          this._reverb.buffer = makeImpulse(this.ctx);
          this._reverbSend = this.ctx.createGain();
          this._reverbSend.gain.value = 0.22;
          this._reverbSend.connect(this._reverb).connect(this.sfxGain);
        } catch { this._reverb = null; this._reverbSend = null; }
        preloadSamples(this.ctx);
      } catch {
        if (import.meta.env?.DEV) console.warn("[Audio] Web Audio API unavailable");
        return;
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.sfxGain) this.sfxGain.gain.value = this._level("sfx");
    if (this.musicGain) this.musicGain.gain.value = this._level("music");
  }

  /** مستوى القناة الفعلي: صفر مع الكتم، وأخفض حين يتكلم زميل في صوت الفريق */
  _level(kind) {
    if (this.muted) return 0;
    const v = kind === "music" ? (this._musicVolume ?? 0.3) : (this._sfxVolume ?? 0.5);
    return this._voiceDuck ? v * VOICE_DUCK[kind] : v;
  }

  /** 🎙️ زميل يتكلم: تنخفض أصوات اللعبة بنعومة كي يُسمع كلامه، ثم تعود */
  setVoiceDuck(on) {
    if (!!on === !!this._voiceDuck) return;
    this._voiceDuck = !!on;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const [g, k] of [[this.sfxGain, "sfx"], [this.musicGain, "music"]]) g?.gain.setTargetAtTime(this._level(k), t, on ? 0.06 : 0.35);
  }

  setSfxVolume(v) {
    this._sfxVolume = Math.max(0, Math.min(1, v));
    if (!this.muted && this.sfxGain) this.sfxGain.gain.value = this._level("sfx");
  }

  setMusicVolume(v) {
    this._musicVolume = Math.max(0, Math.min(1, v));
    if (!this.muted && this.musicGain) this.musicGain.gain.value = this._level("music");
  }

  _ensure() { if (!this.ctx) this._init(); }

  /** تفعيل/تعطيل المؤثرات والموسيقى من الإعدادات (منفصل عن زر الكتم) */
  setSfxEnabled(on) { this.sfxEnabled = on !== false; }
  setMusicEnabled(on) {
    this.musicEnabled = on !== false;
    if (!this.musicEnabled) this._music?.stop();
  }

  /**
   * 🔊 صوت قتال مركّب (combat-synth.js) بموضع ستيريو وحجم.
   * يحدّ من تراكم الأصوات: 9 أصوات كحد أقصى في كل 120 مللي ثانية.
   */
  playCombat(name, { vol = 1, pan = 0, scale = 1 } = {}) {
    if (this.muted || this.sfxEnabled === false) return false;
    const recipe = RECIPES[name];
    if (!recipe) return false;
    this._ensure();
    const c = this.ctx;
    if (!c || !this.sfxGain || c.state !== "running") return false;
    const now = c.currentTime;
    const recent = (this._voiceTimes || []).filter((t) => now - t < 0.12);
    if (recent.length >= 9) { this._voiceTimes = recent; return false; }
    recent.push(now);
    this._voiceTimes = recent;
    const g = c.createGain();
    g.gain.value = Math.max(0, Math.min(1.2, vol));
    let out = g;
    if (pan && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p);
      out = p;
    }
    out.connect(this.sfxGain);
    if (this._reverbSend) out.connect(this._reverbSend);
    // تفاوت بسيط في الحجم كي لا تتطابق الضربات المتتالية
    const s = Math.max(0.6, Math.min(2.2, scale)) * (0.94 + Math.random() * 0.12);
    try { recipe(c, g, now + 0.005, s); } catch { return false; }
    setTimeout(() => { try { out.disconnect(); g.disconnect(); } catch { /* انتهى */ } }, 2500);
    return true;
  }

  /**
   * 🐎 حوافر الخيل: حلقة عدو تُعلى وتُخفض مع سرعة الفرسان (0 = صمت).
   * تُستدعى كل إطار من combat-audio؛ الحلقة تبدأ مرة وتبقى تعمل بصمت حين تقف الخيل.
   */
  setGallop(level = 0, pan = 0, rate = 1) {
    const c = this.ctx;
    if (!c || c.state !== "running" || !this.sfxGain) return;
    const target = (this.muted || this.sfxEnabled === false) ? 0 : Math.max(0, Math.min(1, level));
    if (!this._gallop) {
      if (target <= 0.01) return;
      const buf = sampleBuffer("gallop");
      if (!buf) return;
      const src = c.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = c.createGain();
      g.gain.value = 0;
      let out = g;
      let panner = null;
      if (c.createStereoPanner) { panner = c.createStereoPanner(); g.connect(panner); out = panner; }
      out.connect(this.sfxGain);
      if (this._reverbSend) out.connect(this._reverbSend);
      src.connect(g);
      src.start();
      this._gallop = { src, g, panner };
      // إن توقفت النبضات (خروج من الخريطة/تبويب مخفي) تصمت الحوافر وحدها
      this._gallopWatch = setInterval(() => {
        if (this._gallop && performance.now() - (this._gallopSeen || 0) > 400) {
          this._gallop.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
        }
      }, 300);
    }
    this._gallopSeen = performance.now();
    const now = c.currentTime;
    this._gallop.g.gain.setTargetAtTime(target * 0.55, now, 0.12);
    if (this._gallop.panner) this._gallop.panner.pan.setTargetAtTime(Math.max(-0.8, Math.min(0.8, pan)), now, 0.2);
    this._gallop.src.playbackRate.setTargetAtTime(Math.max(0.7, Math.min(1.4, rate)), now, 0.2);
  }

  /**
   * 🔇 الخروج من الخريطة/النمط: إيقاف فوري لكل أصوات الخريطة (الموسيقى والريح والطبول
   * وحوافر الخيل). كانت الموسيقى تنتقل بلا انقطاع إلى موسيقى القرية فيظن اللاعب أن
   * صوت اللعبة ما زال شغالًا في الأراضي. موسيقى القرية تعود بعد سكتة واضحة (MENU_MUSIC_GAP_MS).
   */
  stopMapAudio() {
    this._mapAudioStoppedAt = performance.now();
    this._musicSeen = 0;
    clearInterval(this._musicWatch);
    this._music?.stop?.({ fast: true });
    clearInterval(this._gallopWatch);
    this._gallopWatch = null;
    if (this._gallop) {
      const g = this._gallop;
      this._gallop = null;
      try {
        const t = this.ctx.currentTime;
        g.g.gain.cancelScheduledValues(t);
        g.g.gain.setTargetAtTime(0, t, 0.05);
        g.src.stop(t + 0.3);
      } catch { /* أُوقف مسبقًا */ }
    }
  }

  /**
   * 🎵 نبضة الموسيقى من حلقة الخريطة: تبدأ الموسيقى إن لزم وتضبط حرارة القتال.
   * إن توقفت النبضات (خروج من الخريطة) تتوقف الموسيقى وحدها.
   */
  musicTick(heat = 0, mood = "map") {
    if (this.musicEnabled === false) return;
    const c = this.ctx;
    if (!c || c.state !== "running" || !this.musicGain) return;
    // بعد الخروج من الخريطة: سكتة قبل أن تبدأ موسيقى القرية الهادئة
    if (mood === "village" && performance.now() - (this._mapAudioStoppedAt || -1e9) < MENU_MUSIC_GAP_MS) return;
    if (!this._music) this._music = new DesertMusic(c, this.musicGain);
    this._musicSeen = performance.now();
    if (!this._music.running) {
      this._music.start();
      clearInterval(this._musicWatch);
      this._musicWatch = setInterval(() => {
        if (performance.now() - (this._musicSeen || 0) > 1500) {
          this._music?.stop();
          clearInterval(this._musicWatch);
        }
      }, 500);
    }
    this._music.setMood?.(mood);
    this._music.setHeat(heat);
  }

  _playTone(freq, duration, type, gainNode) {
    if (gainNode === this.sfxGain && this.sfxEnabled === false) return;
    this._ensure();
    if (!this.ctx || !gainNode) return;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type || "square";
    osc.frequency.value = freq;
    env.gain.setValueAtTime(0.3, this.ctx.currentTime);
    env.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);
    osc.connect(env);
    env.connect(gainNode);
    osc.start();
    osc.stop(this.ctx.currentTime + duration);
  }

  sfxSword() {
    this._playTone(200 + Math.random() * 100, 0.08, "square", this.sfxGain);
  }

  sfxHit() {
    this._playTone(100, 0.15, "sawtooth", this.sfxGain);
  }

  sfxVictory() {
    this._ensure();
    if (!this.ctx || !this.sfxGain) return;
    [400, 500, 600].forEach((f, i) => {
      setTimeout(() => this._playTone(f, 0.2, "sine", this.sfxGain), i * 100);
    });
  }

  sfxClick() {
    this._playTone(800, 0.05, "square", this.sfxGain);
  }

  sfxBuild() {
    this._playTone(300, 0.3, "triangle", this.sfxGain);
  }

  sfxCollect() {
    this._ensure();
    if (!this.ctx || !this.sfxGain) return;
    [600, 800].forEach((f, i) => {
      setTimeout(() => this._playTone(f, 0.1, "sine", this.sfxGain), i * 60);
    });
  }

  sfxLevelup() {
    this._ensure();
    if (!this.ctx || !this.sfxGain) return;
    [300, 400, 500, 600].forEach((f, i) => {
      setTimeout(() => this._playTone(f, 0.15, "sine", this.sfxGain), i * 80);
    });
  }

  sfxCoin() {
    this.sfxCollect();
  }

  sfxUpgrade() {
    this._ensure();
    if (!this.ctx || !this.sfxGain) return;
    [500, 700, 900].forEach((f, i) => {
      setTimeout(() => this._playTone(f, 0.15, "sine", this.sfxGain), i * 80);
    });
  }

  sfxHeal() {
    this._ensure();
    if (!this.ctx || !this.sfxGain) return;
    [400, 500, 600, 700].forEach((f, i) => {
      setTimeout(() => this._playTone(f, 0.12, "sine", this.sfxGain), i * 60);
    });
  }

  sfxBuy() {
    this._ensure();
    if (!this.ctx || !this.sfxGain) return;
    [300, 500].forEach((f, i) => {
      setTimeout(() => this._playTone(f, 0.1, "square", this.sfxGain), i * 70);
    });
  }

  sfxAbility() {
    this._ensure();
    if (!this.ctx || !this.sfxGain) return;
    [600, 800, 1000, 1200].forEach((f, i) => {
      setTimeout(() => this._playTone(f, 0.1, "sine", this.sfxGain), i * 50);
    });
  }

  sfxError() {
    this._ensure();
    if (!this.ctx || !this.sfxGain) return;
    [200, 150].forEach((f, i) => {
      setTimeout(() => this._playTone(f, 0.15, "sawtooth", this.sfxGain), i * 100);
    });
  }

  sfxHeroLevelup() {
    this._ensure();
    if (!this.ctx || !this.sfxGain) return;
    [400, 500, 600, 700, 800].forEach((f, i) => {
      setTimeout(() => this._playTone(f, 0.15, "sine", this.sfxGain), i * 70);
    });
  }

  sfxOffline() {
    this._ensure();
    if (!this.ctx || !this.sfxGain) return;
    [300, 400, 500].forEach((f, i) => {
      setTimeout(() => this._playTone(f, 0.2, "triangle", this.sfxGain), i * 120);
    });
  }

  sfxDeath() {
    this._ensure();
    if (!this.ctx || !this.sfxGain) return;
    [200, 100, 50].forEach((f, i) => {
      setTimeout(() => this._playTone(f, 0.3, "sawtooth", this.sfxGain), i * 120);
    });
  }

  // ========== Weapon-specific sounds (oscillator synthesis) ==========

  /**
   * Play a frequency sweep (for swoosh/shing effects)
   */
  _playSweep(startFreq, endFreq, duration, type, gainNode) {
    if (this.sfxEnabled === false) return;
    this._ensure();
    if (!this.ctx || !gainNode) return;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(startFreq, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(endFreq, this.ctx.currentTime + duration);
    env.gain.setValueAtTime(0.25, this.ctx.currentTime);
    env.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);
    osc.connect(env);
    env.connect(gainNode);
    osc.start();
    osc.stop(this.ctx.currentTime + duration);
  }

  /**
   * Play multiple tones simultaneously (for chord-like sounds)
   */
  _playChord(freqs, duration, type, gainNode) {
    if (this.sfxEnabled === false) return;
    this._ensure();
    if (!this.ctx || !gainNode) return;
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = type || "sine";
      osc.frequency.value = f;
      const vol = 0.2 / freqs.length;
      env.gain.setValueAtTime(vol, this.ctx.currentTime);
      env.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);
      osc.connect(env);
      env.connect(gainNode);
      osc.start();
      osc.stop(this.ctx.currentTime + duration);
    }
  }

  /**
   * 🗡️ سيف بدوي — swoosh خفيف سريع
   */
  sfxWeaponSwordSwoosh() {
    this._playSweep(400, 800, 0.06, "sine", this.sfxGain);
  }

  /**
   * 🗡️ سيف بدوي — equip (click خفيف)
   */
  sfxWeaponSwordEquip() {
    this._playTone(500, 0.05, "sine", this.sfxGain);
  }

  /**
   * 🏹 قوس طويل — twang (وتر)
   */
  sfxWeaponBowTwang() {
    this._playTone(600, 0.08, "sine", this.sfxGain);
  }

  /**
   * 🏹 قوس طويل — equip (سحب الوتر)
   */
  sfxWeaponBowEquip() {
    this._playSweep(700, 500, 0.06, "sine", this.sfxGain);
  }

  /**
   * 🔱 رمح حديدي — clank (ارتطام معدن)
   */
  sfxWeaponSpearClank() {
    this._playChord([150, 225, 300], 0.1, "square", this.sfxGain);
  }

  /**
   * 🔱 رمح حديدي — equip (نقر معدن)
   */
  sfxWeaponSpearEquip() {
    this._playTone(300, 0.08, "square", this.sfxGain);
  }

  /**
   * ⚔️ سيف دمشقي — shing (صليل حاد)
   */
  sfxWeaponDamascusShing() {
    this._playSweep(1000, 2000, 0.12, "sine", this.sfxGain);
    setTimeout(() => this._playTone(1800, 0.06, "sine", this.sfxGain), 80);
  }

  /**
   * ⚔️ سيف دمشقي — equip (صليل فاخر)
   */
  sfxWeaponDamascusEquip() {
    this._playSweep(900, 1200, 0.1, "sine", this.sfxGain);
  }

  /**
   * 🔥 قوس ناري — sizzle (اشتعال)
   */
  sfxWeaponFireSizzle() {
    this._playChord([200, 400, 600], 0.15, "sawtooth", this.sfxGain);
    setTimeout(() => this._playChord([300, 500], 0.1, "sawtooth", this.sfxGain), 80);
  }

  /**
   * 🔥 قوس ناري — equip (إشعال)
   */
  sfxWeaponFireEquip() {
    this._playSweep(600, 400, 0.12, "sawtooth", this.sfxGain);
  }

  /**
   * ⚒️ فأس معركة — thud (ارتطام ثقيل)
   */
  sfxWeaponAxeThud() {
    this._playTone(80, 0.2, "sawtooth", this.sfxGain);
    setTimeout(() => this._playTone(60, 0.15, "square", this.sfxGain), 50);
  }

  /**
   * ⚒️ فأس معركة — equip (وقع ثقيل)
   */
  sfxWeaponAxeEquip() {
    this._playTone(200, 0.15, "square", this.sfxGain);
  }

  playWeaponSound(weaponId, type) {
    const soundMap = {
      w1: { attack: 'sfxWeaponSwordSwoosh', equip: 'sfxWeaponSwordEquip' },
      w2: { attack: 'sfxWeaponBowTwang', equip: 'sfxWeaponBowEquip' },
      w3: { attack: 'sfxWeaponSpearClank', equip: 'sfxWeaponSpearEquip' },
      w4: { attack: 'sfxWeaponDamascusShing', equip: 'sfxWeaponDamascusEquip' },
      w5: { attack: 'sfxWeaponFireSizzle', equip: 'sfxWeaponFireEquip' },
      w6: { attack: 'sfxWeaponAxeThud', equip: 'sfxWeaponAxeEquip' },
    };
    const sound = soundMap[weaponId]?.[type];
    if (sound && this[sound]) {
      this[sound]();
    } else {
      // Fallback to generic sounds
      if (type === 'attack') this.sfxSword();
      else if (type === 'equip') this.sfxClick();
    }
  }

  playSound(type) {
    switch (type) {
      case 'kill': if (!this.playCombat('kill')) this.sfxSword(); break;
      case 'victory': this.sfxFanfare(); break;
      case 'defeat': this.sfxDeath(); break;
      case 'collect': this.sfxCoin(); break;
      case 'levelup': this.sfxLevelup(); break;
      case 'hit': this.sfxHit(); break;
      case 'pvp_win': this.sfxVictory(); break;
      case 'click': this.sfxClick(); break;
      case 'build': this.sfxBuild(); break;
      case 'upgrade': this.sfxUpgrade(); break;
      case 'heal': this.sfxHeal(); break;
      case 'buy': this.sfxBuy(); break;
      case 'ability': this.sfxAbility(); break;
      case 'error': this.sfxError(); break;
      case 'hero_levelup': this.sfxHeroLevelup(); break;
      case 'offline': this.sfxOffline(); break;
      case 'treasure': this.sfxTreasureOpen(); break;
      case 'death': this.sfxDeath(); break;
    }
  }

  /**
   * 🎺 موسيقى نصر كبرى — للحظات الفوز الكبيرة (بوس/BR/نمط خاص)
   * لحن صاعد من 6 نغمات مع وتر ختامي
   */
  sfxFanfare() {
    this._ensure();
    if (!this.ctx || !this.sfxGain) return;
    const melody = [392, 392, 523, 659, 784, 1047];
    melody.forEach((f, i) => {
      setTimeout(() => this._playTone(f, i === melody.length - 1 ? 0.5 : 0.18, "triangle", this.sfxGain), i * 130);
    });
    // وتر ختامي متزامن مع النغمة الأخيرة
    setTimeout(() => this._playChord([523, 659, 784], 0.6, "sine", this.sfxGain), melody.length * 130);
  }

  sfxTreasureOpen() {
    this._ensure();
    if (!this.ctx || !this.sfxGain) return;
    [500, 600, 800, 1000].forEach((f, i) => {
      setTimeout(() => {
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = f;
        env.gain.setValueAtTime(0.2, this.ctx.currentTime);
        env.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.15);
        osc.connect(env);
        env.connect(this.sfxGain);
        osc.start();
        osc.stop(this.ctx.currentTime + 0.15);
      }, i * 70);
    });
  }
}
