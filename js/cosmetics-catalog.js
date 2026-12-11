// 🎭 عرض الألقاب والهالات على الخريطة — نسخة العميل من server/logic/cosmetics-shop.js
// (الأيقونة واللون فقط). التطابق محمي بـ tests/retention-client.test.js.
export const COSMETIC_VIEW = {
  title_ruby: { category: "title", icon: "👑", color: "#e74c3c" },
  title_emerald: { category: "title", icon: "👑", color: "#2ecc71" },
  title_sapphire: { category: "title", icon: "👑", color: "#3498db" },
  title_loyal_sheikh: { category: "title", icon: "🏛️", color: "#f1c40f" },
  title_br_champion: { category: "title", icon: "🏆", color: "#e67e22" },
  title_monster_hunter: { category: "title", icon: "🏹", color: "#27ae60" },
  title_collector: { category: "title", icon: "📚", color: "#8e44ad" },
  title_boss_slayer: { category: "title", icon: "🐉", color: "#c0392b" },
  aura_veteran: { category: "aura", icon: "🔴", color: "#e74c3c" },
  aura_weaponmaster: { category: "aura", icon: "🟣", color: "#9b59b6" },
  aura_tribe_banner: { category: "aura", icon: "🔵", color: "#3498db" },
  aura_desert_king: { category: "aura", icon: "🟡", color: "#ffd700" },
  title_s_dunes: { category: "title", icon: "🐪", color: "#d4a017" },
  title_s_dunes_p: { category: "title", icon: "👑", color: "#ff8c00" },
  aura_s_dunes: { category: "aura", icon: "🟠", color: "#e0b060" },
  aura_s_dunes_p: { category: "aura", icon: "🟧", color: "#ff8c00" },
  title_s_oasis: { category: "title", icon: "🌴", color: "#2ecc71" },
  title_s_oasis_p: { category: "title", icon: "👑", color: "#1abc9c" },
  aura_s_oasis: { category: "aura", icon: "🟢", color: "#58d68d" },
  aura_s_oasis_p: { category: "aura", icon: "🟩", color: "#1abc9c" },
  title_s_night: { category: "title", icon: "🌙", color: "#a569bd" },
  title_s_night_p: { category: "title", icon: "👑", color: "#7d3c98" },
  aura_s_night: { category: "aura", icon: "🟪", color: "#bb8fce" },
  aura_s_night_p: { category: "aura", icon: "⚫", color: "#5b2c6f" },
};

/** لقب اللاعب للعرض: { icon, color } أو null */
export function titleView(cosmetics) {
  const v = COSMETIC_VIEW[cosmetics?.titleColor];
  return v && v.category === "title" ? v : null;
}

/** لون هالة اللاعب أو null */
export function auraColor(cosmetics) {
  const v = COSMETIC_VIEW[cosmetics?.aura];
  return v && v.category === "aura" ? v.color : null;
}

/** يرسم هالة متوهجة نابضة تحت القائد (ctx مُزاح مسبقًا إلى مركز القائد) */
export function drawAura(ctx, color, radius, t = 0) {
  if (!color) return;
  const pulse = 0.75 + 0.25 * Math.sin(t / 300);
  ctx.save();
  ctx.globalAlpha = 0.55 * pulse;
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.ellipse(0, radius * 0.6, radius * 1.05, radius * 0.38, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 0.18 * pulse;
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}
