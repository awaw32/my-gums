/**
 * =============================================================================
 *  🌊🤝 الحشد التعاوني — جهة العميل (الخادم: server/logic/coopHorde.js)
 * =============================================================================
 *  حين يدخل لاعبان أو أكثر من الحزب نفسه نمط الحشد، يصبح رقم الموجة وتقدّمها
 *  بيد الخادم، ووحوش الموجة وزعيمها وحوش مشتركة على الخادم
 *  (server/logic/modeMonsters.js): كل الفريق يرى الوحوش نفسها في المكان نفسه
 *  بالصحة نفسها، والقتل يُحسب حيث يموت الوحش. من يسقط يبقى متفرجًا حتى الموجة التالية.
 *
 *  الدوال هنا تعمل على كائن HordeMode (mode) حتى يبقى horde-mode.js مقروءًا.
 * =============================================================================
 */

import { showModeBanner } from "../ui/mode-hud.js";
import { healSquad } from "../vitals.js";
import { openPowerPick, choosePower, PICK_DELAY_S } from "../ui/power-pick.js";
import { defaultPick } from "./run-powers.js";
import { releaseModeMonsters } from "../monster-sync.js";

export const COOP_REVIVE_HP_RATIO = 0.5;
/** يُختار لمن تأخر قبل بداية الموجة بهذه الثواني */
const PICK_MARGIN_S = 0.6;

/** يُستدعى من init(): يطلب الانضمام لغرفة الحزب إن كان اللاعب في حزب */
export function requestCoopJoin(mode) {
  const w = mode.world;
  mode._coop = null;
  mode._coopDown = false;
  if (w.partyCode) w._sendWS?.({ type: "coop_horde_join" });
}

export function isCoop(mode) {
  return !!mode._coop && mode._coop.members.length >= 2;
}

/** رفاق الفريق (لإظهارهم على خريطة الحشد) */
function syncMates(mode, state) {
  const w = mode.world;
  const me = w.username || w._username || w.netSync?.username;
  w._coopMates = new Set(state.members.map((m) => m.username).filter((n) => n && n !== me));
}

/** حالة الغرفة من الخادم (coop_horde_state) */
export function onCoopState(mode, state) {
  if (!state || !Array.isArray(state.members) || mode._hordeOver) return;
  const wasCoop = isCoop(mode);
  const prevWave = mode._coop?.wave ?? 0;
  mode._coop = state;
  syncMates(mode, state);
  const w = mode.world;
  if (!isCoop(mode)) {
    // وحدك في الغرفة (غادر رفاقك): الحشد الفردي يكمل بما بقي من وحوش على جوالك
    if (wasCoop) releaseModeMonsters(w);
    return;
  }

  if (!wasCoop) {
    showModeBanner("🤝 حشد تعاوني!", `${state.members.length} لاعبين · موجة الفريق ${state.wave}`, "green", 2600);
    // بداية الفريق: وحوش الجولة الفردية تُزال، ووحوش الفريق تصل من الخادم
    w.monsters = w.monsters.filter((m) => !m._hordeMode || m._srv);
    mode._boss = null;
  }
  if (state.phase === "fight" && (state.wave !== prevWave || !wasCoop)) startCoopWave(mode, state);

  if (state.phase === "rest") {
    mode._waveDelayTimer = Math.max(0.1, (state.restMs || 0) / 1000);
    if (prevWave === state.wave && mode._coopLastPhase === "fight") {
      const nextIsBoss = (state.wave + 1) % 5 === 0;
      const heal = healSquad(w, 0.1); // 🩹 كالحشد الفردي: 10% من الدم بين الموجات
      showModeBanner(`✅ الفريق أنهى الموجة ${state.wave}`, nextIsBoss ? "👹 الزعيم قادم!" : heal ? `+${heal} ❤️ استراحة قصيرة` : "استراحة قصيرة", nextIsBoss ? "red" : "green", 2000);
      // 🎴 كلٌّ يختار قوته، والموجة تبدأ حين يختار الجميع أو تنتهي المهلة
      mode._coopRestTotal = mode._waveDelayTimer;
      mode._coopPickIn = PICK_DELAY_S;
    }
  } else {
    mode._waveDelayTimer = 0;
  }
  mode._coopLastPhase = state.phase;

  if (state.phase === "over") {
    mode._wave = state.wave;
    mode._endHorde(!!state.won);
  }
}

