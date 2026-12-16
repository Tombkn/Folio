if('serviceWorker' in navigator){
  const footer=document.querySelector('footer').lastChild;
  const wasControlled=!!navigator.serviceWorker.controller;
  if(wasControlled)navigator.serviceWorker.addEventListener('controllerchange',()=>{
    footer.textContent='Aktualisierung bereit · Folio erneut öffnen'
  });
  navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(()=>navigator.serviceWorker.ready)
    .then(()=>{footer.textContent='Offline bereit · Scans bleiben lokal'})
    .catch(()=>{footer.textContent='Offline-Modus nicht verfügbar'})
}
