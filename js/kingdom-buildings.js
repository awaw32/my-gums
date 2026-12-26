/**
 * 🏛️ kingdom-buildings.js — مباني المملكة الخمسة على الخادم (server/db/buildings.js)
 *
 * كانت هذه المباني (بيت الزعيم، ثكنات الفرسان، مكتبة القطع، خيمة الحكيم، خزانة
 * الموارد) معرّفة على الخادم مع معالج WS `upgrade_building` جاهز، لكن لا شاشة
 * على العميل تعرضها ولا زر يرسل الترقية — أي أنها معطّلة بالكامل رغم أن
 * armoryVault يحدد سقف نجوم الأسلحة وtroopBarracks يزيد صحة الجيش.
 *
 * الجدول أدناه نسخة حرفية من BUILDING_DEFS (اختبار التطابق: tests/kingdom-buildings-parity.test.js).
 */
import { needAttr } from "./ui/resource-sources.js";

export const KINGDOM_BUILDING_DEFS = {
  chiefPalace: { id: "chiefPalace", name: "بيت الزعيم", icon: "🏰", maxLevel: 50, baseCost: { cash: 500, gold: 10 }, costScale: 1.25, desc: "المستوى الأعلى لجميع المباني والبحوث لا يمكن أن يتجاوز مستواه" },
  troopBarracks: { id: "troopBarracks", name: "ثكنات الفرسان", icon: "🏇", maxLevel: 40, baseCost: { cash: 300, gold: 5, hammers: 2 }, costScale: 1.2, hpPerLevel: 500, desc: "كل مستوى: +500 صحة لجيشك في قتال اللاعبين، و+5% دم لجنودك على الخريطة" },
  armoryVault: { id: "armoryVault", name: "مكتبة القطع الأسطورية", icon: "📚", maxLevel: 5, baseCost: { cash: 1000, gold: 25, scrolls: 3 }, costScale: 2.0, desc: "يحدد الحد الأقصى لنجوم الأسلحة (نجوم = مستواه)" },
  researchAcademy: { id: "researchAcademy", name: "خيمة الحكيم", icon: "🧙", maxLevel: 30, baseCost: { cash: 400, gold: 8, scrolls: 1 }, costScale: 1.3, desc: "يفتح مستويات جديدة لشجرة البحوث (مستويان لكل مستوى)" },
  resourceDepot: { id: "resourceDepot", name: "خزانة الموارد", icon: "🏺", maxLevel: 25, baseCost: { cash: 200, gold: 3 }, costScale: 1.18, goldPerMinPerLevel: 5, protectPercentPerLevel: 2, desc: "يزيد إنتاج الذهب التلقائي (+5/دقيقة لكل مستوى) وحماية الموارد من النهب" },
};

export const KINGDOM_BUILDING_IDS = Object.keys(KINGDOM_BUILDING_DEFS);

/** مهلة انتظار تأكيد الخادم لترقية مبنى — بعدها يُردّ المبلغ (20 ثانية) */
export const ACK_TIMEOUT_MS = 20000;

/** تكلفة الترقية — نفس computeBuildingCost على الخادم */
export function computeKingdomBuildingCost(buildingId, currentLevel) {
  const def = KINGDOM_BUILDING_DEFS[buildingId];
  if (!def) return null;
  const scale = Math.pow(def.costScale, currentLevel || 0);
  const cost = {};
  for (const [res, val] of Object.entries(def.baseCost)) cost[res] = Math.floor(val * scale);
  return cost;
}

