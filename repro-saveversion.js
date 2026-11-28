"use strict";
// إثبات تجريبي: كتابة على الخادم لا يعرفها العميل تُبطل كل الحفظات اللاحقة (409 دائم)
const path = require("node:path");
const { EventEmitter } = require("node:events");

function makeJsonReq(url, method, bodyObj, { headers = {}, remoteAddress = "198.51.100.10" } = {}) {
  const req = new EventEmitter();
  req.url = url;
  req.method = method;
  req.headers = { ...headers };
  req.socket = { remoteAddress };
  req.destroy = () => {};
  const payload = bodyObj !== undefined ? JSON.stringify(bodyObj) : "";
  process.nextTick(() => {
    if (payload) req.emit("data", Buffer.from(payload));
    req.emit("end");
  });
  return req;
}

function makeRes() {
  let resolveDone;
  const done = new Promise(r => { resolveDone = r; });
  const res = {
    statusCode: null,
    headers: {},
    body: "",
    writeHead(code, h) { this.statusCode = code; Object.assign(this.headers, h || {}); },
    setHeader(k, v) { this.headers[k] = v; },
    end(body) { this.body = body || ""; resolveDone(); },
    done,
  };
  return res;
}

function setupApi() {
  for (const rel of ["./server/config.js", "./server/routes/api.js", "./server/metrics.js", "./server/network/auth.js"]) {
    delete require.cache[path.resolve(__dirname, rel)];
  }
  const { createApiRoutes } = require("./server/routes/api.js");
  const { hashPassword } = require("./server/network/auth.js");
  const memStore = new Map();
  const handler = createApiRoutes({
    databaseHelper: { mongoConnected: false },
    memStore,
    Player: {},
    getDefaultPlayer: (username) => ({
      username, cash: 0, gems: 0, gold: 0, hammers: 0, scrolls: 0, food: 50,
      army_power: 5000, last_active: 0, tokenVersion: 1, saveVersion: 0, updatedAt: 0,
    }),
    markDirty: () => {},
    BUILDING_DEFS: {},
    TICK_MS: 50,
    claimReward: () => ({}),
    analytics: null,
  });
  return { handler, memStore, hashPassword };
}

async function call(handler, url, method, body, headers) {
  const req = makeJsonReq(url, method, body, { headers });
  const res = makeRes();
  await handler(req, res);
  await res.done;
  return res;
}

(async () => {
  const { handler, memStore, hashPassword } = setupApi();
  const pwHash = await hashPassword("secret123");
  memStore.set("hero", { username: "hero", password: pwHash, tokenVersion: 1, saveVersion: 0, cash: 100, last_active: Date.now() - 5000 });

  const login = await call(handler, "/api/auth/login", "POST", { username: "hero", password: "secret123" });
  const token = JSON.parse(login.body).token;
  const auth = { authorization: `Bearer ${token}` };

  const get = await call(handler, "/api/players/hero", "GET", undefined, auth);
  const loadedVersion = JSON.parse(get.body).saveVersion;
  console.log("1) نسخة العميل بعد التحميل:", loadedVersion);

  const s1 = await call(handler, "/api/players/hero", "POST", { cash: 120, saveVersion: loadedVersion }, auth);
  console.log("2) حفظة موقّعة بالنسخة 0 →", s1.statusCode, s1.body);
  const clientVersion = JSON.parse(s1.body).saveVersion;

  const pos = await call(handler, "/api/players/hero", "POST", { x_position: 10, y_position: 10, last_active: Date.now() }, auth);
  console.log("3) تحديث موقع بلا saveVersion →", pos.statusCode, pos.body);

  const s2 = await call(handler, "/api/players/hero", "POST", { cash: 130, saveVersion: clientVersion }, auth);
  console.log(`4) حفظة العميل بالنسخة ${clientVersion} بعد تحديث الموقع →`, s2.statusCode, s2.body);

  const s3 = await call(handler, "/api/players/hero", "POST", { cash: 140, saveVersion: clientVersion }, auth);
  console.log(`5) محاولة أخرى بالنسخة ${clientVersion} →`, s3.statusCode, s3.body);

  console.log("6) نسخة الخادم النهائية:", memStore.get("hero").saveVersion, "| cash في الذاكرة:", memStore.get("hero").cash);
})();
