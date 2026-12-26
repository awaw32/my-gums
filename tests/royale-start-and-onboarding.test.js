// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { brHeadcount, clearOfRocks, injectBRMethods } from "../js/world-br.js";
import { injectUpdateMethods } from "../js/world-update.js";
import { handleMapEventMessage } from "../js/map-events.js";
import { HordeMode } from "../js/modes/horde-mode.js";
import { TutorialManager } from "../js/tutorial.js";
import { GameUI } from "../js/ui/ui-core.js";

const { MAP_OBSTACLES, nearObstacle } = createRequire(import.meta.url)("../server/logic/mapObstacles.js");

afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });

describe("👑 بداية المعركة الملكية", () => {
  it("عدّاد الأحياء لا يعدّ اللاعب مرتين ولا من هم خارج الملكية", () => {
    const me = { username: "me", mode: "battle_royale", br_alive: true };
    expect(brHeadcount([me], "me")).toEqual({ alive: 1, total: 1 });
    const list = [me, { username: "a", mode: "battle_royale", br_alive: true },
      { username: "b", mode: "battle_royale", br_alive: false }, { username: "c", mode: "campaign", br_alive: true }];
    expect(brHeadcount(list, "me")).toEqual({ alive: 2, total: 3 });
    expect(brHeadcount(list, "me", false)).toEqual({ alive: 1, total: 3 });
  });

  it("لا تبدأ نقطة ظهور داخل صخرة أو خارج الخريطة", () => {
    class W {}
    injectBRMethods(W);
    const w = Object.assign(new W(), { brMapSize: 2000, brAlivePlayers: [], MAP_OBSTACLES });
    for (let i = 0; i < 300; i++) {
      for (const p of w._genBRSpawnPoints()) {
        expect(nearObstacle(p.x, p.y, 40)).toBe(false);
        expect(p.x > 0 && p.y > 0 && p.x < 2000 && p.y < 2000).toBe(true);
      }
    }
    const open = { x: 1000, y: 1000 };
    expect(clearOfRocks(open, MAP_OBSTACLES, 2000)).toBe(open);
  });

  it("التوسيط بعد نقل البطل إلى نقطة البداية، والكاميرا تتبعه", () => {
    const src = readFileSync("js/main.js", "utf8");
    expect(src.indexOf("world.startBRMatch()")).toBeGreaterThan(0);
    expect(src.indexOf("world.recenterCamera?.()", src.indexOf("world.initBR()"))).toBeGreaterThan(src.indexOf("world.startBRMatch()"));
    class W {}
    injectUpdateMethods(W);
    const w = Object.assign(new W(), { leader: { x: 1700, y: 1000 }, engine: {} });
    const cam = { x: 0, y: 0, w: 400, h: 800 };
    for (let i = 0; i < 120; i++) w._followLeaderCamera(1 / 60, cam);
    expect(cam.x).toBeCloseTo(1500, 0);
    expect(cam.y).toBeCloseTo(600, 0);
  });

  it("هجوم القافلة لا يُعلن داخل الأنماط", () => {
    const run = (extra) => {
      const store = { set: vi.fn() };
      handleMapEventMessage({ leader: { x: 0, y: 0 }, store, ...extra }, { type: "caravan_raid", x: 10, y: 10, count: 2 });
      return store.set.mock.calls.length;
    };
    expect(run({ mode: "campaign" })).toBe(1);
    expect(run({ mode: "battle_royale" })).toBe(0);
    expect(run({ mode: "horde", _activeMode: {} })).toBe(0);
  });
});

describe("🌊 الحشد الفردي", () => {
  it("مدى الهجوم يغطي الخريطة كلها فلا يبقى وحش بعيدًا وتتوقف الموجة", () => {
    const w = { W: 2400, H: 2400 };
    expect(new HordeMode(w)._hordeAggroRange).toBeGreaterThanOrEqual(Math.hypot(w.W, w.H) * 0.85);
  });
});

describe("🏕️ بداية اللاعب الجديد", () => {
  function setup(state) {
    document.body.innerHTML = '<div id="modal-overlay" class="hidden"></div><div id="dk-guide"><button class="dk-guide-card"></button></div>';
    const tutorial = new TutorialManager();
    tutorial._onComplete = vi.fn();
    const ui = Object.assign(Object.create(GameUI.prototype), {
      tutorial, currentScreen: "territories", world: {}, village: { buildings: [{ state }] },
    });
    return ui;
  }

  it("قبل أول مبنى: لا نافذة، بطاقة الهدف تلمع فقط", () => {
    vi.useFakeTimers();
    const ui = setup("ruins");
    ui.showTutorialStep();
    vi.advanceTimersByTime(5000);
    expect(document.querySelector(".dk-guide-card").classList.contains("dk-guide-pulse")).toBe(true);
    expect(ui.tutorial.needsTutorial).toBe(true);
    expect(ui.tutorial._onComplete).not.toHaveBeenCalled();
    ui.village.buildings[0].state = "ready";
    vi.advanceTimersByTime(1000);
    expect(ui.tutorial._onComplete).toHaveBeenCalledTimes(1);
  });

  it("الهدية تنتظر حتى تُغلق أي نافذة أخرى", () => {
    vi.useFakeTimers();
    const ui = setup("ready");
    const story = document.createElement("div");
    story.id = "story-overlay";
    document.body.appendChild(story);
    ui.showTutorialStep();
    vi.advanceTimersByTime(3000);
    expect(ui.tutorial.needsTutorial).toBe(true);
    story.remove();
    vi.advanceTimersByTime(1000);
    expect(ui.tutorial.needsTutorial).toBe(false);
  });

  it("من توقف وسط الدرس القديم لا يعلق", () => {
    const t = new TutorialManager();
    t.loadState({ completed: false, currentStep: 1, dismissed: false });
    expect(t.needsTutorial).toBe(false);
  });
});
