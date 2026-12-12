const ALLIANCE_TIERS = [
  { level: 1, name: "قبيلة", cost: 100, damageBonus: 2, defenseBonus: 1, incomeMult: 1.1 },
  { level: 2, name: "عشيرة", cost: 200, damageBonus: 5, defenseBonus: 2, incomeMult: 1.2 },
  { level: 3, name: "قبيلة عظمى", cost: 400, damageBonus: 10, defenseBonus: 4, incomeMult: 1.3 },
  { level: 4, name: "إمبراطورية", cost: 800, damageBonus: 20, defenseBonus: 8, incomeMult: 1.5 },
];

// 🎯 غارات التحالف: مستويات مختلفة من الغارات التعاونية
// ⚖️ يطابق ALLIANCE_RAID_REWARDS في server/logic/pveModeRewards.js (الخادم يمنح ويتحقق من القوة)
const ALLIANCE_RAIDS = [
  // 💪 powerReq على مقياس القوة الموحدة (لاعب جديد ≈ 5,700) — كانت 15K/50K/200K
  // فوق أقصى قوة ممكنة في المقياس القديم (≈ 4,200) فلا تُفتح الغارات 2-4 أبدًا
  { level: 1, name: "غارة الواحة", bossId: "wadi_boss", powerReq: 6000, reward: { cash: 5000, gold: 500, gems: 10 } },
  { level: 2, name: "غارة الأطلال", bossId: "palace_boss", powerReq: 60000, reward: { cash: 20000, gold: 2000, gems: 20 } },
  { level: 3, name: "غارة الجبل", bossId: "mountain_boss", powerReq: 300000, reward: { cash: 75000, gold: 7500, gems: 35, artifacts: 10 } },
  { level: 4, name: "غارة العرش", bossId: "final_boss", powerReq: 800000, reward: { cash: 250000, gold: 25000, gems: 50, artifacts: 50, desertGem: 3 } },
];

export { ALLIANCE_RAIDS };

const TRIBAL_RANKS = [
  { id: "shaykh",   name: "شيخ القبيلة", icon: "⚜️", authority: 3 },
  { id: "warrior",  name: "محارب",       icon: "🗡️", authority: 2 },
  { id: "member",   name: "عضو",         icon: "🤝",           authority: 1 },
  { id: "novice",   name: "مستجِدّ",     icon: "🏜️",           authority: 0 },
];

/**
 * 🏜️ مدير التحالف — Alliance Manager (Client)
 * التحالف الحقيقي (الاسم/الأعضاء/الرتب/الخزينة/المستوى) بياناته موثوقة من
 * الخادم فقط — يُدار عبر server/logic/allianceManager.js. هذا الصنف يرسل
 * أوامر عبر WebSocket ويعكس آخر حالة يبثّها الخادم (مثل WarManager تماماً).
 * نظام الغارات (raids) وحده يبقى محلياً بالكامل — تجربة PvE فردية فوق مفهوم
 * التحالف، ليست حالة مشتركة تحتاج مزامنة.
 */
export class AllianceManager {
  constructor(economy, netSync = null) {
    this.economy = economy;
    this.netSync = netSync;
    this._onChanged = null;
    this._raidCooldown = 0; // تايمر الغارة بالثواني
    this._raidActive = false;
    this._raidBoss = null;
    this._onRaidStateChange = null;

    // 🏜️ حالة التحالف الحقيقي — منسوخة من آخر بث للخادم، وليست محلية
    this._myName = "";           // اسم اللاعب الحالي (يُضبط من main.js)
    this._alliance = null;       // { id, name, banner, level, treasury, memberCount, tribePower, members, pendingRequests }
    this._searchResults = [];
    this._pendingJoinRequestTo = null; // allianceId تم إرسال طلب انضمام له وننتظر رداً

    // callbacks اختيارية للواجهة
    this.onAllianceUpdated = null;   // (alliance|null) => void
    this.onSearchResults = null;     // (results) => void
    this.onJoinRequestReceived = null; // (msg) => void — للشيخ فقط
    this.onActionError = null;       // (reason) => void
    this._onContributeSuccess = null; // (contributionCount) => void — لمهام التحالف
    this._onClaimMissionResponse = null; // (msg: {ok, missionId?, granted?, reason?}) => void
  }

  setMyName(name) { this._myName = name; }

