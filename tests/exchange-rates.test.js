import { describe, it, expect } from "vitest";
import { TradeMarket } from "../js/trade-market.js";

/**
 * 💱 أسعار الصرف — قاعدة أساسية: البيع لا يربح على الشراء.
 * كان المتجر يبيع الذهب بـ10 💵 ويشتريه بـ50 💵 (دورة ربح 2×)، والجوهرة
 * بـ200 💵 مقابل 80 في السوق — أي طباعة موارد مجانية.
 */
describe("💱 أسعار الصرف", () => {
  const R = TradeMarket.CONVERSION_RATES;
  const S = TradeMarket.SHOP_RATES;

  it("المتجر يبيع بسعر السوق أو أقل", () => {
    expect(S.gold_to_cash).toBeLessThanOrEqual(R.gold_to_cash);
    expect(S.gems_to_cash).toBeLessThanOrEqual(R.gems_to_cash);
  });

  it("المتجر يشتري بسعر السوق أو أعلى (هامش تاجر)", () => {
    expect(S.cash_to_gold).toBeGreaterThanOrEqual(1 / R.cash_to_gold);
    expect(S.cash_to_gems).toBeGreaterThanOrEqual(1 / R.cash_to_gems);
  });

  it("لا ربح من دورة بيع ثم شراء (ذهب)", () => {
    // ابيع 1 ذهب → 4 💵 ؛ أشتري ذهب بـ6 💵 ⇒ خسارة
    const earned = S.gold_to_cash;
    const cost = S.cash_to_gold;
    expect(cost).toBeGreaterThan(earned);
  });

  it("لا ربح من دورة بيع ثم شراء (جواهر)", () => {
    expect(S.cash_to_gems).toBeGreaterThan(S.gems_to_cash);
  });

  it("لا ربح من دورة الشراء ثم البيع في السوق نفسه", () => {
    // شراء 1 ذهب بـ(1/0.2)=5 مال ثم بيعه بـ4 مال ⇒ خسارة
    expect(1 / R.cash_to_gold).toBeGreaterThan(R.gold_to_cash);
    expect(1 / R.cash_to_gems).toBeGreaterThan(R.gems_to_cash);
  });

  it("SHOP_UNITS يحمل أسعار البيع/الشراء المعلنة صراحة", () => {
    const U = TradeMarket.SHOP_UNITS;
    // البيع بسعر السوق تمامًا
    expect(U.gold_to_cash).toMatchObject({ pay: 1, get: 4, from: "gold", to: "cash" });
    expect(U.gems_to_cash).toMatchObject({ pay: 1, get: 80, from: "gems", to: "cash" });
    // الشراء بهامش تاجر
    expect(U.cash_to_gold).toMatchObject({ pay: 6, get: 1, from: "cash", to: "gold" });
    expect(U.cash_to_gems).toMatchObject({ pay: 125, get: 1, from: "cash", to: "gems" });
  });
});
