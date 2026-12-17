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
  clearURLs();
  // Release backing stores immediately when paging through a long book.
  for(const previous of document.querySelectorAll('#main canvas'))free(previous);
  document.body.dataset.screen=id;main.innerHTML=html;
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
    '<p><strong>1. Seiten wählen</strong><br>Wähle „Einzelseite“ für ein Blatt oder „Doppelseite“ für zwei Seiten mit Falz. Lege das Buch auf eine dunkle Fläche. Halte das iPhone gerade darüber. Alle vier Ecken und etwas Tisch sollten sichtbar sein.</p>'+
    '<p><strong>2. Seiten aufnehmen</strong><br>In „Auto“ löst Folio bei einem ruhigen, scharfen Bild aus. Warte auf „Bitte umblättern“. Folio vergleicht beide Seiten mit der letzten Aufnahme. Bei sehr ähnlichen Seiten hilft „Manuell“.</p>'+
    '<p><strong>3. Zuschnitt prüfen</strong><br>Tippe auf „Fertig“ und dann auf „Aufnahme zuschneiden“. Du kannst zwischen Einzelseite und Doppelseite wechseln. Setze die Punkte auf die Ränder und bei Doppelseiten die mittlere Linie auf den Falz. „Klar“ und „Grau“ schärfen die Schrift standardmäßig leicht nach. Mit 0 % Schärfe schaltest du das Nachschärfen aus.</p>'+
    '<p><strong>Einzelne Seite ändern</strong><br>Tippe auf ein Seitenbild. Drehe es, korrigiere den Zuschnitt, die Helligkeit oder die Größe. „Erneut aufnehmen“ ersetzt nur diese Seite. Mit „Neu anordnen“ wählst du ihren Platz im Buch. Die Kapitelmarke bleibt bei der Seite. Wische zum Blättern oder nutze die Pfeile. Folio speichert beim Blättern und beim Weiterscannen.</p>'+
    '<p><strong>Gespeicherte Scans verbessern</strong><br>Öffne dein Buch und tippe auf „Scans verbessern“. Hier kannst du doppelte Aufnahmen vergleichen, Text schärfen oder Fotos neu in linke und rechte Seiten trennen. Ausgeblendete Aufnahmen bleiben auf diesem Gerät und erscheinen nicht in der PDF. Für eine einzelne Seite tippe auf das Seitenbild und dann auf „Filter &amp; Schärfe“.</p>'+
    '<p><strong>4. Kapitel festlegen</strong><br>In der Kamera setzt „Kapitel“ einen Titel für das nächste Foto. In der Übersicht kannst du mit „Kapitelstart“ jede linke oder rechte Seite markieren. Unter „Kapitel“ kannst du die Namen und Startseiten ändern.</p>'+
    '<p><strong>5. PDF sichern</strong><br>Wähle unter „PDF erstellen“ das ganze Buch oder ein Kapitel aus. Die Kapitel erscheinen in der Lesezeichenliste kompatibler PDF-Reader.</p>'+
    (appNative?'<p><strong>Google Drive</strong><br>Richte die Drive-App ein. Öffne in der App „Dateien“ den Bereich „Durchsuchen“, dann „…“ und „Bearbeiten“. Aktiviere Google Drive. Wähle anschließend beim Export in Folio deinen Drive-Ordner.</p>':'')+
    '<p><strong>Datenschutz</strong><br>Folio speichert Bücher automatisch auf diesem Gerät. Tippe auf „Bücher“, um ein Buch zu öffnen, umzubenennen oder zu löschen. „Neues Buch“ behält die bisherigen Bücher. Sichere wichtige PDFs zusätzlich in Dateien, da beim Löschen von Browserdaten alle Bücher verloren gehen können.</p>'+
    '<p><strong>Auf dem iPhone</strong><br>In Safari über Teilen zum Home-Bildschirm hinzufügen. Öffne Folio dort einmal online und warte auf „Offline bereit“.</p>'+
    '<div class="actions">'+btn('close','Verstanden','check','primary')+'</div>')
}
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
function scaledPixels(src,edge){
  const small=scaled(src,edge);
  try{return pixels(small)}finally{free(small)}
}
function detect(c,single=singlePage){
  return detectBook(scaledPixels(c,620),single)
}
function miniatures(src,item,data=scaledPixels(src,1024)){
  return (item.single?[0]:[0,1]).map(s=>{
    const c=imagePage(data,item,s,365);
    try{return c.toDataURL('image/jpeg',.83)}finally{free(c)}
  })
}
async function addSpread(src,found=detect(src),detailFrame){
  const {points,confidence}=found,id=Date.now().toString(36)+Math.random().toString(36).slice(2);
  const item={id,turn:0,points,confidence,mode:filter,single:singlePage,keep:[true,!singlePage],reversed:false};
  // Encode the full still while rendering thumbnails from the analysis frame.
  const [blob,thumbs]=await Promise.all([
    jpeg(src,.966),
    Promise.resolve().then(()=>miniatures(src,item,detailFrame))
  ]);
  item.thumbs=thumbs;
  if(nextChapter){rememberChapter({b:item,j:item.single?0:nextChapter.side},nextChapter.title);nextChapter=null}
  draft.push(item);await persist({id,blob});return item
}
async function importPhotos(files,example=false){
  if(!files.length)return;
  let last,errors=0;
  try{
    for(let i=0;i<files.length;i++){
      busy(files.length===1?'Buchränder erkennen …':'Foto '+(i+1)+' von '+files.length+' …');await nextFrame();
      let src;
      try{src=example?makeBook(canvas(),true,singlePage):await decode(files[i]);last=await addSpread(src)}
      catch(e){if(files.length===1)throw e;errors++}finally{free(src)}
    }
    if(files.length===1)await edit(last.id);else home();
    if(errors)toast(errors+' Foto(s) konnten nicht geladen werden.')
  }finally{busy()}
}
function home(keepPos=false){
  if(editor){free(editor.src);editor=null}
  if(draft.length){review(keepPos);return}
  screen('home','<section class="hero'+(singlePage?' one':'')+'"><div class="illustration" aria-hidden="true"><div class="target"><canvas id="sample"></canvas><i></i><i></i><i></i><i></i><b></b></div></div>'+
    '<div class="intro"><h1>'+safeText(title||'Buch scannen')+'</h1><p>'+(singlePage?'Ein Foto ergibt eine PDF-Seite. Folio erkennt den äußeren Seitenrand.':'Folio trennt das aufgeschlagene Buch am Falz. Ein Foto ergibt zwei PDF-Seiten.')+'</p><div class="actions">'+layoutSwitch(singlePage)+
    btn('live',singlePage?'Einzelseite scannen':'Doppelseite scannen','camera','primary')+btn('photos','Fotos auswählen','photos','secondary')+btn('example','Mit Beispiel ausprobieren','play','tertiary')+'</div></div></section>');
  if(nextChapter)$('.intro .actions').insertAdjacentHTML('beforebegin',btn('editPending','Nächste Aufnahme · '+safeText(nextChapter.title),'bookmark','pending'));
  if(setAside.length) $('.intro .actions').insertAdjacentHTML('beforeend',btn('fixHidden','Ausgeblendete Aufnahmen ('+setAside.length+')','copies','secondary'));
  makeBook($('#sample'),false,singlePage)
}
function review(keepPos=false){
  const rows=pageGroups().map((group,i)=>{
    const {b,spread,index}=group[0],pair=group.map(p=>chapterPageLabel(b,p.j,p.index+1)).join('');
    const split=group.length===1&&b.keep.every(Boolean);
    const crop=b.detached||split?btn('pageCrop','Zuschneiden','crop','tool','data-index="'+index+'"'):
      btn('edit',group.length>1?'Aufnahme zuschneiden':'Zuschneiden','crop');
    const more=split?square('pageOptions','more','Optionen für Seite '+(index+1)):
        square('options','more','Aufnahme '+(spread+1)+' bearbeiten');
    return '<div class="scanrow" data-group="'+i+'" data-id="'+b.id+'" data-page="'+index+'"><div class="pair">'+pair+'</div><div class="bar">'+crop+
      (b.confidence<.60?'<span class="warn">Prüfen</span>':'')+more+'</div></div>'
  }).join('');
  screen('review','<section class="review"><div class="bar book-heading"><h1>'+safeText(title||'Dein Buch')+'</h1>'+square('renameCurrent','pen','Buchtitel ändern')+'</div><div class="bar library-status"><span id="savedState">'+(!db||storageFailed?'Nicht gespeichert':'Lokal gespeichert')+'</span>'+btn('newBook','Neues Buch','plus','tertiary')+'</div>'+
    '<p>'+amount(count())+' aus '+draft.length+(draft.length===1?' Aufnahme':' Aufnahmen')+' · Zum Bearbeiten auf eine Seite tippen.</p>'+chapterStrip()+btn('fixMenu','Scans verbessern','enhance','repair-entry')+
    '<div class="list">'+rows+'</div><div class="dock add-dock">'+layoutSwitch(singlePage)+btn('photos','<span>Fotos</span>','photos','secondary','aria-label="Fotos hinzufügen"')+btn('live','<span>Weiter scannen</span>','camera','secondary','aria-label="Weiter scannen"')+btn('pdf','PDF erstellen','doc','primary')+'</div></section>',keepPos)
}
function options(id,group){
  const i=draft.findIndex(b=>b.id===id),b=draft[i];
  const pages=pageGroups()[group];
  sheet('Aufnahme '+(i+1),'<div class="actions" data-id="'+id+'" data-group="'+group+'">'+
    pages.map(p=>btn('openPage','Seite '+(p.index+1)+' bearbeiten','pen','secondary','data-index="'+p.index+'"')).join('')+
    (b.detached?'':btn('edit','Aufnahme zuschneiden','crop','secondary'))+
    btn('move-up','Eine Position nach vorn','','secondary',group===0?'disabled':'')+
    btn('move-down','Eine Position nach hinten','','secondary',group===pageGroups().length-1?'disabled':'')+
    btn('remove',amount(pages.length)+' löschen','trash','danger')+'</div>')
}
function ask(heading,message,label,fn){
  sheet(heading,'<p>'+message+'</p><div class="actions">'+btn('yes',label,'trash','secondary danger')+btn('close','Abbrechen','','primary')+'</div>');modalAction=fn
}
