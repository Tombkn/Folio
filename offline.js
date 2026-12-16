
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{document.querySelector('footer').lastChild.textContent='Offline bereit · Scans bleiben lokal'}).catch(()=>{document.querySelector('footer').lastChild.textContent='Offline-Modus nicht verfügbar'});
