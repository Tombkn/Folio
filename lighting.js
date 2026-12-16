'use strict';
const iosLens=window.webkit?.messageHandlers?.folioCamera;
const flashNames={auto:'Auto',on:'Ein',off:'Aus'};
let flashChoice='auto';
const waitMs=ms=>new Promise(r=>setTimeout(r,ms));
function withDeadline(promise,limit){
  let timer;
  return Promise.race([promise,new Promise((_,no)=>{timer=setTimeout(()=>no(new Error('Zeitüberschreitung der Kamera')),limit)})]).finally(()=>clearTimeout(timer))
}
function lightKind(l){return l.native?(l.flash?'flash':'none'):(l.lamp?.kind||'none')}
function showLight(l){
  if(live!==l)return;
  const control=$('#lightMode'),label=$('#lightLabel'),kind=lightKind(l);
  const supported=kind!=='none',type=kind==='torch'?'Kameralicht':'Blitz';
  const text=supported?flashNames[flashChoice]:'–';
  if(label.textContent!==text)label.textContent=text;
  control.setAttribute('aria-label',supported?type+' '+text:'Kein steuerbarer Blitz. Hinweise anzeigen');
  control.title=control.getAttribute('aria-label');
  control.classList.toggle('no-light',!supported||flashChoice==='off');
  control.classList.toggle('lit',supported&&(flashChoice==='on'||!!l.lamp?.lit));
  control.disabled=l.saving||l.changing||!l.ready
}
function lightDialog(){
  if(!live||live.saving)return;
  const kind=lightKind(live);
  if(kind==='none'){
    sheet('Blitz nicht verfügbar','<p>Diese Kamera stellt Folio keine Lichtsteuerung zur Verfügung. Verwende „Systemkamera öffnen“ unter Hilfe und wähle den Blitz in der Kamera-App, sofern verfügbar.</p><div class="actions">'+btn('close','Zurück zur Kamera','','primary')+'</div>');
    return
  }
  const torch=kind==='torch';
  sheet(torch?'Kameralicht':'Fotoblitz',
    '<p>'+(torch?'Diese Kamera bietet Dauerlicht. In „Auto“ schaltet Folio es bei dunkler Vorschau ein.':'Bei „Auto“ entscheidet die Kamera für jedes Foto, ob der Blitz nötig ist. Die Einstellung gilt auch beim manuellen Auslösen.')+'</p>'+
    '<div class="actions flash-buttons">'+Object.entries(flashNames).map(([m,t])=>btn('setFlash',t,flashChoice===m?'check':'',flashChoice===m?'primary':'secondary','data-choice="'+m+'" aria-pressed="'+(flashChoice===m)+'"')).join('')+'</div>'+
    '<p>Bei glänzenden Buchseiten hilft oft „Aus“ mit gleichmäßigem Licht von der Seite.</p>')
}
async function setFlash(mode){
  const l=live;
  if(!l||l.changing||!Object.hasOwn(flashNames,mode))return;
  l.changing=true;showLight(l);
  try{
    if(l.lamp&&!(await l.lamp.setMode(mode))){toast('Die Kamera unterstützt diesen Modus nicht.');return}
    if(live===l)flashChoice=mode
  }finally{
    l.changing=false;
    if(live===l){closeSheet();showLight(l);l.resumeAt=performance.now()+350}
  }
}
function readNativeJPEG(s){
  const img=new Image();
  return new Promise((ok,no)=>{
    img.onload=()=>ok(img);img.onerror=()=>no(problem('Das Kamerabild konnte nicht gelesen werden.'));
    img.src='data:image/jpeg;base64,'+s
  })
}
async function getFrame(l){
  const res=await withDeadline(iosLens.postMessage({action:'frame'}),2500);
  if(!res?.base64||live!==l)return false;
  const img=await readNativeJPEG(res.base64);
  if(live!==l)return false;
  const v=l.preview;
  if(v.width!==img.naturalWidth||v.height!==img.naturalHeight){
    v.width=img.naturalWidth;v.height=img.naturalHeight;
  }
  v.getContext('2d').drawImage(img,0,0);
  return true
}
function releaseNative(l){
  if(!l.native)return Promise.resolve();
  l.native=false;clearTimeout(l.previewTimer);
  if(l.preview){l.preview.remove();free(l.preview)}
  l.video.hidden=false;
  return withDeadline(iosLens.postMessage({action:'stop'}),2500).catch(()=>{})
}
async function nativeStart(l){
  if(!iosLens)return false;
  l.native=true;
  try{
    const reply=await iosLens.postMessage({action:'start'});
    if(live!==l)return false;
    l.flash=!!reply.flash;l.video.hidden=true;
    l.preview=canvas();l.video.after(l.preview);
    const start=performance.now();
    while(live===l&&!await getFrame(l)){
      if(performance.now()-start>3500)throw new Error('Keine Vorschau');
      await waitMs(75)
    }
    if(live!==l)return false;
    l.lastPreview=performance.now();
    tickPreview(l);
    return true
  }catch{
    await releaseNative(l);
    return false
  }
}
async function tickPreview(l){
  if(live!==l||!l.native)return;
  const t=performance.now();
  if(!l.saving&&!modal.open&&!document.hidden){
    try{if(await getFrame(l))l.lastPreview=performance.now()}catch{}
    if(live!==l||!l.native)return;
    if(!l.saving&&performance.now()-l.lastPreview>3800){
      finishCamera();cameraChoices('Die Kamera liefert kein aktuelles Bild. Starte die Live-Kamera erneut oder nimm ein einzelnes Foto auf.');return
    }
  }else l.lastPreview=performance.now();
  if(live===l&&l.native)l.previewTimer=setTimeout(()=>tickPreview(l),Math.max(12,65-(performance.now()-t)))
}
async function nativePhoto(l){
  const result=await withDeadline(iosLens.postMessage({action:'photo',flash:l.flash?flashChoice:'off'}),14000);
  if(!result?.base64)throw problem('Aufnahme fehlgeschlagen. Bitte erneut auslösen.');
  l.flashFired=result.flashFired===true;
  const img=await readNativeJPEG(result.base64);
  try{return scaled(img,3900)}finally{img.removeAttribute('src')}
}
