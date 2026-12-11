// ═══════════════════════════════════════════════════════════════════
//  📅 «اليوم» — ما ينتظرك اليوم في مكان واحد: هدية مجلس الشيوخ، تحديات
//  أنماط الحرب الثلاثة، ونقاط موسم الحرب المتبقية. لا يمنح شيئًا بنفسه:
//  كل سطر يفتح المكان الذي يُستلم منه (المكافآت تبقى عبر الخادم كما هي).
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
      key: c.id, icon: MODE_ICONS[c.mode] || "🎯", text: c.text,
      progress: `${c.progress}/${c.target}`, done: !!c.done, go: "war",
    });
  }
  const s = ui?.world?._warSeason;
  if (s && Number.isFinite(s.dailyLeft)) {
    items.push({ key: "season", icon: "🏆", text: s.dailyLeft > 0 ? `${s.dailyLeft} نقطة موسم متبقية اليوم` : "جمعت كل نقاط الموسم اليوم", done: s.dailyLeft <= 0, go: "war" });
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

export function openTodayPanel(ui) {
  document.getElementById("today-overlay")?.remove();
  const t = computeToday(ui);
  const el = document.createElement("div");
  el.id = "today-overlay";
  el.className = "today-overlay";
  el.innerHTML = `
    <div class="today-card">
      <button class="today-close" type="button">✕</button>
      <div class="today-title">📅 اليوم</div>
      <div class="today-sub">${t.done}/${t.total} منجز · يتجدد كل يوم</div>
      <div class="today-track"><div class="today-fill" style="width:${t.total ? (t.done / t.total) * 100 : 0}%"></div></div>
      <div class="today-list">${t.items.map((i, n) => `
        <button type="button" class="today-item${i.done ? " done" : ""}${i.ready ? " ready" : ""}" data-n="${n}">
          <span class="today-item-icon">${i.done ? "✅" : i.icon}</span>
          <span class="today-item-text">${i.text}</span>
          ${i.progress ? `<span class="today-item-prog">${i.progress}</span>` : ""}
          ${i.ready ? '<span class="today-item-go">استلم</span>' : ""}
        </button>`).join("")}</div>
    </div>`;
  document.body.appendChild(el);
  const close = () => el.remove();
  el.querySelector(".today-close").addEventListener("click", close);
  el.addEventListener("click", (e) => { if (e.target === el) close(); });
  el.querySelectorAll(".today-item").forEach((b) => b.addEventListener("click", () => {
    const item = t.items[Number(b.dataset.n)];
    close();
    if (item?.open) window._retentionUI?.open(item.open);
    else if (item?.go) ui.showScreen(item.go);
  }));
}
