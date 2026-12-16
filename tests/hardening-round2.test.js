import { describe, it, expect, beforeEach } from 'vitest';
import {
  validateArmyPowerChange,
  validateResourceDelta,
} from '../server/validation/player.js';
import { computeServerOfflineRewards } from '../server/logic/offlineRewards.js';
import { createWarManager } from '../server/logic/warManager.js';
import { createBattleRoyaleRewards } from '../server/logic/battleRoyaleRewards.js';

// ═══════════════════════════════════════════════════════════════════
// 🔒 جولة تحصين ثانية — اختبارات انحدار للأخطاء التي كشفتها المراجعة:
//   1) ادعاء army_power ضخم في حفظة واحدة
//   2) تسميم نافذة معدل الموارد عبر last_active القادم من العميل
//   3) دخل غياب الواحات بمفاتيح لا تطابق المعرّفات
//   4) حجز نشر الجيش لقائد غير متصل (قوة صفرية) قبل التحقق
//   5) تكرار مكافأة BR بمعرّف مباراة مُرسل من العميل
// ═══════════════════════════════════════════════════════════════════

describe('🛡️ سقف نمو القوة (validateArmyPowerChange)', () => {
  const existing = (over = {}) => ({ army_power: 5000, updatedAt: Date.now() - 5000, ...over });

  it('يرفض قفزة خيالية في حفظة واحدة', () => {
    const r = validateArmyPowerChange(existing(), { army_power: 1e15 }, 5);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/army_power jump/);
  });

  it('يقبل نمواً معقولاً (قفزة ترقية/سلاح)', () => {
    const r = validateArmyPowerChange(existing(), { army_power: 5000 + 40000 }, 5);
    expect(r.ok).toBe(true);
  });

  it('يقبل الانخفاض دائماً (عقوبة PvP / إعادة توزيع)', () => {
    const r = validateArmyPowerChange(existing({ army_power: 90000 }), { army_power: 1000 }, 5);
    expect(r.ok).toBe(true);
  });

  it('يحدّ النمو بمرور الوقت بدل السماح بسقف مفتوح', () => {
    const base = existing({ army_power: 5000 });
    const oneSecond = validateArmyPowerChange(base, { army_power: 5000 + 200000 }, 1);
    const oneHour = validateArmyPowerChange(base, { army_power: 5000 + 200000 }, 3600);
    expect(oneSecond.ok).toBe(false);
    expect(oneHour.ok).toBe(true);
  });

  it('يتجاهل الحفظات التي لا تحمل army_power', () => {
    expect(validateArmyPowerChange(existing(), { cash: 10 }, 5).ok).toBe(true);
  });
});

describe('🛡️ نافذة معدل الموارد لا تُسمَّم من العميل (validateResourceDelta)', () => {
  const now = Date.now();

  it('يرفض كسباً ضخماً حين يحاول العميل تصغير last_active', () => {
    const existing = { cash: 100, updatedAt: now - 5000, last_active: 1 };
    const r = validateResourceDelta({ ...existing, hammers: 100 }, { hammers: 100 + 10_000_000, last_active: 1 }, now);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/exceeds max/);
  });

  it('يقبل كسباً واقعياً داخل النافذة', () => {
    const existing = { cash: 100, updatedAt: now - 5000, last_active: 1 };
    const r = validateResourceDelta(existing, { cash: 1100, last_active: 1 }, now);
    expect(r.ok).toBe(true);
  });

  it('يستخدم updatedAt (ساعة الخادم) حتى لو كان last_active أحدث منه', () => {
    const existing = { hammers: 0, updatedAt: now - 2000, last_active: now };
    const r = validateResourceDelta(existing, { hammers: 500000 }, now);
    expect(r.ok).toBe(false);
  });

  it('يتخطى الفحص للاعب جديد بلا أي طابع زمني', () => {
    expect(validateResourceDelta({ cash: 0 }, { cash: 1e9 }, now).ok).toBe(true);
  });
});

