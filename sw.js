const files=['./','./index.html','./offline.js','./books.js','./layout.js','./actions.js','./app.js','./chapters.js','./detect.js','./edit.js','./export.js','./flash-web.js','./icon.png','./lighting.js','./live.js','./manifest.webmanifest','./meter.js','./pdf.js','./sample.js','./stability.js','./style.css','./warp.js'];
const key='folio-offline-3',assets=new Set(files.map(f=>new URL(f,self.registration.scope).href));
self.oninstall=e=>e.waitUntil((async()=>{
  const cache=await caches.open(key);
  await cache.addAll([...assets].map(url=>new Request(url,{cache:'reload'})));
  await self.skipWaiting()
})());
self.onactivate=e=>e.waitUntil((async()=>{
  await self.clients.claim();
  await caches.delete('folio-offline-2')
})());
self.onfetch=e=>{
  const u=new URL(e.request.url),url=u.origin+u.pathname;
  if(e.request.method!=='GET'||!assets.has(url))return;
  e.respondWith(caches.open(key).then(async c=>(await c.match(url))||fetch(e.request)))
}
