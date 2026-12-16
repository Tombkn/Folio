'use strict';
// All processing stays within the open book. No original JPEG is rewritten.
// Stage each batch separately and replace the metadata in a single transaction.
let suggestions=null,splitPreview=null;
modal.addEventListener('close',()=>{
  if(!modal.open){
    suggestions=null;splitPreview=null;
    if(modal.querySelector('#bookDetail, #fixPickList, .fix-list, .fix-pair, .fix-example, #fixOriginal'))modal.innerHTML=''
  }
});
function improveMenu(){
  const item=(act,name,description,symbol,more='')=>btn(act,'<span><strong>'+name+'</strong><small>'+description+'</small></span>'+icon('next'),symbol,'improve-item',more);
  splitPreview=suggestions=null;
  sheet('Scans verbessern','<p>'+safeText(title)+' · '+amount(count())+'</p><div class="improve-menu">'+
    item('fixSearch','Doppelte finden',draft.length<2?'Ab zwei Aufnahmen möglich':'Vergleichen und eine Kopie ausblenden','copies',draft.length<2?'disabled':'')+
    item('fixSharp','Text nachschärfen','Stärke für das ganze Buch wählen','enhance')+
    item('fixPick','Seiten neu trennen','Fotos auswählen und Buchfalz erkennen','book')+
    (setAside.length?item('fixHidden','Ausgeblendet ('+setAside.length+')','Aufnahmen wieder ins Buch holen','photos'):'')+
    (batchUndo?item('fixUndo','Rückgängig',batchUndo.label,'rotate'):'')+
    '</div><p class="fine">Alle Originalfotos bleiben auf diesem Gerät. Erstelle nach den Änderungen die PDF neu.</p>')
}
function taskSheet(title,total){
  const id=bookId;
  sheet(title,'<p id="fixState" role="status">Bereite Fotos vor …</p><progress id="fixMeter" max="'+total+'" value="0"></progress>'+
    '<div class="actions">'+btn('close','Abbrechen','','secondary')+'</div>');
  const meter=$('#fixMeter'),note=$('#fixState');
  return {
    cancelled:()=>id!==bookId||!modal.open||$('#fixMeter')!==meter,
    progress:(i,n)=>{meter.value=i;note.textContent='Aufnahme '+i+' von '+n}
  }
}
async function saveImprovement({next,order,hidden=setAside,undo=null}){
  closeSheet();busy('Buch speichern …');
  try{
    await flushBook();
    const data={id:bookId,draft:next,title,pdfName,filter,nextChapter,single:singlePage,order,setAside:hidden,batchUndo:undo,modified:Date.now()};
    await writeRevision(data,[],[]);
    setAside=hidden;draft=next;pageOrder=order;
    home(true)
  }catch(e){
    if(conflict)warning('Dieses Buch wurde in einem anderen Fenster geändert. Lade Folio neu.');
    throw problem(e.user||'Nicht gespeichert. Die bisherigen Scans bleiben erhalten. Prüfe den freien Speicher.')
  }finally{busy()}
}
function scanLabel(pages){
  const numbers=pages.map(p=>p.index+1);
  return numbers.length===1?'Seite '+numbers[0]:'Seiten '+numbers.join(' und ')
}
function scanThumbs(b,order){
  return '<span class="fix-thumbs">'+(order||[0,1]).filter(j=>b.keep[j]).map(j=>
    '<img loading="lazy" alt="'+(b.single?'Seite':j?'Rechts':'Links')+'" src="'+b.thumbs[j]+'">').join('')+'</span>'
}
function canSplit(b){return !b.detached&&(b.single||b.keep.every(Boolean))}
function splitSelection(){
  const pages=bookPages(),groups=new Map();
  for(const p of pages){
    if(!canSplit(p.b))continue;
    if(!groups.has(p.b))groups.set(p.b,[]);
    groups.get(p.b).push(p)
  }
  if(!groups.size){
    sheet('Seiten neu trennen','<p>Es gibt nur einzeln erhaltene Buchhälften. Du kannst sie direkt im Seitenbild zuschneiden.</p><div class="actions">'+btn('fixMenu','Zurück','','secondary')+'</div>');
    return
  }
  const rows=Array.from(groups,([b,list])=>'<label class="fix-row"><input type="checkbox" value="'+list[0].spread+'" '+(!b.single?'checked':'')+'>'+
    scanThumbs(b,list.map(p=>p.j))+'<span><strong>'+scanLabel(list)+'</strong><small>'+(b.single?'Als Einzelseite gespeichert':'Doppelseite')+'</small></span></label>').join('');
  sheet('Seiten neu trennen','<p>Wähle nur Fotos mit zwei Buchseiten. Die Trennung wird am Original neu berechnet.</p>'+
    '<div class="bar fix-picks">'+btn('fixAll','Alle auswählen','','tertiary')+btn('fixNone','Keine','','tertiary')+'</div>'+
    '<div class="fix-list" id="fixPickList">'+rows+'</div><div class="actions">'+btn('fixPrepare','Vorschau','scan','primary','id="fixPrepare"')+
    btn('fixMenu','Zurück','','tertiary')+'</div>');
  $('#fixPickList').onchange=updatePicked;updatePicked()
}
function updatePicked(){
  const n=modal.querySelectorAll('#fixPickList input:checked').length;
  $('#fixPrepare').disabled=!n;
  $('#fixPrepare').textContent='Vorschau · '+n+(n===1?' Foto':' Fotos')
}
// Retain exposure, filters, rotation, page size and chapter marks. Only the
// crop and binding are recomputed. Detached halves cannot reappear here.
function splitAgain(b,src){
  if(!canSplit(b))throw problem('Die Aufnahme enthält nur noch eine Buchhälfte.');
  const found=detect(src,false),copy={...b,...found,single:false,keep:[true,true]};
  const clearCrop=settings=>{
    if(!settings)return null;
    const c={...settings};delete c.points;return c
  };
  if(b.single){
    copy.alternate={points:b.points,keep:b.keep,reversed:false,marks:b.marks?.slice(),adjust:b.adjust,confidence:b.confidence};
    copy.reversed=false;
    copy.adjust=[clearCrop(b.adjust?.[0]),clearCrop(b.adjust?.[0])];
    const chapter=b.marks?.[0]||'',prior=b.alternate?.marks?.[1]||'';
    copy.marks=[chapter,prior===chapter?'':prior]
  }else copy.adjust=b.adjust?.map(clearCrop);
  return copy
}
function sharpenScan(b,value){
  const adjust=[...(b.adjust||[])];
  b.keep.forEach((show,j)=>{if(show)adjust[j]={...adjust[j],sharpness:value}});
  return {...b,adjust}
}
function withoutThumbs(b){
  const {thumbs,...metadata}=b;return metadata
}
async function prepareBatch(type,ids,value,task){
  const prev=[],changed=[],next=draft.slice(),before=bookPages(),wasSingle=new Set();
  const restore=type==='undo'?new Map(batchUndo.scans.map(b=>[b.id,b])):null;
  let done=0;
  for(let i=0;i<draft.length;i++){
    const b=draft[i];if(!ids.has(b.id))continue;
    let src;
    try{
      if(task.cancelled())return;
      await nextFrame();
      if(task.cancelled())return;
      const base=restore?restore.get(b.id):b;
      src=await decode(await sourceOf(b.id),type==='split'?1900:1024,base.turn);
      if(task.cancelled())return;
      const modified=restore?{...base}:type==='split'?splitAgain(b,src):sharpenScan(b,value);
      modified.thumbs=miniatures(src,modified);
      if(modified.detached)modified.thumbs=modified.thumbs.map((v,j)=>modified.keep[j]?v:'');
      if(b.single&&!modified.single)wasSingle.add(b.id);
      prev.push(withoutThumbs(b));changed.push(i);next[i]=modified;
      task.progress(++done,ids.size)
    }catch(e){
      if(task.cancelled())return;
      throw problem('Aufnahme '+(i+1)+' konnte nicht verarbeitet werden. Das Buch ist unverändert.')
    }finally{free(src)}
  }
  if(task.cancelled())return;
  if(done!==ids.size)throw problem('Bitte öffne das Buch erneut.');
  const keys=before.map(p=>p.key);
  const order=restore?batchUndo.order:before.flatMap(p=>wasSingle.has(p.b.id)?[p.key,pageKey(p.b,1)]:[p.key]);
  const label=type==='split'?'Seitentrennung':'Textschärfe';
  return {next,order,changed,undo:restore?null:{scans:prev,order:keys,label}}
}
async function startBatch(type){
  let ids,value;
  if(type==='undo'){
    if(!batchUndo)return;
    ids=new Set(batchUndo.scans.map(b=>b.id))
  }else if(type==='split'){
    ids=new Set(Array.from(modal.querySelectorAll('#fixPickList input:checked'),el=>draft[Number(el.value)].id))
  }else{
    ids=new Set(draft.map(b=>b.id));value=Number($('#bookSharp').value)
  }
  if(!ids.size)return;
  const task=taskSheet(type==='split'?'Buchfalz erkennen':type==='undo'?'Wiederherstellen':'Text nachschärfen',ids.size);
  const batch=await prepareBatch(type,ids,value,task);
  if(!batch||task.cancelled())return;
  if(type==='split'){
    splitPreview={batch,index:0};showSplit();return
  }
  await saveImprovement(batch);
  if(type==='undo')toast('Letzte Bearbeitung rückgängig gemacht.');
  else finishedBatch('Textschärfe für '+amount(count())+' gespeichert.')
}
function finishedBatch(text){
  sheet('Scans verbessert','<p>'+text+' Die Originale bleiben erhalten. Erstelle deine PDF neu.</p><div class="actions">'+
    btn('close','Zum Buch','book','primary')+btn('fixUndo','Rückgängig','rotate','secondary')+'</div>')
}
function showSplit(){
  const {batch,index}=splitPreview;
  const i=batch.changed[index],b=batch.next[i],n=batch.changed.length;
  const weak=batch.changed.filter(j=>batch.next[j].confidence<.60).length;
  const order=orderedPages(batch.next,batch.order).filter(p=>p.b===b);
  const nav=(act,symbol,label,disabled)=>btn(act,'',symbol,'square','aria-label="'+label+'" '+(disabled?'disabled':''));
  sheet('Trennung prüfen','<div class="bar fix-nav">'+nav('fixPrev','prev','Vorherige Aufnahme',!index)+
    '<strong>Foto '+(index+1)+' von '+n+'</strong>'+nav('fixNext','next','Nächste Aufnahme',index+1===n)+'</div>'+
    '<div class="fix-example">'+scanThumbs(b,order.map(p=>p.j))+'</div><p class="fine">'+scanLabel(order)+
    (b.confidence<.60?' · Buchfalz bitte prüfen':'')+'</p>'+
    '<p>Die gewählten Fotos werden neu zugeschnitten.'+(weak?' Bei '+weak+(weak===1?' Foto ist':' Fotos ist')+' die Erkennung unsicher.':'')+'</p>'+
    '<div class="actions">'+btn('fixApplySplit',n+(n===1?' Foto trennen':' Fotos trennen'),'check','primary')+btn('fixPick','Auswahl ändern','','tertiary')+'</div>')
}
async function sharpDialog(){
  const pages=bookPages();
  // Prefer a right-hand text page over a front cover.
  const p=pages.find(p=>p.j===1)||pages[0];
  const task=taskSheet('Vorschau laden',1);
  let src,raw,settings;
  try{
    src=await decode(await sourceOf(p.b.id),1900,p.b.turn);
    if(task.cancelled())return;
    settings=pageSettings(p.b,p.j);raw=tunedPage(pixels(src),settings,1400,true)
  }finally{free(src)}
  sheet('Text nachschärfen','<p>Die gewählte Stärke gilt für das ganze Buch mit '+amount(count())+'. Filter und Zuschnitte bleiben erhalten.</p>'+
    '<div class="fix-detail"><canvas id="bookDetail" aria-label="Detailvorschau"></canvas></div>'+
    '<div class="bar"><small>Ausschnitt · Seite '+(p.index+1)+'</small>'+btn('fixCompare','Vorher','','tertiary','id="fixCompare" aria-pressed="false"')+'</div>'+
    '<div class="slider"><label for="bookSharp">Schärfe</label><output for="bookSharp" id="bookValue">75 %</output>'+
    '<input type="range" min="0" max="100" step="1" value="75" id="bookSharp"></div>'+
    '<p class="fine">0 % schaltet das Nachschärfen aus. Für eine einzelne Seite tippe im Buch auf das Seitenbild.</p>'+
    '<div class="actions">'+btn('fixApplySharp','Auf alle Seiten anwenden','check','primary','id="confirmBookSharp"')+btn('fixMenu','Zurück','','tertiary')+'</div>');
  const range=$('#bookSharp'),compare=$('#fixCompare'),detail=$('#bookDetail');
  let prior=false;
  function paint(){
    const value=prior?settings.sharpness:Number(range.value);
    range.disabled=prior;$('#confirmBookSharp').disabled=prior;
    const c=paintPage(applyPageDetail(raw,settings.mode,value,true),settings,1400,canvas());
    try{
      const scale=Math.min(1,c.width/540,c.height/248);
      detail.width=Math.max(1,Math.round(540*scale));detail.height=Math.max(1,Math.round(248*scale));
      detail.getContext('2d').drawImage(c,Math.floor((detail.width-c.width)/2),Math.floor((detail.height-c.height)/2));
      compare.textContent=prior?'Nachher':'Vorher';compare.setAttribute('aria-pressed',String(prior));
      $('#bookValue').textContent=pageSharpness(settings.mode,value)+' %'+(prior?' · vorher':'')
    }finally{free(c)}
  }
  compare.onclick=()=>{prior=!prior;paint()};
  range.oninput=()=>{prior=false;paint()};paint()
}

