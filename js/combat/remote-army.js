/**
 * ⚔️ جيوش اللاعبين الآخرين وجيشي في الاشتباك — بصري بحت (النتيجة يحسمها الخادم/حلقة PvP).
 *
 * كان جنود اللاعب الآخر نسخًا مرسومة بإزاحة ثابتة حول قائده، فتتحرك كقطعة واحدة جامدة،
 * ولا تهجم أبدًا. الآن لكل جندي موضعه الخاص: يلحق مكانه في التشكيل بسرعة محدودة
 * (فيتأخر قليلًا ويمشي برجليه)، وحين يشتبك قائده معي يندفع جنوده نحو جيشي ويضربون،
 * وجيشي يندفع نحو جيشه ويرد. الأصوات والشرارات من نظام الضربات نفسه.
 */
import { getVisualTroopCount, getTroopFormation } from "./troop-visuals.js";
import { kickAttack, kickHit } from "./entity-motion.js";
import { spawnWeaponHit } from "./weapon-hit-fx.js";
import { combatSound, bumpHeat } from "./combat-audio.js";

const TROOP_SPEED = 120;        // px/s أقصى سرعة لحاق للجندي بمكانه
const CHARGE_SPEED = 150;       // px/s أثناء الهجوم
const STRIKE_RANGE = 20;
const ENGAGE_MEMORY_MS = 6000;  // بعد آخر ضربة/إشعار يبقى الجيش مشتبكًا هذه المدة
let _lastClash = 0;

function now() { return typeof performance !== "undefined" ? performance.now() : Date.now(); }

/** هل هذا اللاعب الآخر في قتال معي الآن؟ (أنا أهاجمه، أو هو هاجمني مؤخرًا) */
export function isEngagedWithMe(world, p, t = now()) {
  if (!world || !p) return false;
  if (world._isPvPEngaged && world._pvpAttackTarget && world._pvpAttackTarget.username === p.username) return true;
  return (p._attackingMeUntil || 0) > t;
}

/** حلقة الضرب الموحدة لجندي: اقترب من الهدف ثم اضرب كل cd ثانية */
function approachAndStrike(world, u, tx, ty, target, dt, speed, cd, styleSrc) {
  const dx = tx - u.x, dy = ty - u.y;
  const d = Math.hypot(dx, dy);
  if (Math.abs(dx) > 0.5) u.facing = dx >= 0 ? 1 : -1;
  if (d > STRIKE_RANGE) {
    const step = Math.min(d, speed * dt);
    u.x += (dx / d) * step;
    u.y += (dy / d) * step;
    return;
  }
  if (target) u.facing = target.x >= u.x ? 1 : -1;
  u._strikeCd = (u._strikeCd ?? Math.random() * cd) - dt;
  if (u._strikeCd > 0 || !target) return;
  u._strikeCd = cd * (0.8 + Math.random() * 0.5);
  kickAttack(u, target.x, target.y);
  kickHit(target, u.x, u.y, 0.7);
  const t = now();
  // شرارة لكل ضربة، وصليل جماعي محدود حتى لا يصير ضجيجًا
  spawnWeaponHit(world, { x: target.x, y: target.y - 8, fromX: u.x, fromY: u.y, style: styleSrc, scale: 0.6, bodyR: 8 });
  if (t - _lastClash > 170) {
    _lastClash = t;
    combatSound(world, "clash", { x: target.x, y: target.y, vol: 0.7 });
  }
  bumpHeat(world, 0.05, target.x, target.y);
}

/** نقطة حول هدف على حلقة (لكل جندي زاويته فلا يتكدسون في نقطة واحدة) */
function ringPoint(cx, cy, i, n, r, face = 1) {
  const spread = Math.PI * 0.9;
  const a = (face >= 0 ? Math.PI : 0) + (n > 1 ? (i / (n - 1) - 0.5) * spread : 0);
  return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r * 0.6 };
}