  // ==================== ربط مع NetworkSync (نفس نمط WarManager) ====================
  attachToWorld(world) {
    world._onAllianceEvent = (eventType, msg) => this._handleAllianceEvent(eventType, msg);
    world._onAllianceResponse = (requestType, msg) => this._handleAllianceResponse(requestType, msg);
    // عند أول اتصال ناجح، اطلب حالة تحالفي الحالية من الخادم
    this.requestMine();
  }

  _send(msg) {
    if (!this.netSync) return false;
    const ws = this.netSync._ws;
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }

  // ==================== أوامر الخادم ====================

  requestMine() { return this._send({ type: "alliance_get_mine" }); }
  search(query) { return this._send({ type: "alliance_search", query }); }
  create(name, banner) { return this._send({ type: "alliance_create", name, banner }); }
  requestJoin(allianceId) {
    this._pendingJoinRequestTo = allianceId;
    return this._send({ type: "alliance_request_join", allianceId });
  }
  approveRequest(username) {
    if (!this._alliance) return false;
    return this._send({ type: "alliance_approve_request", allianceId: this._alliance.id, username });
  }
  rejectRequest(username) {
    if (!this._alliance) return false;
    return this._send({ type: "alliance_reject_request", allianceId: this._alliance.id, username });
  }
  promoteMember(username) {
    if (!this._alliance) return false;
    return this._send({ type: "alliance_promote", allianceId: this._alliance.id, username });
  }
  demoteMember(username) {
    if (!this._alliance) return false;
    return this._send({ type: "alliance_demote", allianceId: this._alliance.id, username });
  }
  kickMember(username) {
    if (!this._alliance) return false;
    return this._send({ type: "alliance_kick", allianceId: this._alliance.id, username });
  }
  leaveAlliance() { return this._send({ type: "alliance_leave" }); }
  contribute(amount) {
    if (!this._alliance) return false;
    return this._send({ type: "alliance_contribute", allianceId: this._alliance.id, amount });
  }
  upgradeFromTreasury(useTreasuryFirst = true) {
    if (!this._alliance) return false;
    return this._send({ type: "alliance_upgrade", allianceId: this._alliance.id, useTreasuryFirst });
  }
  upgrade() { return this.upgradeFromTreasury(false); }
  /** يرسل طلب استلام مكافأة مهمة تحالف — الموارد لا تُطبَّق هنا إطلاقاً،
   *  فقط بعد تأكيد الخادم (نفس نمط achievements.js claim()). */
  claimMission(missionId) {
    return this._send({ type: "alliance_claim_mission", missionId });
  }

  // ==================== استقبال أحداث الخادم ====================

  _handleAllianceEvent(eventType, msg) {
    switch (eventType) {
      case "alliance_join_requested":
        if (this.onJoinRequestReceived) this.onJoinRequestReceived(msg);
        this.requestMine(); // حدّث قائمة الطلبات المعلّقة
        break;
      case "alliance_request_approved":
        this._pendingJoinRequestTo = null;
        this.requestMine();
        break;
      case "alliance_request_rejected":
        this._pendingJoinRequestTo = null;
        break;
      case "alliance_kicked":
        this._alliance = null;
        if (this.onAllianceUpdated) this.onAllianceUpdated(null);
        break;
      case "alliance_roster_updated":
        this._alliance = msg.alliance;
        if (this.onAllianceUpdated) this.onAllianceUpdated(this._alliance);
        if (this._onChanged) this._onChanged(this.level);
        break;
    }
  }