/** هل الترقية مسموحة محليًا (نفس قواعد الخادم) */
export function canUpgradeKingdomBuilding(levels, economy, buildingId) {
  const def = KINGDOM_BUILDING_DEFS[buildingId];
  if (!def) return { allowed: false, reason: "مبنى غير معروف" };
  const current = levels[buildingId] || 0;
  if (current >= def.maxLevel) return { allowed: false, reason: "المبنى في أقصى مستواه" };
  const palace = levels.chiefPalace || 0;
  if (buildingId !== "chiefPalace" && current >= palace) {
    return { allowed: false, reason: `ارفع بيت الزعيم إلى المستوى ${current + 1} أولًا` };
  }
  const cost = computeKingdomBuildingCost(buildingId, current);
  for (const [res, val] of Object.entries(cost)) {
    if (!economy.canAfford(res, val)) {
      const have = Math.floor(economy.resources?.[res] || 0);
      return { allowed: false, reason: `ينقصك ${RES_ICON[res] || ""} ${val - have} ${RES_NAME[res] || ""}`.replace(/\s+/g, " ").trim(), cost };
    }
  }
  return { allowed: true, cost };
}

/** مساهمة مباني المملكة في القوة (UPS): 600 لكل مستوى إجمالي */
export function kingdomBuildingsPower(levels) {
  let total = 0;
  for (const lv of Object.values(levels || {})) total += Number(lv) || 0;
  return total * 600;
}

export class KingdomBuildings {
  constructor({ economy, networkSync = null, onChanged = null }) {
    this.economy = economy;
    this.networkSync = networkSync;
    this.onChanged = onChanged;
    this.levels = (economy && economy.buildings) || {};
    this._accGold = 0;
  }

  /** مزامنة المستويات (من حفظ الخادم أو upgrade_building_ack) */
  sync(levels) {
    this.levels = levels || {};
    if (this.economy) this.economy.buildings = this.levels;
  }

  getPower() {
    return kingdomBuildingsPower(this.levels);
  }

  getLevel(id) {
    return this.levels[id] || 0;
  }

  costOf(id) {
    return computeKingdomBuildingCost(id, this.getLevel(id));
  }

  canUpgrade(id) {
    return canUpgradeKingdomBuilding(this.levels, this.economy, id);
  }

  /**
   * يرسل طلب ترقية للخادم (upgrade_building) ويخصم التكلفة محليًا فورًا
   * حتى لا يُرسل الطلب مرتين قبل وصول ack؛ الخادم يخصم من جديد ويعيد المستوى.
   *
   * ⏱️ كل طلب معلّق يُسجّل بطابعه الزمني: إن لم يصل ack خلال ACK_TIMEOUT_MS
   * (انقطاع WS، خطأ خادم، أو فقدان الرسالة) يُردّ المبلغ كاملًا في tick —
   * بدونه كان اللاعب يخسر المال بلا ترقية ولا استرداد (لا مسار آخر للاسترداد).
   */
  requestUpgrade(id) {
    const check = this.canUpgrade(id);
    if (!check.allowed) return check;
    // 🛡️ نحفظ التكلفة المخصومة: إن رفض الخادم الترقية (رصيده مختلف) تُردّ كاملة
    this._pending = this._pending || {};
    this._pending[id] = { cost: check.cost, ts: Date.now() };
    for (const [res, val] of Object.entries(check.cost)) this.economy.spend(res, val);
    if (this.networkSync && this.networkSync.send) {
      this.networkSync.send({ type: "upgrade_building", buildingId: id });
    } else {
      // بلا اتصال: طبّق محليًا (للاختبارات/اللعب دون خادم)
      this.levels[id] = this.getLevel(id) + 1;
      delete this._pending[id];
      if (this.onChanged) this.onChanged(id, this.levels[id]);
    }
    return { allowed: true, cost: check.cost };
  }

  /** يُستدعى عند وصول upgrade_building_ack */
  onAck(msg) {
    const entry = this._pending && this._pending[msg.buildingId];
    const pending = entry && (entry.cost || entry);
    if (msg.ok) {
      this.levels[msg.buildingId] = msg.newLevel;
      if (this._pending) delete this._pending[msg.buildingId];
      if (this.onChanged) this.onChanged(msg.buildingId, msg.newLevel);
      return;
    }
    // ↩️ رفض الخادم: تُرَدّ التكلفة التي خصمناها محليًا حتى لا يخسر اللاعب بلا ترقية
    if (pending) {
      for (const [res, val] of Object.entries(pending)) this.economy.addRaw(res, val);
      delete this._pending[msg.buildingId];
      if (this.onAckTimeout) this.onAckTimeout(msg.buildingId, msg.reason || "رفض الخادم");
    }
  }

