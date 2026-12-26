// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

let mod, sent, grants;
async function load() { vi.resetModules(); mod = await import("../js/gate-run/progress.js"); }
const reply = (o) => mod.onGateRunMessage({ type: "gate_run_claim_response", day: 9, round: 2, ok: true, granted: { cash: 100 }, ...o });

beforeEach(async () => {
  vi.useFakeTimers();
  localStorage.clear();
  localStorage.setItem("player_username", "n");
  sent = []; grants = [];
  window._world = { _sendWS: (m) => sent.push(m) };
  window._retentionUI = { applyGrant: (g) => grants.push(g), celebrate: vi.fn() };
  await load();
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe("فوز طريق البوابات مع انقطاع الشبكة (الجوال)", () => {
  it("يعيد الإرسال حتى يصل الرد، ويطبق الجائزة مرة واحدة", async () => {
    const claim = mod.claimRound(9, 2);
    await vi.advanceTimersByTimeAsync(6500);
    expect(await claim).toMatchObject({ ok: false, reason: "offline" });
    expect(mod.hasPendingWin()).toBe(true);
    await vi.advanceTimersByTimeAsync(20000);
    expect(sent.length).toBeGreaterThan(4);
    expect(sent.at(-1)).toEqual({ type: "gate_run_claim", day: 9, round: 2 });
    reply({});
    reply({ again: true });
    expect(grants).toEqual([{ cash: 100 }]);
    expect(window._retentionUI.celebrate).toHaveBeenCalledOnce();
    const n = sent.length;
    await vi.advanceTimersByTimeAsync(20000);
    expect(sent.length).toBe(n);
  });

  it("ضاع الرد الأول وحده: الرد المكرر يطبق الجائزة في نفس الجلسة", () => {
    mod.claimRound(9, 2);
    reply({ again: true });
    expect(grants).toHaveLength(1);
  });

  it("بعد إعادة فتح اللعبة: فوز لم يصل يُدفع، وفوز وصل لا يُطبق مرتين", async () => {
    mod.claimRound(9, 2);
    await load();
    mod.refreshGateRun(() => {});
    expect(sent.at(-2)).toMatchObject({ type: "gate_run_claim", round: 2 });
    reply({ again: true });
    expect(grants).toHaveLength(0);
    mod.claimRound(9, 3);
    await load();
    mod.refreshGateRun(() => {});
    reply({ round: 3 });
    expect(grants).toHaveLength(1);
  });

  it("فوز لاعب آخر على نفس الجهاز لا يُرسل باسمك", () => {
    mod.claimRound(9, 2);
    localStorage.setItem("player_username", "other");
    expect(mod.hasPendingWin()).toBe(false);
  });
});