  _handleAllianceResponse(requestType, msg) {
    switch (requestType) {
      case "alliance_get_mine":
        this._alliance = msg.alliance || null;
        if (this.onAllianceUpdated) this.onAllianceUpdated(this._alliance);
        if (this._onChanged) this._onChanged(this.level);
        break;
      case "alliance_search":
        this._searchResults = msg.results || [];
        if (this.onSearchResults) this.onSearchResults(this._searchResults);
        break;
      case "alliance_create":
        if (msg.ok) {
          this._alliance = msg.alliance;
          if (this.onAllianceUpdated) this.onAllianceUpdated(this._alliance);
        } else if (this.onActionError) {
          this.onActionError(msg.reason);
        }
        break;
      case "alliance_request_join":
        if (!msg.ok) {
          this._pendingJoinRequestTo = null;
          if (this.onActionError) this.onActionError(msg.reason);
        }
        break;
      case "alliance_contribute":
        if (msg.ok) {
          this.requestMine();
          // 🛡️ contributionCount من الخادم فقط (member.contributionCount في
          // allianceManager.js) — يغذّي مهمة تحالف "مساعدة الحلفاء" الحقيقية.
          if (this._onContributeSuccess) this._onContributeSuccess(msg.contributionCount || 0);
        } else if (this.onActionError) {
          this.onActionError(msg.reason);
        }
        break;
      case "alliance_claim_mission":
        if (this._onClaimMissionResponse) this._onClaimMissionResponse(msg);
        break;
      case "alliance_approve_request":
      case "alliance_reject_request":
      case "alliance_promote":
      case "alliance_demote":
      case "alliance_kick":
      case "alliance_upgrade":
        if (msg.ok) {
          this.requestMine();
        } else if (this.onActionError) {
          this.onActionError(msg.reason);
        }
        break;
      case "alliance_leave":
        if (msg.ok) {
          this._alliance = null;
          this._pendingJoinRequestTo = null;
          if (this.onAllianceUpdated) this.onAllianceUpdated(null);
        } else if (this.onActionError) {
          this.onActionError(msg.reason);
        }
        break;
    }
  }

  // ==================== حالة التحالف (من الخادم) ====================

  get tribeName()  { return this._alliance?.name  || ""; }
  get tribeBanner(){ return this._alliance?.banner || "🏕️"; }
  get members()    { return this._alliance?.members || []; }
  get pendingRequests() { return this._alliance?.pendingRequests || []; }
  get treasury()   { return this._alliance?.treasury || 0; }
  get level()      { return this._alliance?.level || 0; }
  get allianceId() { return this._alliance?.id || ""; }
  get hasPendingJoinRequest() { return !!this._pendingJoinRequestTo; }
  get searchResults() { return this._searchResults; }

  get TRIBAL_RANKS() { return TRIBAL_RANKS; }
  getRank(rankId) { return TRIBAL_RANKS.find(r => r.id === rankId) || TRIBAL_RANKS[3]; }
  getMyRank() {
    const me = this.members.find(m => m.username === this._myName);
    return me ? this.getRank(me.rank) : null;
  }
  getMemberCount() { return this.members.length; }
  get tribePower() { return this._alliance?.tribePower || 0; }

  get currentTier() { return ALLIANCE_TIERS[this.level] || null; }
  get maxLevel() { return ALLIANCE_TIERS.length; }
  get nextTier() { return ALLIANCE_TIERS[this.level + 1] || null; }
  get upgradeCost() {
    const t = ALLIANCE_TIERS[this.level];
    return t ? t.cost : 0;
  }
  get damageBonus() {
    let total = 0;
    for (let i = 0; i < this.level; i++) total += ALLIANCE_TIERS[i].damageBonus;
    return total;
  }
  get defenseBonus() {
    let total = 0;
    for (let i = 0; i < this.level; i++) total += ALLIANCE_TIERS[i].defenseBonus;
    return total;
  }
  get incomeMult() {
    if (this.level === 0) return 1;
    return ALLIANCE_TIERS[this.level - 1].incomeMult;
  }
  get tierName() {
    // 🛡️ كان يعرض "—" فقط للاعب بلا تحالف — غير مفهوم قبل قراءة بقية الشاشة
    if (this.level === 0) return "بلا تحالف بعد";
    return ALLIANCE_TIERS[this.level - 1].name;
  }
  canUpgrade() {
    if (!this._alliance || this.level >= this.maxLevel) return false;
    return true; // التحقق الفعلي من التكلفة يقع على الخادم عند الإرسال
  }

  getState() {
    return {
      level: this.level,
      tierName: this.tierName,
      tribeName: this.tribeName,
      tribeBanner: this.tribeBanner,
      damageBonus: this.damageBonus,
      defenseBonus: this.defenseBonus,
      incomeMult: this.incomeMult,
      upgradeCost: this.upgradeCost,
      maxLevel: this.maxLevel,
      canUpgrade: this.canUpgrade(),
      treasury: this.treasury,
      memberCount: this.getMemberCount(),
      tribePower: this.tribePower,
      myRank: this.getMyRank(),
      members: this.members,
      pendingRequests: this.pendingRequests,
      hasPendingJoinRequest: this.hasPendingJoinRequest,
      searchResults: this._searchResults,
    };
  }

  // loadState لم تعد ذات معنى — المستوى يأتي من سجل التحالف على الخادم،
  // مُبقاة بلا تأثير للتوافق مع أي كود قديم قد يستدعيها
  loadState(_level) {}

