const files=["./","./offline.js", "./actions.js", "./app.js", "./chapters.js", "./detect.js", "./edit.js", "./export.js", "./flash-web.js", "./icon.png", "./index.html", "./lighting.js", "./live.js", "./manifest.webmanifest", "./meter.js", "./pdf.js", "./sample.js", "./stability.js", "./style.css", "./warp.js"],key='folio-offline-2';
self.oninstall=e=>e.waitUntil(caches.open(key).then(c=>c.addAll(files)).then(()=>self.skipWaiting()));
self.onactivate=e=>e.waitUntil(self.clients.claim());
self.onfetch=e=>{
const u=new URL(e.request.url);
if(u.origin!==location.origin||e.request.method!=='GET'||!files.some(f=>new URL(f,self.registration.scope).href===u.origin+u.pathname))return;
e.respondWith(caches.open(key).then(async c=>(await c.match(u.pathname))||fetch(e.request)))
}
