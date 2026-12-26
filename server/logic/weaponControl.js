"use strict";

/**
 * 💫 تثبيت الأسلحة وإبطاؤها على الوحوش التي يحركها الخادم.
 *
 * الجوال يرمي فرصة القدرة مع ضربته ويرفق نوعها بصف الضرر: [id, ضرر, نوع]
 * (1 = السلبية، 2 = النشطة). المدة والقوة من هنا حسب السلاح المحفوظ، لا من الرسالة.
 *
 * ⚠️ مطابق لمدد js/combat/weapon-abilities.js (tests/weapon-control.test.js يحرس التطابق).
 */

const { applyControl } = require("./weaponUlt");

const ABILITY_CONTROL = {
  w3: { 1: { stunS: 1 }, 2: { stunS: 2 } },
  w6: { 1: { slow: 0.3, slowS: 2 }, 2: { stunS: 3 } },
};
/** أسرع من هذا ليس إيقاع ضربات بطل */
const CONTROL_GAP_MS = 600;
/** بعد كل تثبيت يفلت الوحش هذه المدة، فلا يُجمَّد إلى الأبد (خصوصًا بين عدة لاعبين) */
const STUN_FREE_MS = 2500;

/** @returns {boolean} هل طُبق التأثير؟ */
function applyAbilityControl(c, weaponId, kind, m, now = Date.now()) {
  const byKind = Object.prototype.hasOwnProperty.call(ABILITY_CONTROL, weaponId) ? ABILITY_CONTROL[weaponId] : null;
  const ctl = kind === 1 || kind === 2 ? byKind?.[kind] : null;
  if (!ctl || !m?.alive) return false;
  if (now - (c._ctlAt ?? -Infinity) < CONTROL_GAP_MS) return false;
  if (ctl.stunS && m._stunFreeAt > now) return false;
  c._ctlAt = now;
  if (ctl.stunS) m._stunFreeAt = now + ctl.stunS * 1000 + STUN_FREE_MS;
  applyControl(ctl, m, m.x, m.y, now);
  return true;
}

module.exports = { ABILITY_CONTROL, CONTROL_GAP_MS, STUN_FREE_MS, applyAbilityControl };
