import { describe, it, expect, beforeEach } from "vitest";
import { Readable } from "node:stream";
import { createRequire } from "node:module";
import { AVATAR_OPTIONS } from "../js/ui/player-profile.js";

const require = createRequire(import.meta.url);
const {
  inspectImage, decodeImagePayload, sanitizeProfileUpdate, buildPublicProfile,
  createProfileRoutes, createAvatarStore, avatarFields, powerRankOf, AVATAR_EMOJIS, AVATAR_MAX_BYTES,
} = require("../server/logic/playerProfile.js");

/* ───── صور اصطناعية بترويسات حقيقية ───── */
function png(w, h, extra = Buffer.alloc(0)) {
  const b = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "ascii");
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return Buffer.concat([b, extra]);
}
function jpeg(w, h) {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  const sof = Buffer.alloc(19);
  sof.writeUInt16BE(0xffc0, 0);
  sof.writeUInt16BE(17, 2);
  sof[4] = 8;
  sof.writeUInt16BE(h, 5);
  sof.writeUInt16BE(w, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.alloc(20)]);
}
function webpLossy(w, h) {
  const b = Buffer.alloc(48);
  b.write("RIFF", 0, "ascii");
  b.writeUInt32LE(40, 4);
  b.write("WEBP", 8, "ascii");
  b.write("VP8 ", 12, "ascii");
  b.writeUInt16LE(w, 26);
  b.writeUInt16LE(h, 28);
  return b;
}
function webpX(w, h, animated = false) {
  const b = Buffer.alloc(48);
  b.write("RIFF", 0, "ascii");
  b.write("WEBP", 8, "ascii");
  b.write("VP8X", 12, "ascii");
  b[20] = animated ? 0x02 : 0x10;
  b.writeUIntLE(w - 1, 24, 3);
  b.writeUIntLE(h - 1, 27, 3);
  return b;
}

describe("inspectImage", () => {
  it("يقبل PNG وJPEG وWebP بأبعاد معقولة", () => {
    expect(inspectImage(png(256, 256))).toMatchObject({ ok: true, mime: "image/png", width: 256, height: 256 });
    expect(inspectImage(jpeg(256, 200))).toMatchObject({ ok: true, mime: "image/jpeg", width: 256, height: 200 });
    expect(inspectImage(webpLossy(256, 256))).toMatchObject({ ok: true, mime: "image/webp", width: 256 });
    expect(inspectImage(webpX(300, 300))).toMatchObject({ ok: true, width: 300, height: 300 });
  });

  it("يرفض الأنواع الأخرى والأبعاد الكبيرة والحجم الزائد والمتحركة", () => {
    expect(inspectImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>")).ok).toBe(false);
    expect(inspectImage(Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(40)])).reason).toBe("unsupported_type");
    expect(inspectImage(png(4000, 4000)).reason).toBe("bad_dimensions");
    expect(inspectImage(png(8, 8)).reason).toBe("bad_dimensions");
    expect(inspectImage(png(256, 256, Buffer.alloc(AVATAR_MAX_BYTES))).reason).toBe("too_large");
    expect(inspectImage(png(256, 256, Buffer.from("acTL"))).reason).toBe("animated");
    expect(inspectImage(webpX(256, 256, true)).reason).toBe("animated");
  });

  it("يفك data URL ولا يقبل أنواعًا غير الصور", () => {
    const b64 = png(64, 64).toString("base64");
    expect(decodeImagePayload(`data:image/png;base64,${b64}`)?.length).toBe(64);
    expect(decodeImagePayload(`data:text/html;base64,${b64}`)).toBeNull();
    expect(decodeImagePayload(123)).toBeNull();
  });
});

describe("الملف العام", () => {
  it("قائمة الصور الرمزية مطابقة بين العميل والخادم", () => {
    expect([...AVATAR_OPTIONS.male, ...AVATAR_OPTIONS.female]).toEqual(AVATAR_EMOJIS);
  });

  it("ينظّف النبذة ويرفض القيم الغريبة", () => {
    const r = sanitizeProfileUpdate({ bio: "  مرحبا‮ يا   غبي  " + "س".repeat(100), gender: "female", avatarEmoji: "👸" });
    expect(r.ok).toBe(true);
    expect(r.fields.bio).not.toContain("‮");
    expect(r.fields.bio).not.toContain("غبي");
    expect(Array.from(r.fields.bio).length).toBeLessThanOrEqual(60);
    expect(sanitizeProfileUpdate({ avatarEmoji: "<img>" }).ok).toBe(false);
    expect(sanitizeProfileUpdate({ gender: "x" }).ok).toBe(false);
  });

  it("المرتبة تتجاهل الضيوف الجدد وتعدّ من هو أقوى فقط", () => {
    const a = { username: "a", army_power: 500, level: 10 };
    const b = { username: "b", army_power: 900, level: 10 };
    const g = { username: "g", army_power: 9999, isGuest: true, level: 1 };
    expect(powerRankOf(a, [a, b, g])).toBe(2);
    expect(powerRankOf(b, [a, b, g])).toBe(1);
  });

  it("لا يكشف الموارد ولا كلمة المرور", () => {
    const p = { username: "x", password: "hash", cash: 999, gems: 5, army_power: 10, achievements: [{ id: "first_kill", completed: true }, { id: "kill_10", completed: false }] };
    const pub = buildPublicProfile(p, { players: [p] });
    expect(pub.password).toBeUndefined();
    expect(pub.cash).toBeUndefined();
    expect(pub.achievements).toEqual(["first_kill"]);
    expect(avatarFields({ avatarV: 7, profile: { avatarEmoji: "🐪" } })).toEqual({ avatarV: 7, avatarEmoji: "🐪", gender: "" });
  });
});

