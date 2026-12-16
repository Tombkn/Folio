function cameraChoices(reason=''){
  sheet('Foto aufnehmen','<p>'+(reason||'Die Live-Kamera steht hier nicht zur Verfügung. Mit der normalen Kamera kannst du jede Aufnahme einzeln fotografieren.')+'</p><div class="actions">'+
    btn('native-photo','Kamera öffnen','camera','primary')+btn('photos','Fotos auswählen','photos','secondary')+btn('live','Live-Kamera erneut versuchen','','tertiary')+'</div>')
}
function stopStream(s){s?.getTracks().forEach(t=>t.stop())}
function finishCamera(){
  if(!live)return;
  if(live.saving){live.leave=true;return}
  clearTimeout(live.timer);live.worker?.terminate();
  if(live.workerURL)URL.revokeObjectURL(live.workerURL);
  releaseNative(live);live.lamp?.close();
  stopStream(live.stream);
  live.video.srcObject=null;live=null;home()
}
function hideCamera(){
  if(!live)return;
  if(modal.open)closeSheet();
  if(live.saving){releaseNative(live);live.lamp?.close();stopStream(live.stream)}
  finishCamera()
}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&live)hideCamera()});
window.addEventListener('pagehide',hideCamera);
async function browserStart(l){
  if(!navigator.mediaDevices?.getUserMedia)throw new Error('Keine Live-Kamera');
  let s;
  try{
    s=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:3840},height:{ideal:2880},frameRate:{ideal:24}},audio:false})
  }catch(e){
    if(!['OverconstrainedError','TypeError'].includes(e.name))throw e;
    s=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'},audio:false})
  }
  if(live!==l){stopStream(s);return}
  l.stream=s;l.video.muted=true;l.video.srcObject=s;
  await l.video.play();if(live!==l)return;
  const track=s.getVideoTracks()[0];
  track.addEventListener('ended',()=>{if(live===l){finishCamera();toast('Die Kamera wurde beendet.')}});
  try{
    if(track.getCapabilities?.().focusMode?.includes('continuous'))await track.applyConstraints({advanced:[{focusMode:'continuous'}]})
  }catch{}
  l.lamp=new WebFlash(track);
  try{
    await l.lamp.init();
    if(live===l&&flashChoice!=='auto'&&l.lamp.kind!=='none'&&!await l.lamp.setMode(flashChoice))flashChoice='auto'
  }catch{}
  if(live!==l)l.lamp.close()
}
function canShoot(l){
  return live===l&&l.ready&&!l.saving&&!l.changing&&!l.lamp?.settling&&
    (l.native?performance.now()-l.lastPreview<650:!!l.stream&&l.video.readyState>=2&&!!l.video.videoWidth)
}
function liveSize(l){return l.native?[l.preview.width,l.preview.height]:[l.video.videoWidth,l.video.videoHeight]}
async function openCamera(){
  if(live)return;
  if(!iosLens&&!navigator.mediaDevices?.getUserMedia)return cameraChoices();
  screen('live','<section class="live"><div class="bar">'+square('finish','close','Kamera verlassen')+'<div class="switch">'+
    btn('auto','Auto','','','aria-pressed="'+(pageMode==='auto')+'"')+btn('manual','Manuell','','','aria-pressed="'+(pageMode==='manual')+'"')+'</div>'+
    btn('flash','<span id="lightLabel">Auto</span>','flash','light-control','id="lightMode" disabled aria-label="Blitz"')+
    square('camhelp','help','Hilfe zur Kamera')+'</div><div class="viewer"><video muted playsinline autoplay></video><canvas id="guide"></canvas><div id="hint" role="status">Kamera starten …</div>'+btn('liveChapter','<span id="liveChapter">Kapitel</span>','bookmark','live-bookmark','aria-label="Kapitel für die nächste Aufnahme festlegen"')+'</div>'+
    '<div class="captures">'+btn('liveLayout',liveFormat(),'','','id="layoutToggle" title="Aufnahmeformat wechseln"')+
    btn('snap','','','','id="snap" disabled aria-label="Jetzt auslösen"')+btn('finish','Fertig<small id="counter">'+amount(count())+'</small>','','finish')+'</div></section>');
  const l=live={video:$('video'),gate:new ScanGate(),saving:false,paused:false,epoch:0};
  showLiveChapter();
  try{
    const nativeReady=await nativeStart(l);
    if(live!==l)return;
    if(!nativeReady)await browserStart(l);
    if(live!==l)return;
    l.ready=true;showLight(l);$('#snap').disabled=false;
    if(window.Worker){
      try{
        // Use the bundled functions directly. A file-based WebKit view need
        // not load worker scripts from a second local file origin.
        const code='globalThis.detectBook='+detectBook.toString()+';('+
          installScanGate.toString()+')();('+startMeter.toString()+')();';
        l.workerURL=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
        l.worker=new Worker(l.workerURL);
        l.worker.onmessage=({data})=>readMeter(l,data);
        l.worker.onerror=e=>{e.preventDefault();l.worker?.terminate();l.worker=null;if(live===l)schedule(l)}
      }catch{l.worker=null}
    }
    schedule(l)
  }catch(e){
    if(live!==l)return;
    finishCamera();
    cameraChoices(e.name==='NotAllowedError'?'Kein Zugriff auf die Live-Kamera. Erlaube den Kamerazugriff in den Website-Einstellungen oder nimm ein einzelnes Foto auf.':'')
  }
}
function schedule(l,delay=70){
  if(live!==l)return;clearTimeout(l.timer);
  l.timer=setTimeout(()=>{
    if(live!==l)return;
    if(modal.open||!canShoot(l)||performance.now()<l.resumeAt){schedule(l,160);return}
    try{
      if(l.native&&l.lastSample===l.lastPreview){schedule(l,45);return}
      const size=liveSize(l);
      const c=scaled(l.native?l.preview:l.video,384),frame=pixels(c),time=performance.now();free(c);
      if(l.native)l.lastSample=l.lastPreview;
      if(l.lamp){
        l.lamp.observe(frame,time);showLight(l);
        if(l.lamp.settling){$('#hint').textContent='Licht anpassen …';schedule(l,110);return}
      }
      if(l.worker)l.worker.postMessage({frame,time,size,single:singlePage,epoch:l.epoch},[frame.data.buffer]);
      else{
        const d=detectBook(frame,singlePage);
        readMeter(l,{d,epoch:l.epoch,gate:l.gate.step(frame,d,time),size})
      }
    }catch{if(live===l){$('#hint').textContent='Bitte manuell auslösen';schedule(l,500)}}
  },delay)
}
function readMeter(l,{d,gate,size,epoch}){
  if(live!==l)return;
  if(epoch!==l.epoch||!canShoot(l)||modal.open||performance.now()<l.resumeAt||liveSize(l).some((n,i)=>n!==size[i])){schedule(l);return}
  const o=$('#guide'),g=o.getContext('2d');
  const scale=Math.min(1,1050/Math.max(...size));
  const width=Math.round(scale*size[0]),height=Math.round(scale*size[1]);
  if(o.width!==width||o.height!==height){o.width=width;o.height=height}
  else g.clearRect(0,0,width,height);
  if(d.confidence>=.45)outline(g,d.points,o.width,o.height,0,0,false,singlePage);
  const auto=pageMode==='auto';
  const darkFlash=gate.hint==='Mehr Licht aufs Buch'&&lightKind(l)==='flash'&&flashChoice!=='off';
  const hint=auto?gate.hint:'Für ein Foto auslösen';
  $('#hint').textContent=(auto&&darkFlash)?'Zu dunkel für Automatik · selbst auslösen':
    (auto&&!singlePage&&size[0]<size[1]&&!gate.ready&&gate.progress===0&&d.confidence<.60)?'iPhone quer halten':singlePage?hint.replace('Buch vor','Seite vor'):hint;
  $('#snap').style.setProperty('--progress',auto?gate.progress*100+'%':'0%');
  if(auto&&gate.ready){takeLive().catch(failure);return}
  schedule(l)
}
async function takeLive(){
  const l=live;
  if(!l||!canShoot(l)||modal.open)return;
  l.saving=true;$('#layoutToggle').disabled=true;showLight(l);$('#snap').disabled=true;$('#hint').textContent='Aufnahme …';
  const viewer=$('.viewer');viewer.classList.add('shot');
  l.worker?.postMessage('stop');l.gate.captured();
  let src;
  try{
    if(l.native)src=await nativePhoto(l);
    else{
      const kind=lightKind(l),blob=await l.lamp.photo();
      if(kind==='flash'&&(!blob||lightKind(l)!=='flash'))toast('Fotoblitz nicht verfügbar. Prüfe die Belichtung.');
      src=blob?await decode(blob):scaled(l.video,3900)
    }
    await nextFrame();await addSpread(src);
    $('#counter').textContent=amount(count());$('#hint').textContent=l.flashFired?'Mit Blitz · Bitte umblättern':'Aufgenommen · Bitte umblättern';showLiveChapter();
  }catch(e){
    l.worker?.postMessage('reset');l.gate.reset();
    if(!l.leave){
      pageMode='manual';
      for(const node of document.querySelectorAll('.live .switch button'))node.setAttribute('aria-pressed',String(node.dataset.act===pageMode));
      throw e.user?e:problem('Aufnahme fehlgeschlagen. Bitte erneut manuell auslösen oder „Einzelfoto“ nutzen.')
    }
  }
  finally{
    free(src);l.saving=false;$('#layoutToggle').disabled=false;showLight(l);viewer.classList.remove('shot');$('#snap').disabled=false;
    if(l.leave)finishCamera();else schedule(l,420)
  }
}
