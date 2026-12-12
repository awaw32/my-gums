import { describe, it, expect, beforeEach } from "vitest";
import { Readable } from "node:stream";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createProfileRoutes, createAvatarStore, REPORTS_TO_HIDE, AVATAR_BAN_MS } = require("../server/logic/playerProfile.js");
const Database = require("better-sqlite3");

/* 🚩 الإبلاغ عن صور البروفايل المسيئة + مراجعة صاحب اللعبة (ADMIN_KEY) */

function png(w, h) {
  const b = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "ascii");
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
}
const IMG = `data:image/png;base64,${png(256, 256).toString("base64")}`;

function makeReq(method, url, { body, token } = {}) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(typeof body === "string" ? body : JSON.stringify(body))]);
  req.method = method;
  req.url = url;
  req.headers = token ? { authorization: `Bearer ${token}` } : {};
  return req;
}
function makeRes() {
  const res = { status: 0, headers: {}, body: null };
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
  res.writeHead = (code, h = {}) => { res.status = code; for (const [k, v] of Object.entries(h)) res.headers[k.toLowerCase()] = v; };
  res.end = (b) => { res.body = b ?? null; };
  res.json = () => JSON.parse(String(res.body));
  return res;
}

const PLAYERS = ["bad", "r1", "r2", "r3", "r4"];