/* ───── المسارات ───── */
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

describe("مسارات الملف والصورة", () => {
  let memStore, handle, dirty, t;
  beforeEach(() => {
    memStore = new Map([["ناصر", { username: "ناصر", army_power: 100, level: 12 }], ["sam", { username: "sam", army_power: 50, level: 8 }]]);
    dirty = [];
    t = 1000;
    handle = createProfileRoutes({
      memStore,
      markDirty: (u) => dirty.push(u),
      verifyToken: (tok) => (tok === "good" ? { valid: true, username: "ناصر", tokenVersion: 1 } : { valid: false }),
      isTokenCurrent: () => true,
      avatarStore: createAvatarStore(null),
      now: () => t++,
    });
  });

  it("الرفع يحتاج توكن صاحب الحساب", async () => {
    const url = `/api/players/${encodeURIComponent("ناصر")}/avatar`;
    const img = `data:image/png;base64,${png(256, 256).toString("base64")}`;
    let res = makeRes();
    await handle(makeReq("POST", url, { body: { image: img } }), res);
    expect(res.status).toBe(401);
    res = makeRes();
    await handle(makeReq("POST", "/api/players/sam/avatar", { body: { image: img }, token: "good" }), res);
    expect(res.status).toBe(403);
  });

  it("يرفع الصورة ويخدمها بنوعها الحقيقي ثم يحذفها", async () => {
    const enc = encodeURIComponent("ناصر");
    const img = `data:image/png;base64,${png(256, 256).toString("base64")}`;
    let res = makeRes();
    await handle(makeReq("POST", `/api/players/${enc}/avatar`, { body: { image: img }, token: "good" }), res);
    expect(res.status).toBe(200);
    const v = res.json().avatarV;
    expect(memStore.get("ناصر").avatarV).toBe(v);
    expect(dirty).toContain("ناصر");

    res = makeRes();
    await handle(makeReq("GET", `/api/avatar/${enc}?v=${v}`), res);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("image/png");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-security-policy"]).toContain("sandbox");

    res = makeRes();
    await handle(makeReq("POST", `/api/players/${enc}/avatar`, { body: { remove: true }, token: "good" }), res);
    expect(res.json().avatarV).toBe(0);
    res = makeRes();
    await handle(makeReq("GET", `/api/avatar/${enc}`), res);
    expect(res.status).toBe(404);
  });

  it("يرفض صورة مزيفة ويحد عدد الرفعات", async () => {
    const enc = encodeURIComponent("ناصر");
    let res = makeRes();
    const fake = `data:image/png;base64,${Buffer.from("<html><script>x</script></html>".padEnd(64)).toString("base64")}`;
    await handle(makeReq("POST", `/api/players/${enc}/avatar`, { body: { image: fake }, token: "good" }), res);
    expect(res.status).toBe(400);
    const img = `data:image/png;base64,${png(128, 128).toString("base64")}`;
    let last;
    for (let i = 0; i < 8; i++) {
      last = makeRes();
      await handle(makeReq("POST", `/api/players/${enc}/avatar`, { body: { image: img }, token: "good" }), last);
    }
    expect(last.status).toBe(429);
  });

  it("الملف العام متاح للجميع ويعرض المرتبة والنبذة", async () => {
    let res = makeRes();
    await handle(makeReq("POST", `/api/players/${encodeURIComponent("ناصر")}/profile`, { body: { bio: "ملك الرمال", avatarEmoji: "🤴", gender: "male" }, token: "good" }), res);
    expect(res.status).toBe(200);
    res = makeRes();
    await handle(makeReq("GET", `/api/profile/${encodeURIComponent("ناصر")}`), res);
    const prof = res.json();
    expect(prof).toMatchObject({ username: "ناصر", rank: 1, bio: "ملك الرمال", avatarEmoji: "🤴", level: 12 });
    res = makeRes();
    await handle(makeReq("GET", "/api/profile/nobody"), res);
    expect(res.status).toBe(404);
  });

  it("لا يلتقط مسارات أخرى", async () => {
    const res = makeRes();
    expect(await handle(makeReq("GET", "/api/leaderboard"), res)).toBe(false);
  });
});
