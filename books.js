'use strict';
// Only the active book's metadata is held in memory. All source JPEGs are
// addressed by the original scan id, including those from Folio 1.
let bookId='',revision=0,singlePage=false,pdfName='',writing=Promise.resolve();
let storageFailed=false,conflict=false;
let setAside=[],batchUndo=null;
const originals=new Map(),discarded=new Set();
const newBookId=()=>crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
const defaultName=()=> 'Buch vom '+new Date().toLocaleDateString('de-DE')+' · '+new Date().toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'});
function bookSummary(b){
  const pages=orderedPages(b.draft,b.order),first=pages[0];
  return {id:b.id,title:b.title,modified:b.modified,cover:first?.b.thumbs[first.j]||'',count:pages.length}
}
function putBook(tx,b){
  tx.objectStore('books').put(b,b.id);
  tx.objectStore('shelf').put(bookSummary(b),b.id);
  tx.objectStore('state').put(b.id,'current');
}
function openStorage(){
  return new Promise((ok,no)=>{
    const req=indexedDB.open('folio-scanner',2);
    req.onblocked=()=>warning('Schließe alle älteren Folio-Fenster und öffne Folio dann erneut. Deine bisherigen Scans bleiben gespeichert.');
    req.onerror=()=>no(req.error);
    req.onupgradeneeded=event=>{
      const db=req.result,tx=req.transaction;
      if(event.oldVersion===0){db.createObjectStore('state');db.createObjectStore('images')}
      db.createObjectStore('books');db.createObjectStore('shelf');
      if(event.oldVersion===1){
        // Move only the metadata, in the same version-change transaction.
        // On any failure IndexedDB rolls back the entire migration.
        const s=tx.objectStore('state'),old=s.get('draft');
        old.onsuccess=()=>{
          const b=old.result;
          if(!b)return;
          if(!Array.isArray(b.draft)){tx.abort();return}
          if(b.draft.length||b.title||b.nextChapter){
            putBook(tx,{...b,id:newBookId(),title:b.title||'Bisheriger Entwurf',modified:Date.now(),rev:1})
          }
          s.delete('draft')
        }
      }
    };
    req.onsuccess=()=>ok(req.result)
  })
}
function warning(message){
  const n=$('#notice');n.hidden=false;n.textContent=message;
  if($('#savedState'))$('#savedState').textContent='Nicht gespeichert'
}
function loadingState(text){
  if($('#savedState'))$('#savedState').textContent=text
}
function adopt(record){
  bookId=record?.id||'';revision=record?.rev||0;
  setAside=record?.setAside||[];batchUndo=record?.batchUndo||null;
  pageOrder=record?.order||[];
  draft=record?.draft||[];title=record?.title||'';pdfName=record?.pdfName||'';
  nextChapter=record?.nextChapter||null;filter=record?.filter||'clean';singlePage=!!record?.single;
  originals.clear();discarded.clear()
}
async function boot(){
  try{
    db=await openStorage();
    db.onversionchange=()=>{db.close();db=null;warning('Folio wurde aktualisiert. Sichere die PDF und öffne die App erneut.')};
    const id=await transaction('state','readonly',t=>t.objectStore('state').get('current'));
    if(id)adopt(await transaction('books','readonly',t=>t.objectStore('books').get(id)));
    $('#notice').hidden=true
  }catch{db=null;warning('Kein Zugriff auf den Gerätespeicher. Sichere deine PDF vor dem Schließen. Frühere Bücher wurden nicht gelöscht.')}
  $('#shelfBtn').disabled=false;
  home()
}
async function sourceOf(id){
  if(originals.has(id))return originals.get(id);
  const bytes=db&&await transaction('images','readonly',t=>t.objectStore('images').get(id));
  if(!bytes)throw problem('Das Original fehlt. Versuche, das Foto erneut zu importieren.');
  return new Blob([bytes],{type:'image/jpeg'})
}
const bookStores=['books','shelf','state','images'];
async function writeRevision(data,bytes,removals){
  await transaction(bookStores,'readwrite',tx=>{
    const current=tx.objectStore('books').get(data.id);
    current.onsuccess=()=>{
      // Do not let an old tab overwrite a newer revision or restore a deleted book.
      if((current.result?.rev||0)!==revision){conflict=true;tx.abort();return}
      const images=tx.objectStore('images');
      for(const [id,value] of bytes)images.put(value,id);
      for(const id of removals)images.delete(id);
      putBook(tx,{setAside,...data,rev:revision+1})
    }
  });
  revision++;batchUndo=data.batchUndo||null;
}
function persist(add,remove,keepBatch=false){
  if(add)originals.set(add.id,add.blob);
  if(remove){originals.delete(remove);discarded.add(remove)}
  if(!bookId){
    if(!draft.length&&!nextChapter&&!title)return writing;
    bookId=newBookId()
  }
  if(!title)title=defaultName();
  const data={id:bookId,draft:draft.map(b=>({...b})),order:pageOrder.slice(),title,pdfName,filter,nextChapter,single:singlePage,modified:Date.now()};
  if(keepBatch)data.batchUndo=batchUndo;
  const missing=data.draft.filter(b=>originals.has(b.id)).map(b=>[b.id,originals.get(b.id)]);
  const removals=Array.from(discarded);
  loadingState('Speichert …');
  writing=writing.then(async()=>{
    if(!db||conflict)return false;
    const bytes=await Promise.all(missing.map(async([id,blob])=>[id,await blob.arrayBuffer()]));
    await writeRevision(data,bytes,removals);
    for(const [id] of missing)originals.delete(id);
    for(const id of removals)discarded.delete(id);
    storageFailed=false;$('#notice').hidden=true;loadingState('Lokal gespeichert');
    return true
  }).catch(e=>{
    storageFailed=true;
    warning(conflict?'Dieses Buch wurde in einem anderen Fenster geändert. Sichere deine PDF und lade die Seite neu.':
      'Speichern fehlgeschlagen. Sichere deine PDF vor dem Schließen und prüfe den freien Speicher.');
    return false
  });
  return writing
}
async function flushBook(){
  await writing;
  if(storageFailed&&!conflict)await persist();
  if(!db||storageFailed||conflict)throw problem('Buchwechsel gestoppt. Sichere die aktuelle PDF, damit keine Seiten verloren gehen.')
}
async function bookTask(fn){
  if(editor||live)return;
  busy('Bücher öffnen …');
  try{await flushBook();await fn()}finally{busy()}
}
async function shelf(){
  await bookTask(async()=>{
    const list=await transaction('shelf','readonly',tx=>tx.objectStore('shelf').getAll());
    list.sort((a,b)=>b.modified-a.modified);
    sheet('Meine Bücher','<p>Auf diesem Gerät gespeichert. Exportiere wichtige Bücher zusätzlich als PDF.</p>'+
      '<div class="books">'+list.map(x=>'<div class="book-row'+(x.id===bookId?' active':'')+'" data-book="'+safeText(x.id)+'">'+
      btn('openBook',(x.cover?'<img alt="" src="'+x.cover+'">':'<span class="blank-cover">'+icon('book')+'</span>')+
      '<span><strong>'+safeText(x.title)+'</strong><small>'+amount(x.count)+(x.id===bookId?' · Geöffnet':' · '+new Date(x.modified).toLocaleDateString('de-DE'))+'</small></span>','','book-open')+
      square('bookMenu','more','Optionen für '+safeText(x.title))+'</div>').join('')+'</div>'+
      (list.length?'':'<p>Dein erstes Buch wird beim Scannen automatisch gespeichert.</p>')+
      '<div class="actions">'+btn('newBook','Neues Buch','plus','primary')+'</div>')
  })
}
async function switchBook(id){
  await bookTask(async()=>{
    const get=await transaction(['books','state'],'readwrite',tx=>{
      const r=tx.objectStore('books').get(id);
      r.onsuccess=()=>{if(r.result)tx.objectStore('state').put(id,'current')};
      return r
    });
    if(!get)throw problem('Dieses Buch ist nicht mehr verfügbar.');
    adopt(get);closeSheet();home()
  })
}
async function bookDialog(kind,id){
  await bookTask(async()=>{
    const b=id?await transaction('shelf','readonly',tx=>tx.objectStore('shelf').get(id)):null;
    if(id&&!b)throw problem('Dieses Buch ist nicht mehr verfügbar.');
    if(kind==='options'){
      sheet(safeText(b.title),'<div class="actions" data-book="'+safeText(id)+'">'+
        btn('openBook','Buch öffnen','book','primary')+btn('renameBook','Umbenennen','pen','secondary')+
        btn('deleteBook','Buch löschen','trash','danger')+btn('shelf','Zurück zu meinen Büchern','','tertiary')+'</div>');
      return
    }
    if(kind==='delete'){
      ask('Buch löschen?','„'+safeText(b.title)+'“ mit '+amount(b.count)+' wird samt eventuell ausgeblendeten Aufnahmen auf diesem Gerät endgültig gelöscht. Andere Bücher bleiben erhalten.','Buch löschen',()=>deleteBook(id));
      return
    }
    sheet(b?'Buch umbenennen':'Neues Buch',
      (!b&&bookId?'<p>„'+safeText(title)+'“ bleibt unter „Bücher“ gespeichert.</p>':'')+
      '<form id="bookForm"><label for="bookName">Buchtitel</label><input id="bookName" autocomplete="off" maxlength="96" required enterkeyhint="done">'+
      '<div class="actions"><button type="submit" class="primary">'+icon('check')+(b?'Titel speichern':'Buch anlegen')+'</button></div></form>');
    const input=$('#bookName');input.value=b?.title||defaultName();
    input.oninput=()=>input.setCustomValidity('');
    $('#bookForm').onsubmit=e=>{
      e.preventDefault();const name=input.value.trim();
      if(!name){input.setCustomValidity('Bitte gib einen Buchtitel ein.');input.reportValidity();return}
      if($('#busy').hidden)saveBookName(id,name).catch(failure)
    };
    input.focus();input.select()
  })
}
async function saveBookName(id,name){
  await bookTask(async()=>{
    if(!id){
      const b={id:newBookId(),title:name,draft:[],rev:1,modified:Date.now(),single:singlePage};
      await transaction(bookStores,'readwrite',tx=>{putBook(tx,b)});
      adopt(b)
    }else if(id===bookId){
      title=name;pdfName='';
      if(!await persist(null,null,true))throw problem('Der Titel konnte nicht gespeichert werden.')
    }else{
      await transaction(['books','shelf'],'readwrite',tx=>{
        const books=tx.objectStore('books'),r=books.get(id);
        r.onsuccess=()=>{
          if(!r.result)return;
          const b={...r.result,title:name,pdfName:'',rev:r.result.rev+1,modified:Date.now()};
          books.put(b,id);tx.objectStore('shelf').put(bookSummary(b),id)
        }
      })
    }
    closeSheet();home(!!id);
    if(id&&id!==bookId)await shelf()
  })
}
async function deleteBook(id){
  await bookTask(async()=>{
    await transaction(bookStores,'readwrite',tx=>{
      const books=tx.objectStore('books'),r=books.get(id),state=tx.objectStore('state');
      r.onsuccess=()=>{
        if(!r.result)return;
        if(id===bookId&&r.result.rev!==revision){conflict=true;tx.abort();return}
        for(const x of r.result.draft)tx.objectStore('images').delete(x.id);
        for(const x of r.result.setAside||[])tx.objectStore('images').delete(x.scan.id);
        books.delete(id);tx.objectStore('shelf').delete(id);
        const active=state.get('current');
        active.onsuccess=()=>{if(active.result===id)state.delete('current')}
      }
    });
    if(id===bookId)adopt(null);
    home();await shelf()
  })
}
