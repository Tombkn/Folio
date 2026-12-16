'use strict';
// A chapter is attached to one physical page. Its output index is derived
// from the current spread order, reading direction and visible pages.
let nextChapter=null,editingChapter=-1;
const safeText=t=>String(t).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function bookPages(){
  const pages=[];
  for(const [i,b] of draft.entries()){
    for(const j of (b.reversed?[1,0]:[0,1]))if(b.keep[j]){
      pages.push({b,j,spread:i,title:b.marks?.[j]||'',index:pages.length})
    }
  }
  return pages
}
function sections(pages=bookPages()){
  let chapters=[];
  for(const p of pages){
    if(!p.title)continue;
    if(chapters.length)chapters[chapters.length-1].end=p.index;
    chapters.push({title:p.title,start:p.index,end:pages.length})
  }
  return chapters
}
function scopeOptions(pages){
  const list=sections(pages);
  if(list.length&&list[0].start>0)list.unshift({title:'Vor dem ersten Kapitel',start:0,end:list[0].start,unmarked:true});
  return list
}
const rangeLabel=s=>s.end===s.start+1?'Seite '+s.end:'Seiten '+(s.start+1)+'–'+s.end;
function rememberChapter(p,name){
  p.b.marks=[...(p.b.marks||['',''])];p.b.marks[p.j]=name
}
function chapterStrip(){
  const chapters=sections();
  return '<div class="chapter-strip">'+btn('chapters',chapters.length?'Kapitel ('+chapters.length+')':'Kapitel','bookmark','chapter-menu')+
    btn('addChapter','Kapitel anlegen','plus','tool')+'</div>'+
    (nextChapter?btn('editPending','Nächste Aufnahme · '+safeText(nextChapter.title),'bookmark','pending'):'')
}
function chapterPageLabel(b,j,num){
  const mark=b.marks?.[j];
  return '<div class="leaf"><button data-act="edit" class="page"><img alt="" src="'+b.thumbs[j]+'"><span>Seite '+num+'</span></button>'+
    btn('markPage',mark?safeText(mark):'Kapitelstart','bookmark','mark-page'+(mark?' marked':''),'data-start="'+(num-1)+'" aria-label="'+(mark?'Kapitel bearbeiten':'Kapitel anlegen')+' auf Seite '+num+'"')+'</div>'
}
function showChapters(){
  const chapters=sections();
  sheet('Kapitel','<p>Jeder Titel wird ein Lesezeichen in der PDF. Tippe auf einen Titel, um ihn oder die Startseite zu ändern.</p>'+
    '<div class="chapter-list">'+chapters.map(s=>btn('markPage','<span><strong>'+safeText(s.title)+'</strong><small>'+rangeLabel(s)+'</small></span>','bookmark','chapter-row','data-start="'+s.start+'"')).join('')+
    (nextChapter?btn('editPending','<span><strong>'+safeText(nextChapter.title)+'</strong><small>Nächste Aufnahme · '+(singlePage?'Einzelseite':nextChapter.side?'rechts':'links')+'</small></span>','bookmark','chapter-row'):'')+
    '</div><div class="actions">'+btn('addChapter','Kapitel anlegen','plus','primary')+btn('close','Fertig','','tertiary')+'</div>')
}
function chapterForm(requested){
  if(live?.saving){toast('Bitte warte kurz, bis die Aufnahme fertig ist.');return}
  const pages=bookPages(),list=sections(pages);
  let start=requested;
  if(start==null){
    const firstFree=pages.findIndex(p=>!p.title);
    start=firstFree<0?pages.length:firstFree;
    if(list.length&&firstFree>0){
      const recent=pages.find(p=>p.spread===draft.length-1&&!p.title);
      if(recent)start=recent.index
    }
    if(start===pages.length&&nextChapter)start=pages.length+nextChapter.side
  }
  const waiting=start>=pages.length;
  const name=waiting?nextChapter?.title:pages[start]?.title;
  const current=waiting&&nextChapter?pages.length+nextChapter.side:start;
  editingChapter=name?current:-1;
  let opts=pages.map((p,i)=>{
    const lock=!!p.title&&i!==editingChapter;
    return '<option value="'+i+'" '+(lock?'disabled':'')+'>Seite '+(i+1)+' · Aufnahme '+(p.spread+1)+' · '+(p.b.single?'Einzelseite':p.j?'rechts':'links')+(p.title?' · '+safeText(p.title):'')+'</option>'
  }).join('');
  for(const j of (singlePage?[0]:[0,1]))opts+='<option value="'+(pages.length+j)+'" '+(nextChapter&&editingChapter<pages.length?'disabled':'')+'>Nächste Aufnahme · '+(singlePage?'Einzelseite':j?'rechts':'links')+'</option>';
  sheet(name?'Kapitel bearbeiten':'Neues Kapitel',
    '<form id="chapterForm"><label for="chapterName">Titel</label><input id="chapterName" autocomplete="off" maxlength="96" required enterkeyhint="done">'+
    '<label for="chapterAt">Beginn</label><select id="chapterAt">'+opts+'</select>'+
    '<div class="chapter-preview"><img alt="" id="chapterThumb"><span id="chapterNote"></span></div>'+
    '<div class="actions"><button type="submit" class="primary">'+icon('check')+'Kapitel speichern</button>'+
    (name?btn('deleteChapter','Kapitelmarke entfernen','trash','danger'):'')+'</div></form>');
  const input=$('#chapterName'),select=$('#chapterAt');
  input.value=name||'Kapitel '+(list.length+(nextChapter?1:0)+1);select.value=String(current);
  function update(){
    const n=Number(select.value),p=pages[n],thumb=$('#chapterThumb');
    thumb.hidden=!p;
    if(p)thumb.src=p.b.thumbs[p.j];
    $('#chapterNote').textContent=p?'Das Kapitel beginnt auf Seite '+(n+1)+' und endet vor dem nächsten Kapitel.':singlePage?'Das Kapitel beginnt mit dem nächsten Foto.':'Das Kapitel beginnt auf der '+(n===pages.length?'linken':'rechten')+' Seite des nächsten Fotos.'
  }
  select.onchange=update;update();
  input.oninput=()=>input.setCustomValidity('');
  $('#chapterForm').onsubmit=e=>{
    e.preventDefault();const title=input.value.trim();
    if(!title){input.setCustomValidity('Bitte gib einen Titel ein.');input.reportValidity();return}
    const at=Number(select.value);
    if(at!==editingChapter&&(at<pages.length?pages[at]?.title:nextChapter&&editingChapter<pages.length))return;
    if(editingChapter>=pages.length)nextChapter=null;
    else if(editingChapter>=0)rememberChapter(pages[editingChapter],'');
    if(at>=pages.length)nextChapter={side:at-pages.length,title};
    else rememberChapter(pages[at],title);
    afterChapter()
  };
  input.focus();input.select()
}
function afterChapter(){
  closeSheet();persist();
  if(live)showLiveChapter();
  else home(true)
}
function deleteChapter(){
  const pages=bookPages();
  if(editingChapter>=pages.length)nextChapter=null;
  else if(editingChapter>=0)rememberChapter(pages[editingChapter],'');
  afterChapter();toast('Kapitelmarke entfernt. Alle Seiten bleiben erhalten.')
}
function showLiveChapter(){
  const target=$('#liveChapter');
  if(!target)return;
  const marks=sections();
  target.textContent=nextChapter?(singlePage?'Nächste Seite':nextChapter.side?'Rechts':'Links')+' · '+nextChapter.title:marks.at(-1)?.title||'Kapitel';
  target.classList.toggle('queued',!!nextChapter)
}
function chapterAction(a,el){
  if(a==='chapters')showChapters();
  else if(a==='markPage')chapterForm(Number(el.dataset.start));
  else if(a==='addChapter')chapterForm();
  else if(a==='editPending'||a==='liveChapter')chapterForm(count()+(nextChapter?.side||0));
  else if(a==='deleteChapter')deleteChapter()
}
