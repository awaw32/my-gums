/**
 * 💰 غنيمة القتلة: من يُسقطها، وأين تذهب.
 *  - وحش العالم المفتوح: الخادم يضيف غنيمته لرصيدك في monster_killed، والعملات على
 *    الأرض عرض لها فقط (credited). كان التقاطها يضيف المبلغ مرة ثانية.
 *  - وحش الأنماط (الغارة، الكهف، الحشد): ذهبه يسقط على الأرض، ومن يلتقطه يحمله النمط
 *    (carryLoot) ولا يصير رصيدًا إلا عبر الخادم عند التسليم أو الخروج أو نهاية الجولة،
 *    فيمر بالسقف اليومي وفحوص المعقولية (server/logic/pveModeRewards.js).
 *    كانت قتلات الأنماط لا تُسقط شيئًا، فتبقى حقيبة الغارة 0/500 طوال الجولة.
 */

/** يُستدعى مرة عند موت الوحش عندي. يعيد true إن سقطت غنيمة */
export function dropKillLoot(w, m) {
  const mode = w?._activeMode;
  if (!m || typeof mode?.carryLoot !== "function") return false;
  const gold = Math.max(0, Math.floor(Number(m.rewardGold) || 0));
  if (!gold) return false;
  w.createDrop(m.x, m.y, 0, gold);
  return true;
}

/** عملات وحش العالم المفتوح: مبلغها أضافه الخادم لرصيدك، وهذه للعرض */
export function dropCredited(w, x, y, cash = 0, gold = 0) {
  if (!(cash > 0 || gold > 0)) return false;
  w.createDrop(x, y, cash, gold);
  const d = w.drops[w.drops.length - 1];
  if (d) d.credited = true;
  return true;
}
