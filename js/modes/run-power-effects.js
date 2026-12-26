/**
 * 🎴 ما تفعله قوى الجولة لحظة وقوعها: مع كل ضربة، ومع كل ضربة تصيب البطل، وعند سقوطه.
 * (الجدول والمضاعفات الثابتة في js/modes/run-powers.js)
 */
import { powerValue, RUN_POWERS } from "./run-powers.js";
import { canHeal, healHero } from "../vitals.js";
import { heroPveDamage } from "../damage.js";
import { spawnWeaponHit } from "../combat/weapon-hit-fx.js";

export const BURN_SECONDS = 3;
export const STORM_RADIUS = 110;
/** ثوانٍ لا يُضرب فيها من أنهضه الجنّي */
export const GENIE_SAFE_S = 2;

const say = (w, x, y, text, color, size) => w.worldFx?.push({ x, y, text, color, life: 1.1, maxLife: 1.1, ...(size ? { size } : {}) });

function ignite(w, m, hit, { chance, dps }) {
  if (!m.alive || !w._weaponAbilities || Math.random() >= chance) return;
  const all = w._weaponAbilities.activeEffects;
  const list = all.get(m.id) || [];
  all.set(m.id, list);
  const perSec = Math.max(1, Math.round(hit * dps));
  // تُجدَّد ولا تتراكم مع نفسها (وتبقى مع حرق القوس الناري)
  const old = list.find((e) => e.runPower);
  if (old) { old.timer = BURN_SECONDS; old.dps = Math.max(old.dps, perSec); return; }
  list.push({ type: "burn", dps: perSec, timer: BURN_SECONDS, tickTimer: 0, dpsApplied: 0, runPower: true });
  say(w, m.x, m.y - 26, "🔥", "#ff7a1f", 18);
}

function sandBlast(w, target, hit, share) {
  spawnWeaponHit(w, { x: target.x, y: target.y, fromX: w.leader.x, fromY: w.leader.y, style: "w6", scale: 1.3, bodyR: target.radius });
  say(w, target.x, target.y - 34, "🌪️", "#e9c27a", 24);
  for (const m of w.monsters) {
    if (m === target || !m.alive || m._ally || Math.hypot(m.x - target.x, m.y - target.y) > STORM_RADIUS) continue;
    w.damageMonster(m, Math.max(1, Math.floor(hit * share)), false, { style: "aoe", fromX: target.x, fromY: target.y });
  }
}

/** بعد كل ضربة من البطل. scale < 1 لأسهم القوس الإضافية */
export function onPowerStrike(w, target, hit, scale = 1) {
  if (!w._activeMode?.powers) return;
  const fire = powerValue(w, "fire");
  if (fire) ignite(w, target, hit, fire);

  const blood = powerValue(w, "blood");
  if (blood && canHeal(w)) {
    const L = w.leader;
    const before = L.hp;
    L.hp = Math.min(L.maxHp, L.hp + L.maxHp * blood * scale);
    // رقم واحد كل ثانية تقريبًا بدل رقم لكل ضربة
    const run = w._activeMode.powers;
    run.drained = (run.drained || 0) + L.hp - before;
    if (run.drained >= L.maxHp * 0.03) {
      say(w, L.x, L.y - 30, `+${Math.round(run.drained)} 🩸`, "#ff6b6b");
      run.drained = 0;
    }
  }

  const storm = powerValue(w, "storm");
  if (storm && scale >= 1) {
    const run = w._activeMode.powers;
    if (++run.strikes >= storm.every) { run.strikes = 0; sandBlast(w, target, hit, storm.share); }
  }
}

/** وحش أصاب البطل: شوك الصبار */
export function onHeroHit(w, m) {
  const v = powerValue(w, "cactus");
  if (!v || !m?.alive || !(w.leader?.hp > 0)) return;
  w.damageMonster(m, Math.max(1, Math.floor(heroPveDamage(w) * v)), false, { style: "unit-cavalry", fromX: w.leader.x, fromY: w.leader.y, scale: 0.8 });
}

/** سقط البطل: الجنّي ينهضه مرة واحدة في الجولة. true = لم يمت */
export function genieRescue(w) {
  const v = powerValue(w, "genie");
  const run = w?._activeMode?.powers;
  if (!v || run.genieUsed) return false;
  run.genieUsed = true;
  const L = w.leader;
  L.hp = Math.max(1, Math.round(L.maxHp * v));
  w._invulnerableTimer = GENIE_SAFE_S;
  w.engine?.shake?.(8, 0.3);
  say(w, L.x, L.y - 40, "🧞 جنّي المصباح أنهضك!", "#7fd8ff", 18);
  return true;
}

/** قوة فورية (نداء النجدة) */
export function applyInstant(w, id) {
  if (id !== "horn") return;
  w.initArmyUnits?.(8);
  healHero(w, (w.leader?.maxHp || 0) * RUN_POWERS.horn.vals[0]);
}
