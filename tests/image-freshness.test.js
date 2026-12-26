import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { obstacleArt } from "../js/world-ground.js";

// 🔄 صورة استُبدلت بالاسم نفسه يجب أن تصل جوال اللاعب بعد النشر (بقي مربع الباندج
// الداكن على جوال صاحب المشروع بعد استبداله: مخزن v31 لا يتغير + نسخة متصفح ليوم)

const SRC = fs.readFileSync("sw.js", "utf8");

/** يشغّل عامل الخدمة بمخازن وهمية */
function runSW(build, stores, net) {
  const on = {};
  const key = (r) => (typeof r === "string" ? r : r.url);
  const wrap = (m) => ({ match: async (r) => m.get(key(r)), put: async (r, v) => { m.set(key(r), v); }, add: async () => {} });
  const caches = {
    open: async (n) => { if (!stores.has(n)) stores.set(n, new Map()); return wrap(stores.get(n)); },
    keys: async () => [...stores.keys()],
    delete: async (n) => stores.delete(n),
    match: async (r) => { for (const m of stores.values()) if (m.has(key(r))) return m.get(key(r)); },
  };
  class Request { constructor(r, o = {}) { this.url = key(r); this.cache = o.cache; } }
  vm.runInNewContext(SRC.replace("'__BUILD__'", `'${build}'`), {
    self: { addEventListener: (t, f) => { on[t] = f; }, skipWaiting() {}, clients: { claim() {} }, location: { origin: "https://g" }, registration: {} },
    caches, Request, Response: { error: () => ({ ok: false }) }, URL, console, Promise,
    fetch: async (r) => net(r),
  });
  const emit = async (t, e = {}) => { let p; on[t]({ ...e, waitUntil: (x) => { p = x; }, respondWith: (x) => { p = x; } }); return p; };
  return { activate: () => emit("activate"), get: (url) => emit("fetch", { request: { url } }) };
}
const res = (body) => ({ ok: true, body, clone() { return this; } });

describe("🔄 الصور المستبدلة تصل بعد النشر", () => {
  const url = "https://g/assets/images/items/bandage.png";

  it("نشر جديد يحذف مخزن النشر السابق ويسأل الخادم لا نسخة المتصفح", async () => {
    const stores = new Map([["desert-kingdom-v31", new Map([[url, res("old")]])]]);
    const modes = [];
    const sw = runSW("abc1234", stores, (r) => { modes.push(r.cache); return res("new"); });
    await sw.activate();
    expect((await sw.get(url)).body).toBe("new");
    expect(modes).toEqual(["no-cache"]);
    expect((await sw.get(url)).body).toBe("new");
    expect(modes.length).toBe(1); // الثانية من المخزن بلا طلب
  });

  it("البناء يختم رقمه في sw.js", () => {
    expect(SRC).toContain("'__BUILD__'");
    expect(fs.readFileSync("scripts/postbuild.js", "utf8")).toContain("'__BUILD__'");
  });

  it("بصمة الملف من محتواه: إعادة النسخ لا تغيّرها، وتغيّر المحتوى يغيّرها", async () => {
    const { computeETag } = await import("../server/network/staticServer.js");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "etag-"));
    const put = (n, body) => { const f = path.join(dir, n); fs.writeFileSync(f, body); return computeETag(f, Buffer.from(body)); };
    const a = await put("a", "same"), b = await put("b", "same"), c = await put("c", "diff");
    expect(a).toBe(b);
    expect(c).not.toBe(a);
    fs.rmSync(dir, { recursive: true });
  });
});

describe("🪨 عوائق الخريطة كتل قائمة", () => {
  it("لا حصى مسطح ولا جرف مقطوع الحافة مكان صخرة تمنع المرور", () => {
    for (const r of [30, 65, 70, 95, 120]) for (let i = 0; i < 6; i++) {
      expect(["prop-stones", "prop-cliff", "prop-slab"]).not.toContain(obstacleArt({ r }, i).key);
    }
  });
});
