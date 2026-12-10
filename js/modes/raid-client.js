"use strict";

/**
 * =============================================================================
 *  🏴 غارة الاستخراج المشتركة (جهة العميل)
 * =============================================================================
 *  الخادم (server/logic/raidPvp.js) يحسم كل شيء: من حليف ومن غريب، المدى،
 *  الحماية، نتيجة القتال، وكم ينتقل من حقيبة الخاسر. هنا فقط:
 *   • لمس لاعب ← لوحة: «⚔️ هاجم» للغريب، «🩹/🧪 أعطِ» للحليف.
 *   • الهجوم من بعيد ← يتحرك القائد نحوه ويُرسَل الطلب عند الاقتراب.
 *   • النتيجة: الفائز يأخذ الحقيبة كغنيمة واحدة في خانات الآثار (تُصرف عند
 *     التسليم فقط)، والخاسر يفقد ما يحمله ولا يمس رصيده.
 * =============================================================================
 */

import { showRaidSheet, showModeBanner } from "../ui/mode-hud.js";

export const RAID_ATTACK_REACH = 190; // أقل قليلًا من مدى الخادم (220) لتفادي رفض الحافة
export const RAID_GIVE_REACH = 140;
export const RAID_CHASE_MS = 8000;
export const RAID_WARN_RANGE = 350;
export const RAID_REVIVE_REACH = 140; // أقل من مدى الخادم (160)
export const RAID_DOWN_MS = 25000;
const DOWN_ACK_TIMEOUT_MS = 4000;
const HEAL_ICONS = { bandage: "🩹", heal_potion: "🧪" };
const HEAL_NAMES = { bandage: "باندج", heal_potion: "جرعة" };

const loadout = () => (typeof window !== "undefined" ? window._loadoutManager : null);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** قيمة حقيبتك المحمولة كما يعرفها الخادم (ذهب + آثار) */
export function raidCarryValue(mode) {
  return Math.max(0, Math.floor((mode?._carryingGold || 0) + (mode?._relics?.value || 0)));
}

/** ملخص من حولك: حلفاء قريبون وأقرب غريب */
export function raidSurroundings(w) {
  const out = { allies: 0, strangers: 0, nearestStranger: null, nearestDist: Infinity };
  if (!w?.leader || !w.otherPlayers) return out;
  for (const p of w.otherPlayers.values()) {
    if (w._raidAllies?.has(p.username)) { out.allies++; continue; }
    out.strangers++;
    const d = dist(p, w.leader);
    if (d < out.nearestDist) { out.nearestDist = d; out.nearestStranger = p; }
  }
  return out;
}

export function onRaidPlayerTap(mode, p) {
  const w = mode.world;
  if (!w?.leader || !p || !mode._extractionActive) return;
  const ally = w._raidAllies?.has(p.username);
  const d = Math.round(dist(p, w.leader) / 10);
  if (ally) {
    const lm = loadout();
    if (p.downed) {
      showRaidSheet({
        title: `💀 ${p.username} ساقط`,
        sub: `أنعشه قبل أن تنتهي مهلته · ${d} م`,
        actions: [{ label: "💚 أنعِش حليفك", tone: "green", onClick: () => startRevive(mode, p) }],
      });
      return;
    }
    const actions = ["bandage", "heal_potion"].map((id) => {
      const n = lm?.itemCount?.(id) || 0;
      return {
        label: `${HEAL_ICONS[id]} أعطِ ${HEAL_NAMES[id]} (${n})`,
        tone: "green",
        disabled: n <= 0,
        onClick: () => giveHeal(mode, p, id),
      };
    });
    const hp = p.maxHp ? Math.round((p.hp / p.maxHp) * 100) : 100;
    showRaidSheet({ title: `🤝 ${p.username}`, sub: `حليفك · دمه ${hp}% · ${d} م`, actions });
    return;
  }
  showRaidSheet({
    title: `⚔️ ${p.username}`,
    sub: `غريب · ${d} م · الفائز يأخذ حقيبة الآخر (ما لم يُسلَّم)`,
    actions: [{ label: "⚔️ هاجم", tone: "red", onClick: () => startRaidAttack(mode, p) }],
  });
}

export function startRaidAttack(mode, p) {
  const w = mode.world;
  mode._raidChase = { name: p.username, until: Date.now() + RAID_CHASE_MS };
  if (dist(p, w.leader) > RAID_ATTACK_REACH) w.movePlayerTo?.(p.x, p.y);
  tickRaid(mode);
}