describe('🌙 دخل غياب الواحات يطابق معرّفات العميل', () => {
  const now = Date.now();
  const player = (oasisId) => ({
    last_active: now - 3600 * 1000,
    landsState: {},
    oases: [{ id: oasisId, captured: true }],
  });

  it('واحة 5 (دخل 100/15ث) تُحسب بقيمتها الحقيقية لا بالحد الأدنى', () => {
    const r = computeServerOfflineRewards(player(5), now);
    // 100/15 × 3600 × 0.5 = 12,000
    expect(r.offlineGold).toBeGreaterThan(10000);
  });

  it('واحة 2 (دخل 15/15ث) أقل بكثير من واحة 5', () => {
    const small = computeServerOfflineRewards(player(2), now).offlineGold;
    const big = computeServerOfflineRewards(player(5), now).offlineGold;
    expect(small).toBeGreaterThan(0);
    expect(big).toBeGreaterThan(small * 5);
  });

  it('يقبل الشكل القديم "oasis_5" أيضاً (توافقية)', () => {
    const r = computeServerOfflineRewards(player('oasis_5'), now);
    expect(r.offlineGold).toBeGreaterThan(10000);
  });
});

describe('⚔️ نشر الجيش لا يُحجز لقائد غير متصل', () => {
  let worldClients, allianceMembers, memStore, wm;

  function addClient(username, armyPower) {
    worldClients.set(username, { username, army_power: armyPower, ws: { readyState: 1, send: () => {} } });
  }

  beforeEach(() => {
    worldClients = new Map();
    allianceMembers = new Map();
    memStore = new Map();
    memStore.set('leader1', { username: 'leader1' });
    wm = createWarManager({
      worldClients,
      broadcastChat: null,
      memStore,
      markDirty: () => {},
      getDefaultPlayer: (u) => ({ username: u, cash: 0 }),
      getTribePower: () => 0,
      getMyAlliance: (u) => (allianceMembers.get('alliance_a')?.includes(u) ? { id: 'alliance_a', name: 'A' } : null),
    });
    allianceMembers.set('alliance_a', ['leader1']);
  });

  function declare() {
    return wm.declareWar(
      'leader1',
      { name: 'A', leader: 'leader1', power: 1500 },
      { name: 'B', leader: 'p2', power: 1000 },
      'alliance_a', 'alliance_b'
    );
  }

  it('يرفض النشر حين يكون القائد غير متصل، ولا يستهلك نشرته الوحيدة', () => {
    const war = declare();
    const offline = wm.handleMessage({ type: 'war_deploy', warId: war.warId, armyCount: 5, side: 'attacker' }, 'leader1', null);
    expect(offline.ok).toBe(false);
    expect(offline.reason).toBe('army_unavailable');

    // بعد الاتصال يجب أن يُقبل النشر — أي أن المحاولة الفاشلة لم تحجز القفل
    addClient('leader1', 1500);
    const ok = wm.handleMessage({ type: 'war_deploy', warId: war.warId, armyCount: 5, side: 'attacker' }, 'leader1', null);
    expect(ok.ok).toBe(true);
  });

  it('يمنع إرسال نفس الجيش مرتين', () => {
    const war = declare();
    addClient('leader1', 1500);
    const first = wm.handleMessage({ type: 'war_deploy', warId: war.warId, armyCount: 5, side: 'attacker' }, 'leader1', null);
    expect(first.ok).toBe(true);
    const second = wm.handleMessage({ type: 'war_deploy', warId: war.warId, armyCount: 5, side: 'attacker' }, 'leader1', null);
    expect(second.ok).toBe(false);
    expect(second.reason).toBe('army_already_deployed');
  });
});

describe('🏆 مكافأة BR: معرّف المباراة من الخادم فقط', () => {
  let memStore, manager;

  beforeEach(() => {
    memStore = new Map();
    memStore.set('p1', { username: 'p1', gems: 0, gold: 0 });
    manager = createBattleRoyaleRewards({
      memStore,
      getDefaultPlayer: (u) => ({ username: u, gems: 0, gold: 0 }),
      markDirty: () => {},
    });
  });

  it('يرفض صرف مكافأتين لنفس معرّف المباراة', () => {
    const first = manager.claimReward('p1', 50, 50, 'br_match_1');
    expect(first.ok).toBe(true);
    memStore.get('p1').brDailyRewards.lastClaimAt = 0; // تجاوز مهلة التكرار
    const second = manager.claimReward('p1', 50, 50, 'br_match_1');
    expect(second.ok).toBe(false);
    expect(second.reason).toBe('already_claimed');
  });

  it('يقبل مباراة جديدة بمعرّف مختلف', () => {
    expect(manager.claimReward('p1', 50, 50, 'br_match_1').ok).toBe(true);
    memStore.get('p1').brDailyRewards.lastClaimAt = 0;
    expect(manager.claimReward('p1', 50, 50, 'br_match_2').ok).toBe(true);
  });
});