/** يحدّث جنود لاعب آخر (يُستدعى كل إطار بعد تحديث موضع قائده) */
export function updateRemoteTroops(world, p, dt) {
  const n = getVisualTroopCount(p.army_power || 0);
  const troops = p._troops || (p._troops = []);
  while (troops.length < n) {
    const i = troops.length;
    const pos = getTroopFormation(i, n);
    troops.push({ id: `${p.username}#${i}`, x: p.x + pos.ox, y: p.y + pos.oy, facing: p.facing || 1, hp: 1 });
  }
  if (troops.length > n) troops.length = n;
  if (!n || !(dt > 0)) return;

  // قفزة القائد (إحياء/انتقال): الجنود معه فورًا
  const lead = troops[0];
  if (lead && Math.hypot(lead.x - p.x, lead.y - p.y) > 400) {
    troops.forEach((u, i) => { const pos = getTroopFormation(i, n); u.x = p.x + pos.ox; u.y = p.y + pos.oy; });
  }

  const engaged = isEngagedWithMe(world, p);
  const me = world.leader;
  const mine = (world.armyUnits || []).filter((u) => u.hp > 0);
  for (let i = 0; i < n; i++) {
    const u = troops[i];
    if (engaged && me) {
      // يندفع كل جندي نحو جندي من جيشي (أو قائدي) ويضربه
      const foe = mine.length ? mine[i % mine.length] : me;
      const spot = ringPoint(foe.x, foe.y, i, Math.max(1, Math.ceil(n / Math.max(1, mine.length))), 16, p.x >= foe.x ? -1 : 1);
      approachAndStrike(world, u, spot.x, spot.y, foe, dt, CHARGE_SPEED, 0.75, "unit-warrior");
      continue;
    }
    // تشكيل خلف القائد بالجهة المعاكسة لاتجاهه، مع تأخر طبيعي يختلف لكل جندي
    const pos = getTroopFormation(i, n);
    const face = p.facing || 1;
    const tx = p.x + pos.ox * face, ty = p.y + pos.oy;
    const dx = tx - u.x, dy = ty - u.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.5) continue;
    const speed = Math.min(d * (4 + (i % 3)), TROOP_SPEED + d * 2);
    const step = Math.min(d, speed * dt);
    u.x += (dx / d) * step;
    u.y += (dy / d) * step;
    if (Math.abs(dx) > 1.5) u.facing = dx >= 0 ? 1 : -1;
    else u.facing = face;
  }
}

/**
 * جيشي في مواجهة لاعب آخر: كل جندي حر (لا يقاتل وحشًا) يندفع نحو جنود العدو أو قائده.
 * يرجع true إن تولّى تحريك الجندي هذا الإطار.
 */
export function updateMyUnitInPvP(world, unit, i, dt) {
  const target = world._isPvPEngaged ? world._pvpAttackTarget : null;
  if (!target) return false;
  const live = world.otherPlayers?.get?.(target.username) || target;
  const foes = live._troops && live._troops.length ? live._troops : [live];
  const foe = foes[i % foes.length];
  const spot = ringPoint(foe.x, foe.y, Math.floor(i / foes.length), 3, 16, unit.x <= foe.x ? -1 : 1);
  approachAndStrike(world, unit, spot.x, spot.y, foe, dt, Math.max(unit.speed || 90, CHARGE_SPEED * 0.9), unit.role === "archer" ? 1.0 : 0.7, unit);
  return true;
}

/** صيحة الهجوم مرة في كل اشتباك جديد (مع مهلة حتى لا تتكرر) */
export function playChargeCry(world, x, y) {
  const t = now();
  if (t - (world._lastChargeCry || 0) < 8000) return false;
  world._lastChargeCry = t;
  bumpHeat(world, 0.5, x, y);
  return combatSound(world, "army-charge", { x, y, vol: 1 });
}

export const _ENGAGE_MEMORY_MS = ENGAGE_MEMORY_MS;