/** كل إطار: إن كنت تطارد خصمًا فاهجم عند الاقتراب، أو تتجه لحليف ساقط فأنعشه */
export function tickRaid(mode) {
  const w = mode.world;
  tickRevive(mode);
  const c = mode._raidChase;
  if (!c || !w?.leader) return;
  const p = w.otherPlayers?.get(c.name);
  if (!p || Date.now() > c.until) { mode._raidChase = null; return; }
  if (dist(p, w.leader) <= RAID_ATTACK_REACH) {
    mode._raidChase = null;
    w.leader.path = null;
    w._sendWS?.({ type: "raid_attack", target: c.name });
    w.worldFx?.push({ x: w.leader.x, y: w.leader.y - 30, text: "⚔️ اشتباك!", color: "#ff5a4a", life: 1, maxLife: 1 });
    return;
  }
  // الخصم يتحرك: جدّد المسار كل ثانية تقريبًا
  if (!c.repathAt || Date.now() > c.repathAt) {
    c.repathAt = Date.now() + 900;
    w.movePlayerTo?.(p.x, p.y);
  }
}

export function giveHeal(mode, p, id) {
  const w = mode.world;
  const lm = loadout();
  if (!lm || lm.itemCount(id) <= 0) return;
  if (dist(p, w.leader) > RAID_GIVE_REACH) {
    showModeBanner("اقترب من حليفك", "الإعطاء يد بيد", "gold", 1500);
    w.movePlayerTo?.(p.x, p.y);
    return;
  }
  w._sendWS?.({ type: "raid_give", target: p.username, item: id, heal: lm.giftHealValue(id) });
}

/** الخادم وافق على الإعطاء: الآن فقط ينقص العنصر */
export function onRaidGiveOk(mode, msg) {
  loadout()?.consumeForGift?.(msg.item);
  showModeBanner(`${HEAL_ICONS[msg.item] || "🩹"} أعطيت ${msg.target}`, "الفريق يعيش معًا", "gold", 1600);
}

export function onRaidGift(mode, msg) {
  const L = mode.world?.leader;
  if (!L) return;
  const heal = Math.max(0, Math.min(200, Number(msg.heal) || 0));
  L.hp = Math.min(L.maxHp, L.hp + heal);
  mode.world.worldFx?.push({ x: L.x, y: L.y - 30, text: `💚 +${heal}`, color: "#4cd964", life: 1.4, maxLife: 1.4 });
  showModeBanner(`${HEAL_ICONS[msg.item] || "🩹"} ${msg.from} عالجك`, `+${heal} دم`, "gold", 1800);
}

export function onRaidResult(mode, msg) {
  const w = mode.world;
  const loot = Math.max(0, Math.floor(Number(msg.loot) || 0));
  if (msg.won) {
    if (loot > 0 && mode._relics) {
      const relic = { type: "raid_bag", icon: "👜", name: `حقيبة ${msg.opponent}`, value: loot };
      if (!mode._relics.full) mode._relics.items.push(relic);
      else mode._relics.ground.push({ x: w.leader.x, y: w.leader.y, relic, droppedAt: 0 });
    }
    w.engine?.shake?.(5, 0.2);
    showModeBanner(`🏴 هزمت ${msg.opponent}`, loot > 0 ? `👜 غنمت ${loot} 🪙 · سلّمها قبل أن تُسرق منك` : "لم يكن يحمل شيئًا", "gold", 2600);
  } else {
    // 💀 الهزيمة أمام لاعب تنهي جولتك: شاشة الهزيمة تعرض اسمه وما خسرته
    // (ExtractionMode.onWipe). رصيدك وما سلّمته سابقًا سليمان.
    mode._raidChase = null;
    w._lastHitBy = { name: String(msg.opponent || "لاعب"), icon: "⚔️", isPlayer: true };
    if (w.leader) w.leader.hp = 0;
    w.engine?.shake?.(8, 0.3);
  }
}

// ==================== 💚 السقوط والإنعاش ====================
//  من يسقط وله حليف في الغارة يبقى «ساقطًا» 25 ثانية بدل الموت: لا يتحرك ولا
//  يُضرب، وحليفه يقترب ويضغط «أنعِش» فيقوم بثلث دمه. الخادم يتحقق من الحلف
//  والمسافة ومن أن المهلة لم تنتهِ. إن انتهت أو استسلم: موت عادي يضيع المحمول.

/** يُستدعى من checkWipe عند hp<=0. @returns {boolean} true = لا تُنهِ الجولة الآن */
export function interceptRaidDeath(mode) {
  const w = mode.world;
  const L = w?.leader;
  if (!mode._extractionActive || !L) return false;
  if (mode._downed) { L.hp = 1; return true; }
  if (mode._downExpired) { mode._downExpired = false; return false; }
  if (w._lastHitBy?.isPlayer || !w._sendWS) return false;
  const hasAlly = [...(w._raidAllies || [])].some((n) => w.otherPlayers?.has(n));
  if (!hasAlly) return false;
  mode._downed = { until: Date.now() + RAID_DOWN_MS, pending: true, sentAt: Date.now() };
  mode._raidChase = null;
  mode._reviveChase = null;
  L.hp = 1;
  L.path = null;
  w._invulnerableTimer = RAID_DOWN_MS / 1000 + 1;
  w._sendWS({ type: "raid_down" });
  showRaidSheet({
    title: "💀 سقطت!",
    sub: "حليفك يستطيع إنعاشك خلال 25 ثانية. حقيبتك معك ما دمت تنتظر.",
    actions: [{ label: "🏳️ استسلم الآن", tone: "red", onClick: () => endDowned(mode) }],
    ms: RAID_DOWN_MS,
  });
  w.engine?.shake?.(6, 0.25);
  return true;
}

