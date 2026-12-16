'use strict';
function pdfDialog(){
  const pages=bookPages(),list=scopeOptions(pages);
  let opts=list.map((s,i)=>'<option value="'+i+'">'+safeText(s.title)+' · '+rangeLabel(s)+'</option>').join('');
  sheet('PDF erstellen',
    (list.length?'<label for="scope">Auswahl</label><select id="scope"><option value="-1">Ganzes Buch · '+amount(pages.length)+'</option>'+opts+'</select>':'')+
    '<p id="exportSummary"></p><label for="filename">Dateiname</label><input id="filename" maxlength="96" autocomplete="off" placeholder="Buchscan"><div class="actions">'+btn('make','PDF erstellen','doc','primary')+btn('close','Abbrechen','','tertiary')+'</div>');
  const input=$('#filename'),scope=$('#scope');
  const bookName=pdfName||title||'Buchscan '+new Date().toLocaleDateString('de-DE');
  function update(){
    const part=scope?list[Number(scope.value)]:null;
    input.value=part?(bookName+' – '+part.title).slice(0,96):bookName;
    $('#exportSummary').textContent=part?rangeLabel(part)+' · '+amount(part.end-part.start)+' in einer eigenen PDF.':
      list.length?'Alle Kapitel erhalten anklickbare Lesezeichen.':amount(pages.length)+' in der angezeigten Reihenfolge.'
  }
  if(scope)scope.onchange=update;
  update()
}
function saveName(value){
  return value.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'').trim().replace(/\.pdf$/i,'').trim()||'Buchscan'
}
async function renderPDF(){
  const all=bookPages(),scope=$('#scope'),selection=scope?scopeOptions(all)[Number(scope.value)]:null;
  const items=selection?all.slice(selection.start,selection.end):all;
  const bookmarks=items.flatMap((p,i)=>p.title?[{start:i,title:p.title}]:[]);
  const name=saveName($('#filename').value);
  if(!selection){pdfName=name;persist(null,null,true)}
  closeSheet();
  const pages=[];
  let previous=null,data;
  try{
    for(const {b,j} of items){
      busy('PDF erstellen · Seite '+(pages.length+1)+' von '+items.length);
      await nextFrame();
      if(b!==previous){
        data=null;
        const src=await decode(await sourceOf(b.id),3900,b.turn);
        try{data=pixels(src)}finally{free(src)}
        previous=b
      }
      const c=imagePage(data,b,j,2950);
      try{pages.push({width:c.width,height:c.height,format:b.adjust?.[j]?.format,blob:await jpeg(c,.944)})}finally{free(c)}
    }
    data=null;
    const blob=bookPDF(pages,name,bookmarks);
    pdfFile=new File([blob],name+'.pdf',{type:'application/pdf'});
    if(pdfURL)URL.revokeObjectURL(pdfURL);pdfURL=URL.createObjectURL(pdfFile);
    let share=!!appNative;
    if(!share&&navigator.share&&navigator.canShare)try{share=navigator.canShare({files:[pdfFile]})}catch{}
    const picker=appNative||typeof window.showSaveFilePicker==='function';
    const meta=amount(pages.length)+' · '+(pdfFile.size/1048576).toLocaleString('de-DE',{minimumFractionDigits:1,maximumFractionDigits:1})+' MB'+(bookmarks.length?' · '+bookmarks.length+' Lesezeichen':'');
    sheet('PDF ist bereit','<div class="pdf-meta">'+icon('doc')+'<div><strong id="fileInfo"></strong><small>'+meta+'</small></div></div>'+
      (appNative?'<p>Wähle unter „Speicherorte“ dein iPhone oder einen Ordner in Google Drive.</p>':'')+
      '<div class="actions">'+(picker?btn('files',appNative?'Dateien & Google Drive':'Speicherort wählen','folder','primary'):'')+
      (share?btn('share','PDF teilen','share',picker?'secondary':'primary'):'')+
      (!appNative?'<a id="download" class="action '+(share||picker?'secondary':'primary')+'">'+icon('download')+'PDF herunterladen</a>':'')+
      '<p id="shareStatus" role="status" hidden></p>'+
      (appNative?'<details><summary>Google Drive fehlt?</summary><p>Melde dich in der Drive-App an. Öffne „Dateien“, wähle „Durchsuchen“, dann „…“ und „Bearbeiten“. Aktiviere Google Drive und tippe auf „Fertig“.</p></details>':'')+
      btn('close','Zurück zum Buch','','tertiary')+'</div>');
    $('#fileInfo').textContent=pdfFile.name;
    if($('#download')){$('#download').href=pdfURL;$('#download').download=pdfFile.name}
  }finally{busy()}
}
async function sendPDF(action){
  const file=pdfFile, status=$('#shareStatus');
  if(!file||!status)return;
  status.hidden=true;
  const buttons=modal.querySelectorAll('button[data-act="files"],button[data-act="share"]');
  buttons.forEach(el=>el.disabled=true);
  try{
    if(appNative){
      const base64=await new Promise((ok,no)=>{
        const r=new FileReader();r.onload=()=>ok(r.result.split(',')[1]);r.onerror=no;r.readAsDataURL(file)
      });
      if(modal.open&&file===pdfFile)appNative.postMessage({base64,name:file.name,action})
    }else if(action==='files'){
      const dest=await window.showSaveFilePicker({suggestedName:file.name,types:[{description:'PDF-Dokument',accept:{'application/pdf':['.pdf']}}]});
      const stream=await dest.createWritable();
      try{await stream.write(file);await stream.close()}catch(e){try{await stream.abort()}catch{}throw e}
      status.textContent='PDF gespeichert.';status.hidden=false
    }else await navigator.share({files:[file],title:file.name.replace(/\.pdf$/i,'')})
  }catch(e){
    if(e.name!=='AbortError'){
      status.hidden=false;status.textContent=appNative?'Export fehlgeschlagen. Prüfe den freien Speicher.':'Das hat nicht geklappt. Nutze „PDF herunterladen“.'
    }
  }finally{buttons.forEach(el=>el.disabled=false)}
}
