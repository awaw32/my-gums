"use strict";

/**
 * 📊 لوحة صاحب اللعبة: /admin/stats (محمية بـ ADMIN_KEY مثل /admin/mail)
 *   GET  /api/admin/stats   → لاعبون، خادم، نسخ احتياطية، أخطاء الأجهزة، أحداث
 *   POST /api/admin/backup  → نسخة احتياطية فورية مع فحص سلامتها
 */

const crypto = require("crypto");
const { computePlayerStats } = require("../logic/opsMonitor");
const { powerCeiling } = require("../validation/saveClamps");

const ADMIN_STATS_PAGE = "/admin/stats";
const ADMIN_STATS_API = "/api/admin/stats";
const ADMIN_BACKUP_API = "/api/admin/backup";

// ⚠️ لاعبون فوق سقف القوة الطبيعي لمستواهم (بيانات قديمة أو تلاعب) — للعرض والمراجعة فقط.
function findPowerAnomalies(players, ratio = 1.05) {
  const out = [];
  for (const p of players) {
    if (!p || !p.username) continue;
    const power = Number(p.army_power) || 0;
    const level = Math.max(1, Math.floor(Number(p.level) || 1));
    const ceiling = powerCeiling(level, p.prestigeLevel);
    if (power > ceiling * ratio) {
      out.push({ name: p.username, level, power: Math.floor(power), ceiling });
    }
  }
  return out.sort((a, b) => b.power - a.power).slice(0, 20);
}

