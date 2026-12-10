/**
 * ⚔️ مشهد معركة قصير لحارس المبنى
 * -----------------------------------------------------------------------------
 * كان زر «مقاتلة الحارس» يحسم المعركة فورًا بلا أي مشهد، فلا يشعر اللاعب بأنه
 * قاتل شيئًا. هذا المشهد (نحو 3 ثوانٍ، يُتخطّى بلمسة) يعرض جيشك أمام الحارس،
 * ضربات متبادلة بأرقام ضرر واهتزاز، ثم بطاقة نصر بالمكافآت.
 * النتيجة محسومة قبل العرض (المشهد لا يغيّر شيئًا في الاقتصاد).
 */

const MONSTER_ART = [
  [/ذئب/, "assets/images/monsters/monster-1-wolf.png"],
  [/عقرب/, "assets/images/monsters/desert_scorpion_96.png"],
  [/لص|قاطع|قطاع/, "assets/images/monsters/desert_thief_96.png"],
  [/شبح|أشباح/, "assets/images/monsters/palace_ghost_96.png"],
  [/ساحر/, "assets/images/monsters/sand_sorcerer_96.png"],
  [/تنين/, "assets/images/monsters/sand_dragon_96.png"],
  [/نسر|صقر/, "assets/images/monsters/mountain_eagle_96.png"],
  [/غول|عملاق|رمال/, "assets/images/monsters/giant_sand_96.png"],
  [/فارس|فرسان/, "assets/images/monsters/iron_knight_96.png"],
  [/محارب|حارس|جندي/, "assets/images/monsters/mountain_warrior_96.png"],
];

export function monsterArtFor(name = "") {
  for (const [re, src] of MONSTER_ART) if (re.test(name)) return src;
  return "assets/images/monsters/monster-3-chief.png";
}

/** صعوبة نسبية: تُقاس بقوتك أنت لا برقم ثابت */
export function relativeDifficulty(enemyPower, playerPower) {
  const r = (Number(enemyPower) || 0) / Math.max(1, Number(playerPower) || 0);
  if (r > 1) return { label: "أقوى منك", cls: "bm-danger" };
  if (r > 0.9) return { label: "صعب", cls: "bm-warn" };
  if (r > 0.6) return { label: "متوسط", cls: "bm-warn" };
  return { label: "سهل", cls: "bm-ok" };
}

const fmt = (n) => Math.round(n).toLocaleString("en-US");

/**
 * @param {object} o
 * @param {string} o.enemyName
 * @param {number} o.enemyPower
 * @param {number} o.playerPower
 * @param {boolean} o.won
 * @param {string[]} [o.rewards] أسطر المكافآت في بطاقة النصر
 * @param {string} [o.title]
 * @param {Function} [o.onDone]
 * @returns {HTMLElement|null}
 */
export function showBattleScene(o) {
  if (typeof document === "undefined") { o.onDone?.(); return null; }
  document.querySelector(".battle-scene")?.remove();
  const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const el = document.createElement("div");
  el.className = "battle-scene";
  el.innerHTML = `
    <div class="bs-arena">
      <div class="bs-side bs-enemy">
        <img class="bs-art" src="${monsterArtFor(o.enemyName)}" alt="">
        <div class="bs-name">${o.enemyName}</div>
        <div class="bs-bar"><i style="width:100%"></i></div>
        <div class="bs-pow">⚔️ ${fmt(o.enemyPower)}</div>
      </div>
      <div class="bs-vs">VS</div>
      <div class="bs-side bs-player">
        <img class="bs-art" src="assets/images/army/leader-player.png" alt="">
        <div class="bs-name">جيشك</div>
        <div class="bs-bar bs-bar-me"><i style="width:100%"></i></div>
        <div class="bs-pow">👊 ${fmt(o.playerPower)}</div>
      </div>
    </div>
    <div class="bs-hint">المس للتخطي</div>`;
  document.body.appendChild(el);

  const enemy = el.querySelector(".bs-enemy");
  const me = el.querySelector(".bs-player");
  const eBar = enemy.querySelector(".bs-bar i");
  const mBar = me.querySelector(".bs-bar i");
  // كم يخسر جيشك: بقدر قوة الحارس نسبةً لقوتك (نصر سهل = خدش)
  const ratio = Math.min(1, (o.enemyPower || 0) / Math.max(1, o.playerPower || 1));
  const myLoss = o.won ? Math.round(15 + ratio * 55) : 100;
  const enemyLoss = o.won ? 100 : Math.round(40 + (1 - ratio) * 40);
  const rounds = reduce ? 1 : 4;
  const step = reduce ? 200 : 520;
  const timers = [];
  let finished = false;

  const pop = (side, txt, crit) => {
    const d = document.createElement("div");
    d.className = "bs-dmg" + (crit ? " bs-crit" : "");
    d.textContent = txt;
    side.appendChild(d);
    side.classList.remove("bs-hit");
    void side.offsetWidth;
    side.classList.add("bs-hit");
    setTimeout(() => d.remove(), 900);
  };

  for (let i = 1; i <= rounds; i++) {
    timers.push(setTimeout(() => {
      const ePct = Math.max(0, 100 - (enemyLoss * i) / rounds);
      eBar.style.width = ePct + "%";
      pop(enemy, "-" + fmt((o.playerPower * (0.18 + Math.random() * 0.12))), i === rounds && o.won);
    }, step * (2 * i - 1)));
    timers.push(setTimeout(() => {
      mBar.style.width = Math.max(0, 100 - (myLoss * i) / rounds) + "%";
      pop(me, "-" + fmt(o.enemyPower * (0.12 + Math.random() * 0.1)));
    }, step * 2 * i));
  }

  const finish = () => {
    if (finished) return;
    finished = true;
    timers.forEach(clearTimeout);
    eBar.style.width = (o.won ? 0 : 100 - enemyLoss) + "%";
    mBar.style.width = (100 - myLoss) + "%";
    el.classList.add("bs-done");
    const card = document.createElement("div");
    card.className = "bs-result " + (o.won ? "bs-win" : "bs-lose");
    card.innerHTML = `
      <div class="bs-result-title">${o.won ? "🏆 انتصرت!" : "💥 هُزمت"}</div>
      <div class="bs-result-sub">${o.title || ""}</div>
      ${(o.rewards || []).map((r) => `<div class="bs-reward">${r}</div>`).join("")}
      <button type="button" class="bs-ok">${o.won ? "رائع" : "حسنًا"}</button>`;
    el.appendChild(card);
    card.querySelector(".bs-ok").onclick = (e) => {
      e.stopPropagation();
      el.remove();
      o.onDone?.();
    };
  };

  timers.push(setTimeout(finish, step * (2 * rounds + 1)));
  el.addEventListener("click", (e) => {
    if (!finished && !e.target.closest(".bs-result")) finish();
  });
  return el;
}