  /** ⛏️ إنتاج خزانة الموارد: 5 ذهب/دقيقة لكل مستوى */
  tick(dt) {
    // ⏱️ استرداد الطلبات المعلّقة التي لم يصل تأكيدها (انقطاع WS أو فقدان الرسالة)
    if (this._pending) {
      const now = Date.now();
      for (const [id, entry] of Object.entries(this._pending)) {
        const ts = entry && entry.ts ? entry.ts : 0;
        const cost = entry && entry.cost ? entry.cost : entry;
        if (!ts || now - ts < ACK_TIMEOUT_MS) continue;
        for (const [res, val] of Object.entries(cost || {})) this.economy.addRaw(res, val);
        delete this._pending[id];
        if (this.onAckTimeout) this.onAckTimeout(id, "لم يصل تأكيد الخادم");
      }
    }

    const lvl = this.getLevel("resourceDepot");
    if (lvl <= 0 || !this.economy) return;
    this._accGold += (lvl * 5 / 60) * dt;
    if (this._accGold >= 1) {
      const payout = Math.floor(this._accGold);
      this.economy.addRaw("gold", payout);
      this._accGold -= payout;
    }
  }
}

/** رسم بطاقات مباني المملكة (HTML) — تُزرع في أي حاوية */
export function renderKingdomBuildings(kb, economy) {
  // سبب القفل المشترك (مثل «ارفع بيت الزعيم…») يُكتب مرة واحدة أعلى القائمة لا في كل بطاقة
  const reasons = KINGDOM_BUILDING_IDS.map((id) => {
    const lvl = kb.getLevel(id);
    const check = kb.canUpgrade(id);
    return lvl < KINGDOM_BUILDING_DEFS[id].maxLevel && !check.allowed && !check.cost ? check.reason : "";
  });
  const shared = reasons.find((r, i) => r && reasons.indexOf(r) !== i) || "";
  const cards = KINGDOM_BUILDING_IDS.map((id) => {
    const def = KINGDOM_BUILDING_DEFS[id];
    const lvl = kb.getLevel(id);
    const maxed = lvl >= def.maxLevel;
    const check = kb.canUpgrade(id);
    const cost = kb.costOf(id);
    const costText = maxed ? "أقصى مستوى" : Object.entries(cost).map(([k, v]) => `${v} ${RES_ICON[k] || k}`).join(" · ");
    const blocked = !maxed && !check.allowed;
    // ينقصه مورد فقط (لا قفل بيت الزعيم): الزر يبقى ويفتح «من أين أجلبه»
    const need = blocked && check.cost && economy ? needAttr(economy, check.cost) : "";
    return `
      <div class="kb-card${maxed ? " kb-maxed" : ""}">
        <div class="kb-icon">${def.icon}</div>
        <div class="kb-main">
          <div class="kb-name">${def.name} <span class="kb-lvl">${lvl}/${def.maxLevel}</span></div>
          <div class="kb-desc">${def.desc}</div>
          <div class="kb-cost">${costText}</div>
          ${blocked && check.reason !== shared ? `<div class="kb-blocked">${check.reason}</div>` : ""}
        </div>
        <button class="action-btn kb-up-btn" data-kb="${id}" ${need ? `${need} data-need-title="ترقية ${def.name}"` : maxed || blocked ? "disabled" : ""}>${maxed ? "✅" : "ترقية ⬆️"}</button>
      </div>`;
  }).join("");
  return `${shared ? `<div class="kb-shared-lock">🔒 ${shared}</div>` : ""}<div class="kb-grid">${cards}</div>`;
}

const RES_ICON = { cash: "💵", gold: "🪙", hammers: "🔨", scrolls: "📜", gems: "💎" };
const RES_NAME = { cash: "مال", gold: "ذهب", hammers: "مطارق", scrolls: "مخطوطات", gems: "جواهر" };