for (const kind of ["memory", "sqlite"]) {
  describe(`بلاغات الصور (${kind})`, () => {
    let memStore, handle, t, store, adminKey;
    const call = async (method, url, opts) => { const res = makeRes(); await handle(makeReq(method, url, opts), res); return res; };
    const upload = () => call("POST", "/api/players/bad/avatar", { body: { image: IMG }, token: "tok:bad" });
    const report = (who) => call("POST", "/api/avatar/bad/report", { token: `tok:${who}` });

    beforeEach(() => {
      memStore = new Map(PLAYERS.map((u) => [u, { username: u, level: 5 }]));
      t = 1_000_000;
      adminKey = "secret-key";
      store = createAvatarStore(kind === "sqlite" ? new Database(":memory:") : null);
      handle = createProfileRoutes({
        memStore,
        markDirty: () => {},
        verifyToken: (tok) => (String(tok).startsWith("tok:") ? { valid: true, username: tok.slice(4) } : { valid: false }),
        isTokenCurrent: () => true,
        avatarStore: store,
        now: () => (t += 10),
        adminKey: () => adminKey,
      });
    });

    it("البلاغ يحتاج حسابًا، ولا يبلّغ اللاعب عن نفسه ولا عن لاعب بلا صورة", async () => {
      expect((await call("POST", "/api/avatar/bad/report")).status).toBe(401);
      expect((await report("r1")).status).toBe(404);
      await upload();
      expect((await report("bad")).status).toBe(400);
      expect((await call("POST", "/api/avatar/bad/report", { token: "tok:ghost" })).status).toBe(401);
    });

    it("بلاغ واحد لكل لاعب، وتُخفى الصورة بعد 3 لاعبين مختلفين", async () => {
      await upload();
      const v = memStore.get("bad").avatarV;
      expect(v).toBeGreaterThan(0);
      let r = await report("r1");
      expect(r.json()).toMatchObject({ ok: true, already: false, hidden: false });
      r = await report("r1");
      expect(r.json()).toMatchObject({ ok: true, already: true, hidden: false });
      await report("r2");
      expect(REPORTS_TO_HIDE).toBe(3);
      r = await report("r3");
      expect(r.json().hidden).toBe(true);
      expect(memStore.get("bad").avatarV).toBe(0);
      expect((await call("GET", `/api/avatar/bad?v=${v}`)).status).toBe(404);
      // صورة مخفية لا تُبلَّغ مرة أخرى
      expect((await report("r4")).status).toBe(404);
    });

    it("صاحب اللعبة يرى البلاغات بمفتاحه فقط، ويحذف الصورة فيُمنع الرفع 3 أيام", async () => {
      await upload();
      for (const u of ["r1", "r2", "r3"]) await report(u);
      expect((await call("GET", "/api/admin/avatar-reports")).status).toBe(401);
      expect((await call("GET", "/api/admin/avatar-reports", { token: "wrong" })).status).toBe(401);
      const list = (await call("GET", "/api/admin/avatar-reports", { token: adminKey })).json().list;
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ username: "bad", reports: 3, hidden: true });
      // الصورة المخفية تُعرض لصاحب اللعبة فقط
      const img = await call("GET", "/api/admin/avatar/bad", { token: adminKey });
      expect(img.status).toBe(200);
      expect(img.headers["content-type"]).toBe("image/png");

      const del = await call("POST", "/api/admin/avatar-reports/bad", { token: adminKey, body: { action: "remove" } });
      expect(del.json()).toMatchObject({ ok: true, action: "remove" });
      expect(store.get("bad")).toBeNull();
      expect(memStore.get("bad").avatarBanUntil).toBeGreaterThan(t);
      expect(memStore.get("bad").avatarBanUntil - t).toBeLessThanOrEqual(AVATAR_BAN_MS);
      expect((await call("GET", "/api/admin/avatar-reports", { token: adminKey })).json().list).toHaveLength(0);
      const again = await upload();
      expect(again.status).toBe(403);
      expect(again.json().error).toBe("avatar_banned");
      t += AVATAR_BAN_MS;
      expect((await upload()).status).toBe(200);
    });

    it("«أبقِها» يعيد الصورة ولا تُخفى مجددًا ببلاغات على نفس الصورة", async () => {
      await upload();
      const v = memStore.get("bad").avatarV;
      for (const u of ["r1", "r2", "r3"]) await report(u);
      const keep = await call("POST", "/api/admin/avatar-reports/bad", { token: adminKey, body: { action: "keep" } });
      expect(keep.status).toBe(200);
      expect(memStore.get("bad").avatarV).toBe(v);
      expect((await call("GET", `/api/avatar/bad?v=${v}`)).status).toBe(200);
      for (const u of ["r1", "r2", "r3", "r4"]) await report(u);
      expect(memStore.get("bad").avatarV).toBe(v);
      expect((await call("GET", "/api/admin/avatar-reports", { token: adminKey })).json().list).toHaveLength(0);
      // صورة جديدة = مراجعة جديدة
      await upload();
      for (const u of ["r1", "r2", "r3"]) await report(u);
      expect(memStore.get("bad").avatarV).toBe(0);
    });

    it("بلا ADMIN_KEY على الخادم تُغلق المراجعة تمامًا", async () => {
      adminKey = "";
      expect((await call("GET", "/api/admin/avatar-reports", { token: "" })).status).toBe(404);
      expect((await call("POST", "/api/admin/avatar-reports/bad", { token: "x", body: { action: "remove" } })).status).toBe(404);
    });

    it("يحد عدد البلاغات من نفس اللاعب", async () => {
      for (const u of PLAYERS) memStore.set(`v${u}`, { username: `v${u}` });
      let last;
      for (let i = 0; i < 12; i++) {
        const name = `x${i}`;
        memStore.set(name, { username: name });
        store.put(name, "image/png", png(64, 64), 5);
        memStore.get(name).avatarV = 5;
        last = await call("POST", `/api/avatar/${name}/report`, { token: "tok:r1" });
      }
      expect(last.status).toBe(429);
    });

    it("صفحة المراجعة لا تُفهرس ولا تحتوي المفتاح", async () => {
      const page = await call("GET", "/admin/photos");
      expect(page.status).toBe(200);
      expect(page.headers["x-robots-tag"]).toContain("noindex");
      expect(String(page.body)).not.toContain(adminKey);
      expect(String(page.body)).toContain("/api/admin/avatar-reports");
    });
  });
}
