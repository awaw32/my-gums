"use strict";

/**
 * 🧭 الانتقال المباشر إلى أي مكان في اللعبة (زر «اذهب» في شاشة نهاية النمط
 * ونافذة «من أين أجلب المورد»). يغلق أي نافذة مفتوحة فوق الشاشة.
 */
export const DESTINATIONS = {
  territories: { icon: "🏜️", label: "الأراضي" },
  war: { icon: "⚔️", label: "صفحة الحرب" },
  extraction: { icon: "🪙", label: "نمط الاستخراج" },
  horde: { icon: "🌊", label: "نمط الحشد" },
  cave: { icon: "🕯️", label: "كهف الاستكشاف" },
  weapons: { icon: "🗡️", label: "الأسلحة" },
  army: { icon: "💪", label: "ساحة الجيش" },
  knowledge: { icon: "📜", label: "المعرفة" },
  kingdom: { icon: "🏛️", label: "مباني المملكة" },
  shop: { icon: "🛒", label: "المتجر" },
  invest: { icon: "📈", label: "الاستثمار" },
  market: { icon: "⚖️", label: "السوق" },
  oasis: { icon: "🌴", label: "الواحات" },
  map: { icon: "🗺️", label: "الخريطة المفتوحة" },
};

const OVERLAYS = [
  "mode-end-overlay", "res-source-overlay", "weapons-library-overlay", "army-yard-overlay",
  "kb-overlay", "shop-overlay", "invest-overlay", "loadout-overlay", "market-overlay",
];

export function closeOverlays() {
  if (typeof document === "undefined") return;
  for (const id of OVERLAYS) document.getElementById(id)?.remove();
  document.querySelectorAll(".kb-sheet, .wd-overlay:not(.hidden)").forEach((el) => {
    if (el.classList.contains("wd-overlay")) el.classList.add("hidden");
  });
}

/** @param {object} ui GameUI  @param {string} dest مفتاح من DESTINATIONS */
export async function goTo(ui, dest) {
  if (!ui) return;
  const world = ui.world;
  closeOverlays();
  // الخروج من أي نمط أو خريطة أولًا (يعيد واجهة الصفحات)
  const canvasOpen = typeof document !== "undefined" && !document.getElementById("gameCanvas")?.classList.contains("hidden");
  if (world?._activeMode || canvasOpen) {
    try { await world?.exitWorldMap?.(); } catch { /* يكمل التنقل */ }
  }
  const promo = (sub, tab) => {
    ui.showScreen("promotion");
    ui._promoSubPage = sub;
    if (tab) ui._knowledgeTab = tab;
    ui.renderPromotion?.();
  };
  switch (dest) {
    case "territories": ui.showScreen("territories"); break;
    case "war": ui.showScreen("war"); break;
    case "extraction": case "horde": case "cave":
      ui.showScreen("war");
      ui.showLoadoutScreen?.(dest);
      break;
    case "weapons": promo(null); ui._openWeaponsLibrary?.(); break;
    case "army": promo(null); ui._openArmyYard?.(); break;
    case "knowledge": promo("knowledge", "research"); break;
    case "kingdom": promo(null); ui._openKingdomBuildings?.(); break;
    case "shop": promo(null); ui._openShop?.(); break;
    case "invest": promo(null); ui._openInvestments?.(); break;
    case "market": ui.showScreen("market"); break;
    case "oasis": ui.showScreen("oases"); break;
    case "map": ui.enterAdventure?.(); break;
    default: ui.showScreen("territories");
  }
}
