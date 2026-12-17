modal.addEventListener('close',()=>{
  if(pdfURL){URL.revokeObjectURL(pdfURL);pdfFile=null;pdfURL=null}
});
async function dispatch(el){
  const a=el.dataset.act,id=el.closest('[data-id]')?.dataset.id,b=editor?.item;
  const idx=draft.findIndex(s=>s.id===id);
  if(a.startsWith('fix'))return improveAction(a,el);
  if(a.startsWith('pg'))return pageAction(a,el);
  const group=Number(el.closest('[data-group]')?.dataset.group);
  switch(a){
    case 'chapters':case 'addChapter':case 'markPage':case 'editPending':case 'liveChapter':case 'deleteChapter':chapterAction(a,el);break;
    case 'help':help();break;
    case 'close':closeSheet();break;
    case 'yes':{let fn=modalAction;closeSheet();if(fn)await fn();break}
    case 'live':if(modal.open)closeSheet();await openCamera();break;
    case 'photos':case 'native-photo':
      if(modal.open)closeSheet();$(a==='photos'?'#photos':'#camera').click();break;
    case 'systemcam':
      if(live.saving){toast('Bitte warte, bis die Aufnahme fertig ist.');return}
      if(modal.open)closeSheet();finishCamera();$('#camera').click();break;
    case 'snap':await takeLive();break;
    case 'flash':lightDialog();break;
    case 'setFlash':await setFlash(el.dataset.choice);break;
    case 'finish':finishCamera();break;
    case 'auto':case 'manual':
      pageMode=a;for(const e of document.querySelectorAll('.live .switch button'))e.setAttribute('aria-pressed',String(e===el));break;
    case 'camhelp':
      sheet('Kamera','<p>Lege das Buch auf einen dunklen Untergrund. Zeige alle Ecken und vermeide Schatten am Falz.</p><p>„Auto“ prüft die Schärfe oben, in der Mitte und unten auf der Seite. Sind nur einzelne Zeilen scharf, halte das iPhone parallel zum Papier. Bleibt die ganze Seite unscharf, vergrößere den Abstand etwas.</p><p>Blättere bei „Bitte umblättern“ weiter. Für sehr ähnliche Seiten kannst du „Manuell“ wählen und selbst auslösen.</p><p>Unten links wechselst du zwischen Einzel- und Doppelseiten. Die Systemkamera kann bei kleiner Schrift eine höhere Auflösung liefern.</p><div class="actions">'+btn('close','Weiter scannen','camera','primary')+btn('systemcam','Systemkamera öffnen','camera','secondary')+'</div>');break;
    case 'example':await importPhotos([1],true);break;
    case 'openPage':case 'pageCrop':case 'pageOptions':{
      const n=Number(el.dataset.index??el.closest('[data-page]')?.dataset.page);
      if(modal.open)closeSheet();
      await openPage(n,a==='pageCrop'?'crop':'tools');break
    }
    case 'options':options(id,group);break;
    case 'move-up':case 'move-down':closeSheet();moveGroup(group,a==='move-up'?-1:1);break;
    case 'remove':
      ask('Aufnahme löschen?','Das Foto, die dazugehörigen Seiten und ihre Kapitelmarken werden aus dem Entwurf entfernt.','Aufnahme löschen',()=>{
        if(idx>=0){draft.splice(idx,1);pageOrder=bookPages().map(p=>p.key);persist(null,id);home(true)}
      });break;
    case 'shelf':await shelf();break;
    case 'newBook':await bookDialog('create');break;
    case 'renameCurrent':await bookDialog('rename',bookId);break;
    case 'layout':changeLayout(el.dataset.single==='true');break;
    case 'liveLayout':changeLayout(!singlePage);break;
    case 'openBook':case 'bookMenu':case 'renameBook':case 'deleteBook':{
      const key=el.closest('[data-book]').dataset.book;
      if(a==='openBook')await switchBook(key);
      else await bookDialog(({bookMenu:'options',renameBook:'rename',deleteBook:'delete'})[a],key);
      break
    }
    case 'edit':if(modal.open)closeSheet();await edit(id);break;
    case 'cancel':{const y=editor.scroll;home();window.scrollTo(0,y);break}
    case 'editSide':await saveEdit(false,Number(el.dataset.side));break;
    case 'saveScan':await saveEdit(false,null,true);break;
    case 'save':case 'next':await saveEdit(a==='next');break;
    case 'preview':case 'crop':editView(a);break;
    case 'full':resetSharedCrop();b.points=flatPoints();b.confidence=1;editor.redraw();break;
    case 'rotate':case 'auto-crop':{
      if(a==='rotate'){
        b.turn=(b.turn+1)%4;const old=editor.src;editor.src=scaled(old,1900,1);free(old);
      }
      resetSharedCrop();if(a==='rotate')delete b.alternate;Object.assign(b,detect(editor.src,!!b.single));editView('crop');break
    }
    case 'filter':b.mode=el.dataset.mode;
      if(b.adjust)b.adjust=b.adjust.map(s=>s?{...s,mode:b.mode}:s);
      editView('preview');break;
    case 'swap':b.reversed=!b.reversed;editView('preview');break;
    case 'keep':
      sheet('Seiten übernehmen','<div class="actions">'+['Beide Seiten','Nur linke Seite','Nur rechte Seite'].map((t,j)=>btn('select-'+j,t,'','secondary')).join('')+'</div>');break;
    case 'select-0':case 'select-1':case 'select-2':b.keep=[a!=='select-2',a!=='select-1'];closeSheet();editView('preview');break;
    case 'zoom':{
      const image=el.querySelector('img');sheet(image.alt,'<img alt="Seitenansicht" src="'+image.src+'">',true);break
    }
    case 'pdf':pdfDialog();break;
    case 'make':await renderPDF();break;
    case 'files':case 'share':await sendPDF(a);break
  }
}
document.addEventListener('click',e=>{
  const el=e.target.closest('button[data-act]');
  if(el&&!el.disabled&&$('#busy').hidden)dispatch(el).catch(failure)
});
for(const input of document.querySelectorAll('#photos,#camera'))input.onchange=()=>{
  const files=Array.from(input.files);input.value='';importPhotos(files).catch(failure)
};
boot().catch(failure);
