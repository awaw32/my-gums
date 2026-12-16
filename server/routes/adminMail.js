"use strict";

/**
 * 📬 بريد صاحب اللعبة: صفحة /admin/mail ترسل رسالة (مع جائزة اختيارية) للاعب واحد
 * أو لكل اللاعبين (تعويض بعد عطل، هدية عيد...). محمية بـ ADMIN_KEY مثل /admin/photos،
 * وبلا مفتاح مضبوط على الخادم تُغلق تمامًا.
 *   POST /api/admin/mail  { to: "اسم" | "*", title, body, reward: {gold,cash,gems,...}, days }
 */

const crypto = require("crypto");

const ADMIN_MAIL_PAGE = "/admin/mail";
const ADMIN_MAIL_API = "/api/admin/mail";
// 🔑 كلمة مرور جديدة لحساب قديم بلا كلمة مرور (أو لاعب نسيها) بعد التأكد منه خارج اللعبة
const ADMIN_PW_API = "/api/admin/reset-password";

function sendJson(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

function readBody(req, limit) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    let done = false;
    req.on("data", (c) => {
      if (done) return;
      size += c.length;
      if (size > limit) { done = true; resolve(null); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => { if (!done) { done = true; resolve(Buffer.concat(chunks).toString("utf8")); } });
    req.on("error", () => { if (!done) { done = true; resolve(null); } });
  });
}

function createAdminMailRoutes({ mailbox, memStore, resolveName = (n) => n, adminKey = () => process.env.ADMIN_KEY || "", resetPassword = null }) {
  function adminAuth(req) {
    const key = String(adminKey() || "");
    if (!key) return 404;
    const h = String(req.headers["authorization"] || "");
    const given = Buffer.from(h.startsWith("Bearer ") ? h.slice(7) : "");
    const want = Buffer.from(key);
    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return 401;
    return 0;
  }

  return async function handle(req, res) {
    const url = String(req.url || "").split("?")[0];
    if (url === ADMIN_MAIL_PAGE && req.method === "GET") {
      if (!adminKey()) { sendJson(res, 404, { error: "admin_disabled" }); return true; }
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      });
      res.end(PAGE_HTML);
      return true;
    }
    if (url === ADMIN_MAIL_API && req.method === "POST") {
      const code = adminAuth(req);
      if (code) { sendJson(res, code, { error: code === 404 ? "admin_disabled" : "admin_key_required" }); return true; }
      const raw = await readBody(req, 8192);
      let body;
      try { body = JSON.parse(raw || "{}"); } catch { body = null; }
      if (!body || typeof body !== "object") { sendJson(res, 400, { error: "bad_json" }); return true; }
      const title = String(body.title || "").trim();
      if (!title) { sendJson(res, 400, { error: "title_required" }); return true; }
      const to = String(body.to || "").trim();
      if (to === "*") {
        const b = mailbox.broadcast({ title, body: body.body, reward: body.reward, days: body.days, from: "صاحب اللعبة" });
        if (!b) { sendJson(res, 500, { error: "broadcast_unavailable" }); return true; }
        sendJson(res, 200, { ok: true, to: "*", id: b.id, reward: b.reward, expiresAt: b.expiresAt });
        return true;
      }
      const name = resolveName(to);
      if (!name || !memStore.has(name)) { sendJson(res, 404, { error: "player_not_found" }); return true; }
      const m = mailbox.send(name, { kind: body.reward ? "reward" : "system", title, body: body.body, reward: body.reward, from: "صاحب اللعبة" });
      sendJson(res, 200, { ok: !!m, to: name, id: m?.id, reward: m?.reward || null });
      return true;
    }
    if (url === ADMIN_PW_API && req.method === "POST") {
      const code = adminAuth(req);
      if (code) { sendJson(res, code, { error: code === 404 ? "admin_disabled" : "admin_key_required" }); return true; }
      const raw = await readBody(req, 2048);
      let body;
      try { body = JSON.parse(raw || "{}"); } catch { body = null; }
      const name = body && resolveName(String(body.to || "").trim());
      const pw = body && typeof body.password === "string" ? body.password : "";
      if (!name || !memStore.has(name)) { sendJson(res, 404, { error: "player_not_found" }); return true; }
      if (pw.length < 4 || pw.length > 128) { sendJson(res, 400, { error: "password_4_chars" }); return true; }
      if (typeof resetPassword !== "function") { sendJson(res, 500, { error: "unavailable" }); return true; }
      await resetPassword(name, pw);
      sendJson(res, 200, { ok: true, to: name });
      return true;
    }
    return false;
  };
}