/** انتهاء السقوط بلا إنعاش: موت عادي في الإطار التالي */
export function endDowned(mode) {
  const w = mode.world;
  if (!mode._downed) return;
  mode._downed = null;
  mode._downExpired = true;
  w._invulnerableTimer = 0;
  w._sendWS?.({ type: "raid_down_end" });
  if (w.leader) w.leader.hp = 0;
}

/** كل إطار وأنت ساقط. @returns {boolean} true = أوقف بقية تحديث النمط */
export function tickDowned(mode) {
  const d = mode._downed;
  if (!d) return false;
  const w = mode.world;
  const L = w.leader;
  const now = Date.now();
  if ((d.pending && now - d.sentAt > DOWN_ACK_TIMEOUT_MS) || now >= d.until) {
    endDowned(mode);
    return true;
  }
  L.hp = Math.max(1, Math.min(L.hp, 1));
  L.path = null;
  L.speed = 0;
  w._invulnerableTimer = Math.max(w._invulnerableTimer || 0, 1);
  const left = Math.ceil((d.until - now) / 1000);
  if (left !== d.lastShown) {
    d.lastShown = left;
    w.worldFx?.push({ x: L.x, y: L.y - 40, text: `💀 ${left}`, color: "#ff8a80", life: 0.9, maxLife: 0.9 });
  }
  return true;
}

export function onRaidDownAck(mode, msg) {
  const d = mode._downed;
  if (!d) return;
  if (!msg.ok) { endDowned(mode); return; }
  d.pending = false;
  d.until = Date.now() + Math.max(0, Math.min(RAID_DOWN_MS, Number(msg.ms) || RAID_DOWN_MS));
}

export function onRaidRevived(mode, msg) {
  const w = mode.world;
  const L = w?.leader;
  if (!mode._downed || !L) return;
  mode._downed = null;
  const ratio = Math.max(0.1, Math.min(1, Number(msg.hpRatio) || 0.35));
  L.hp = Math.max(1, Math.round(L.maxHp * ratio));
  w._invulnerableTimer = 3;
  globalThis.document?.getElementById("raid-sheet")?.remove();
  w.worldFx?.push({ x: L.x, y: L.y - 30, text: "💚 قمت من جديد!", color: "#4cd964", life: 1.6, maxLife: 1.6 });
  showModeBanner(`💚 ${msg.from} أنعشك`, "حقيبتك ما زالت معك · سلّمها بسرعة", "gold", 2200);
}

export function onRaidAllyDowned(mode, msg) {
  const w = mode.world;
  const name = String(msg.name || "");
  if (!name || !mode._extractionActive) return;
  const d = Number.isFinite(msg.x) && w?.leader ? Math.round(Math.hypot(msg.x - w.leader.x, msg.y - w.leader.y) / 10) : null;
  showModeBanner(`🆘 ${name} سقط!`, d !== null ? `اذهب لإنعاشه · ${d} م` : "اذهب لإنعاشه", "red", 2600);
}

export function startRevive(mode, p) {
  const w = mode.world;
  if (mode._downed) return;
  mode._reviveChase = { name: p.username, until: Date.now() + RAID_DOWN_MS };
  if (dist(p, w.leader) > RAID_REVIVE_REACH) w.movePlayerTo?.(p.x, p.y);
  tickRevive(mode);
}

function tickRevive(mode) {
  const w = mode.world;
  const c = mode._reviveChase;
  if (!c || !w?.leader) return;
  const p = w.otherPlayers?.get(c.name);
  if (!p || !p.downed || Date.now() > c.until) { mode._reviveChase = null; return; }
  if (dist(p, w.leader) <= RAID_REVIVE_REACH) {
    mode._reviveChase = null;
    w.leader.path = null;
    w._sendWS?.({ type: "raid_revive", target: c.name });
    return;
  }
  if (!c.repathAt || Date.now() > c.repathAt) {
    c.repathAt = Date.now() + 900;
    w.movePlayerTo?.(p.x, p.y);
  }
}

export function onRaidReviveOk(mode, msg) {
  showModeBanner(`💚 أنعشت ${msg.target}`, "الفريق يعيش معًا", "gold", 1800);
}
