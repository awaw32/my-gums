// ═══════════════════════════════════════════════════════════════════
//  📅 «اليوم» — ما ينتظرك اليوم: هدية مجلس الشيوخ، تحديات أنماط الحرب
//  الثلاثة، وجوائز مركز الأحداث الجاهزة. صارت قسمًا داخل شاشة «المهام»
//  (لا أيقونة مستقلة)، ولا تمنح شيئًا بنفسها: كل سطر يفتح مكان الاستلام.
// ═══════════════════════════════════════════════════════════════════

const MODE_ICONS = { extraction: "🪙", horde: "🌊", cave: "🕯️" };

/** بنود اليوم (دالة نقية تُختبر) */
export function computeToday(ui) {
  const items = [];
  const dl = ui?.dailyLogin;
  if (dl) {
    const canClaim = dl.lastClaimDate !== new Date().toDateString();
    items.push({ key: "gift", icon: "🎁", text: canClaim ? "هدية مجلس الشيوخ جاهزة" : "استلمت هدية اليوم", done: !canClaim, ready: canClaim, go: "daily" });
  }
  const lm = typeof window !== "undefined" ? window._loadoutManager : null;
  const challenges = lm?.progress?.getDailyChallenges?.() || [];
  for (const c of challenges) {
    items.push({
      key: c.id, kind: "challenge", icon: MODE_ICONS[c.mode] || "🎯", text: c.text,
      progress: `${c.progress}/${c.target}`, done: !!c.done, go: "war",
    });
  }
  // 🎟️🐉⚔️ من ملخص الخادم (مركز الأحداث)
  const rs = typeof window !== "undefined" ? window._retentionUI?.summary : null;
  if (rs && Object.keys(rs).length) {
    if (rs.bossPending) items.push({ key: "boss_prize", icon: "🎁", text: "جائزة الزعيم العالمي جاهزة", ready: true, open: "boss" });
    items.push({ key: "boss", icon: "🐉", text: rs.bossAttacks ? `اضرب الزعيم العالمي (صحته ${rs.bossHpPct}%)` : "استخدمت ضربات الزعيم اليوم", done: !rs.bossAttacks, open: "boss" });
    if (rs.seasonClaimable) items.push({ key: "season_pass", icon: "🎟️", text: "مكافآت تذكرة الموسم جاهزة", ready: true, open: "season" });
    if (rs.tribePending) items.push({ key: "tribe_prize", icon: "⚔️", text: "جائزة حرب القبائل جاهزة", ready: true, open: "tribe" });
    if (rs.albumClaimable) items.push({ key: "album", icon: "📖", text: "مجموعة مكتملة في الألبوم", ready: true, open: "album" });
  }
  const done = items.filter((i) => i.done).length;
  return { items, done, total: items.length, hasReady: items.some((i) => i.ready) };
}