const PAGE_HTML = `<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>بريد اللاعبين</title>
<style>
body{margin:0;font-family:system-ui,Tahoma,sans-serif;background:#1d140b;color:#f3e6cf}
main{max-width:560px;margin:0 auto;padding:16px;display:grid;gap:10px}
h1{font-size:20px;margin:6px 0}
label{display:grid;gap:4px;font-size:14px;color:#cdb98f}
input,textarea,button{font:inherit;border-radius:8px;border:1px solid #c9a14a;padding:9px 12px}
input,textarea{background:#120c06;color:#f3e6cf}
textarea{min-height:110px}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
button{background:#c9a14a;color:#1d140b;font-weight:700;cursor:pointer}
.msg{min-height:22px;color:#e9c46a}
</style></head><body><main>
<h1>📬 إرسال رسالة للاعبين</h1>
<label>مفتاح الإدارة (ADMIN_KEY)<input id="k" type="password" autocomplete="off"></label>
<label>إلى (اسم اللاعب أو رقمه، أو * لكل اللاعبين)<input id="to" placeholder="*"></label>
<label>العنوان<input id="title" maxlength="80" placeholder="تعويض عن الصيانة"></label>
<label>النص<textarea id="body" maxlength="1000"></textarea></label>
<div class="grid">
<label>ذهب<input id="gold" type="number" min="0" value="0"></label>
<label>نقد<input id="cash" type="number" min="0" value="0"></label>
<label>جواهر<input id="gems" type="number" min="0" value="0"></label>
<label>طعام<input id="food" type="number" min="0" value="0"></label>
<label>مخطوطات<input id="scrolls" type="number" min="0" value="0"></label>
<label>مطارق<input id="hammers" type="number" min="0" value="0"></label>
</div>
<label>تبقى الرسالة الجماعية متاحة (أيام)<input id="days" type="number" min="1" max="60" value="14"></label>
<button id="send">إرسال</button>
<div id="msg" class="msg"></div>
<h1>🔑 كلمة مرور جديدة لحساب</h1>
<label>اسم اللاعب أو رقمه<input id="pwto"></label>
<label>كلمة المرور الجديدة (4 أحرف على الأقل)<input id="pw" autocomplete="new-password"></label>
<button id="pwsend">تعيين وإخراج كل أجهزته</button>
<div id="pwmsg" class="msg"></div>
</main>
<script>
(function(){
  var $=function(id){return document.getElementById(id)};
  var K="dk_admin_key";$("k").value=sessionStorage.getItem(K)||"";
  $("send").onclick=function(){
    var key=$("k").value.trim();sessionStorage.setItem(K,key);
    var reward={};["gold","cash","gems","food","scrolls","hammers"].forEach(function(r){var v=Math.floor(+$(r).value||0);if(v>0)reward[r]=v;});
    var to=$("to").value.trim()||"*";
    if(to==="*"&&!confirm("ستصل الرسالة لكل اللاعبين. متأكد؟"))return;
    $("send").disabled=true;$("msg").textContent="...";
    fetch("${ADMIN_MAIL_API}",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+key},
      body:JSON.stringify({to:to,title:$("title").value,body:$("body").value,reward:Object.keys(reward).length?reward:null,days:+$("days").value||14})})
    .then(function(r){return r.json().then(function(j){return{s:r.status,j:j}})})
    .then(function(x){$("msg").textContent=x.j.ok?("✅ أُرسلت إلى "+(x.j.to==="*"?"كل اللاعبين":x.j.to)):("❌ "+(x.j.error||x.s));})
    .catch(function(){$("msg").textContent="❌ تعذر الاتصال";})
    .then(function(){$("send").disabled=false;});
  };
  $("pwsend").onclick=function(){
    var key=$("k").value.trim();sessionStorage.setItem(K,key);
    $("pwsend").disabled=true;$("pwmsg").textContent="...";
    fetch("${ADMIN_PW_API}",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+key},
      body:JSON.stringify({to:$("pwto").value.trim(),password:$("pw").value})})
    .then(function(r){return r.json().then(function(j){return{s:r.status,j:j}})})
    .then(function(x){$("pwmsg").textContent=x.j.ok?("✅ تم لـ "+x.j.to):("❌ "+(x.j.error||x.s));})
    .catch(function(){$("pwmsg").textContent="❌ تعذر الاتصال";})
    .then(function(){$("pwsend").disabled=false;});
  };
})();
</script></body></html>`;

module.exports = { createAdminMailRoutes, ADMIN_MAIL_PAGE, ADMIN_MAIL_API, ADMIN_PW_API };
