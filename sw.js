const files=['./','./index.html','./offline.js','./books.js','./layout.js','./pages.js','./page-editor.js','./duplicates.js','./improve.js','./actions.js','./app.js','./chapters.js','./detect.js','./edit.js','./export.js','./flash-web.js','./icon.png','./lighting.js','./live.js','./manifest.webmanifest','./meter.js','./pdf.js','./sample.js','./stability.js','./style.css','./warp.js'];
const key='folio-offline-7',assets=new Set(files.map(f=>new URL(f,self.registration.scope).href));
self.oninstall=e=>e.waitUntil((async()=>{
  const cache=await caches.open(key);
  await cache.addAll([...assets].map(url=>new Request(url,{cache:'reload'})));
  await self.skipWaiting()
})());
self.onactivate=e=>e.waitUntil((async()=>{
  await self.clients.claim();
  await Promise.all(['folio-offline-2','folio-offline-3','folio-offline-4','folio-offline-5','folio-offline-6'].map(old=>caches.delete(old)))
})());
self.onfetch=e=>{
  const u=new URL(e.request.url),url=u.origin+u.pathname;
  if(e.request.method!=='GET'||!assets.has(url))return;
  e.respondWith(caches.open(key).then(async c=>(await c.match(url))||fetch(e.request)))
}
