"use strict";

/**
 * =============================================================================
 *  🧭 «ماذا تبقّى لك» — خطوات تطوّر القرية الحالية بالترتيب
 * =============================================================================
 *  ثلاث خطوات متسلسلة، كل واحدة مربوطة بشروط اللعبة الحقيقية نفسها:
 *    1) بناء مباني القرية      ← VillageBuilding.fight (القوة + تكلفة البناء)
 *    2) ترقية المباني للحد الأقصى ← VillageBuilding.canUpgrade (تكلفة الترقية)
 *    3) الانتقال للقرية التالية  ← GameVillage.canMoveToNext + زعيم الفصل
 *  الخطوة التي تحققت كل شروطها لا تُعاد (تختفي)، فيرى اللاعب ما تبقّى فقط.
 *  دالة نقية بلا DOM كي تُختبر (tests/lands-guide.test.js).
 * =============================================================================
 */

export const GUIDE_RES_ICON = {
  gold: "🪙", cash: "💵", gems: "💎", hammers: "🔨", scrolls: "📜",
  food: "🌾", artifacts: "🏺", desertGem: "💠", water: "💧", wood: "🪵",
};

function fmt(n) {
  n = Math.floor(Number(n) || 0);
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K`;
  return String(n);
}

/** أول مورد ناقص من تكلفة ما: { res, have, need } أو null إن كانت التكلفة متاحة */
export function firstMissing(cost, economy) {
  for (const [res, amount] of Object.entries(cost || {})) {
    if (!(amount > 0)) continue;
    if (!economy?.canAfford?.(res, amount)) {
      return { res, have: Math.floor(economy?.resources?.[res] || 0), need: amount };
    }
  }
  return null;
}

function missingText(m) {
  return `ينقصك ${GUIDE_RES_ICON[m.res] || "•"} ${fmt(m.need - m.have)}`;
}

/** هل زعيم الفصل يمنع الانتقال؟ (نفس منطق زر الانتقال في شاشة أراضي) */
export function isBossBlocking(village, storyManager) {
  if (!storyManager) return false;
  const allMaxed = village.buildings.length > 0 && village.buildings.every(b => b.level >= (b.maxLevel || 1));
  if (allMaxed) return false;
  const chapter = storyManager.currentChapterData;
  const defeated = !!(chapter && storyManager.bossDefeated?.[chapter.id]);
  return !defeated && chapter?.village === village.currentVillageId && !!storyManager.isBossPending?.();
}

/**
 * @returns {Array<{key:string, step:number, icon:string, title:string, need:string,
 *   val:string, pct:number, ready:boolean, locked:boolean, action:{type:string,id?:string}}>}
 */
export function computeLandsGuide({ village, economy, storyManager = null } = {}) {
  if (!village || !Array.isArray(village.buildings) || !village.buildings.length) return [];
  const all = village.buildings;
  const built = all.filter(b => b.state === "ready");
  const steps = [];
  const power = Math.floor(economy?.power || 0);

  // ── 1) البناء ──
  if (built.length < all.length) {
    const constructing = all.find(b => b.state === "building");
    // الترتيب: الأضعف وحشًا أولًا، فهو الأسهل فتحًا
    const next = constructing || all
      .filter(b => b.state === "locked")
      .sort((a, b) => (a.currentMonsterPower || 0) - (b.currentMonsterPower || 0))[0];
    let need = "";
    let ready = false;
    if (constructing) {
      need = `⏳ قيد البناء… ${Math.max(1, Math.ceil(constructing.constructTimer || 0))}ث`;
    } else if (next) {
      const mp = next.currentMonsterPower || 0;
      const miss = firstMissing(next.cost, economy);
      if (power < mp) need = `⚔️ القوة ${fmt(power)}/${fmt(mp)} لهزيمة حارسه`;
      else if (miss) need = missingText(miss);
      else { need = "✅ جاهز للبناء — اضغط هنا"; ready = true; }
    }
    steps.push({
      key: "build", icon: next?.icon || "🧱",
      title: next ? `ابنِ ${next.name}` : "ابنِ مباني القرية",
      need, ready, locked: false,
      val: `${built.length}/${all.length}`,
      pct: Math.round((built.length / all.length) * 100),
      action: { type: "building", id: next?.id },
    });
  }

  // ── 2) الترقية للحد الأقصى ──
  const totalMax = all.reduce((s, b) => s + (b.maxLevel || 1), 0);
  const totalLvl = built.reduce((s, b) => s + Math.min(b.level || 0, b.maxLevel || 1), 0);
  if (totalLvl < totalMax) {
    const upgradable = built.filter(b => b.level < b.maxLevel);
    // الأقل مستوى أولًا؛ وعند التساوي ما يمكن ترقيته الآن
    const target = upgradable.sort((a, b) =>
      (a.level - b.level) || (Number(b.canUpgrade?.(economy)) - Number(a.canUpgrade?.(economy))))[0];
    let need;
    let ready = false;
    if (!target) need = built.length ? "🔒 المبنية بلغت أقصى مستوى: ابنِ التالي" : "🔒 ابنِ مبنى أولًا";
    else if (target.canUpgrade?.(economy)) { need = "✅ جاهزة للترقية — اضغط هنا"; ready = true; }
    else {
      const miss = firstMissing(target.currentUpgradeCost, economy);
      need = miss ? missingText(miss) : "";
    }
    steps.push({
      key: "upgrade", icon: target?.icon || "⬆️",
      title: target ? `رقِّ ${target.name} إلى ${target.level + 1}` : "رقِّ المباني",
      need, ready, locked: !target,
      val: `${totalLvl}/${totalMax}`,
      pct: Math.round((totalLvl / totalMax) * 100),
      action: { type: "upgrade", id: target?.id },
    });
  }

  // ── 3) الانتقال للقرية التالية ──
  const next = village.nextVillage;
  if (next) {
    const allMaxed = totalLvl >= totalMax;
    const conds = [
      { ok: built.length === all.length, text: `🔒 ابنِ كل المباني أولًا (${built.length}/${all.length})` },
      {
        ok: !isBossBlocking(village, storyManager),
        text: `⚔️ اهزم ${storyManager?.currentBoss?.name || "زعيم الفصل"} في الحملة`,
      },
      {
        ok: allMaxed || (economy?.level || 1) >= (next.levelRequired || 1),
        text: `⭐ المستوى ${economy?.level || 1}/${next.levelRequired} (أو رقِّ كل المباني)`,
      },
    ];
    const miss = firstMissing(next.moveCost, economy);
    conds.push({ ok: !miss, text: miss ? missingText(miss) : "" });
    const metCount = conds.filter(c => c.ok).length;
    const firstBlock = conds.find(c => !c.ok);
    steps.push({
      key: "move", icon: next.icon || "🚀",
      title: `انتقل إلى ${next.name}`,
      need: firstBlock ? firstBlock.text : "✅ جاهز للانتقال — اضغط هنا",
      ready: !firstBlock,
      locked: !conds[0].ok,
      // قبل اكتمال البناء لا معنى لعدّ الشروط الأخرى: المربع مقفل
      val: conds[0].ok ? `${metCount}/${conds.length} شروط` : "🔒",
      pct: conds[0].ok ? Math.round((metCount / conds.length) * 100) : 0,
      action: { type: firstBlock && !conds[1].ok && conds[0].ok ? "campaign" : "move" },
    });
  }

  return steps.map((s, i) => ({ ...s, step: i + 1 }));
}

/**
 * يضيف خطوة اللاعب الجديد (js/first-steps.js) إلى الصف بعد بناء أول مبنى، فلا تزاحم «ابنِ خيمة
 * القائد». الصف يتسع لثلاث بطاقات: تأخذ مكان البطاقة المقفلة الأخيرة.
 */
export function withFirstStep(steps, card, village) {
  if (!card || !village?.buildings?.some((b) => b.state === "ready")) return steps;
  return [card, ...steps.slice(0, 2)];
}
