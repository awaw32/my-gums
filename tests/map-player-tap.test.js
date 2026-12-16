// @vitest-environment jsdom
/**
 * 👆 لمس لاعب آخر على الخريطة يجب أن يفتح بطاقته (هجوم · صديق · فريق · مراسلة)
 * حتى حين يلمس اللاعب جنوده، أو يقف بجانب وحش يقاتله، أو يُلمس اسمه في «المتصلون».
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { WorldMap } from "../js/world.js";
import { GameUI } from "../js/ui/ui-core.js";

function makeWorld({ players = [], monsters = [] } = {}) {
  const w = Object.create(WorldMap.prototype);
  w.otherPlayers = new Map(players.map((p) => [p.username, p]));
  w.monsters = monsters;
  w.engine = { camera: { zoom: 1 } };
  w.treasureChests = [];
  w.drops = [];
  w.leader = { x: 0, y: 0 };
  w.armyUnits = [];
  w.findTreasureChestAt = () => -1;
  w.findDropAt = () => -1;
  w._showPvPMenu = vi.fn();
  w._hidePvPMenu = vi.fn();
  w.engageMonster = vi.fn();
  return w;
}

describe("👆 لمس لاعب على الخريطة", () => {
  it("لمس أحد جنوده يختار اللاعب نفسه", () => {
    const p = { username: "b", x: 1000, y: 1000, _troops: [{ x: 900, y: 1040 }, { x: 860, y: 1060 }] };
    const w = makeWorld({ players: [p] });
    expect(w.findOtherPlayerAt(860, 1055)).toBe(p);
    expect(w.findOtherPlayerAt(700, 1200)).toBe(null);
  });

  it("لاعب يقاتل وحشًا ملاصقًا له: اللمس على اللاعب يفتح بطاقته لا الهجوم على الوحش", () => {
    const p = { username: "b", x: 1000, y: 1000 };
    const m = { alive: true, x: 1040, y: 1000, radius: 16 };
    const w = makeWorld({ players: [p], monsters: [m] });
    w.onTap(1000, 985);
    expect(w._showPvPMenu).toHaveBeenCalledWith(p);
    expect(w.engageMonster).not.toHaveBeenCalled();
    // واللمس على الوحش نفسه ما زال يهاجمه
    w.onTap(1042, 1000);
    expect(w.engageMonster).toHaveBeenCalledWith(m);
  });
});

describe("👥 قائمة «المتصلون»", () => {
  afterEach(() => { document.body.innerHTML = ""; });

  function makeUi(world) {
    document.body.innerHTML = `<div id="player-panel"><span id="player-count"></span><div id="player-list"></div></div>`;
    const ui = Object.create(GameUI.prototype);
    ui.world = null;
    ui.store = null;
    GameUI.prototype.initPlayerPanel.call(ui);
    ui.world = world;
    ui.economy = { power: 1000 };
    return ui;
  }

  it("لمس اسم لاعب يفتح بطاقته", () => {
    const world = { username: "me", openPlayerCardByName: vi.fn(), sessionStats: {} };
    const ui = makeUi(world);
    const list = [{ username: "me" }, { username: "b", army_power: 900, kills: 3 }];
    ui._lastPlayerList = list;
    ui.updatePlayerPanel(list);
    document.querySelector('.player-item[data-name="b"] .player-item-name').click();
    expect(world.openPlayerCardByName).toHaveBeenCalledWith("b", list[1]);
  });

  it("تحديث بلا تغيير لا يعيد بناء الصفوف (كي لا تضيع لمسة بين الضغط والرفع)", () => {
    const world = { username: "me", openPlayerCardByName: vi.fn(), sessionStats: {} };
    const ui = makeUi(world);
    const list = [{ username: "b", army_power: 900 }];
    ui.updatePlayerPanel(list);
    const row = document.querySelector('.player-item[data-name="b"]');
    ui.updatePlayerPanel([{ username: "b", army_power: 900 }]);
    expect(document.querySelector('.player-item[data-name="b"]')).toBe(row);
    ui.updatePlayerPanel([{ username: "b", army_power: 950 }]);
    expect(document.querySelector('.player-item[data-name="b"]')).not.toBe(row);
  });

  it("لاعب ليس على خريطتك: تُفتح البطاقة وزر الهجوم معطّل", async () => {
    const w = makeWorld();
    w.username = "me";
    w.store = { set() {}, get() { return null; }, on() { return null; } };
    w.economy = { power: 1000 };
    w.partyMembers = [];
    w._showPvPMenu = WorldMap.prototype._showPvPMenu;
    w.openPlayerCardByName("far", { army_power: 500 });
    const card = document.getElementById("so-card");
    expect(card).not.toBeNull();
    expect(card.querySelector('[data-act="attack"]').disabled).toBe(true);
    expect(card.querySelector('[data-act="invite"]')).not.toBeNull();
    expect(card.textContent).toContain("ليس على خريطتك");
  });
});