  // ==================== 🎯 نظام غارات التحالف (محلي بالكامل — PvE فردي) ====================

  get availableRaids() {
    return ALLIANCE_RAIDS.filter(r => r.level <= this.level + 1 && this.economy.power >= r.powerReq);
  }

  get nextRaid() {
    if (this.level === 0) return null;
    return ALLIANCE_RAIDS.find(r => r.level <= this.level && r.level > 0) || null;
  }

  startRaid(raidIndex) {
    if (this._raidActive) return false;
    if (this._raidCooldown > 0) return false;
    const raid = ALLIANCE_RAIDS[raidIndex];
    if (!raid) return false;
    if (raid.level > this.level + 1) return false;
    if (this.economy.power < raid.powerReq) return false;

    this._raidActive = true;
    // ⚖️ صحة الزعيم نسبة إلى قوة اللاعب (50% = 25 ضربة بضرر 2%) — كانت
    // powerReq×2: 10,000 صحة لغارة الواحة = ~100 ضربة للاعب الجديد
    // 🎫 تذكرة الساحة: الغارة التالية بزعيم أضعف 25% (تُستهلك مرة واحدة)
    const ticketMult = this.economy.arenaTicketReady ? 0.75 : 1;
    if (this.economy.arenaTicketReady) this.economy.arenaTicketReady = false;
    const bossHp = Math.max(2000, Math.floor(this.economy.power * 0.5 * ticketMult));
    this._raidBoss = {
      name: raid.name,
      hp: bossHp,
      maxHp: bossHp,
      damage: Math.floor(raid.powerReq * 0.01),
      alive: true,
      raidIndex,
    };
    if (this._onRaidStateChange) this._onRaidStateChange(this._raidBoss);
    return true;
  }

  get raidCooldown() {
    return this._raidCooldown;
  }

  get isRaidActive() {
    return this._raidActive;
  }

  dealRaidDamage() {
    if (!this._raidActive || !this._raidBoss || !this._raidBoss.alive) return 0;
    const dmg = Math.floor(this.economy.power * 0.02) + this.damageBonus;
    this._raidBoss.hp -= dmg;
    if (this._raidBoss.hp <= 0) {
      this._raidBoss.hp = 0;
      this._raidBoss.alive = false;
      this._completeRaid();
    }
    if (this._onRaidStateChange) this._onRaidStateChange(this._raidBoss);
    return dmg;
  }

  _completeRaid() {
    const raid = ALLIANCE_RAIDS[this._raidBoss.raidIndex];
    if (!raid) return;
    // 🛡️ المكافأة تُطلب من الخادم (جدول ثابت حسب raidLevel + حد أقصى يومي)
    // بدل تطبيقها محلياً مباشرة — كان يمكن استدعاء _completeRaid() من console
    // المتصفح مباشرة بلا أي قتال فعلي لمنح حتى 250,000 cash فوراً. انظر
    // server/logic/pveModeRewards.js
    if (this.netSync) {
      this.netSync.send({ type: "alliance_raid_claim_reward", raidLevel: raid.level });
    }
    this._raidActive = false;
    this._raidCooldown = 3600; // 1 ساعة تبريد
    this._raidBoss = null;
    if (this._onRaidStateChange) this._onRaidStateChange(null);
    if (this._onChanged) this._onChanged(this.level);
  }

  /** يُستدعى من handleNetMessage عند وصول alliance_raid_claim_reward_response —
   *  الموارد الفعلية تُضاف فقط بعد تأكيد الخادم */
  _handleRaidRewardResponse(msg) {
    if (!msg.ok || !msg.granted) {
      if (msg.reason === "daily_cap_reached" && this._onActionError) {
        this._onActionError("بلغت الحد الأقصى اليومي لمكافآت الغارات");
      }
      return;
    }
    for (const [res, amt] of Object.entries(msg.granted)) {
      if (this.economy.resources[res] !== undefined) {
        this.economy.addRaw(res, amt);
      }
    }
  }

  tickRaidCooldown(dt) {
    if (this._raidCooldown > 0) {
      this._raidCooldown -= dt;
      if (this._raidCooldown < 0) this._raidCooldown = 0;
    }
  }

  cancelRaid() {
    this._raidActive = false;
    this._raidBoss = null;
    this._raidCooldown = 300; // 5 دقائق تبريد للإلغاء
    if (this._onRaidStateChange) this._onRaidStateChange(null);
  }
}