function sendJson(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

function createAdminStatsRoutes({
  memStore, databaseHelper, opsMonitor, getOnline = () => 0, analytics = null,
  getBuild = () => ({}), getLatency = () => null, adminKey = () => process.env.ADMIN_KEY || "",
}) {
  function adminAuth(req) {
    const key = String(adminKey() || "");
    if (!key) return 404;
    const h = String(req.headers["authorization"] || "");
    const given = Buffer.from(h.startsWith("Bearer ") ? h.slice(7) : "");
    const want = Buffer.from(key);
    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return 401;
    return 0;
  }

  function collect(now = Date.now()) {
    const mem = process.memoryUsage();
    return {
      at: now,
      players: computePlayerStats(memStore.values(), {
        now, online: getOnline(), stored: databaseHelper.countStoredPlayers?.() ?? memStore.size,
      }),
      powerAnomalies: findPowerAnomalies(memStore.values()),
      server: {
        uptimeSec: Math.round(process.uptime()),
        rssMb: Math.round(mem.rss / 1048576),
        heapMb: Math.round(mem.heapUsed / 1048576),
        node: process.version,
        build: getBuild().commit || "unknown",
        storage: databaseHelper.sqliteAvailable ? "sqlite" : "memory",
        p95LatencyMs: getLatency(),
      },
      backup: databaseHelper.getBackupStatus?.() || null,
      clientErrors: opsMonitor?.errorSummary(now) || [],
      events: analytics?.getCounters?.() || {},
    };
  }

  return async function handle(req, res) {
    const url = String(req.url || "").split("?")[0];
    if (url === ADMIN_STATS_PAGE && req.method === "GET") {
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
    if (url === ADMIN_STATS_API && req.method === "GET") {
      const code = adminAuth(req);
      if (code) { sendJson(res, code, { error: code === 404 ? "admin_disabled" : "admin_key_required" }); return true; }
      sendJson(res, 200, collect());
      return true;
    }
    if (url === ADMIN_BACKUP_API && req.method === "POST") {
      const code = adminAuth(req);
      if (code) { sendJson(res, code, { error: code === 404 ? "admin_disabled" : "admin_key_required" }); return true; }
      try {
        const r = await databaseHelper.runBackupNow();
        sendJson(res, 200, { ok: true, ...r });
      } catch (e) {
        sendJson(res, 500, { ok: false, error: String(e?.message || e).slice(0, 200) });
      }
      return true;
    }
    return false;
  };
}

const PAGE_HTML = `<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>لوحة ملك الصحراء</title>
<style>
body{margin:0;font-family:system-ui,Tahoma,sans-serif;background:#1d140b;color:#f3e6cf}
main{max-width:860px;margin:0 auto;padding:16px;display:grid;gap:14px}
h1{font-size:20px;margin:4px 0}h2{font-size:16px;margin:0 0 8px;color:#e9c46a}
input,button{font:inherit;border-radius:8px;border:1px solid #c9a14a;padding:9px 12px}
input{background:#120c06;color:#f3e6cf}button{background:#c9a14a;color:#1d140b;font-weight:700;cursor:pointer}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}
.card{background:#2a1d10;border:1px solid #5b4320;border-radius:12px;padding:10px}
.card b{display:block;font-size:22px;color:#ffe08a}.card span{font-size:12px;color:#cdb98f}
section{background:#24190d;border:1px solid #4a3519;border-radius:14px;padding:12px}
table{width:100%;border-collapse:collapse;font-size:13px}td,th{padding:6px;border-bottom:1px solid #3d2c15;text-align:start}
.bar{height:10px;background:#c9a14a;border-radius:5px}.ok{color:#7bd389}.bad{color:#ff8a7a}.msg{min-height:20px;color:#e9c46a}
</style></head><body><main>
<h1>📊 لوحة ملك الصحراء</h1>
<div class="row"><input id="k" type="password" placeholder="مفتاح الإدارة (ADMIN_KEY)" autocomplete="off">
<button id="load">عرض</button><button id="bk">💾 نسخة احتياطية الآن</button><span id="msg" class="msg"></span></div>
<div id="out"></div>
</main>
<script>
(function(){
var k=document.getElementById('k'),out=document.getElementById('out'),msg=document.getElementById('msg');
try{k.value=sessionStorage.getItem('dk_admin_key')||'';}catch(e){}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function n(v){v=Number(v)||0;return v>=1e6?(v/1e6).toFixed(1)+'M':v>=1e4?Math.round(v/1e3)+'K':String(v);}
function ago(t){if(!t)return'—';var s=Math.round((Date.now()-t)/1000);return s<90?s+' ث':s<5400?Math.round(s/60)+' د':Math.round(s/3600)+' س';}
function card(v,l){return '<div class="card"><b>'+v+'</b><span>'+l+'</span></div>';}
function auth(){try{sessionStorage.setItem('dk_admin_key',k.value);}catch(e){}return{'Authorization':'Bearer '+k.value};}
function render(d){
var p=d.players,s=d.server,b=d.backup||{},h='';
h+='<section><h2>👥 اللاعبون</h2><div class="cards">'+card(n(p.online),'متصل الآن')+card(n(p.active24),'نشط آخر 24 ساعة')+card(n(p.active7),'نشط آخر 7 أيام')+card(n(p.new24),'جديد اليوم')+card(n(p.new7),'جديد هذا الأسبوع')+card(p.returnRate==null?'—':p.returnRate+'%','عادوا في اليوم التالي ('+p.returnCohort+')')+card(n(p.stored),'كل الحسابات')+card(n(p.guests),'ضيوف بلا كلمة مرور')+card(n(p.medianPower),'القوة الوسطى')+card(n(p.totalGems),'جواهر عند اللاعبين')+'</div></section>';
var max=Math.max.apply(null,p.levels.map(function(x){return x.count;}).concat([1]));
h+='<section><h2>⭐ توزيع المستويات</h2><table>'+p.levels.map(function(x){return '<tr><td style="width:70px">'+esc(x.label)+'</td><td><div class="bar" style="width:'+Math.round(x.count/max*100)+'%"></div></td><td style="width:50px">'+x.count+'</td></tr>';}).join('')+'</table></section>';
h+='<section><h2>🏆 الأقوى</h2><table><tr><th>اللاعب</th><th>المستوى</th><th>القوة</th></tr>'+p.top.map(function(x){return '<tr><td>'+esc(x.name)+'</td><td>'+x.level+'</td><td>'+n(x.power)+'</td></tr>';}).join('')+'</table></section>';
h+='<section><h2>🖥️ الخادم</h2><div class="cards">'+card(esc(s.build).slice(0,7),'رقم النسخة')+card(Math.round(s.uptimeSec/3600)+' س','يعمل منذ')+card(s.rssMb+' MB','الذاكرة')+card(esc(s.storage),'التخزين')+card(s.p95LatencyMs==null?'—':s.p95LatencyMs+' ms','زمن الاستجابة p95')+card(esc(s.node),'Node')+'</div></section>';
var st=b.lastOk===true?'<span class="ok">✅ سليمة</span>':b.lastOk===false?'<span class="bad">❌ فشلت: '+esc(b.lastError)+'</span>':'—';
var off=b.offsiteLastAt?('<div>النسخة الخارجية: '+ago(b.offsiteLastAt)+' — '+(b.offsiteLastOk===true?'<span class="ok">✅ رُفعت</span>':b.offsiteLastOk===false?'<span class="bad">❌ فشلت: '+esc(b.offsiteLastError)+'</span>':'—')+'</div>'):'';
h+='<section><h2>💾 النسخ الاحتياطية</h2><div>آخر نسخة: '+ago(b.lastAt)+' — '+st+(b.lastPlayers?' — '+b.lastPlayers+' لاعب':'')+'</div>'+off+'<table>'+(b.files||[]).slice(0,10).map(function(f){return '<tr><td>'+esc(f.name)+'</td><td>'+(f.size/1048576).toFixed(1)+' MB</td><td>'+ago(f.at)+'</td></tr>';}).join('')+'</table></section>';
var ev=d.events||{};
h+='<section><h2>📈 أحداث اليوم (تحليل مجهول)</h2><table>'+Object.keys(ev).map(function(x){return '<tr><td>'+esc(x)+'</td><td>'+ev[x]+'</td></tr>';}).join('')+'</table></section>';
h+='<section><h2>⚠️ فوق سقف القوة</h2>'+((d.powerAnomalies&&d.powerAnomalies.length)?'<table><tr><th>اللاعب</th><th>المستوى</th><th>القوة</th><th>السقف</th></tr>'+d.powerAnomalies.map(function(a){return '<tr><td>'+esc(a.name)+'</td><td>'+a.level+'</td><td>'+n(a.power)+'</td><td>'+n(a.ceiling)+'</td></tr>';}).join('')+'</table>':'<div class="ok">لا حالات 👍</div>')+'</section>';
h+='<section><h2>🐞 أخطاء أجهزة اللاعبين (24 ساعة)</h2>'+(d.clientErrors.length?'<table><tr><th>الخطأ</th><th>المرات</th><th>آخرها</th></tr>'+d.clientErrors.map(function(e){return '<tr><td>'+esc(e.message)+'</td><td>'+e.count+'</td><td>'+ago(e.lastAt)+'</td></tr>';}).join('')+'</table>':'<div class="ok">لا أخطاء 👍</div>')+'</section>';
out.innerHTML=h;}
function load(){msg.textContent='…';fetch('/api/admin/stats',{headers:auth()}).then(function(r){if(r.status===401){throw new Error('المفتاح غير صحيح');}if(!r.ok){throw new Error('تعذّر التحميل');}return r.json();}).then(function(d){msg.textContent='';render(d);}).catch(function(e){msg.textContent=e.message;});}
document.getElementById('load').onclick=load;
document.getElementById('bk').onclick=function(){msg.textContent='جارٍ النسخ…';fetch('/api/admin/backup',{method:'POST',headers:auth()}).then(function(r){return r.json();}).then(function(d){msg.textContent=d.ok?'✅ تمت النسخة ('+d.players+' لاعب)':'❌ '+(d.error||'فشل');load();}).catch(function(){msg.textContent='تعذّر الاتصال';});};
if(k.value)load();setInterval(function(){if(k.value&&!document.hidden)load();},60000);
})();
</script></body></html>`;

module.exports = { createAdminStatsRoutes, findPowerAnomalies, ADMIN_STATS_PAGE, ADMIN_STATS_API, ADMIN_BACKUP_API };