function startCoopWave(mode, state) {
  mode._coopPickIn = 0;
  if (mode.powers?.offer) choosePower(mode, defaultPick(mode.powers)); // بدأت الموجة قبل اختياره
  const w = mode.world;
  mode._wave = state.wave;
  mode._waveKills = 0;
  if (mode._coopDown) {
    mode._coopDown = false;
    w.leader.hp = Math.max(1, Math.round((w.leader.maxHp || 100) * COOP_REVIVE_HP_RATIO));
    showModeBanner("💚 عدت للقتال", "فريقك صمد بعدك", "green", 1800);
  }
  // وحوش الموجة يولّدها الخادم حول كل عضو وتصل للجميع (mode_monsters)
  const spawned = (state.quota || 0) + (state.boss ? 1 : 0);
  mode._boss = null;
  mode._waveSpawned = spawned;
  mode._totalSpawned += spawned;
  if (state.wave > 1 || state.boss) {
    showModeBanner(state.boss ? "👹 زعيم الفريق!" : `🌊 الموجة ${state.wave}`, `الفريق ضد ${state.quota} وحش`, "red", 1800);
  }
}

/** كل إطار في الحشد التعاوني بدل منطق الموجات المحلي */
export function tickCoop(mode, dt) {
  const w = mode.world;
  // 👹 زعيم الفريق وحش مشترك من الخادم (صحته تصل مع المواضع)
  mode._boss = w.monsters.find((m) => m._hordeBoss && m.alive) || null;
  if (mode._waveDelayTimer > 0) mode._waveDelayTimer = Math.max(0, mode._waveDelayTimer - dt);
  if (mode._coopPickIn > 0 && (mode._coopPickIn -= dt) <= 0) {
    openPowerPick(mode, {
      title: `الفريق أنهى الموجة ${mode._coop.wave}`,
      seconds: mode._waveDelayTimer - PICK_MARGIN_S,
      onDone: () => w._sendWS?.({ type: "coop_power_pick" }),
    });
  }
  // الساقط يبقى بنقطة صحة واحدة متفرجًا حتى الموجة التالية
  if (mode._coopDown && w.leader.hp < 1) w.leader.hp = 1;
}

/** قتلة في الحشد التعاوني: الخادم يحسبها حيث يموت الوحش، فلا شيء يُرسل من هنا */
export function onCoopKill(mode, monster) {
  if (mode._coopDown || !monster) return;
  if (monster._hordeBoss) mode._boss = null;
}

/** موت القائد في الحشد التعاوني: سقوط حتى الموجة التالية بدل نهاية الجولة */
export function interceptCoopDeath(mode) {
  if (!isCoop(mode) || mode._hordeOver) return false;
  const w = mode.world;
  if (!mode._coopDown) {
    mode._coopDown = true;
    w._sendWS?.({ type: "coop_horde_down" });
    showModeBanner("💀 سقطت!", "تعود في الموجة التالية إن صمد فريقك", "red", 2400);
  }
  w.leader.hp = 1;
  w.leader.path = null;
  return true;
}

/** البطاقة العلوية في الحشد التعاوني */
export function coopHud(mode) {
  const s = mode._coop;
  const boss = mode._boss && mode._boss.alive !== false && mode._boss.hp > 0 ? mode._boss : null;
  let objective;
  let progress;
  if (s.phase === "rest") {
    const waiting = s.members.filter((m) => !m.picked).length;
    objective = mode.powers?.offer || mode._coopPickIn > 0 ? "✨ اختر قوتك"
      : waiting && mode._waveDelayTimer > 2 ? `✨ ننتظر اختيار ${waiting} من الفريق`
        : `🌊 موجة الفريق التالية بعد ${Math.ceil(mode._waveDelayTimer)}ث`;
    progress = 1 - mode._waveDelayTimer / (mode._coopRestTotal || 4);
  } else if (mode._coopDown) {
    objective = "💀 ساقط — تعود في الموجة التالية";
    progress = s.quota ? s.waveKills / s.quota : 0;
  } else if (boss || (s.boss && s.boss.hp > 0)) {
    // صحة الزعيم الحية من وحشه المشترك، وإلا من آخر حالة للغرفة
    const hp = boss ? boss.hp : s.boss.hp;
    const max = boss ? boss.maxHp : s.boss.maxHp;
    objective = `👹 زعيم الفريق · ${Math.ceil((hp / max) * 100)}%`;
    progress = hp / max;
  } else {
    objective = `🤝 الفريق: ${s.waveKills}/${s.quota} من الموجة`;
    progress = s.quota ? s.waveKills / s.quota : 0;
  }
  const chips = s.members.slice(0, 4).map((m) => ({
    icon: m.down ? "💀" : "🧑",
    text: `${String(m.username).slice(0, 8)} ${m.kills}`,
  }));
  return { objective, progress, chips, boss };
}
