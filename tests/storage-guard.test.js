// @vitest-environment node
import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import vm from "vm";

const SRC = fs.readFileSync(path.resolve("config/storage-guard.js"), "utf8");

function run(windowObj) {
  vm.runInNewContext(SRC, { window: windowObj, Object });
  return windowObj;
}

describe("config/storage-guard.js", () => {
  it("يستبدل التخزين الذي يرمي استثناءً ببديل في الذاكرة", () => {
    const win = {};
    Object.defineProperty(win, "localStorage", {
      configurable: true,
      get() {
        throw new Error("SecurityError");
      },
    });
    run(win);
    expect(win.__storageFallback).toBe(true);
    win.localStorage.setItem("a", 5);
    expect(win.localStorage.getItem("a")).toBe("5");
    expect(win.localStorage.length).toBe(1);
    expect(win.localStorage.key(0)).toBe("a");
    expect(win.localStorage.getItem("missing")).toBeNull();
    win.localStorage.removeItem("a");
    expect(win.localStorage.length).toBe(0);
  });

  it("يستبدل التخزين الذي يرفض الكتابة (امتلاء الحصة)", () => {
    const win = {
      sessionStorage: {
        setItem() {
          throw new Error("QuotaExceededError");
        },
        removeItem() {},
      },
    };
    run(win);
    win.sessionStorage.setItem("k", "v");
    expect(win.sessionStorage.getItem("k")).toBe("v");
  });

  it("لا يلمس التخزين السليم", () => {
    const store = new Map();
    const real = {
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
      getItem: (k) => store.get(k) ?? null,
    };
    const win = { localStorage: real, sessionStorage: real };
    run(win);
    expect(win.localStorage).toBe(real);
    expect(win.__storageFallback).toBeUndefined();
    expect(store.size).toBe(0);
  });
});
