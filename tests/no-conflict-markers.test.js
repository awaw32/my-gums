import { describe, it, expect } from "vitest";
import { execFileSync } from "child_process";

describe("علامات تعارض الدمج", () => {
  it("لا ملف في المستودع يحمل علامات تعارض (ظهرت مرة نصًا فوق صفحة اللعبة)", () => {
    let hits = "";
    // git grep يخرج برمز 1 حين لا يجد شيئًا
    try { hits = execFileSync("git", ["grep", "-nIE", "^(<{7}|>{7}) ", "--", "."], { encoding: "utf8" }); } catch (e) { if (e.status !== 1) throw e; }
    expect(hits).toBe("");
  });
});
