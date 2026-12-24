// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { GameUI } from "../js/ui/ui-core.js";

describe("🏪 الرجوع من السوق", () => {
  it("يتذكر الصفحة التي جاء منها اللاعب، ولو أُعيد رسم السوق", () => {
    const ui = Object.create(GameUI.prototype);
    Object.assign(ui, { currentScreen: "promotion", screens: {}, els: { content: document.createElement("div") }, closeQuickPanel() {}, renderScreen() {} });
    ui.showScreen("market");
    ui.showScreen("market");
    expect(ui._marketPrevScreen).toBe("promotion");
    ui.showScreen("war");
    ui.showScreen("market");
    expect(ui._marketPrevScreen).toBe("war");
  });
});
