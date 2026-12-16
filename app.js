'use strict';
const $=s=>document.querySelector(s), main=$('#main'), modal=$('#sheet');
const icon=n=>n?'<svg aria-hidden="true"><use href="#i-'+n+'"/></svg>':'';
const btn=(a,t,i='',cls='tool',more='')=>'<button type="button" data-act="'+a+'" class="'+cls+'" '+more+'>'+icon(i)+t+'</button>';
const square=(a,i,title)=>btn(a,'',i,'square','aria-label="'+title+'" title="'+title+'"');
const modes={clean:'Klar',color:'Original',gray:'Grau',bw:'S/W'};
const nextFrame=()=>new Promise(r=>requestAnimationFrame(()=>setTimeout(r,5)));
const urlMap=[], appNative=window.webkit?.messageHandlers?.exportPDF;
let db, draft=[], title='', filter='clean', editor=null, live=null, toastTimer, pdfFile, pdfURL, pageMode='auto', modalAction;
const count=()=>draft.reduce((a,item)=>a+item.keep.filter(Boolean).length,0);
const amount=n=>n+(n===1?' Seite':' Seiten');
function url(blob){let u=URL.createObjectURL(blob);urlMap.push(u);return u}
function clearURLs(){urlMap.splice(0).forEach(u=>URL.revokeObjectURL(u))}
function screen(id,html,keepPos=false){
  clearURLs();document.body.dataset.screen=id;main.innerHTML=html;
  if(!keepPos)window.scrollTo(0,0)
}
function busy(label){$('#busyLabel').textContent=label||'';$('#busy').hidden=!label}
function toast(text){clearTimeout(toastTimer);$('#toast').textContent=text;$('#toast').hidden=false;toastTimer=setTimeout(()=>$('#toast').hidden=true,3600)}
function closeSheet(){modal.close();modalAction=null}
function sheet(heading,body,wide=false){
  modal.className=wide?'zoom':'';
  modal.innerHTML='<div class="bar"><h2 id="modalHeading">'+heading+'</h2>'+square('close','close','Schließen')+'</div>'+body;
  if(!modal.open)modal.showModal()
}
function help(){
  sheet('So scannst du ein Buch',
    '<p><strong>1. Buch ausrichten</strong><br>Lege es auf einen dunklen, matten Tisch. Halte das iPhone quer und gerade darüber. Alle vier Ecken und etwas Tisch sollten sichtbar sein.</p>'+
    '<p><strong>2. Seiten aufnehmen</strong><br>In „Auto“ löst Folio bei einem ruhigen, scharfen Bild aus. Warte auf die Bestätigung und blättere um. Du kannst auch direkt den weißen Auslöser drücken.</p>'+
    '<p><strong>3. Zuschnitt prüfen</strong><br>Tippe auf „Fertig“ und dann auf eine Doppelseite. Ziehe die Punkte auf den Rand und die mittlere Linie auf den Falz. Unter „Vorschau“ prüfst du beide Einzelseiten.</p>'+
    '<p><strong>4. Kapitel festlegen</strong><br>In der Kamera setzt „Kapitel“ einen Titel für das nächste Foto. In der Übersicht kannst du mit „Kapitelstart“ jede linke oder rechte Seite markieren. Unter „Kapitel“ kannst du die Namen und Startseiten ändern.</p>'+
    '<p><strong>5. PDF sichern</strong><br>Wähle unter „PDF erstellen“ das ganze Buch oder ein Kapitel aus. Die Kapitel erscheinen in der Lesezeichenliste kompatibler PDF-Reader.</p>'+
    (appNative?'<p><strong>Google Drive</strong><br>Richte die Drive-App ein. Öffne in der App „Dateien“ den Bereich „Durchsuchen“, dann „…“ und „Bearbeiten“. Aktiviere Google Drive. Wähle anschließend beim Export in Folio deinen Drive-Ordner.</p>':'')+
    '<p><strong>Datenschutz</strong><br>Fotos und Entwurf bleiben lokal. Sichere die PDF vor dem Löschen von App- oder Browserdaten. „Neues Buch“ löscht den aktuellen Entwurf.</p>'+
    '<p><strong>Auf dem iPhone</strong><br>In Safari über Teilen zum Home-Bildschirm hinzufügen. Öffne Folio dort einmal online und warte auf „Offline bereit“.</p>'+
    '<div class="actions">'+btn('close','Verstanden','check','primary')+'</div>')
}
function warn(){let n=$('#notice');n.hidden=false;n.textContent='Der Entwurf ist nur bis zum Schließen verfügbar. Sichere die PDF vor dem Verlassen.'}
function failure(e){
  console.warn(e);busy();const message=e?.name==='QuotaExceededError'?'Speicher voll. Sichere die bisherigen Seiten als PDF.':(e?.user||'Das Bild konnte nicht verarbeitet werden. Versuche ein kleineres Foto oder ein JPEG.');
  if(modal.open)closeSheet();toast(message)
}
const problem=user=>Object.assign(new Error(user),{user});
// Keep sources separate so a long book never needs to be decoded all at once.
function transaction(stores,mode,work){
  return new Promise((ok,no)=>{
    const tx=db.transaction(stores,mode);let result;
    tx.oncomplete=()=>ok(result?.result);
    tx.onabort=()=>no(tx.error||new Error('Speicherfehler'));
    try{result=work(tx)}catch(e){tx.abort();no(e)}
  })
}
async function boot(){
  try{
    db=await new Promise((ok,no)=>{
      const r=indexedDB.open('folio-scanner',1);
      r.onupgradeneeded=()=>{r.result.createObjectStore('state');r.result.createObjectStore('images')};
      r.onsuccess=()=>ok(r.result);r.onerror=r.onblocked=no
    });
    let s=await transaction('state','readonly',t=>t.objectStore('state').get('draft'));
    if(s){draft=s.draft;title=s.title;filter=s.filter||'clean';nextChapter=s.nextChapter||null}
  }catch{db=null;warn()}
  home()
}
const originals=new Map();
async function sourceOf(id){
  if(originals.has(id))return originals.get(id);
  const b=db&&await transaction('images','readonly',t=>t.objectStore('images').get(id));
  if(!b)throw problem('Das Original fehlt. Versuche, das Foto erneut zu importieren.');
  return new Blob([b],{type:'image/jpeg'})
}
let writing=Promise.resolve();
function persist(add,remove){
  const payload={draft:draft.slice(),title,filter,nextChapter};
  if(add)originals.set(add.id,add.blob);
  if(remove==='all')originals.clear();else if(remove)originals.delete(remove);
  writing=writing.then(async()=>{
    if(!db)return;
    const bytes=add?await add.blob.arrayBuffer():null;
    await transaction(['state','images'],'readwrite',tx=>{
      const s=tx.objectStore('images');
      if(remove==='all')s.clear();else if(remove)s.delete(remove);
      if(add)s.put(bytes,add.id);
      tx.objectStore('state').put(payload,'draft')
    });
    if(add)originals.delete(add.id)
  }).catch(()=>{warn()});
  return writing
}
function canvas(w=1,h=1){const c=document.createElement('canvas');c.width=w;c.height=h;return c}
function free(c){if(c)c.width=c.height=1}
function jpeg(c,q=.94){return new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(problem('Zu wenig Speicher zum Verarbeiten. Sichere zuerst deine bisherigen Scans.')),'image/jpeg',q))}
function pixels(c){return c.getContext('2d',{willReadFrequently:true}).getImageData(0,0,c.width,c.height)}
function scaled(src,limit,turn=0){
  const w=src.videoWidth||src.naturalWidth||src.width,h=src.videoHeight||src.naturalHeight||src.height;
  if(!w||!h)throw problem('Die Kamera ist noch nicht bereit.');
  const k=Math.min(1,limit/Math.max(w,h)),x=Math.round(w*k),y=Math.round(h*k),c=canvas(turn%2?y:x,turn%2?x:y);
  const g=c.getContext('2d',{willReadFrequently:true});
  if(!g)throw problem('Zu wenig Speicher. Sichere zunächst die bisherigen Scans.');
  g.translate(c.width/2,c.height/2);g.rotate(turn*Math.PI/2);g.drawImage(src,-x/2,-y/2,x,y);
  g.setTransform(1,0,0,1,0,0);return c
}
async function decode(blob,limit=3900,turn=0){
  const img=new Image(),u=URL.createObjectURL(blob);
  try{
    await new Promise((ok,no)=>{img.onload=ok;img.onerror=()=>no(problem('Dieses Foto lässt sich nicht öffnen. Wähle eine JPEG- oder PNG-Datei.'));img.src=u});
    return scaled(img,limit,turn)
  }finally{URL.revokeObjectURL(u);img.removeAttribute('src')}
}
function detect(c){
  let small=scaled(c,620);const d=detectBook(pixels(small));free(small);return d
}
function imagePage(data,item,s,edge){
  const out=warpPage(data,item.points,s?'right':'left',item.mode,edge);
  const c=canvas(out.width,out.height);c.getContext('2d').putImageData(new ImageData(out.data,out.width,out.height),0,0);return c
}
function miniatures(src,item){
  const small=scaled(src,1024),data=pixels(small);free(small);
  return [0,1].map(s=>{const c=imagePage(data,item,s,365),u=c.toDataURL('image/jpeg',.83);free(c);return u})
}
async function addSpread(src){
  const {points,confidence}=detect(src),id=Date.now().toString(36)+Math.random().toString(36).slice(2);
  const item={id,turn:0,points,confidence,mode:filter,keep:[true,true],reversed:false};
  item.thumbs=miniatures(src,item);
  const blob=await jpeg(src,.966);
  if(nextChapter){rememberChapter({b:item,j:nextChapter.side},nextChapter.title);nextChapter=null}
  draft.push(item);await persist({id,blob});return item
}
async function importPhotos(files,example=false){
  if(!files.length)return;
  let last,errors=0;
  try{
    for(let i=0;i<files.length;i++){
      busy(files.length===1?'Buchränder erkennen …':'Foto '+(i+1)+' von '+files.length+' …');await nextFrame();
      let src;
      try{src=example?makeBook(canvas(),true):await decode(files[i]);last=await addSpread(src)}
      catch(e){if(files.length===1)throw e;errors++}finally{free(src)}
    }
    if(files.length===1)await edit(last.id);else home();
    if(errors)toast(errors+' Foto(s) konnten nicht geladen werden.')
  }finally{busy()}
}
function home(keepPos=false){
  if(editor){free(editor.src);editor=null}
  if(draft.length){review(keepPos);return}
  screen('home','<section class="hero"><div class="illustration" aria-hidden="true"><div class="target"><canvas id="sample"></canvas><i></i><i></i><i></i><i></i><b></b></div></div>'+
    '<div class="intro"><h1>Buch scannen</h1><p>Fotografiere beide Seiten auf einmal. Folio trennt sie und fasst alle Seiten in einer PDF zusammen.</p><div class="actions">'+
    btn('live','Doppelseite scannen','camera','primary')+btn('photos','Fotos auswählen','photos','secondary')+btn('example','Mit Beispiel ausprobieren','play','tertiary')+'</div></div></section>');
  if(nextChapter)$('.intro .actions').insertAdjacentHTML('beforebegin',btn('editPending','Nächste Aufnahme · '+safeText(nextChapter.title),'bookmark','pending'));
  makeBook($('#sample'))
}
function review(keepPos=false){
  let n=1;
  const rows=draft.map((b,i)=>{
    const pair=(b.reversed?[1,0]:[0,1]).filter(j=>b.keep[j]).map(j=>chapterPageLabel(b,j,n++)).join('');
    return '<div class="scanrow" data-id="'+b.id+'"><div class="pair">'+pair+'</div><div class="bar">'+btn('edit','Zuschneiden','crop')+(b.confidence<.60?'<span class="warn">Prüfen</span>':'')+square('options','more','Aufnahme '+(i+1)+' bearbeiten')+'</div></div>'
  }).join('');
  screen('review','<section class="review"><div class="bar"><h1>Dein Buch</h1>'+btn('reset','Neues Buch','','tertiary')+'</div>'+
    '<p>'+amount(count())+' aus '+draft.length+(draft.length===1?' Aufnahme':' Aufnahmen')+' · Zum Prüfen auf eine Seite tippen.</p>'+chapterStrip()+
    '<div class="list">'+rows+'</div><div class="dock">'+btn('photos','<span>Fotos</span>','photos','secondary','aria-label="Fotos hinzufügen"')+btn('live','<span>Scannen</span>','camera','secondary','aria-label="Weiter scannen"')+btn('pdf','PDF erstellen','doc','primary')+'</div></section>',keepPos)
}
function options(id){
  const i=draft.findIndex(b=>b.id===id);
  sheet('Aufnahme '+(i+1),'<div class="actions" data-id="'+id+'">'+btn('edit','Zuschnitt und Filter','crop','secondary')+
    btn('move-up','Eine Position nach vorn','','secondary',i===0?'disabled':'')+
    btn('move-down','Eine Position nach hinten','','secondary',i===draft.length-1?'disabled':'')+
    btn('remove','Aufnahme löschen','trash','danger')+'</div>')
}
function ask(heading,message,label,fn){
  sheet(heading,'<p>'+message+'</p><div class="actions">'+btn('yes',label,'trash','secondary danger')+btn('close','Abbrechen','','primary')+'</div>');modalAction=fn
}