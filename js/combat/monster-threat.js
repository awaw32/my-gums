// ═══════════════════════════════════════════════════════════════════
//  💀 قوة الوحش فوق رأسه: رقم على مقياس قوتك نفسه، ولون حسب الخطر.
//  يُقارن «كم ضربة منك تقتله» مع «كم ضربة منه تقتلك» (القائد وحده، بلا الجيش).
//  قوة الوحش = قوتك × √(النسبة): إن كانت أكبر من قوتك فهو يغلبك وحدك.
// ═══════════════════════════════════════════════════════════════════

export const THREAT_TIERS = [
  { id: "easy", max: 0.35, color: "#5fe06f", label: "سهل" },
  { id: "even", max: 0.8, color: "#ffd166", label: "متكافئ" },
  { id: "hard", max: 1.6, color: "#ff9f43", label: "قوي" },
  { id: "deadly", max: Infinity, color: "#ff4d4d", label: "خطر" },
];

/**
 * @param {{monsterHp:number, monsterDmg:number, myHit:number, myHp:number, myPower:number}} o
 * @returns {{ratio:number, power:number, tier:object}|null}
 */
export function monsterThreat({ monsterHp, monsterDmg, myHit, myHp, myPower }) {
  if (!(monsterHp > 0) || !(monsterDmg > 0) || !(myHp > 0)) return null;
  const myHits = monsterHp / Math.max(1, myHit || 1);
  const itsHits = myHp / monsterDmg;
  const ratio = myHits / Math.max(0.01, itsHits);
  const tier = THREAT_TIERS.find((t) => ratio < t.max);
  const power = Math.max(1, Math.round(Math.max(1, myPower || 1) * Math.sqrt(ratio)));
  return { ratio, power, tier };
}

/** 41200 → «41.2K» */
export function compactPower(n) {
  const v = Math.round(Number(n) || 0);
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M`;
  if (v >= 1e4) return `${(v / 1e3).toFixed(v >= 1e5 ? 0 : 1)}K`;
  return String(v);
}

/** يرسم شارة القوة فوق اسم الوحش (ctx مُزاح إلى موقع الوحش) */
export function drawThreatBadge(ctx, threat, y) {
  if (!threat) return;
  const text = `⚔️ ${compactPower(threat.power)} · ${threat.tier.label}`;
  ctx.font = "bold 10px Cairo, sans-serif";
  const w = ctx.measureText(text).width + 12;
  ctx.fillStyle = "rgba(30,14,6,0.72)";
  ctx.beginPath();
  ctx.roundRect(-w / 2, y - 11, w, 15, 7);
  ctx.fill();
  ctx.strokeStyle = threat.tier.color;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = threat.tier.color;
  ctx.textAlign = "center";
  ctx.fillText(text, 0, y);
}
