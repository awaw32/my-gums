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

import { showModeBanner } from "../ui/mode-hud.js";
import { healHero, healAmount } from "../vitals.js";

export const RAID_ATTACK_REACH = 190; // أقل قليلًا من مدى الخادم (220) لتفادي رفض الحافة
export const RAID_GIVE_REACH = 140;
export const RAID_CHASE_MS = 8000;
export const RAID_WARN_RANGE = 350;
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

/**
 * 🃏 أزرار الغارة داخل بطاقة اللاعب الموحّدة (js/ui/social-ui.js): البطاقة نفسها
 * في كل الخرائط (صديق، فريق، مراسلة، الملف) وهنا ما يخص الغارة فقط.
 * كانت الغارة تفتح لوحة خاصة فيها «هاجم» وحده، فلا إضافة صديق ولا دعوة فريق.
 * @returns {{attack: object|null, extra: Array<object>, note: string}}
 */
export function raidCardActions(mode, p) {
  const w = mode.world;
  const out = { attack: null, extra: [], note: "" };
  if (!w?.leader || !p || !mode._extractionActive) return out;
  const ally = w._raidAllies?.has(p.username);
  const d = Math.round(dist(p, w.leader) / 10);
  if (ally) {
    out.note = `🤝 حليفك في الغارة · ${d} م`;
    if (p.downed) return out; // زر «أنعِش» يضيفه نظام الفريق (js/team-revive.js)
    const lm = loadout();
    for (const id of ["bandage", "heal_potion"]) {
      const n = lm?.itemCount?.(id) || 0;
      out.extra.push({ label: `${HEAL_ICONS[id]} أعطِ ${HEAL_NAMES[id]} (${n})`, tone: "green", disabled: n <= 0, onClick: () => giveHeal(mode, p, id) });
    }
    return out;
  }
  out.attack = { label: "⚔️ هاجم", onClick: () => startRaidAttack(mode, p) };
  out.note = `غريب · ${d} م · الفائز يأخذ حقيبة الآخر (ما لم يُسلَّم)`;
  return out;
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
  const heal = healHero(mode.world, healAmount(L.maxHp, Math.max(0, Math.min(200, Number(msg.heal) || 0))));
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
    showModeBanner(`${msg.ambush && msg.attacker ? "🌿 كمين! " : "🏴 "}هزمت ${msg.opponent}`, loot > 0 ? `👜 غنمت ${loot} 🪙 · سلّمها قبل أن تُسرق منك` : "لم يكن يحمل شيئًا", "gold", 2600);
  } else {
    // 💀 الهزيمة أمام لاعب تنهي جولتك: شاشة الهزيمة تعرض اسمه وما خسرته
    // (ExtractionMode.onWipe). رصيدك وما سلّمته سابقًا سليمان.
    mode._raidChase = null;
    w._lastHitBy = { name: String(msg.opponent || "لاعب"), icon: "⚔️", isPlayer: true };
    if (w.leader) w.leader.hp = 0;
    w.engine?.shake?.(8, 0.3);
  }
}
