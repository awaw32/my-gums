import { onCoverState, onCoverRustle } from "./map-scenery.js";
import { syncWorldClock } from "./world-clock.js";
import { onGateRunMessage } from "./gate-run/progress.js";
import { onTeamDownAck, onAllyDowned, onAllyUp, onTeamRevived, onReviveOk } from "./team-revive.js";
import { celebrate } from "./celebrations.js";
import { pushSnap, createClock, remoteToLocal, touchClock } from "./net-interp.js";
import { ULT_MSG_TYPES, handleUltMessage, ultUpgradeText } from "./combat/weapon-ult.js";
import { MAP_EVENT_TYPES, handleMapEventMessage, applyMonsterAttacks } from "./map-events.js";
import { applyMonsterRoster, applyMonsterPositions, applyModeKill } from "./monster-sync.js";

/**
 * 💰 طلبات مكافآت ينتظر العميل ردها ليضيفها لرصيده (ثم يحفظها). الخروج من
 * الخريطة يقطع الاتصال، فينتظر ردها أولًا (awaitRewardReplies) وإلا ضاع الرد
 * وأعاد الحفظ التالي الرصيد بدونها.
 */
export const REWARD_REPLIES = { pve_claim_reward: "pve_claim_reward_response", pve_kills: "pve_kills_ack", mode_challenge_claim: "mode_challenge_claim_response" };
const REWARD_REPLY_TYPES = new Set(Object.values(REWARD_REPLIES));

/** فاصل إرسال موضعنا للخادم (ms) — 20 مرة/ث = لقطات أكثر للآخرين */
export const PLAYER_SEND_MS = 50;
/** فاصل لقطات لاعب آخر عندنا: الخادم يجمع التحديثات ويبثها كل 50ms */
const REMOTE_SNAP_MS = 50;
import { playChargeCry, _ENGAGE_MEMORY_MS } from "./combat/remote-army.js";
import { raidCarryValue } from "./modes/raid-client.js";
import { shownHp } from "./vitals.js";
import { dropCredited } from "./combat/kill-loot.js";

/** وضع العالم الحالي كما يفهمه الخادم: campaign (العالم المفتوح) أو battle_royale أو وضع فردي */
export function currentWorldMode(w) {
  const m = w?.mode;
  if (["battle_royale", "cave", "horde", "extraction"].includes(m)) return m;
  // 📖 معركة القصة خاصة بصاحبها (وحوشها محلية): لا يظهر فيها للآخرين على العالم المفتوح.
  // كان يُرسل «campaign» فيراه غيره يقاتل وحوشًا لا وجود لها عندهم
  if (w?._campaignMode) return "story";
  return "campaign";
}

/** هل يرى اللاعبان بعضهما؟ نفس الوضع، والأوضاع الفردية لا يظهر فيها أحد */
export function sharesWorldWith(myMode, theirMode) {
  if (myMode !== theirMode) return false;
  // 🏴 الاستخراج غارة مشتركة (js/modes/extraction-mode.js)؛ الحشد والكهف فرديان
  return myMode === "campaign" || myMode === "battle_royale" || myMode === "extraction";
}

/** 🌊🤝 في الحشد التعاوني يرى اللاعب أعضاء فريقه فقط (js/modes/horde-coop.js) */
export function isCoopMate(w, myMode, theirMode, name) {
  return myMode === "horde" && theirMode === "horde" && !!w?._coopMates?.has?.(name);
}

/**
 * ⏱️ يضيف لقطة اللاعب بوقت أخذها عند مصدرها: ct = ساعة جواله، pt = ساعة الخادم،
 * أو الساعة المحلية للتوافق. اللقطة تُحفظ بوقت المصدر كما هو، وساعة المصدر
 * تتحدّث عند كل وصول (إزاحة + اهتزاز). هذا يمنع تذبذب الشبكة من تشويه المسافة
 * الزمنية بين اللقطات، ويمنع الفجوات والقفزات في حركة اللاعب الآخر.
 */
function ingestPlayerSnap(ent, p, x, y, arrival) {
  const clock = ent._clock || (ent._clock = createClock(REMOTE_SNAP_MS));
  ent._adaptive = true;
  const mode = p.ct > 0 ? "ct" : (p.pt > 0 ? "pt" : "local");
  if (ent._timeMode && ent._timeMode !== mode) {
    // تغيّر مصدر الوقت: الساعتان مختلفتان، ابدأ الخط الزمني من جديد
    ent._snaps = [];
    clock.off = undefined; clock.play = undefined; clock.jit = 0; clock.at = undefined;
  }
  ent._timeMode = mode;
  if (mode === "ct" || mode === "pt") {
    const raw = mode === "ct" ? p.ct : p.pt;
    const key = mode === "ct" ? "_ct" : "_pt";
    if (raw === ent[key]) { touchClock(clock, arrival); return; } // الموضع لم يتغير منذ آخر لقطة
    ent[key] = raw;
    const resets = clock.resets;
    remoteToLocal(clock, raw, arrival);
    if (clock.resets !== resets) ent._snaps = [];
    // لقطة متأخرة جداً وقعت وراء ما يُعرض الآن: نتجاهلها بدل الرجوع للخلف؛
    // مؤشر العرض ينتظر عند آخر لقطة ثم يلحق بهدوء عندما تصل لقطة حديثة
    if (clock.play === undefined || raw >= clock.play - 5) pushSnap(ent, x, y, raw);
  } else {
    if (clock.off === undefined) clock.off = 0;
    touchClock(clock, arrival);
    pushSnap(ent, x, y, arrival);
  }
}

export class NetworkSync {
  constructor(apiBase, username) {
    this.apiBase = apiBase;
    this.username = username;

    this.world = null; // set after construction
    this._ws = null;
    this._wsReconnectTimer = null;
    this._wsInterval = null;
    this._posInterval = null;
    this._boundUnload = null;

    // 🛡️ طابور أوامر معلَّقة أثناء انقطاع الاتصال — بدون هذا، كل أمر لاعب حقيقي
    // (شراء، ترقية، استلام مكافأة) يُرسَل أثناء الانقطاع كان يُفقد بصمت تماماً
    // (send() كانت تتجاهله فوراً بلا أي تخزين). يُعاد إرسال ما تراكم فور نجاح
    // إعادة الاتصال وإرسال join. محدود الحجم لتفادي تراكم غير منطقي لو طالت
    // مدة الانقطاع كثيراً — الأوامر القديمة جداً تُسقَط (rare edge case فقط).
    this._pendingQueue = [];
    this._MAX_QUEUE_SIZE = 50;

    this.onBRMatchEnd = null;
  }

  start() {
    if (this._ws) return;
    this._connectWS();
    this._wsInterval = setInterval(() => this.sendWSUpdate(), PLAYER_SEND_MS);
    this._posInterval = setInterval(() => this.sendPositionUpdate(), 30000);
    this._boundUnload = () => this.stop();
    window.addEventListener("beforeunload", this._boundUnload);
  }

  stop() {
    if (this._wsInterval) {
      clearInterval(this._wsInterval);
      this._wsInterval = null;
    }
    if (this._posInterval) {
      clearInterval(this._posInterval);
      this._posInterval = null;
    }
    if (this._wsReconnectTimer) {
      clearTimeout(this._wsReconnectTimer);
      this._wsReconnectTimer = null;
    }
    if (this._ws) {
      this._ws.onclose = null;
      this._ws.onmessage = null;
      this._ws.onerror = null;
      try { this._ws.close(); } catch {}
      this._ws = null;
    }
    if (this._boundUnload) {
      window.removeEventListener("beforeunload", this._boundUnload);
      this._boundUnload = null;
    }
  }