function placesFor(b){return bookPages().filter(p=>p.b===b)}
function hiddenChange(id,keepId){
  const at=draft.findIndex(s=>s.id===id),scan=draft[at],kept=draft.find(s=>s.id===keepId);
  if(!scan||!kept||scan===kept)throw problem('Aufnahmen bitte neu vergleichen.');
  const pages=bookPages();
  const slots=pages.filter(p=>p.b===scan).map(p=>({
    index:p.index,j:p.j,left:pages[p.index-1]?.key,right:pages[p.index+1]?.key
  }));
  const transferred=[],updated={...kept,marks:[...(kept.marks||['',''])]};
  for(const {j} of slots){
    const name=scan.marks?.[j];
    if(!name||!kept.keep[j]||updated.marks[j])continue;
    updated.marks[j]=name;transferred.push({j,name})
  }
  const next=draft.filter(s=>s!==scan).map(s=>s===kept?updated:s);
  const hidden=[...setAside,{scan,at,slots,keepId,transferred}];
  return {next,hidden,order:pages.filter(p=>p.b!==scan).map(p=>p.key)}
}
function restoreChange(index){
  const rec=setAside[index];
  if(!rec||draft.some(b=>b.id===rec.scan.id))throw problem('Öffne das Buch neu.');
  const next=draft.map(b=>{
    if(b.id!==rec.keepId)return b;
    const marks=[...(b.marks||['',''])];
    for(const {j,name} of rec.transferred)if(marks[j]===name)marks[j]='';
    return {...b,marks}
  });
  next.splice(Math.min(rec.at,next.length),0,rec.scan);
  const order=bookPages().map(p=>p.key);
  for(const slot of rec.slots){
    const l=order.indexOf(slot.left),r=order.indexOf(slot.right);
    order.splice(l>=0?l+1:r>=0?r:Math.min(slot.index,order.length),0,pageKey(rec.scan,slot.j))
  }
  return {next,order,hidden:setAside.filter(x=>x!==rec)}
}
function hiddenList(){
  const rows=setAside.map(({scan},index)=>'<div class="fix-row">'+scanThumbs(scan)+
    btn('fixRestore','Wieder einblenden','rotate','tertiary','data-index="'+index+'" aria-label="Aufnahme '+(index+1)+' wieder einblenden"')+'</div>').join('');
  sheet('Ausgeblendete Fotos','<p>Diese Aufnahmen bleiben gespeichert. Du kannst sie wieder ins Buch und die PDF aufnehmen.</p>'+
    '<div class="fix-list">'+rows+'</div><div class="actions">'+btn('close','Zum Buch','','primary')+'</div>')
}
async function searchExisting(){
  if(draft.length<2)return;
  const task=taskSheet('Doppelte finden',draft.length);
  const {pairs,skipped}=await findDuplicates(draft.slice(),task);
  if(task.cancelled())return;
  suggestions={pairs,skipped,total:pairs.length,hidden:0};
  compareNext()
}
function compareNext(){
  const queue=suggestions;
  if(!queue)return;
  const {pairs,total,skipped,hidden}=queue;
  const note=skipped?'<p class="fine">'+skipped+' Foto(s) konnten nicht geprüft werden.</p>':'';
  if(!pairs.length){
    sheet(total?'Vergleich abgeschlossen':'Keine Treffer','<p>'+(total?(hidden?hidden+' von '+total+' Vorschlägen ausgeblendet. Du kannst die Fotos jederzeit wieder einblenden.':'Alle verglichenen Fotos bleiben sichtbar.'):
      'Keine ähnlichen Aufnahmen mit derselben Seitenaufteilung gefunden.')+'</p>'+note+
      '<div class="actions">'+btn('close','Zum Buch','book','primary')+btn('fixMenu','Scans verbessern','','tertiary')+'</div>');
    suggestions=null;return
  }
  const {a,b}=pairs[0];
  const options=[a,b].map((id,i)=>{
    const scan=draft.find(s=>s.id===id),pages=placesFor(scan);
    const labels=pages.filter(p=>p.title).map(p=>safeText(p.title)).join(' · ');
    return '<div class="compare-card"><strong>'+scanLabel(pages)+'</strong>'+
      btn('fixInspect',scanThumbs(scan,pages.map(p=>p.j)),'','fix-zoom','data-pick="'+i+'" aria-label="Foto '+(i+1)+' vergrößern"')+
      (labels?'<small>'+labels+'</small>':'')+btn('fixChoose','Diese behalten','','secondary','data-pick="'+i+'" aria-label="'+scanLabel(pages)+' behalten"')+'</div>'
  });
  sheet('Mögliche Doppelaufnahme','<p>Vergleich '+(total-pairs.length+1)+' von '+total+'. Tippe zum Vergrößern auf ein Foto.</p><div class="fix-pair">'+options.join('')+
    '</div><div class="actions">'+btn('fixSkip','Beide behalten','check','primary')+btn('close','Vergleich beenden','','tertiary')+'</div>')
}
function currentComparison(pick){
  const pair=suggestions.pairs[0];
  return pick?{keep:pair.b,hide:pair.a}:{keep:pair.a,hide:pair.b}
}
async function inspectScan(pick){
  const {keep}=currentComparison(pick),b=draft.find(s=>s.id===keep);
  const task=taskSheet('Original öffnen',1);
  const blob=await sourceOf(b.id);
  if(task.cancelled())return;
  const u=URL.createObjectURL(blob);
  sheet('Original · '+scanLabel(placesFor(b)),'<img alt="Originalfoto" id="fixOriginal"><div class="actions">'+btn('fixReturn','Zurück zum Vergleich','','primary')+'</div>',true);
  const image=$('#fixOriginal');image.onload=image.onerror=()=>URL.revokeObjectURL(u);image.src=u
}
function confirmChoice(pick){
  const {keep,hide}=currentComparison(pick);
  const chosen=draft.find(b=>b.id===keep),other=draft.find(b=>b.id===hide);
  const moved=[],stored=[];
  for(const p of placesFor(other))if(p.title){
    const existing=chosen.marks?.[p.j];
    if(existing===p.title)continue;
    (existing||!chosen.keep[p.j]?stored:moved).push('„'+safeText(p.title)+'“')
  }
  const extra=(moved.length?'<p>Die sichtbare Aufnahme übernimmt '+moved.join(', ')+'.</p>':'')+
    (stored.length?'<p class="warn">Die behaltene Aufnahme hat bereits eigene Kapitel. Folgende Titel werden mit ausgeblendet und sind beim Einblenden wieder da. '+stored.join(', ')+'</p>':'');
  sheet('Foto ausblenden?','<p>Folio behält <strong>'+scanLabel(placesFor(chosen))+'</strong> und blendet '+scanLabel(placesFor(other))+
    ' im Buch und in der PDF aus. Du kannst das Foto jederzeit wieder einblenden.</p>'+extra+
    '<div class="actions">'+btn('fixHide','Ausblenden','check','primary','data-pick="'+pick+'"')+btn('fixReturn','Zurück zum Vergleich','','secondary')+'</div>')
}
async function acceptChoice(pick){
  const queue=suggestions,{keep,hide}=currentComparison(pick);
  await saveImprovement(hiddenChange(hide,keep));
  queue.pairs.shift();queue.hidden++;
  // Repeated shots of a three-page run may share a candidate.
  for(const pair of queue.pairs){
    if(pair.a===hide)pair.a=keep;
    if(pair.b===hide)pair.b=keep
  }
  queue.pairs=queue.pairs.filter(p=>p.a!==p.b);
  suggestions=queue;compareNext()
}
async function improveAction(a,el){
  if(editor||live)return;
  const pick=Number(el.dataset.pick);
  switch(a){
    case 'fixMenu':improveMenu();break;
    case 'fixSearch':await searchExisting();break;
    case 'fixReturn':compareNext();break;
    case 'fixInspect':await inspectScan(pick);break;
    case 'fixChoose':confirmChoice(pick);break;
    case 'fixSkip':suggestions.pairs.shift();compareNext();break;
    case 'fixHide':await acceptChoice(pick);break;
    case 'fixHidden':hiddenList();break;
    case 'fixRestore':await saveImprovement(restoreChange(Number(el.dataset.index)));toast('Aufnahme wieder im Buch.');break;
    case 'fixSharp':await sharpDialog();break;
    case 'fixApplySharp':await startBatch('sharp');break;
    case 'fixUndo':await startBatch('undo');break;
    case 'fixPick':splitSelection();break;
    case 'fixNone':case 'fixAll':
      for(const field of modal.querySelectorAll('#fixPickList input'))field.checked=a==='fixAll';
      updatePicked();break;
    case 'fixPrepare':await startBatch('split');break;
    case 'fixPrev':case 'fixNext':splitPreview.index+=(a==='fixNext'?1:-1);showSplit();break;
    case 'fixApplySplit':{
      const {batch}=splitPreview;
      await saveImprovement(batch);finishedBatch('Dein Buch enthält jetzt '+amount(count())+'.');break
    }
  }
}
