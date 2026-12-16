'use strict';
// This editor always owns one output page. It stages changes until the
// user saves or turns the page. A replacement has a separate source JPEG.
async function openPage(index,tab='tools',scroll=window.scrollY){
  const p=bookPages()[index];
  if(!p)throw problem('Diese Seite ist nicht mehr verfügbar.');
  busy('Seite öffnen …');
  try{
    const src=await decode(await sourceOf(p.b.id),1900,p.b.turn);
    const item=pageSettings(p.b,p.j);
    editor={kind:'page',p,src,item,scroll,initial:JSON.stringify(item),raw:null,dirty:false};
    pageView(tab)
  }finally{busy()}
}
function pageToolbar(){
  const tool=(a,t,i,more='')=>btn(a,'<span>'+t+'</span>',i,'pg-tool',more);
  return '<div class="page-tools" role="group" aria-label="Seite bearbeiten">'+
    tool('pgCrop','Zuschneiden','crop')+tool('pgRotate','Drehen','rotate')+
    tool('pgLight','Helligkeit','sun')+tool('pgSize','Größe','resize')+
    tool('pgRetake','Erneut aufnehmen','camera')+tool('pgFilter','Filter &amp; Schärfe','filter')+
    tool('pgMove','Neu anordnen','order',count()===1?'disabled':'')+
    tool('pgDelete','Löschen','trash')+'</div>'
}
function pageControl(tab){
  if(tab==='tools')return pageToolbar();
  const b=editor.item;
  const title={crop:'Zuschneiden',light:'Helligkeit',size:'Größe',filter:'Filter &amp; Schärfe'}[tab];
  let body='';
  if(tab==='crop'){
    body='<div class="tools">'+btn('pgDetect','Erkennen','scan')+btn('pgResetCrop','Zurücksetzen','rotate')+
      btn('pgFull',b.sourceSide&&b.sourceSide!=='single'?'Ganze Hälfte':'Ganzes Foto','crop')+'</div><p>Ziehe die Punkte auf den Rand dieser Seite.</p>'
  }else{
    const zoom=tab==='size',detail=tab==='filter';
    const value=detail?pageSharpness(b.mode,b.sharpness):zoom?b.zoom:b.light;
    if(detail)body='<div class="filters">'+Object.entries(modes).map(([m,t])=>btn('pgColor',t,'','','data-mode="'+m+'" aria-pressed="'+(b.mode===m)+'"')).join('')+'</div>';
    if(zoom)body='<div class="switch paper" role="group" aria-label="PDF-Format">'+
      [['fit','Passend'],['a4','A4'],['a5','A5']].map(([f,t])=>btn('pgFormat',t,'','','data-format="'+f+'" aria-pressed="'+(b.format===f)+'"')).join('')+'</div>';
    body+='<div class="slider"><label for="adjustValue">'+(detail?'Schärfe':zoom?'Bildgröße':'Helligkeit')+'</label><output id="adjustNumber" for="adjustValue"></output>'+
      '<input type="range" id="adjustValue" value="'+value+'" min="'+(detail?0:zoom?50:-60)+'" max="'+(detail?100:zoom?150:60)+'" step="1"></div>'+
      '<div class="range-note"><small id="rangeNote"></small>'+btn('pgZero',detail?'Filterstandard':'Zurücksetzen','','tertiary')+'</div>'
  }
  return '<div class="page-panel"><div class="bar"><h2>'+title+'</h2>'+btn('pgTools','Zur Vorschau','check','tool')+'</div>'+body+'</div>'
}
function pageView(tab='tools'){
  const e=editor,{p}=e,n=count(),number=p.index+1,crop=tab==='crop';
  e.tab=tab;e.redraw=null;
  const nav=(name,glyph,text,disabled)=>btn(name,'',glyph,'square','aria-label="'+text+'" '+(disabled?'disabled':''));
  const source=e.replacement?'Neue Aufnahme':p.b.single?'Einzelseite':p.j?'Rechte Seite':'Linke Seite';
  const heading='<div class="page-nav">'+square('pgClose','close','Zurück zum Buch')+
    '<div class="page-pager">'+nav('pgBack','prev','Vorherige Seite',number===1)+
    '<div><h1>Seite '+number+' von '+n+'</h1><small>'+source+(p.title?' · '+safeText(p.title):'')+'</small></div>'+
    nav('pgNext','next','Nächste Seite',number===n)+'</div>'+square('pgReset','rotate','Seitenänderungen zurücksetzen')+'</div>';
  const picture=crop?'<div class="workarea page-frame"><div id="frame"><canvas id="picture"></canvas><canvas id="handles" aria-label="Seitenränder mit den Punkten anpassen"></canvas></div><canvas id="lens" hidden width="240" height="240"></canvas></div>':
    '<button data-act="pgZoom" class="page-stage" aria-label="Seite '+number+' vergrößern"><canvas id="pageCanvas"></canvas><span class="magnify">'+icon('magnify')+'</span></button>';
  const actions='<div class="page-actions">'+btn('pgScan','Weiter scannen','camera','secondary')+
    btn('pgSave',e.replacement?'Seite ersetzen':'Übernehmen','check','primary')+'</div>';
  const note=e.replacement?'Das bisherige Foto bleibt bis zum Ersetzen erhalten.':n>1?'Beim Blättern und Weiterscannen wird gespeichert.':'Änderungen gelten nur für diese Seite.';
  screen('page','<section class="page-editor">'+heading+picture+'<div class="page-controls">'+pageControl(tab)+
    '<p class="page-note">'+note+'</p>'+actions+'</div></section>');
  if(crop)drawPageCrop();
  else{
    paintPreview();
    installSwipe($('.page-stage'));
    const range=$('#adjustValue');
    if(range)range.oninput=()=>{
      e.item[tab==='filter'?'sharpness':tab==='size'?'zoom':'light']=Number(range.value);e.dirty=true;
      showRange();
      if(!e.painting){
        e.painting=true;
        requestAnimationFrame(()=>{
          e.painting=false;
          if(editor===e&&e.tab===tab)paintPreview()
        })
      }
    }
  }
}
function showRange(){
  if(!$('#adjustValue'))return;
  const {item:b,raw,tab}=editor,zoom=tab==='size';
  if(tab==='filter'){
    $('#adjustNumber').textContent=pageSharpness(b.mode,b.sharpness)+' %';
    $('#rangeNote').textContent='0 % ohne Nachschärfen';
    return
  }
  const mm=pageDimensions(raw.width,raw.height,b);
  $('#adjustNumber').textContent=zoom?b.zoom+' %':(b.light>0?'+':'')+b.light;
  $('#rangeNote').textContent=zoom?(mm.width+' × '+mm.height+' mm'+(b.zoom>100?' · Ränder können entfallen.':'')):'0 entspricht dem Ausgangsbild.'
}
function paintPreview(){
  const e=editor;
  const detail=e.tab==='filter';
  if(!e.raw||e.deferred!==detail){
    e.raw=tunedPage(pixels(e.src),e.item,1360,detail);
    e.deferred=detail
  }
  const preview=detail?applyPageDetail(e.raw,e.item.mode,e.item.sharpness,true):e.raw;
  paintPage(preview,e.item,1360,$('#pageCanvas'));showRange()
}
function drawPageCrop(){
  const {src,item}=editor,r=item.rotation,c=$('#picture');
  c.width=r%2?src.height:src.width;c.height=r%2?src.width:src.height;
  const g=c.getContext('2d');
  g.translate(c.width/2,c.height/2);g.rotate(r*Math.PI/2);g.drawImage(src,-src.width/2,-src.height/2);
  // Crop handles rotate with the page. Save them in source coordinates.
  const handles={points:turnPoints(item.points,r),single:true};
  installHandles(handles,points=>{
    item.points=turnPoints(points,-r);editor.raw=null;editor.dirty=true
  })
}
function pageCropPoints(action){
  const {src,p,replacement}=editor;
  if(action==='pgFull'){
    const points=flatPoints();
    if(replacement||p.b.single)return points;
    // Keep each side of the book on its own side of the binding.
    for(const i of [2,7,11])points[i][0]=p.b.points[i][0];
    for(const y of [0,5]){
      points[y+1][0]=points[y+2][0]/2;points[y+3][0]=(1+points[y+2][0])/2
    }
    return sidePoints({points},p.j)
  }
  if(action==='pgResetCrop')return replacement?replacement.points:sidePoints(p.b,p.j);
  const single=!!replacement||!!p.b.single;
  const found=detect(src,single);
  if(found.confidence<.60)toast('Prüfe die Seitenränder und ziehe die Punkte bei Bedarf zurecht.');
  return sidePoints({...found,single},single?0:p.j)
}
function updatePage(values,tab='tools',rewrap=false){
  Object.assign(editor.item,values);editor.dirty=true;
  if(rewrap)editor.raw=null;
  pageView(tab)
}
function installSwipe(surface){
  let start;
  surface.addEventListener('touchstart',ev=>{
    start=ev.touches.length===1?ev.touches[0]:null
  },{passive:true});
  surface.addEventListener('touchmove',ev=>{if(ev.touches.length!==1)start=null},{passive:true});
  surface.addEventListener('touchend',ev=>{
    if(!start||ev.touches.length||!$('#busy').hidden||modal.open)return;
    const dx=ev.changedTouches[0].clientX-start.clientX,dy=ev.changedTouches[0].clientY-start.clientY;
    start=null;
    if(Math.abs(dx)<55||Math.abs(dx)<Math.abs(dy)*1.6)return;
    if(ev.cancelable)ev.preventDefault();
    turnPage(dx>0?-1:1).catch(failure)
  },{passive:false})
}
document.addEventListener('keydown',ev=>{
  if(editor?.kind!=='page'||modal.open||!$('#busy').hidden||ev.target.tagName==='INPUT'||ev.altKey||ev.metaKey||ev.ctrlKey)return;
  if(ev.key==='ArrowRight'||ev.key==='ArrowLeft'){
    ev.preventDefault();turnPage(ev.key==='ArrowRight'?1:-1).catch(failure)
  }
});
function pageSettingsForSave(e){
  const s={...e.item};delete s.single;delete s.sourceSide;
  const ref=e.replacement?e.replacement.points:sidePoints(e.p.b,e.p.j);
  if(singleHandles.every(i=>ref[i].every((v,k)=>Math.abs(s.points[i][k]-v)<1e-8)))delete s.points;
  if(s.mode===(e.replacement?e.replacement.mode:e.p.b.mode))delete s.mode;
  return s
}
async function savePage(to=editor.p.index){
  const e=editor;
  if(!e.dirty&&to===e.p.index)return;
  const settings=e.dirty?pageSettingsForSave(e):null;
  const thumb=e.dirty?pageThumb(e.src,e.item):null;
  const change=pageChange(e.p,{to,settings,thumb,replacement:e.replacement});
  await commitPage(change)
}
function leavePage(index){
  const scroll=editor.scroll;
  editor.raw=null;
  home();
  if(index!=null){
    const row=main.querySelector('[data-act="openPage"][data-index="'+index+'"]');
    if(row){row.scrollIntoView({block:'center'});return}
  }
  window.scrollTo(0,scroll)
}
async function finishPage(action,to=editor.p.index){
  const e=editor;
  busy('Seite speichern …');
  try{
    if(action==='delete')await commitPage(pageChange(e.p,{remove:true}));
    else await savePage(action==='move'?to:e.p.index);
    if(action==='turn'||action==='move'||action==='delete'){
      const at=action==='delete'?Math.min(e.p.index,count()-1):to;
      if(at>=0){
        const y=e.scroll;
        e.raw=null;free(e.src);editor=null;
        try{await openPage(at,'tools',y)}catch(err){home();throw err}
        return
      }
    }
    leavePage(action==='save'?to:null)
  }finally{busy()}
  if(action==='scan')await openCamera()
}
function withReplacement(action,fn){
  if(!editor.replacement)return fn();
  sheet('Neue Aufnahme verwenden?','<p>Folio ersetzt nur Seite '+(editor.p.index+1)+'.</p><div class="actions">'+
    btn('yes',action,'check','primary')+btn('close','Abbrechen','','secondary')+'</div>');
  modalAction=fn
}
async function turnPage(step){
  if(editor?.kind!=='page'||!$('#busy').hidden||modal.open)return;
  const at=editor.p.index+step;
  if(at<0||at>=count())return;
  return withReplacement('Ersetzen und weiter',()=>finishPage('turn',at))
}
function moveDialog(){
  const current=editor.p.index+1,pages=bookPages();
  const cards=pages.map(p=>'<button type="button" class="move-card" data-act="pgTarget" data-target="'+(p.index+1)+'" aria-label="Position '+(p.index+1)+'"><img loading="lazy" alt="" src="'+p.b.thumbs[p.j]+'"><span>'+(p.index+1)+'</span></button>').join('');
  sheet('Neu anordnen','<p>Wähle den neuen Platz für Seite '+current+'. Die anderen Seiten rücken nach.</p>'+
    '<form id="moveForm"><div class="move-row"><label for="place">Neue Position</label><input id="place" type="number" inputmode="numeric" min="1" max="'+pages.length+'" step="1" required value="'+current+'"><span>von '+pages.length+'</span></div>'+
    '<div class="move-cards">'+cards+'</div><div class="actions"><button type="submit" class="primary" id="moveSubmit"></button></div></form>');
  const input=$('#place'),save=$('#moveSubmit');
  input.oninput=()=>{
    const n=Number(input.value);
    save.disabled=!input.checkValidity()||n===current;
    save.textContent=save.disabled?'Seite verschieben':(editor.replacement?'Ersetzen und auf ':'Auf ')+'Platz '+n+' verschieben';
    for(const el of modal.querySelectorAll('.move-card'))el.setAttribute('aria-pressed',String(Number(el.dataset.target)===n))
  };
  input.oninput();
  modal.querySelector('.move-card[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
  $('#moveForm').onsubmit=ev=>{
    ev.preventDefault();
    if(save.disabled||!$('#busy').hidden)return;
    const to=Number(input.value)-1;
    closeSheet();finishPage('move',to).catch(failure)
  }
}
function retakeDialog(){
  sheet('Seite '+(editor.p.index+1)+' erneut aufnehmen','<p>Fotografiere nur die gewünschte Seite. Prüfe danach den Zuschnitt. Platz und Kapitel bleiben erhalten.</p><div class="actions">'+
    btn('pgCamera','Kamera öffnen','camera','primary')+
    btn('pgImport','Foto auswählen','photos','secondary')+btn('close','Abbrechen','','tertiary')+'</div>')
}
async function stageRetake(file,e){
  if(!file||editor!==e||e?.kind!=='page')return;
  busy('Neue Seite erkennen …');
  let full,preview;
  try{
    full=await decode(file);
    const {points,confidence}=detect(full,true);
    const blob=await jpeg(full,.966);
    preview=scaled(full,1900);
    if(editor!==e)return;
    const opts={...defaultAdjustments,points,mode:e.item.mode,format:e.item.format,single:true};
    e.replacement={blob,id:newBookId(),points,mode:e.item.mode};
    free(e.src);e.src=preview;preview=null;e.item=opts;e.raw=null;e.dirty=true;
    pageView(confidence<.60?'crop':'tools')
  }finally{free(full);free(preview);busy()}
}
function chooseRetake(input){
  closeSheet();
  const e=editor;
  input.value='';
  input.onchange=()=>{
    const file=input.files[0];input.value='';input.onchange=null;
    stageRetake(file,e).catch(failure)
  };
  input.click()
}
async function pageAction(a,el){
  if(editor?.kind!=='page')return;
  const e=editor,b=e.item,n=e.p.index+1;
  switch(a){
    case 'pgTools':pageView();break;
    case 'pgCrop':pageView('crop');break;
    case 'pgSize':pageView('size');break;
    case 'pgLight':pageView('light');break;
    case 'pgFilter':pageView('filter');break;
    case 'pgRotate':updatePage({rotation:(b.rotation+1)%4});break;
    case 'pgFormat':updatePage({format:el.dataset.format},'size');break;
    case 'pgColor':updatePage({mode:el.dataset.mode},'filter',true);break;
    case 'pgZero':updatePage(e.tab==='filter'?{sharpness:null}:e.tab==='size'?{zoom:100,format:'fit'}:{light:0},e.tab);break;
    case 'pgDetect':case 'pgFull':case 'pgResetCrop':updatePage({points:pageCropPoints(a)},'crop',true);break;
    case 'pgReset':
      if(!e.dirty){updatePage({...defaultAdjustments,mode:e.p.b.mode,points:sidePoints(e.p.b,e.p.j)},'tools',true);break}
      if(e.replacement){
        const {p,scroll}=e;
        busy('Bisherige Seite öffnen …');
        try{await openPage(p.index,'tools',scroll);free(e.src)}finally{busy()}
      }else{e.item=JSON.parse(e.initial);e.raw=null;e.dirty=false;pageView()}
      break;
    case 'pgZoom':sheet('Seite '+n,'<img alt="Seite '+n+'" src="'+$('#pageCanvas').toDataURL('image/jpeg',.965)+'">',true);break;
    case 'pgBack':await turnPage(-1);break;
    case 'pgNext':await turnPage(1);break;
    case 'pgSave':await finishPage('save');break;
    case 'pgScan':await withReplacement('Ersetzen und weiter scannen',()=>finishPage('scan'));break;
    case 'pgClose':
      if(e.dirty)ask('Änderungen verwerfen?','Die zuletzt gespeicherte Version von Seite '+n+' bleibt erhalten.','Verwerfen',()=>leavePage(null));
      else leavePage(null);
      break;
    case 'pgRetake':retakeDialog();break;
    case 'pgCamera':case 'pgImport':chooseRetake($(a==='pgCamera'?'#retakeCamera':'#retakePhoto'));break;
    case 'pgDelete':
      ask('Seite '+n+' löschen?','Nur diese Seite wird aus dem Buch entfernt.'+(e.p.title?' Auch die Kapitelmarke „'+safeText(e.p.title)+'“ wird entfernt.':'')+(count()===1?' Das Buch bleibt leer gespeichert.':''),'Seite löschen',()=>finishPage('delete'));
      break;
    case 'pgMove':moveDialog();break;
    case 'pgTarget':$('#place').value=el.dataset.target;$('#place').oninput();break
  }
}
