function cameraChoices(reason=''){
  sheet('Foto aufnehmen','<p>'+(reason||'Die Live-Kamera steht hier nicht zur Verfügung. Mit der normalen Kamera kannst du jede Aufnahme einzeln fotografieren.')+'</p><div class="actions">'+
    btn('native-photo','Kamera öffnen','camera','primary')+btn('photos','Fotos auswählen','photos','secondary')+btn('live','Live-Kamera erneut versuchen','','tertiary')+'</div>')
}
function stopStream(s){s?.getTracks().forEach(t=>t.stop())}
function finishCamera(){
  if(!live)return;
  if(live.saving){live.leave=true;return}
  clearTimeout(live.timer);clearTimeout(live.shutterTimer);live.worker?.terminate();
  if(live.workerURL)URL.revokeObjectURL(live.workerURL);
  releaseNative(live);live.lamp?.close();
  stopStream(live.stream);free(live.meterCanvas);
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
// Preserve the requested resolution when enabling continuous focus.
// A camera without a focus control keeps the system autofocus.
async function textFocus(track){
  try{
    if(!track.getCapabilities?.().focusMode?.includes('continuous'))return;
    if(track.getSettings?.().focusMode==='continuous')return;
    const {advanced=[],...constraints}=track.getConstraints?.()||{};
    await track.applyConstraints({...constraints,advanced:[...advanced,{focusMode:'continuous'}]})
  }catch{}
}
// This comparison only lives in memory. It also covers pressing the
// shutter before the worker has sent its first stable result.
function lockPage(l,signature,time,preview=false){
  l.lastScan={signature,single:singlePage};
  l.gate.captured(signature,time,preview);
  l.worker?.postMessage({signature,time,preview})
}
async function lastScan(){
  const item=draft[draft.length-1];
  if(!item)return null;
  let c;
  try{
    c=await decode(await sourceOf(item.id),960);
    const frame=pixels(c);
    return {single:!!item.single,signature:ScanGate.signature(frame,ScanGate.locate(frame,!!item.single))}
  }catch{return null}finally{free(c)}
}
async function browserStart(l){
  if(!navigator.mediaDevices?.getUserMedia)throw new Error('Keine Live-Kamera');
  const preferred={facingMode:{ideal:'environment'},width:{ideal:3840},height:{ideal:2880},frameRate:{ideal:30}};
  const supported=navigator.mediaDevices.getSupportedConstraints?.();
  if(supported?.resizeMode)preferred.resizeMode={ideal:'none'};
  if(supported?.focusMode)preferred.focusMode={ideal:'continuous'};
  const basic={facingMode:'environment'};
  let s;
  for(const video of [preferred,{...basic,width:{ideal:1920},height:{ideal:1440}},basic]){
    try{s=await navigator.mediaDevices.getUserMedia({video,audio:false});break}
    catch(e){if(video===basic||!['OverconstrainedError','TypeError'].includes(e.name))throw e}
  }
  if(live!==l){stopStream(s);return}
  l.stream=s;l.video.muted=true;l.video.srcObject=s;
  await l.video.play();if(live!==l)return;
  const track=s.getVideoTracks()[0];
  track.addEventListener('ended',()=>{if(live===l){finishCamera();toast('Die Kamera wurde beendet.')}});
  await textFocus(track);
  if(live!==l)return;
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
  const l=live={video:$('video'),gate:new ScanGate(),saving:false,epoch:0,shutterUntil:0,resumeAt:0};
  showLiveChapter();
  const previous=lastScan();
  try{
    const nativeReady=await nativeStart(l);
    if(live!==l)return;
    if(!nativeReady)await browserStart(l);
    if(live!==l)return;
    l.lastScan=await previous;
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
        l.worker.onmessage=({data})=>{l.analyzing=false;readMeter(l,data)};
        l.worker.onerror=e=>{e.preventDefault();l.worker?.terminate();l.worker=null;l.analyzing=false;if(live===l)schedule(l)}
      }catch{l.worker=null}
    }
    if(l.lastScan?.single===singlePage)lockPage(l,l.lastScan.signature,performance.now()-1200);
    schedule(l)
  }catch(e){
    if(live!==l)return;
    finishCamera();
    cameraChoices(e.name==='NotAllowedError'?'Kein Zugriff auf die Live-Kamera. Erlaube den Kamerazugriff in den Website-Einstellungen oder nimm ein einzelnes Foto auf.':'')
  }
}
function schedule(l,delay=0){
  if(live!==l)return;clearTimeout(l.timer);
  l.timer=setTimeout(()=>{
    if(live!==l||l.analyzing)return;
    if(modal.open||!canShoot(l)||performance.now()<l.resumeAt){schedule(l,160);return}
    try{
      const size=liveSize(l);
      const stamp=l.native?l.lastPreview:(l.video.getVideoPlaybackQuality?.().totalVideoFrames||l.video.currentTime);
      if(l.lastSample===stamp){schedule(l,30);return}
      l.lastSample=stamp;
      const scale=Math.min(1,960/Math.max(...size));
      const w=Math.round(size[0]*scale),h=Math.round(size[1]*scale);
      const c=l.meterCanvas??=canvas(w,h);
      if(c.width!==w||c.height!==h){c.width=w;c.height=h}
      c.getContext('2d',{willReadFrequently:true}).drawImage(l.native?l.preview:l.video,0,0,w,h);
      const frame=pixels(c),time=performance.now();
      l.sampledAt=time;
      if(l.lamp){
        l.lamp.observe(frame,time);showLight(l);
        if(l.lamp.settling){$('#hint').textContent='Licht anpassen …';schedule(l,110);return}
      }
      if(l.worker){
        l.worker.postMessage({frame,time,size,single:singlePage,epoch:l.epoch},[frame.data.buffer]);
        l.analyzing=true
      }
      else{
        const d=ScanGate.locate(frame,singlePage);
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
  const now=performance.now();
  if(auto&&gate.ready&&now>=l.shutterUntil&&now-l.sampledAt<600){takeLive(true).catch(failure);return}
  // Count analysis time toward the interval. Keep at most one frame in flight.
  schedule(l,Math.max(0,70-(now-l.sampledAt)))
}
async function takeLive(automatic=false){
  const l=live;
  if(!l||!canShoot(l)||modal.open||performance.now()<l.shutterUntil)return;
  // Invalidate pending meter results before a manual OR automatic shot.
  l.epoch++;clearTimeout(l.timer);
  l.saving=true;$('#layoutToggle').disabled=true;showLight(l);$('#snap').disabled=true;$('#hint').textContent='Aufnahme …';
  const viewer=$('.viewer');viewer.classList.add('shot');
  let src,retry=false,locked=false;
  try{
    if(l.native)src=await nativePhoto(l);
    else if(l.lamp.capture?.takePhoto){
      const kind=lightKind(l),blob=await l.lamp.photo();
      if(kind==='flash'&&(!blob||lightKind(l)!=='flash'))toast('Fotoblitz nicht verfügbar. Prüfe die Belichtung.');
      // The still API may have timed out after the page moved. Let the
      // automatic shutter check a fresh video frame before the fallback.
      if(!blob&&automatic)return;
      src=blob?await decode(blob):scaled(l.video,3900)
    }else src=scaled(l.video,3900);
    await nextFrame();
    const found=detect(src,singlePage);
    const frame=scaledPixels(src,960);
    // Autofocus and exposure can change between the preview and the still.
    const result=automatic?ScanGate.assess(frame,found):{signature:ScanGate.signature(frame,found)};
    if(result.hint){
      retry=true;
      $('#hint').textContent=singlePage?result.hint.replace('Buch vor','Seite vor'):result.hint;
      return
    }
    const {signature}=result;
    // Compare the actual photo before changing the book or consuming a
    // pending chapter. This also covers a restarted camera or worker.
    const duplicate=(automatic||pageMode==='auto')&&l.lastScan?.single===singlePage&&
      ScanGate.matches(l.lastScan.signature,signature);
    if(!duplicate)await addSpread(src,found,frame);
    lockPage(l,duplicate?l.lastScan.signature:signature,performance.now(),automatic);locked=true;
    if(duplicate&&!automatic)toast('Schon aufgenommen. Für ein weiteres Foto wechsle auf „Manuell“.');
    $('#counter').textContent=amount(count());
    $('#hint').textContent=duplicate?'Schon aufgenommen · Bitte umblättern':
      (singlePage?'1 Seite erfasst':'2 Seiten getrennt')+' · Bitte umblättern';
    showLiveChapter();
  }catch(e){
    l.worker?.postMessage('reset');l.gate.reset();
    if(!l.leave){
      pageMode='manual';
      for(const node of document.querySelectorAll('.live .switch button'))node.setAttribute('aria-pressed',String(node.dataset.act===pageMode));
      throw e.user?e:problem('Aufnahme fehlgeschlagen. Bitte erneut manuell auslösen oder „Einzelfoto“ nutzen.')
    }
  }
  finally{
    free(src);l.saving=false;$('#layoutToggle').disabled=false;showLight(l);viewer.classList.remove('shot');
    if(l.leave)finishCamera();
    else{
      const pause=locked?(automatic?180:450):0;
      l.shutterUntil=performance.now()+pause;
      $('#snap').style.setProperty('--progress','0%');
      l.shutterTimer=setTimeout(()=>{if(live===l&&!l.saving)$('#snap').disabled=false},pause);
      const resumeDelay=retry?650:pause;
      l.resumeAt=performance.now()+resumeDelay;
      schedule(l,resumeDelay)
    }
  }
}
