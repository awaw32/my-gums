import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

// كل رسالة يعالجها TradeMarket.handleNetMessage يجب أن يمرّرها network-sync إليه
// (رد التبادل market_convert_response كان ناقصًا: الخادم يصرف والواجهة لا تتغير)
describe("توجيه رسائل السوق", () => {
  it("network-sync يمرر كل أنواع الرسائل التي يعالجها السوق", () => {
    const tm = readFileSync(new URL("../js/trade-market.js", import.meta.url), "utf8");
    const ns = readFileSync(new URL("../js/network-sync.js", import.meta.url), "utf8");
    const body = tm.slice(tm.indexOf("handleNetMessage(msg) {"));
    const handled = [...body.matchAll(/case "(market_[a-z_]+)"/g)].map((m) => m[1]);
    expect(handled).toContain("market_convert_response");
    const block = ns.slice(ns.indexOf("رسائل السوق"), ns.indexOf("window._tradeMarket.handleNetMessage"));
    for (const t of handled) expect(block, t).toContain(`case "${t}"`);
  });
});
