/**
 * =============================================================================
 *  🌊🤝 الحشد التعاوني — جهة العميل (الخادم: server/logic/coopHorde.js)
 * =============================================================================
 *  حين يدخل لاعبان أو أكثر من الحزب نفسه نمط الحشد، يصبح رقم الموجة وتقدّمها
 *  وصحة الزعيم بيد الخادم. كل عضو يُطلق حصته من الوحوش قربه ويُبلغ عن قتلاه،
 *  ويرسل ضربه على الزعيم المشترك. من يسقط يبقى متفرجًا حتى الموجة التالية.
 *
 *  الدوال هنا تعمل على كائن HordeMode (mode) حتى يبقى horde-mode.js مقروءًا.
 * =============================================================================
 */

import { showModeBanner } from "../ui/mode-hud.js";

const KILL_FLUSH_SEC = 0.5;
const BOSS_FLUSH_SEC = 0.25;
export const COOP_REVIVE_HP_RATIO = 0.5;

/** يُستدعى من init(): يطلب الانضمام لغرفة الحزب إن كان اللاعب في حزب */
export function requestCoopJoin(mode) {
  const w = mode.world;
  mode._coop = null;
  mode._coopDown = false;
  mode._coopPendingKills = 0;
  mode._coopKillT = 0;
  mode._coopBossT = 0;
  mode._coopBossSeen = 0;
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
  if (!isCoop(mode)) return; // وحدك في الغرفة: الحشد الفردي كما هو
  const w = mode.world;

  if (!wasCoop) {
    showModeBanner("🤝 حشد تعاوني!", `${state.members.length} لاعبين · موجة الفريق ${state.wave}`, "green", 2600);
  }

  // موجة جديدة من الخادم: نُطلق حصتنا ونعيد الساقط بنصف صحته
  if (!wasCoop) {
    // بداية الفريق: وحوش الجولة الفردية تُزال والجميع يبدأ من موجة الغرفة
    w.monsters = w.monsters.filter((m) => !m._hordeMode);
    mode._boss = null;
  }
  if (state.phase === "fight" && (state.wave !== prevWave || !wasCoop)) startCoopWave(mode, state);

  if (state.phase === "rest") {
    mode._waveDelayTimer = Math.max(0.1, (state.restMs || 0) / 1000);
    if (prevWave === state.wave && mode._coopLastPhase === "fight") {
      const nextIsBoss = (state.wave + 1) % 5 === 0;
      showModeBanner(`✅ الفريق أنهى الموجة ${state.wave}`, nextIsBoss ? "👹 الزعيم قادم!" : "استراحة قصيرة", nextIsBoss ? "red" : "green", 2000);
    }
  } else {
    mode._waveDelayTimer = 0;
  }
  mode._coopLastPhase = state.phase;

  // زعيم الفريق: صحته عند الخادم
  const boss = mode._boss;
  if (state.boss && boss && boss.alive !== false) {
    if (state.boss.hp <= 0) {
      boss.hp = 0;
      boss.alive = false;
      mode.onMonsterKilled(boss);
    } else {
      boss.maxHp = state.boss.maxHp;
      boss.hp = Math.min(boss.hp, state.boss.hp);
      mode._coopBossSeen = boss.hp;
    }
  }

  if (state.phase === "over") {
    mode._wave = state.wave;
    mode._endHorde(!!state.won);
  }
}

function startCoopWave(mode, state) {
  const w = mode.world;
  mode._wave = state.wave;
  mode._waveKills = 0;
  if (mode._coopDown) {
    mode._coopDown = false;
    w.leader.hp = Math.max(1, Math.round((w.leader.maxHp || 100) * COOP_REVIVE_HP_RATIO));
    showModeBanner("💚 عدت للقتال", "فريقك صمد بعدك", "green", 1800);
  }
  const share = Math.max(1, Math.min(60, state.share || 1));
  const startIdx = w.monsters.length;
  for (let i = 0; i < share; i++) w.monsters.push(mode._spawnHordeMonster(startIdx + i));
  let spawned = share;
  mode._boss = null;
  if (state.boss) {
    const boss = mode._spawnBoss(startIdx + share);
    boss.hp = state.boss.hp;
    boss.maxHp = state.boss.maxHp;
    w.monsters.push(boss);
    mode._coopBossSeen = boss.hp;
    spawned++;
  }
  mode._waveSpawned = spawned;
  mode._monstersAlive = spawned;
  mode._totalSpawned += spawned;
  if (state.wave > 1 || state.boss) {
    showModeBanner(state.boss ? "👹 زعيم الفريق!" : `🌊 الموجة ${state.wave}`, `حصتك ${share} وحش · الفريق ${state.quota}`, "red", 1800);
  }
}

/** كل إطار في الحشد التعاوني بدل منطق الموجات المحلي */
export function tickCoop(mode, dt) {
  const w = mode.world;
  // ⚔️ القتلى تُرسل دفعات
  mode._coopKillT += dt;
  if (mode._coopPendingKills > 0 && mode._coopKillT >= KILL_FLUSH_SEC) {
    w._sendWS?.({ type: "coop_horde_kill", n: mode._coopPendingKills });
    mode._coopPendingKills = 0;
    mode._coopKillT = 0;
  }
  // 👹 ضربنا على الزعيم المشترك
  mode._coopBossT += dt;
  const boss = mode._boss;
  if (boss && mode._coopBossT >= BOSS_FLUSH_SEC) {
    mode._coopBossT = 0;
    const hp = Math.max(0, boss.hp);
    const dealt = Math.floor((mode._coopBossSeen || 0) - hp);
    if (dealt > 0) {
      w._sendWS?.({ type: "coop_horde_boss_hit", dmg: dealt });
      mode._coopBossSeen = hp;
    }
  }
  if (mode._waveDelayTimer > 0) mode._waveDelayTimer = Math.max(0, mode._waveDelayTimer - dt);
  // الساقط يبقى بنقطة صحة واحدة متفرجًا حتى الموجة التالية
  if (mode._coopDown && w.leader.hp < 1) w.leader.hp = 1;
}

/** قتلة في الحشد التعاوني */
export function onCoopKill(mode, monster) {
  if (mode._coopDown) return;
  if (monster && monster._hordeBoss) {
    // الضربة الأخيرة على الزعيم تُرسل فورًا
    const dealt = Math.floor(mode._coopBossSeen || 0);
    if (dealt > 0) mode.world._sendWS?.({ type: "coop_horde_boss_hit", dmg: dealt });
    mode._coopBossSeen = 0;
    return;
  }
  mode._coopPendingKills++;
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
    objective = `🌊 موجة الفريق التالية بعد ${Math.ceil(mode._waveDelayTimer)}ث`;
    progress = 1 - mode._waveDelayTimer / 4;
  } else if (mode._coopDown) {
    objective = "💀 ساقط — تعود في الموجة التالية";
    progress = s.quota ? s.waveKills / s.quota : 0;
  } else if (boss || (s.boss && s.boss.hp > 0)) {
    const hp = s.boss?.hp ?? boss.hp;
    const max = s.boss?.maxHp ?? boss.maxHp;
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
