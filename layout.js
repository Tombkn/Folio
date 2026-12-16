'use strict';
function layoutSwitch(single){
  const button=(one,label,symbol)=>btn('layout',label,symbol,'','data-single="'+one+'" aria-pressed="'+(!!single===one)+'"');
  return '<div class="switch format" role="group" aria-label="Seiten pro Foto">'+
    button(true,'Einzelseite','doc')+button(false,'Doppelseite','book')+'</div>'
}
function liveFormat(){
  return icon(singlePage?'doc':'book')+(singlePage?'Einzelseite':'Doppelseite')
}
const singleHandles=[0,2,4,5,7,9,10,12];
const singleMid=[[2,0,4],[7,5,9],[10,0,5],[12,4,9]];
function changeLayout(one){
  if(editor?.kind==='page')return;
  if(editor){
    const b=editor.item;
    if(!!b.single===one)return;
    const saved=b.alternate;
    b.alternate={adjust:b.adjust,points:b.points,keep:b.keep,reversed:b.reversed,confidence:b.confidence,marks:b.marks?.slice()};
    const position=b.reversed?1:0;
    const chosen=b.keep[position]?position:1-position;
    const currentMark=b.marks?.[chosen]||b.marks?.[1-chosen]||'';
    b.single=one;b.adjust=[];
    if(saved){
      const backup=b.alternate;
      Object.assign(b,saved);
      if(!one&&currentMark!==backup.originalMark){
        const idx=b.reversed?1:0;
        rememberChapter({b,j:b.keep[idx]?idx:1-idx},currentMark)
      }
    }else{
      Object.assign(b,detect(editor.src,one));
      b.keep=[true,!one];b.reversed=false;
    }
    if(one){
      b.alternate.originalMark=currentMark;
      b.marks=[currentMark,''];
      if(b.alternate.marks?.every(Boolean))toast('Die Einzelseite übernimmt nur den ersten Kapiteltitel.')
    }
    editView('crop');return
  }
  if(live?.saving||one===singlePage)return;
  singlePage=one;
  if(one&&nextChapter)nextChapter={...nextChapter,side:0};
  if(bookId||nextChapter)persist();
  if(!live){home(true);return}
  // Discard any result from a previous layout and require a new stable picture.
  live.epoch++;live.worker?.postMessage('reset');live.gate.reset();
  if(live.lastScan?.single===one)lockPage(live,live.lastScan.signature,performance.now()-1200);
  live.resumeAt=performance.now()+450;
  $('#guide').width=1;
  $('#snap').style.setProperty('--progress','0%');
  $('#hint').textContent=one?'Eine Seite ausrichten':'Beide Seiten ausrichten';
  $('#layoutToggle').innerHTML=liveFormat();showLiveChapter()
}