  /**
   * ينتظر ردود المكافآت المرسلة (حتى timeoutMs) قبل قطع الاتصال.
   * @returns {Promise<boolean>} true = وصلت كلها
   */
  awaitRewardReplies(timeoutMs = 2500) {
    if (!this._rewardWaits || !this.isConnected) { this._rewardWaits = 0; return Promise.resolve(true); }
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        this._rewardWaiters = (this._rewardWaiters || []).filter((f) => f !== done);
        this._rewardWaits = 0;
        resolve(false);
      }, timeoutMs);
      const done = (ok) => { clearTimeout(t); resolve(ok); };
      (this._rewardWaiters = this._rewardWaiters || []).push(done);
    });
  }

  get isConnected() {
    return !!(this._ws && this._ws.readyState === WebSocket.OPEN);
  }

  /** يرسل رسالة فوراً إن كان الاتصال مفتوحاً؛ وإلا يُضيفها لطابور معلَّق (ما لم
   *  يُطلب صراحة عدم ذلك عبر queueable:false — للتحديثات الدورية الزائلة
   *  كالموقع، حيث لا معنى لإعادة إرسال قيم قديمة بعد إعادة الاتصال) */
  send(data, { queueable = true } = {}) {
    if (this._ws && this._ws.readyState === WebSocket.OPEN) {
      this._ws.send(JSON.stringify(data));
      // pve_kills لا يُرد عليه إلا إن منح الخادم إسقاطًا: لا ننتظره
      if (data && REWARD_REPLIES[data.type] && data.type !== "pve_kills") this._rewardWaits = (this._rewardWaits || 0) + 1;
      return;
    }
    if (queueable) {
      this._pendingQueue.push(data);
      if (this._pendingQueue.length > this._MAX_QUEUE_SIZE) {
        this._pendingQueue.shift(); // الأقدم يُسقَط أولاً
      }
    }
  }

  /** يُستدعى بعد نجاح join عند إعادة الاتصال — يعيد إرسال كل ما تراكم أثناء الانقطاع */
  _flushPendingQueue() {
    if (this._pendingQueue.length === 0) return;
    const queued = this._pendingQueue;
    this._pendingQueue = [];
    for (const data of queued) {
      if (this._ws && this._ws.readyState === WebSocket.OPEN) {
        this._ws.send(JSON.stringify(data));
      }
    }
  }

  sendWSUpdate({ force = false } = {}) {
    const w = this.world;
    if (!w || !w.leader || !this._ws || this._ws.readyState !== WebSocket.OPEN) return;
    // عُشر بكسل لا بكسل كامل: تقريب 1px من خطوة ~11px كان يذبذب السرعة المرسومة ±10%
    const px = Math.round(w.leader.x * 10) / 10;
    const py = Math.round(w.leader.y * 10) / 10;
    const hp = shownHp(w.leader);
    const now = Date.now();
    if (!force && this._lastSentState &&
        this._lastSentState.x === px && this._lastSentState.y === py &&
        this._lastSentState.hp === hp &&
        this._lastSentState.mode === currentWorldMode(w) &&
        this._lastSentState.running === !!w.running &&
        this._lastSentState.kills === w.sessionStats.kills &&
        this._lastSentState.carry === raidCarryValue(w._activeMode) &&
        now - this._lastSentState.ts < 1000) {
      return;
    }
    this._lastSentState = { x: px, y: py, hp, kills: w.sessionStats.kills, ts: now, mode: currentWorldMode(w), running: !!w.running, carry: raidCarryValue(w._activeMode) };
    const update = {
      type: "update",
      // ⏱️ وقت أخذ هذا الموضع بساعة هذا الجوال: يرسم به الآخرون حركتنا بسرعتها الحقيقية
      ct: Math.max(1, Math.round(w._simAt || performance.now())),
      mode: currentWorldMode(w),
      x_position: px,
      y_position: py,
      // 📦 ما يقرؤه الخادم فقط (القوة والسلاح والمستويات من حفظه الموثوق، واللقب عند
      // الدخول): كانت الرسالة ~600 بايت ×20/ث تزاحم رفع الجوال فتتأخر المواضع نفسها
      kills: w.sessionStats.kills,
      coinsEarned: w.sessionStats.coinsEarned,
      armyAlive: w.armyUnits.filter(u => u.hp > 0).length,
      hp,
      maxHp: Math.floor(w.leader.maxHp),
    };
    // 🗺️ الاتصال يبقى في القرية بآخر موضع: المناجم لا تحسب إلا من خريطته مفتوحة
    if (w.running) update.on_map = 1;
    // 🏴 ما تحمله في الغارة (الخادم يقصّه ويعتبره رهان القتال فقط)
    if (w.mode === "extraction") update.raid_carry = raidCarryValue(w._activeMode);
    if (w.mode === "battle_royale") {
      update.br_hp = w.leader.hp;
      update.br_alive = w.leader.hp > 0;
      update.br_kills = w.brKills;
    }
    this.send(update);
    if (w._onSelfStatsChanged) {
      w._onSelfStatsChanged(w.sessionStats.kills, w.sessionStats.coinsEarned);
    }
  }

  _authHeaders() {
    const headers = { "Content-Type": "application/json" };
    const token = (typeof window !== "undefined" && window._networkManager?.getAccessToken?.()) || null;
    if (token) headers["Authorization"] = `Bearer ${token}`;
    return headers;
  }

  async sendPositionUpdate() {
    const w = this.world;
    if (!w || !w.leader) return;
    const endpoint = `/api/players/${encodeURIComponent(this.username)}`;
    const payload = {
      x_position: Math.floor(w.leader.x),
      y_position: Math.floor(w.leader.y),
      kills: w.sessionStats?.kills || 0,
      last_active: Date.now()
    };
    try {
      if (typeof window !== "undefined" && window._networkManager) {
        await window._networkManager.post(endpoint, payload, { timeout: 5000, retries: 0 });
        return;
      }
      await fetch(`${this.apiBase}${endpoint}`, {
        method: "POST",
        credentials: this.apiBase ? "include" : "same-origin",
        headers: this._authHeaders(),
        body: JSON.stringify(payload)
      });
    } catch (e) { if (import.meta.env?.DEV) console.warn("[NetSync] sendPositionUpdate:", e.message); }
  }

  async sendLoginNotification() {
    const w = this.world;
    if (!w || !w.leader) return;
    const endpoint = `/api/players/${encodeURIComponent(this.username)}`;
    const payload = {
      x_position: Math.floor(w.leader.x),
      y_position: Math.floor(w.leader.y),
      army_power: w.economy ? w.economy.power : 5000,
      last_active: Date.now()
    };
    try {
      if (typeof window !== "undefined" && window._networkManager) {
        await window._networkManager.post(endpoint, payload, { timeout: 5000, retries: 0 });
        return;
      }
      await fetch(`${this.apiBase}${endpoint}`, {
        method: "POST",
        credentials: this.apiBase ? "include" : "same-origin",
        headers: this._authHeaders(),
        body: JSON.stringify(payload)
      });
    } catch (e) { if (import.meta.env?.DEV) console.warn("[NetSync] sendLoginNotification:", e.message); }
  }

  /** 🐺 القائمة الكاملة لوحوش العالم من الخادم (js/monster-sync.js) */
  syncMonsters(serverMonsters, t = 0) {
    applyMonsterRoster(this.world, serverMonsters, t);
  }

  /** قائمة وحوش النمط المشتركة كاملة (مرة في الثانية كحد أقصى) */
  _requestModeRoster() {
    const now = Date.now();
    if (now - (this._modeRosterReqAt || 0) < 1000) return;
    this._modeRosterReqAt = now;
    this.send({ type: "mode_monsters_req" }, { queueable: false });
  }

  /** طلب القائمة الكاملة حين تصل مواضع لوحوش لا نعرف هويتها (مرة في الثانية كحد أقصى) */
  _requestMonsterRoster() {
    const now = Date.now();
    if (now - (this._monRosterReqAt || 0) < 1000) return;
    this._monRosterReqAt = now;
    this.send({ type: "monsters_req" }, { queueable: false });
  }

  /**
   * 📍 مواضع فقط (رسالة wpos بين قوائم world_players الكاملة): تحدّث اللاعبين
   * المعروفين ولا تضيف ولا تحذف أحدًا؛ القائمة الكاملة التالية تتولى ذلك.
   * @param {Array<Array>} rows [الاسم، الوضع، x، y، ct، pt، hp]
   */
  syncPlayerPositions(rows) {
    const w = this.world;
    if (!w) return;
    const myMode = currentWorldMode(w);
    const arrival = performance.now();
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      const [name, mode, x, y, ct, pt, hp] = row;
      const ent = w.otherPlayers.get(name);
      if (!ent || !Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (!sharesWorldWith(myMode, mode || "campaign") && !isCoopMate(w, myMode, mode, name)) continue;
      ent.targetX = x;
      ent.targetY = y;
      ingestPlayerSnap(ent, { ct, pt }, x, y, arrival);
      if (Number.isFinite(hp)) ent.hp = hp;
    }
  }

  syncOtherPlayers(players) {
    const w = this.world;
    if (!w) return;
    // ⏱️ وقت الاستلام المحلي بدل last_active القادم من ساعة الخادم: كان فرق
    // ساعة الجوال عن الخادم (أكثر من 10ث) يُخفي كل اللاعبين عن صاحبه. الخادم
    // لا يرسل إلا المتصلين فعلاً، فالقائمة نفسها هي مصدر «من هو موجود».
    const lastActive = Date.now();
    const myMode = currentWorldMode(w);
    const activeUsernames = new Set();
    for (const p of players) {
      const name = p.username;
      if (!name || name === this.username) continue;
      // 🗺️ لا نعرض إلا من هم في الوضع نفسه (العالم المفتوح أو المعركة الملكية)،
      // وأوضاع الكهف/الحشد/الاستخراج فردية فلا يظهر فيها أحد.
      if (!sharesWorldWith(myMode, p.mode || "campaign") && !isCoopMate(w, myMode, p.mode, name)) continue;
      activeUsernames.add(name);
      const x = p.x_position ?? w.W / 2 + (Math.random() - 0.5) * 400;
      const y = p.y_position ?? w.H / 2 + (Math.random() - 0.5) * 400;
      const arrival = performance.now();
      if (w.otherPlayers.has(name)) {
        const existing = w.otherPlayers.get(name);
        existing.targetX = x;
        existing.targetY = y;
        ingestPlayerSnap(existing, p, x, y, arrival);
        existing.army_power = p.army_power || 5000;
        existing.unitLevel = p.unitLevel || 1;
        existing.armyAlive = p.armyAlive ?? 8;
        existing.lastActive = lastActive;
        existing.hp = p.hp ?? existing.hp ?? 120;
        existing.maxHp = p.maxHp ?? existing.maxHp ?? 120;
        existing.br_hp = p.br_hp ?? existing.br_hp;
        existing.br_alive = p.br_alive ?? existing.br_alive;
        existing.kills = p.kills ?? existing.kills ?? 0;
        existing.coinsEarned = p.coinsEarned ?? existing.coinsEarned ?? 0;
        existing.armyYardLevel = p.armyYardLevel ?? existing.armyYardLevel ?? 1;
        existing.knowledgeLevel = p.knowledgeLevel ?? existing.knowledgeLevel ?? 1;
        existing.knowledgeType = p.knowledgeType ?? existing.knowledgeType ?? "economic";
        existing.equippedWeapon = p.equippedWeapon ?? existing.equippedWeapon ?? "";
        existing.heroId = p.heroId ?? existing.heroId ?? "";
        existing.weaponStarLevel = p.weaponStarLevel ?? existing.weaponStarLevel ?? 1;
        existing.weaponGemLevel = p.weaponGemLevel ?? existing.weaponGemLevel ?? 1;
        existing.repTitle = p.repTitle ?? existing.repTitle ?? "محايد";
        existing.repIcon = p.repIcon ?? existing.repIcon ?? "😐";
        existing.downed = !!p.downed;
        existing.hidden = !!p.hid;
      } else {
        const ent = w.otherPlayers.set(name, {
          username: name,
          x, y,
          targetX: x, targetY: y,
          radius: 16,
          _adaptive: true,
          _clock: createClock(REMOTE_SNAP_MS),
          army_power: p.army_power || 5000,
          unitLevel: p.unitLevel || 1,
          armyAlive: p.armyAlive ?? 8,
          lastActive,
          color: p.color || "#3a5a8a",
          hp: p.hp ?? 120,
          maxHp: p.maxHp ?? 120,
          br_hp: p.br_hp ?? 120,
          br_alive: p.br_alive ?? true,
          kills: p.kills ?? 0,
          coinsEarned: p.coinsEarned ?? 0,
          armyYardLevel: p.armyYardLevel || 1,
          knowledgeLevel: p.knowledgeLevel || 1,
          knowledgeType: p.knowledgeType || "economic",
          equippedWeapon: p.equippedWeapon || "",
          heroId: p.heroId || "",
          weaponStarLevel: p.weaponStarLevel || 1,
          weaponGemLevel: p.weaponGemLevel || 1,
          repTitle: p.repTitle || "محايد",
          repIcon: p.repIcon || "😐",
          prestigeLevel: p.prestigeLevel || 0,
          cosmetics: p.cosmetics || null,
          downed: !!p.downed,
          hidden: !!p.hid,
        }).get(name);
        ingestPlayerSnap(ent, p, x, y, arrival);
      }
    }
    for (const [name] of w.otherPlayers) {
      if (!activeUsernames.has(name)) {
        w.otherPlayers.delete(name);
      }
    }
  }

  _connectWS() {
    if (this._ws) return;
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const base = this.apiBase ? this.apiBase.replace(/^http/, "ws") : `${protocol}//${location.host}`;
    const token = (typeof window !== "undefined" && window._networkManager?.getAccessToken?.()) || "";
    const url = `${base}/ws/world?token=${encodeURIComponent(token)}`;
    this._ws = new WebSocket(url);

    this._setOfflineIndicator(false);

    this._ws.onopen = () => {
      this._wsReconnectCount = 0;
      this._researchSynced = false;
      const w = this.world;
      this.send({
        type: "join", username: this.username,
        mode: currentWorldMode(w),
        x_position: Math.floor(w?.leader?.x || 1200),
        y_position: Math.floor(w?.leader?.y || 1200),
        army_power: w?.economy ? w.economy.power : 5000,
        kills: w?.sessionStats?.kills || 0,
        coinsEarned: w?.sessionStats?.coinsEarned || 0,
        unitLevel: w?.army?.unitLevel || 1,
        armyAlive: w?.armyUnits?.filter(u => u.hp > 0).length || 0,
        hp: w?.leader ? shownHp(w.leader) : 120,
        maxHp: Math.floor(w?.leader?.maxHp || 120),
        level: w?.economy?.level || 1,
        trainingLevel: w?.army?.trainingLevel || 1,
        prestigeLevel: w?._prestige?.level || 0,
        armyYardLevel: w?.economy?.armyYardLevel || 1,
        knowledgeLevel: w?.economy?.knowledgeLevel || 1,
        knowledgeType: w?.economy?.knowledgeType || "economic",
        equippedWeapon: w?._equippedWeapon || "",
        weapons: w?.army?.weapons?.filter(ww => ww.owned).map(ww => ({ id: ww.id, starLevel: ww.starLevel || 1, gemLevel: ww.gemLevel || 1 })) || [],
        weaponStarLevel: w?._weaponStarLevel || 1,
        weaponGemLevel: w?._weaponGemLevel || 1,
        repTitle: w?._reputation ? w._reputation.getTitle().name : "محايد",
        repIcon: w?._reputation ? w._reputation.getTitle().icon : "😐",
      });
    };

    this._ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        this._handleMessage(msg);
      } catch {}
    };

    this._ws.onclose = () => {
      console.warn("[WS] قطع الاتصال، إعادة محاولة...");
      this._ws = null;
      // 🎙️ الخادم يُخرجنا من غرفة الصوت عند الانقطاع: نغلق اتصالات WebRTC والميكروفون هنا أيضًا
      // (يعود الاستماع وحده مع party_state بعد رجوع الاتصال، والمايك يبقى مكتومًا)
      if (typeof window !== "undefined") window._voiceChat?.suspend?.();
      this._wsReconnectCount = (this._wsReconnectCount || 0) + 1;
      if (this._wsReconnectCount > 10) {
        // 🛡️ كان اللاعب يبقى عالقاً بصمت تماماً هنا بلا أي رسالة أو زر — لا
        // شيء يخبره أن اللعبة توقفت عن المزامنة فعلياً. الآن رسالة صريحة تطلب
        // إعادة التحميل، مع زر لإعادة المحاولة فوراً دون الحاجة لتحديث الصفحة.
        console.warn("[WS] فشلت 10 محاولات إعادة اتصال — توقف تلقائي");
        this._setOfflineIndicator(true, { failed: true });
        return;
      }
      this._setOfflineIndicator(true, { attempt: this._wsReconnectCount });
      // 🛡️ تأخير تصاعدي (exponential backoff) بدل تأخير ثابت 2 ثانية — يقلل
      // الضغط على الخادم عند انقطاع جماعي، ومحصور بحد أقصى 20 ثانية
      const delay = Math.min(20000, 1000 * Math.pow(1.7, this._wsReconnectCount - 1));
      this._wsReconnectTimer = setTimeout(() => this._connectWS(), delay);
    };

    this._ws.onerror = () => { this._setOfflineIndicator(true); };
  }

  /** يعيد محاولة الاتصال فوراً — يُستدعى من زر "إعادة المحاولة" بعد فشل نهائي */
  retryConnection() {
    if (this._wsReconnectTimer) {
      clearTimeout(this._wsReconnectTimer);
      this._wsReconnectTimer = null;
    }
    this._wsReconnectCount = 0;
    this._connectWS();
  }

  _setOfflineIndicator(offline, { failed = false, attempt = null } = {}) {
    const el = document.getElementById("offline-indicator");
    const textEl = document.getElementById("offline-indicator-text");
    const retryBtn = document.getElementById("offline-indicator-retry");
    if (retryBtn && !retryBtn._dkBound) {
      retryBtn._dkBound = true;
      retryBtn.addEventListener("click", () => this.retryConnection());
    }
    if (!el) return;
    if (!offline) {
      el.classList.add("hidden");
      return;
    }
    el.classList.remove("hidden");
    if (textEl) {
      if (failed) {
        textEl.textContent = "⚠️ انقطع الاتصال بالخادم — أعد تحميل الصفحة أو أعد المحاولة";
      } else if (attempt) {
        textEl.textContent = `🌪️ عاصفة رملية قطعت الاتصال... جاري إعادة الاتصال (محاولة ${attempt}/10)`;
      } else {
        textEl.textContent = "🌪️ عاصفة رملية قطعت الاتصال... جاري إعادة الاتصال";
      }
    }
    if (retryBtn) {
      retryBtn.classList.toggle("hidden", !failed);
    }
  }

  _handleMessage(msg) {
    const w = this.world;
    if (!w) return;
    if (REWARD_REPLY_TYPES.has(msg.type) && msg.type !== "pve_kills_ack" && this._rewardWaits > 0) {
      this._rewardWaits--;
      if (!this._rewardWaits) for (const fn of this._rewardWaiters?.splice(0) || []) fn(true);
    }
    // 🗺️ أحداث الخريطة المشتركة (هجمات الوحوش، الصناديق، الزعيم الجماعي، القافلة)
    if (ULT_MSG_TYPES.has(msg.type)) { handleUltMessage(w, msg); return; }
    if (MAP_EVENT_TYPES.has(msg.type)) { handleMapEventMessage(w, msg); return; }
    switch (msg.type) {
      case "world_players":
        this.syncOtherPlayers(msg.list || []);
        if (w.store) w.store.set('players', msg.list || []);
        break;
      case "wpos":
        this.syncPlayerPositions(msg.p || []);
        break;
      // 🌿 الاختباء: حالتي عند الخادم، واهتزاز شجيرة يتحرك فيها مختبئ لا نراه
      case "cover_state":
        onCoverState(w, msg);
        break;
      case "cover_rustle":
        onCoverRustle(w, msg);
        break;
      case "world_monsters":
        // 🔬 أول رد بعد join: نطلب حالة البحث الموثوقة من الخادم
        if (!this._researchSynced) { this._researchSynced = true; window._researchTree?.sync?.(); }
        this.syncMonsters(msg.list || [], msg.t);
        // 🛡️ أول رسالة يرسلها الخادم بعد نجاح join فعلياً (اتصال جديد أو إعادة
        // اتصال) — نقطة موثوقة لإعادة إرسال أي أوامر تراكمت أثناء الانقطاع
        this._flushPendingQueue();
        break;
      case "mon_pos":
        if (applyMonsterPositions(w, msg.p, msg.t)) this._requestMonsterRoster();
        break;
      // 🤝 وحوش الأنماط المشتركة (غارة الذهب، الحشد التعاوني، قطاع طرق المعركة)
      case "mode_monsters":
        applyMonsterRoster(w, msg.list || [], msg.t, performance.now(), msg.k);
        break;
      case "mode_mon_pos":
        if (applyMonsterPositions(w, msg.p, msg.t, performance.now(), msg.k)) this._requestModeRoster();
        break;
      case "mode_mon_atk":
        applyMonsterAttacks(w, msg.a, msg.k);
        break;
      case "mode_mon_kill":
        applyModeKill(w, msg.k, msg.id, msg.by);
        break;
      case "monster_hit": {
        const mh = w.monsters.find(m => m.id === msg.id);
        if (mh) { mh.hp = msg.hp; mh.maxHp = msg.maxHp; }
        // 🛡️ إذا تفادى الوحش الضربة الأخيرة أو اختفى (phase)، فهو لم يمت فعلياً على الخادم —
        // لكن العميل ربما "قتله" محلياً بتفاؤل زائد؛ أعده حياً فوراً بدل انتظار مزامنة world_monsters
        if ((msg.dodged || msg.phased || msg.survived) && mh && !mh.alive) {
          mh.alive = true;
        }
        if (msg.returnDamage > 0 && w.leader) {
          w.damageHero?.(msg.returnDamage);
        }
        if (msg.abilities && msg.abilities.length > 0 && w.worldFx) {
          const mx = mh ? mh.x : (w.leader?.x || 0);
          const my = mh ? mh.y : (w.leader?.y || 0);
          for (const ab of msg.abilities) {
            let text = "", color = "#ffffff";
            switch (ab) {
              case "dodge": text = "💨 تفادى!"; color = "#4a90d9"; break;
              case "shield": text = "🛡️ درع!"; color = "#4a90d9"; break;
              case "heal": text = "💚 شفاء!"; color = "#4cd964"; break;
              case "phase": text = "👻 اختفى!"; color = "#8e44ad"; break;
              case "poison": text = "☠️ سم!"; color = "#a855f7"; break;
              case "charge": text = "💥 انقضاض!"; color = "#ff4444"; break;
              case "sandstorm": text = "🌪️ عاصفة!"; color = "#f39c12"; break;
              case "fire_breath": text = "🔥 نفس النار!"; color = "#e74c3c"; break;
              case "swoop": text = "🦅 انقضاض!"; color = "#ff6b6b"; break;
              case "stomp": text = "🗿 دكة!"; color = "#c4a35a"; break;
              case "aoe": text = "💫 هجوم شامل!"; color = "#9b59b6"; break;
              default: text = `⚡ ${ab}`; color = "#ffd700";
            }
            w.worldFx.push({ x: mx, y: my - 10, text, color, life: 1.2, maxLife: 1.2 });
          }
        }
        break;
      }
      case "monster_killed": {
        const mon = w.monsters.find(m => m.id === msg.id);
        if (mon && mon.alive) { w._spawnDeathAnim?.(mon); mon.alive = false; mon.hp = 0; mon.respawnTimer = 25; }
        if (msg.killedBy === this.username && msg.loot && w.economy) {
          const loot = msg.loot;
          // 🏜️ برستيج "قاطع طريق" (مستوى 1+): بونص ذهب من حراس القوافل تحديداً
          const caravanBonus = mon?.isCaravanGuard ? (w._prestige?.caravanGoldMultiplier || 1) : 1;
          if (loot.cash > 0) w.economy.addRaw('cash', loot.cash);
          if (loot.gold > 0) w.economy.addRaw('gold', Math.floor(loot.gold * caravanBonus));
          // 📜💎 مخطوطات وجواهر الوحش/الزعيم — يحسمها الخادم (computeMonsterReward)
          if (loot.gems > 0) w.economy.addRaw('gems', loot.gems);
          if (loot.scrolls > 0) w.economy.addRaw('scrolls', loot.scrolls);
          // 🔨 مطارق البناء من الوحش (server/logic/monsterMaterials.js)
          if (loot.hammers > 0) w.economy.addRaw('hammers', loot.hammers);
          if (loot.items && typeof window !== "undefined") window._applyServerItems?.(loot.items);
          if ((loot.scrolls > 0 || loot.hammers > 0) && mon) {
            const mat = [loot.hammers > 0 ? `+${loot.hammers} 🔨` : '', loot.scrolls > 0 ? `+${loot.scrolls} 📜` : ''].filter(Boolean).join(' ');
            w.worldFx?.push({ x: mon.x, y: mon.y - 34, text: mat, color: '#ffcf6b', life: 1.6, maxLife: 1.6 });
          }
          if (loot.gems > 0 && !msg.bossLoot && w.store) {
            w.store.set('notification', { text: `🎁 +${loot.gems} 💎`, t: Date.now() });
          }
          // الرصيد أُضيف أعلاه: العملات على الأرض للعرض، والتقاطها لا يضيف ثانية
          if (w.createDrop && mon) dropCredited(w, mon.x, mon.y, loot.cash, loot.gold);
          if (msg.bossLoot) {
            const bl = msg.bossLoot;
            celebrate('boss_kill', `🏺 +${bl.artifacts || 0}${bl.cashBonus ? ` 💰+${bl.cashBonus}` : ''}`);
            if (bl.artifacts > 0) w.economy.addRaw('artifacts', bl.artifacts);
            if (bl.desertGem > 0) w.economy.addRaw('desertGem', bl.desertGem);
            if (bl.cashBonus > 0 && w.economy.cash !== undefined) w.economy.addRaw('cash', bl.cashBonus);
            if (w.store) {
              let notifText = `🏺 حصلت على ${bl.artifacts} قطع أثرية!${bl.desertGem ? ' 💠وجوهرة الصحراء!' : ''}`;
              if (bl.cashBonus > 0) notifText += ` 💰+${bl.cashBonus}`;
              w.store.set('notification', { text: notifText, t: Date.now() });
            }
          }
          if (mon && w._onServerMonsterKilled) w._onServerMonsterKilled(mon);
          if (w._ui && w._ui.logCombat) w._ui.logCombat('kill', `⚔️ قتلت ${mon?.name || 'وحشاً'} | +${loot.cash} 💵`);
        }
        break;
      }
      case "pvp_result": {
        // ⚔️ أنا المهاجم والمعركة المرئية ما زالت تدور: نحفظ نتيجة الخادم، والمعركة
        // تنتهي بها بعد جولاتها (world-pvp-combat.js) ثم تُعاد هذه الرسالة نفسها هنا
        if (w._pvpAwait && !msg._replayed && w._pvpAwait.opponent === msg.opponent) {
          w._pvpAwait.result = msg;
          break;
        }
        // 🛡️ أنا المُدافَع عليّ: النتيجة تُعرض بعد أن تدور المعركة على شاشتي أيضًا
        if (!msg._replayed && msg.side === "defense" && w.otherPlayers?.get(msg.opponent)?._attackingMeUntil > performance.now()) {
          const replay = { ...msg, _replayed: true };
          setTimeout(() => this._handleMessage(replay), 3500);
          break;
        }
        // 🎉 احتفال النصر، ثم النتيجة الرسمية من الخادم (رصيد، عقوبة، بطاقة النتيجة)
        if (msg.won) celebrate('pvp_win', `+${msg.cashDelta || 0} 💵`);
        w._applyPvPResult?.(msg);
        break;
      }
      case "pvp_notify": {
        if (w.store) w.store.set('notification', { text: `${msg.ambush ? "🌿 كمين! " : ""}⚔️ ${msg.attacker} هاجمك بقوة ${msg.power}!`, t: Date.now() });
        // جيش المهاجم يندفع نحو جيشي على شاشتي، مع صيحة الهجوم
        const atk = w.otherPlayers?.get(msg.attacker);
        if (atk) {
          atk._attackingMeUntil = performance.now() + _ENGAGE_MEMORY_MS;
          playChargeCry(w, atk.x, atk.y);
        }
        break;
      }
      // 👋 دخول/خروج اللاعبين: للأصدقاء فقط. كان يظهر لكل لاعب في الصحراء فيغطي
      // عناوين الصفحات بإشعارات عن غرباء (ودخول الصديق له إشعار friend_online).
      case "player_left":
        if (w.store && w._friends?.friends?.some((f) => f.username === msg.username)) {
          w.store.set('notification', { text: `🚪 ${msg.username} خرج من الصحراء`, t: Date.now() });
        }
        break;
      case "player_joined":
        break;
      case "chat_history":
        if (w._onChatHistory && Array.isArray(msg.list)) w._onChatHistory(msg.list);
        break;
      case "broadcast_chat":
        if (msg.channel === "party") w._onPartyChat?.(msg);
        if (w._onChatMessage) w._onChatMessage(msg.username, msg.message, msg.channel, msg.recruit, msg);
        break;
      case "chat_failed":
        w._onChatFailed?.(msg);
        break;
      case "dm_list":
      case "dm_history":
        w._onDm?.(msg);
        break;
      case "voice_roster":
        w._onVoiceRoster?.(msg.members);
        break;
      case "tribe_help":
        // 🆘 أيقونة حمراء على الخريطة لمدة 60 ثانية عند مكان النداء
        w._tribeHelpMarker = { x: msg.x, y: msg.y, playerName: msg.playerName, expiresAt: Date.now() + 60000 };
        if (w.store) w.store.set('notification', { text: `🆘 ${msg.playerName} يطلب النجدة!`, t: Date.now() });
        if (w._onTribeHelp) w._onTribeHelp(msg.x, msg.y, msg.playerName);
        break;
      case "voice_peers":
      case "voice_peer_joined":
      case "voice_peer_left":
      case "voice_signal":
        window._voiceChat?.handle?.(msg)?.catch?.(() => {});
        break;
      case "voice_error":
        if (w.store) w.store.set('notification', { text: `🎙️ ${msg.reason || 'تعذر تشغيل الصوت'}`, t: Date.now() });
        window._voiceChat?.stop?.();
        break;
      case "coop_horde_state":
        w._activeMode?.onCoopState?.(msg);
        break;
      case "raid_allies":
        w._raidAllies = new Set(Array.isArray(msg.allies) ? msg.allies : []);
        break;
      case "raid_result":
        w._activeMode?.onRaidResult?.(msg);
        break;
      case "raid_gift":
        w._activeMode?.onRaidGift?.(msg);
        break;
      // 💚 السقوط والإنعاش لكل فريق (js/team-revive.js)
      case "raid_down_ack":
        onTeamDownAck(w, msg);
        break;
      case "raid_ally_downed":
        onAllyDowned(w, msg);
        break;
      case "raid_ally_up":
        onAllyUp(w, msg);
        break;
      case "raid_revived":
        onTeamRevived(w, msg);
        break;
      case "raid_revive_ok":
        onReviveOk(w, msg);
        break;
      case "raid_revive_failed":
        // الإنعاش التلقائي يعيد المحاولة: الرسالة مرة كل 3 ثوانٍ على الأكثر
        if (w.store && Date.now() - (w._reviveFailAt || 0) > 3000) {
          w._reviveFailAt = Date.now();
          w.store.set('notification', { text: `❌ ${msg.reason}`, t: Date.now(), scope: "map" });
        }
        break;
      case "raid_give_ok":
        w._activeMode?.onRaidGiveOk?.(msg);
        break;
      case "raid_attack_failed":
      case "raid_give_failed":
        if (w.store) w.store.set('notification', { text: msg.reason || "تعذّر", t: Date.now() });
        break;
      // ⚔️ قتلى الأنماط وإسقاطاتها من الخادم (js/world-modes.js)
      case "pve_kills_ack":
        w._handleModeKillsAck?.(msg);
        break;
      // 🧭 مكافأة «خطواتك الأولى» من الخادم
      case "village_action_response":
        if (typeof window !== "undefined") window._villageSync?.onResponse(msg);
        break;
      case "story_claim_response":
        if (typeof window !== "undefined") window._storyManager?.applyServerClaim(msg);
        break;
      case "first_step_claim_response":
        if (typeof window !== "undefined") window._firstSteps?.applyServerGrant(msg);
        break;
      // 🏆 مسابقة الأسبوع (js/ui/weekly-event-ui.js)
      case "weekly_event_state":
      case "weekly_event_ready":
      case "weekly_event_claim_response":
        if (typeof window !== "undefined") window._weeklyEventUI?.onMessage(msg);
        break;
      // 🚪 مراحل طريق البوابات (js/gate-run/progress.js)
      case "gate_run_state":
      case "gate_run_claim_response":
        onGateRunMessage(msg);
        break;
      // 🌱 حدث الأسبوع الأول (js/ui/newbie-ui.js)
      case "newbie_state":
      case "newbie_done":
      case "newbie_claim_response":
        if (typeof window !== "undefined") window._newbieUI?.onMessage(msg);
        break;
      // 🤝 مساعدة القبيلة (js/ui/help-ui.js)
      case "help_list":
      case "help_new":
      case "help_received":
      case "help_result":
        if (typeof window !== "undefined") window._helpUI?.onMessage(msg);
        break;
      // 🚩 حشد القبيلة (js/ui/rally-ui.js)
      case "rally_state":
      case "rally_open":
      case "rally_update":
      case "rally_result_ack":
      case "rally_result":
        if (typeof window !== "undefined") window._rallyUI?.onMessage(msg);
        break;
      // 🏟️ ساحة المبارزة (js/ui/arena-ui.js)
      case "arena_state":
      case "arena_result":
      case "arena_top":
        if (typeof window !== "undefined") window._arenaUI?.onMessage(msg);
        break;
      // 📬 صندوق البريد (js/ui/mailbox-ui.js)
      case "mail_state":
      case "mail_result":
      case "mail_new":
      case "mail_unread":
        if (typeof window !== "undefined") window._mailUI?.onMessage(msg);
        break;
      case "my_pid":
      case "friends_state":
      case "friend_requests_pending":
      case "friend_result":
      case "friend_request_received":
      case "friend_accepted":
      case "friend_online":
      case "player_search_result":
      case "player_card":
      case "party_mode_start":
        w._onSocial?.(msg);
        break;
      case "party_created":
        if (w._onPartyCreated) w._onPartyCreated(msg.code);
        break;
      case "party_member_joined":
        if (w._onPartyMemberJoined) w._onPartyMemberJoined(msg.username, msg.code);
        break;
      case "party_join_failed":
        if (w._onPartyJoinFailed) w._onPartyJoinFailed(msg.reason);
        break;
      case "friend_gift_state":
        w._onGiftState?.(msg);
        break;
      case "friend_gift_response":
        w._onGiftResponse?.(msg);
        break;
      case "friend_gift_received":
        w._onGiftReceived?.(msg);
        break;
      case "party_state":
        w._onPartyState?.(msg.code, msg.members, msg.looks, msg.lobby);
        window._voiceChat?.resume?.(!!msg.code)?.then?.((ok) => {
          if (ok && w.store) w.store.set('notification', { text: '🎧 عاد صوت الفريق', t: Date.now() });
        })?.catch?.(() => {});
        break;
      case "party_open_list":
        w._onPartyOpenList?.(msg.list);
        break;
      case "party_start_failed":
      case "party_recruit_failed":
        if (w.store) w.store.set('notification', { text: `⏳ ${msg.reason || "لا يمكن الآن"}`, t: Date.now() });
        break;
      case "party_invite_received":
        w._onPartyInvite?.(msg.from, msg.code);
        break;
      case "party_invite_declined":
        w._onPartyInviteDeclined?.(msg.by);
        break;
      case "party_invite_sent":
        if (w.store) w.store.set('notification', { text: `✉️ أُرسلت الدعوة إلى ${msg.to}`, t: Date.now() });
        break;
      case "party_join_asked":
        w._onPartyJoinAsked?.(msg.from, msg.count, msg.max);
        break;
      case "party_join_ask_sent":
        if (w.store) w.store.set('notification', { text: `🙋 أُرسل طلب الانضمام إلى ${msg.to}`, t: Date.now() });
        break;
      case "party_join_ask_ok":
        if (w.store) w.store.set('notification', { text: `✅ ${msg.by} قبلك في فريقه`, t: Date.now() });
        break;
      case "party_invite_failed":
        w._onPartyInviteFailed?.(msg);
        break;
      case "quick_match_failed":
        if (w.store) w.store.set('notification', { text: `❌ ${msg.reason || 'تعذّر'}`, t: Date.now() });
        break;
      case "quick_match_waiting":
        w._onQuickMatchWaiting?.(msg.mode, msg.waiting);
        break;
      case "quick_match_found":
        w._onQuickMatchFound?.(msg.mode, msg.code, msg.members);
        break;
      case "br_zone_shrink":
        if (w.mode === "battle_royale") { w.zone.radius = msg.radius; w.zone.x = msg.centerX; w.zone.y = msg.centerY; }
        break;
      case "br_bandit_spawn":
        if (w.mode === "battle_royale" && msg.bandit) w.bandits.push(msg.bandit);
        break;
      // 👑 المباراة يحسمها الخادم (server/logic/brMatch.js). كانت رسالة br_match_end من
      // أي عضو تُظهر شاشة الفوز للجميع وتطلب مكافأة لكلٍّ منهم
      case "br_player_eliminated":
      case "br_player_extracted":
      case "br_match_result":
      case "br_duel_result":
        w._onBrServerMessage?.(msg);
        break;
      case "equip_weapon_ack":
        if (msg.ok === false) {
          if (w.store) w.store.set('notification', { text: `❌ ${msg.reason || 'تعذر تجهيز السلاح'}`, t: Date.now() });
          break;
        }
        w._equippedWeapon = msg.weaponId || "";
        if (w.store) w.store.set('equippedWeapon', w._equippedWeapon);
        break;
      // 🧍 الخادم أكّد البطل المختار (لوبي الحرب ← «البطل»)
      case "set_hero_ack":
        if (msg.ok === false) {
          if (w.store) w.store.set('notification', { text: `❌ ${msg.reason || 'تعذّر تغيير البطل'}`, t: Date.now() });
          break;
        }
        w._heroId = msg.heroId || "";
        if (w.store) w.store.set('heroId', w._heroId);
        break;
      case "upgrade_army_yard_ack":
        if (w.economy) w.economy.armyYardLevel = msg.armyYardLevel;
        if (w.store) w.store.set('notification', { text: `⬆️ ساحة الجيش → المستوى ${msg.armyYardLevel} (السعة: ${msg.maxTroops})`, t: Date.now() });
        break;
      case "upgrade_knowledge_ack":
        if (w.economy) { w.economy.knowledgeLevel = msg.knowledgeLevel; w.economy.knowledgeType = msg.knowledgeType; }
        if (w.store) {
          let buffText = "";
          if (msg.defensePercent > 0) buffText += ` دفاع +${msg.defensePercent}%`;
          if (msg.moveSpeedPercent > 0) buffText += ` سرعة +${msg.moveSpeedPercent}%`;
          if (msg.resourceSpeed > 1) buffText += ` انتاج ×${msg.resourceSpeed}`;
          w.store.set('notification', { text: `⬆️ المعرفة → المستوى ${msg.knowledgeLevel}${buffText}`, t: Date.now() });
        }
        break;
      case "player_despawn":
        w.otherPlayers.delete(msg.username);
        if (w.store) w.store.set('notification', { text: `💀 ${msg.username} قُتل في PvP`, t: Date.now() });
        break;
      case "poison_tick":
        if (msg.username !== this.username) break; // سم غيري لا يظهر فوق بطلي
        if (w.leader) w.leader.hp = Math.min(w.leader.hp, msg.hp);
        if (w.worldFx) {
          w.worldFx.push({ x: w.leader?.x || 0, y: w.leader?.y || 0, text: `☠️ ${msg.damage}`, color: "#a855f7", life: 1, maxLife: 1 });
        }
        break;
      case "pos_correction":
        if (w.leader && (msg.x !== undefined || msg.y !== undefined)) {
          if (msg.x !== undefined) w.leader.x = msg.x;
          if (msg.y !== undefined) w.leader.y = msg.y;
        }
        break;
      case "error": {
        // رفض الخادم للمعركة (منطقة آمنة/تحالف/مسافة): تتوقف المعركة المرئية بلا نتيجة
        if (w._pvpAwait) w._pvpAwait.rejected = true;
        // 🛡️ رفض سيرفري (منطقة آمنة / تحالف / مسافة / تبريد). كان يُهمَل تماماً
        // فيبدو زر الهجوم بلا أثر. الخادم هو المرجع، فالرسالة تُعرض كما هي.
        const errText = typeof msg.message === "string" && msg.message.trim()
          ? msg.message.trim()
          : "❌ تعذّر تنفيذ الطلب";
        if (w.store) w.store.set('notification', { text: errText, t: Date.now() });
        if (w._ui && typeof w._ui.showNotification === "function") w._ui.showNotification(errText);
        break;
      }
      case "move_rejected":
        // يعيد الخادم آخر موقع معتمد: نعود إليه فعلاً حتى تتطابق رؤيتنا مع ما يراه الآخرون
        if (w.leader && Number.isFinite(msg.x) && Number.isFinite(msg.y)) {
          w.leader.x = msg.x;
          w.leader.y = msg.y;
          w.leader.path = null;
        }
        // 🛡️ تهدئة الإشعار (مرة كل 4 ثوانٍ كحد أقصى) حتى لا يغرق الشاشة أثناء التذبذب
        if (w.store && Date.now() - (this._lastMoveRejectToastAt || 0) > 4000) {
          this._lastMoveRejectToastAt = Date.now();
          w.store.set('notification', { text: '🌪️ تأخر بالاتصال — أُعيد موقعك لآخر نقطة موثوقة', t: Date.now() });
        }
        break;
      case "world_drops":
        if (w._onWorldDrops && msg.list) w._onWorldDrops(msg.list);
        break;
      case "claim_gift_ack":
        if (msg.claimed && msg.reward) {
          if (w.economy) {
            w.economy.gems += msg.reward.gems || 0;
            w.economy.gold += msg.reward.gold || 0;
            w.economy.hammers += msg.reward.hammers || 0;
            w.economy.scrolls += msg.reward.scrolls || 0;
          }
          if (w.store) w.store.set('notification', { text: `🎁 حصلت على ${msg.reward.gold} 💵 ${msg.reward.gems} 💎`, t: Date.now() });
        } else if (!msg.claimed && w.store) {
          const mins = Math.floor((msg.remainingMs || 0) / 60000);
          w.store.set('notification', { text: `⏳ باقي ${mins} دقيقة للصندوق القادم`, t: Date.now() });
        }
        break;
      case "weapon_upgrade_ack":
        if (msg.ok) {
          w._weaponStarLevel = msg.starLevel;
          w._weaponGemLevel = msg.gemLevel;
          if (w.army && w.army.weapons) {
            const existing = w.army.weapons.find(x => x.id === msg.weaponId);
            if (existing) {
              existing.owned = true;
              existing.level = msg.level;
              existing.starLevel = msg.starLevel;
              existing.gemLevel = msg.gemLevel;
            }
          }
          if (msg.balances && w.economy?.resources) {
            for (const k of ["cash", "gems", "artifacts", "desertGem"]) {
              if (Number.isFinite(msg.balances[k])) w.economy.resources[k] = msg.balances[k];
            }
          }
          if (w.store) w.store.set('notification', { text: `⬆️ السلاح → المستوى ${msg.level} ⭐ (${msg.damageMult ? 'ضرر ×'+msg.damageMult.toFixed(2) : ''}) ${ultUpgradeText(msg.weaponId, msg.level)}`.trim(), t: Date.now() });
          if (w._onWeaponUpgraded) w._onWeaponUpgraded(msg);
          if (this._onWeaponUpgraded) this._onWeaponUpgraded(msg);
        } else if (w.store) {
          w.store.set('notification', { text: `❌ ${msg.reason}`, t: Date.now() });
        }
        break;
      case "weapon_glow": {
        const target = w.otherPlayers.get(msg.username);
        if (target) { target._glowActive = true; target._glowTime = Date.now(); target._glowStarLevel = msg.starLevel; target._glowColor = msg.color; }
        break;
      }
      case "upgrade_building_ack":
        if (msg.ok) {
          if (w.economy) {
            if (!w.economy.buildings) w.economy.buildings = {};
            w.economy.buildings[msg.buildingId] = msg.newLevel;
          }
          // 🏛️ مزامنة مدير مباني المملكة (القوة + خزانة الموارد)
          if (window._kingdomBuildings) window._kingdomBuildings.onAck(msg);
          if (w._onBuildingUpgraded) w._onBuildingUpgraded(msg);
          if (w.store) w.store.set('notification', { text: `🏛️ ${msg.buildingId || ""} → المستوى ${msg.newLevel}`, t: Date.now() });
        } else if (w.store) {
          w.store.set('notification', { text: `❌ ${msg.reason}`, t: Date.now() });
        }
        break;
      case "research_state": {
        // 🔬 الخادم هو المرجع في البحث: مستوياته والبحث الجاري ووقت انتهائه
        const rt = window._researchTree;
        if (!rt) break;
        const before = JSON.stringify(rt.research);
        const r = rt.applyServerState(msg);
        if (w.economy) w.economy.research = { ...rt.research };
        if (r.rejected && w.store) w.store.set('notification', { text: `❌ ${r.reason || "رفض الخادم البحث"}`, t: Date.now() });
        if (w._onResearchState) w._onResearchState(msg, before !== JSON.stringify(rt.research));
        break;
      }
      // ==================== 🏜️ رسائل الحرب القبلية ====================
      case "war_declared":
        if (w.store) w.store.set('notification', { text: `⚔️ ${msg.attacker} أعلنت الغزوة على ${msg.defender}!`, t: Date.now() });
        if (w._onWarEvent) w._onWarEvent("war_declared", msg);
        break;
      case "war_battle_result":
        if (w.store) w.store.set('notification', { text: `⚔️ ${msg.winner} انتصر على ${msg.loser} وغنم ${msg.loot} 🪙`, t: Date.now() });
        if (w._onWarEvent) w._onWarEvent("war_battle_result", msg);
        break;
      case "war_ended":
        if (w.store) w.store.set('notification', { text: msg.winner !== "تعادل" ? `🏆 ${msg.winner} انتصرت في الحرب القبلية!` : `🤝 الحرب انتهت بالتعادل`, t: Date.now() });
        if (w._onWarEvent) w._onWarEvent("war_ended", msg);
        break;
      case "war_response":
        if (w._onWarResponse) w._onWarResponse(msg.requestType, msg);
        break;
      // ==================== 🏜️ رسائل التحالف/القبيلة ====================
      case "alliance_response":
        if (w._onAllianceResponse) w._onAllianceResponse(msg.requestType, msg);
        break;
      case "alliance_join_requested":
        if (w.store) w.store.set('notification', { text: `🤝 ${msg.username} يطلب الانضمام لقبيلتك`, t: Date.now() });
        if (w._onAllianceEvent) w._onAllianceEvent("alliance_join_requested", msg);
        break;
      case "alliance_request_approved":
        if (w.store) w.store.set('notification', { text: `✅ تمت الموافقة على انضمامك للقبيلة!`, t: Date.now() });
        if (w._onAllianceEvent) w._onAllianceEvent("alliance_request_approved", msg);
        break;
      case "alliance_request_rejected":
        if (w.store) w.store.set('notification', { text: `❌ رُفض طلب انضمامك للقبيلة`, t: Date.now() });
        if (w._onAllianceEvent) w._onAllianceEvent("alliance_request_rejected", msg);
        break;
      case "alliance_kicked":
        if (w.store) w.store.set('notification', { text: `🚪 تم طردك من القبيلة`, t: Date.now() });
        if (w._onAllianceEvent) w._onAllianceEvent("alliance_kicked", msg);
        break;
      case "alliance_roster_updated":
        if (w._onAllianceEvent) w._onAllianceEvent("alliance_roster_updated", msg);
        break;
      // ==================== 🐫 رسائل القوافل ====================
      case "caravan_spawn":
        w._activeCaravan = { id: msg.id, x: msg.x, y: msg.y, toX: msg.toX, toY: msg.toY, gold: msg.gold, hp: msg.maxHp || 0, maxHp: msg.maxHp || 0, escorts: 0, raiders: 0 };
        if (w.store && !w._activeMode && w.mode !== "battle_royale") w.store.set('notification', { text: `🐫 قافلة ذهب ظهرت! رافقها ضد قطاع الطرق، أو اغزُ حراسها`, t: Date.now() });
        break;
      case "caravan_despawn":
        if (w._activeCaravan && w._activeCaravan.id === msg.id) {
          const near = !w._activeMode && w.mode !== "battle_royale" && w.leader && Math.hypot((w._activeCaravan.x || 0) - w.leader.x, (w._activeCaravan.y || 0) - w.leader.y) < 700;
          if (near && w.store && msg.reason === "lost") w.store.set('notification', { text: `💀 قطاع الطرق نهبوا القافلة`, t: Date.now() });
          if (near && w.store && msg.reason === "killed") w.store.set('notification', { text: `🗡️ سقط حراس القافلة… نُهبت`, t: Date.now() });
          w._activeCaravan = null;
        }
        break;
      // ==================== 🏆 مزاد الجمعة الأسطوري ====================
      case "auction_start":
        w._activeAuction = {
          itemId: msg.itemId, name: msg.name, icon: msg.icon,
          currentBid: msg.startingBid, currentBidder: null, endsAt: msg.endsAt,
        };
        if (w.store) w.store.set('notification', { text: `🏆 مزاد الجمعة بدأ! ${msg.icon} ${msg.name}`, t: Date.now() });
        break;
      case "auction_bid":
        if (w._activeAuction && w._activeAuction.itemId === msg.itemId) {
          w._activeAuction.currentBid = msg.currentBid;
          w._activeAuction.currentBidder = msg.currentBidder;
          w._activeAuction.endsAt = msg.endsAt;
        }
        break;
      case "auction_end":
        if (w._activeAuction && w._activeAuction.itemId === msg.itemId) {
          if (w.store) {
            const text = msg.winner
              ? `🏆 فاز ${msg.winner} بـ ${msg.icon} ${msg.name} مقابل ${msg.finalBid} 🪙!`
              : `🏆 انتهى مزاد ${msg.icon} ${msg.name} بلا فائز`;
            w.store.set('notification', { text, t: Date.now() });
          }
          w._activeAuction = null;
        }
        break;
      case "auction_bid_response":
        if (w._onAuctionBidResponse) w._onAuctionBidResponse(msg);
        break;
      case "auction_ticket_buy_response":
        if (w._onAuctionTicketBuyResponse) w._onAuctionTicketBuyResponse(msg);
        break;
      case "auction_ticket_autoopen":
        // 🎫 دخول تلقائي لحامل التذكرة — راحة فقط، لا يمنح أفضلية في المزايدة نفسها
        if (w._onAuctionTicketAutoOpen) w._onAuctionTicketAutoOpen();
        break;
      // ==================== 🏅 لوحة الشرف الحية ====================
      case "leaderboard_update":
        w._liveLeaderboard = { richestTrader: msg.richestTrader, banditSlayer: msg.banditSlayer, topAlliance: msg.topAlliance, updatedAt: msg.updatedAt };
        break;
      // ==================== 💀 صندوق الموت ====================
      case "death_crate_spawn":
        if (!w._activeCrates) w._activeCrates = new Map();
        w._activeCrates.set(msg.id, { id: msg.id, x: msg.x, y: msg.y, goldLost: msg.goldLost, ownerId: msg.ownerId, expiresAt: msg.expiresAt });
        if (w.store) w.store.set('notification', { text: `💰 صندوق ذهب سقط في الصحراء! ${msg.goldLost} 🪙`, t: Date.now() });
        break;
      case "death_crate_despawn":
        if (w._activeCrates) w._activeCrates.delete(msg.id);
        break;
      case "death_crate_claim_response":
        if (w._onDeathCrateClaimResponse) w._onDeathCrateClaimResponse(msg);
        break;
      case "player_died_response":
        if (w._onPlayerDiedResponse) w._onPlayerDiedResponse(msg);
        break;
      case "crate_insure_response":
        if (w._onCrateInsureResponse) w._onCrateInsureResponse(msg);
        break;
      // ==================== 🎨 متجر المظاهر ====================
      case "cosmetic_purchase_response":
        if (w._onCosmeticPurchaseResponse) w._onCosmeticPurchaseResponse(msg);
        break;
      case "cosmetic_equip_response":
        if (msg.ok && msg.cosmetics) w._myCosmetics = msg.cosmetics;
        if (w._onCosmeticEquipResponse) w._onCosmeticEquipResponse(msg);
        break;
      // ==================== 🏛️ رحلة الشيخ (Season Pass) ====================
      case "season_pass_state":
        if (w._onSeasonPassState) w._onSeasonPassState(msg.seasonKey, msg.premiumUnlocked);
        break;
      case "season_pass_unlock_response":
        if (w._onSeasonPassUnlockResponse) w._onSeasonPassUnlockResponse(msg);
        if (typeof window !== "undefined") window._retentionUI?.onMessage(msg);
        break;
      // ==================== 🎟️🐉⚔️📖🎭 مركز الأحداث ====================
      case "retention_summary":
      case "season_pass_full":
      case "season_pass_claim_response":
      case "season_pass_tier_up":
      case "world_boss_state":
      case "world_boss_attack_response":
      case "world_boss_update":
      case "world_boss_defeated":
      case "world_boss_claim_response":
      case "tribe_war_state":
      case "tribe_war_claim_response":
      case "album_state":
      case "album_claim_response":
      case "album_discovered":
      case "wardrobe_state":
      case "cosmetic_unlocked":
      case "daily_quests_state":
      case "daily_quests_claim_response":
      case "daily_quests_done":
      case "legacy_reward_granted":
        if (typeof window !== "undefined") window._retentionUI?.onMessage(msg);
        break;
      // ==================== 🏛️ مجلس الشيوخ (Daily Login) ====================
      case "daily_login_state_sync":
        if (w._onDailyLoginStateSync) w._onDailyLoginStateSync(msg);
        break;
      case "daily_login_claim_response":
        if (window._dailyLoginRef) window._dailyLoginRef._handleClaimResponse(msg);
        break;
      // ==================== 🏆 مكافآت المعركة الملكية ====================
      case "br_match_start":
        if (msg.matchId) w._activeBrMatchId = msg.matchId;
        w._setBrCount?.(msg);
        w._syncBrClock?.(msg);
        break;
      case "br_claim_reward_response":
        if (w._handleBRRewardResponse) w._handleBRRewardResponse(msg);
        break;
      // ==================== 🛡️ مكافآت أوضاع PvE (Horde/Cave/Extraction) ====================
      case "mode_challenge_claim_response":
        if (w._handleChallengeResponse) w._handleChallengeResponse(msg);
        break;
      case "chest_open_response":
        if (w._handleChestResponse) w._handleChestResponse(msg);
        break;
      case "pve_claim_reward_response":
        if (w._handlePveRewardResponse) w._handlePveRewardResponse(msg);
        break;
      case "alliance_raid_claim_reward_response":
        if (window._allianceManager?._handleRaidRewardResponse) {
          window._allianceManager._handleRaidRewardResponse(msg);
        }
        break;
      case "achievement_claim_reward_response":
        if (window._achievements?._handleClaimResponse) {
          window._achievements._handleClaimResponse(msg);
        }
        break;
      case "achievements_claimed_sync":
        if (window._achievements?.syncClaimed) window._achievements.syncClaimed(msg.ids);
        break;
      // ==================== 🏜️ العاصفة الرملية العالمية ====================
      // 🕰️ ساعة الخادم: الليل والنهار والعاصفة تُحسب منها (js/world-clock.js)
      case "world_clock":
        syncWorldClock(msg.now);
        break;
      case "sandstorm_warning":
        syncWorldClock(msg.now);
        if (w.store) w.store.set('notification', { text: `🏜️ عاصفة رملية قادمة! احتموا!`, t: Date.now(), scope: "map" });
        break;
      case "sandstorm_start":
        syncWorldClock(msg.now);
        if (w.store) w.store.set('notification', { text: `🏜️ العاصفة الرملية بدأت! لا يُرى البعيد، والوحوش تعود أسرع`, t: Date.now(), scope: "map" });
        break;
      case "sandstorm_end":
        if (w.store) w.store.set('notification', { text: `☀️ انتهت العاصفة الرملية`, t: Date.now(), scope: "map" });
        break;
      // ==================== 🏪 رسائل السوق ====================
      case "market_listing_new":
      case "market_listing_sold":
      case "market_listing_removed":
      case "market_listings_sync":
      case "market_list_response":
      case "market_buy_response":
      case "market_remove_response":
      // 🔄 رد التبادل لم يكن يُمرَّر للسوق: الخادم يصرف والواجهة لا تتغير أبدًا
      case "market_convert_response":
      case "market_sale_earned":
      case "market_sell_npc_response":
      case "market_goldpack_info_response":
      case "market_goldpack_buy_response":
        if (window._tradeMarket) window._tradeMarket.handleNetMessage(msg);
        break;
    }
  }
}
