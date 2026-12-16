'use strict';
// A page is identified by its capture and its physical side, even when
// both halves of a photo end up far apart in the finished book.
let pageOrder=[];
const pageKey=(b,j)=>b.id+':'+j;
function orderedPages(captures,order=[]){
  const all=new Map();
  captures.forEach((b,spread)=>{
    for(const j of (b.reversed?[1,0]:[0,1])){
      if(!b.keep[j])continue;
      const key=pageKey(b,j);
      all.set(key,{b,j,spread,key,title:b.marks?.[j]||''})
    }
  });
  const result=[];
  for(const key of order){
    if(all.has(key)){result.push(all.get(key));all.delete(key)}
  }
  // Existing books have no order array. Newly scanned pages are appended.
  result.push(...all.values());
  result.forEach((p,index)=>p.index=index);
  return result
}
function pageGroups(pages=bookPages()){
  const groups=[];
  for(const p of pages){
    const last=groups[groups.length-1];
    if(last&&last[0].b===p.b)last.push(p);else groups.push([p])
  }
  return groups
}
function changeCaptureOrder(old,b){
  if(!pageOrder.length)return;
  const list=bookPages(),positions=list.filter(p=>p.b===old).map(p=>p.index);
  const keys=list.map(p=>p.key);
  let replacement=orderedPages([b]).map(p=>p.key);
  if(positions.length===replacement.length){
    if(positions.length===2&&list[positions[0]].j!==Number(!!b.reversed)){
      const [l,r]=positions;[keys[l],keys[r]]=[keys[r],keys[l]]
    }else if(positions.length===1)keys[positions[0]]=replacement[0]
  }else if(positions.length){
    // Retaining one side keeps its position (including a non-adjacent half).
    if(!b.single&&replacement.length===1&&keys.includes(replacement[0])){
      const drop=positions.find(n=>keys[n]!==replacement[0]);
      keys.splice(drop,1)
    }else{
      const first=positions[0];
      for(const i of positions.reverse())keys.splice(i,1);
      keys.splice(first,0,...replacement)
    }
  }
  pageOrder=keys
}
function moveGroup(groupIndex,step){
  const groups=pageGroups(),to=groupIndex+step;
  if(!groups[groupIndex]||!groups[to])return;
  [groups[groupIndex],groups[to]]=[groups[to],groups[groupIndex]];
  pageOrder=groups.flat().map(p=>p.key);
  persist();review(true)
}
// Expand the eight handles of one half into the single-page geometry.
// Uses the same seam points and curves as the spread renderer, exactly.
function sidePoints(b,j){
  if(b.single)return b.points.map(p=>p.slice());
  const a=flatPoints(),k=j*2;
  [k,k+1,k+2,k+5,k+6,k+7,10+j,11+j].forEach((i,n)=>a[singleHandles[n]]=b.points[i].slice());
  return a
}
function turnPoints(points,n){
  let p=points;
  for(let t=0;t<(n+4)%4;t++){
    const q=flatPoints();
    [5,10,0,9,12,4,7,2].forEach((i,k)=>q[singleHandles[k]]=[1-p[i][1],p[i][0]]);
    p=q
  }
  return p
}
const defaultAdjustments={rotation:0,light:0,zoom:100,format:'fit',sharpness:null};
function pageSettings(b,j){
  const settings=b.adjust?.[j]||{};
  return {...defaultAdjustments,mode:b.mode,...settings,points:settings.points||sidePoints(b,j),single:true,sourceSide:b.single?'single':j?'right':'left'}
}
function tunedPage(data,settings,edge,deferDetail=false){
  return warpPage(data,settings.points,'single',settings.mode,edge,settings.sourceSide,settings.sharpness,deferDetail)
}
// Preview, miniature and export all use the same fitting and light pipeline.
function pageDimensions(w,h,opts){
  const rotated=opts.rotation%2;
  const x=rotated?h:w,y=rotated?w:h;
  let mm=opts.format==='a4'?[210,297]:opts.format==='a5'?[148,210]:null;
  if(mm&&x>y)mm=mm.reverse();
  const ratio=mm?mm[0]/mm[1]:x/y;
  const width=mm?mm[0]:Math.round(297*x/Math.max(x,y));
  const height=mm?mm[1]:Math.round(297*y/Math.max(x,y));
  return {x,y,mm,ratio,width,height}
}
function paintPage(raw,opts,edge,target){
  const {width:w,height:h,data}=raw,{x,y,ratio,mm}=pageDimensions(w,h,opts);
  const max=Math.min(edge,Math.max(x,y));
  const W=mm?Math.max(1,Math.round(max*Math.min(1,ratio))):x;
  const H=mm?Math.max(1,Math.round(max/Math.max(1,ratio))):y;
  const c=target||canvas();
  if(c.width!==W)c.width=W;if(c.height!==H)c.height=H;
  const ctx=c.getContext('2d');
  if(!ctx)throw problem('Zu wenig Speicher für die Vorschau. Schließe andere Apps und versuche es erneut.');
  let pixels=data;
  if(opts.light){
    // Retain a clean raster when a slider is dragged. Export can work in place.
    if(target)pixels=new Uint8ClampedArray(data);
    const shift=Math.round(opts.light*1.6);
    for(let i=0;i<pixels.length;i+=4){
      pixels[i]+=shift;pixels[i+1]+=shift;pixels[i+2]+=shift
    }
  }
  const image=new ImageData(pixels,w,h);
  if(!opts.rotation&&opts.zoom===100&&w===W&&h===H){ctx.putImageData(image,0,0);return c}
  const src=canvas(w,h);
  try{
    src.getContext('2d').putImageData(image,0,0);
    ctx.save();ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);
    ctx.translate(W/2,H/2);ctx.rotate(opts.rotation*Math.PI/2);
    const k=Math.min(W/x,H/y)*opts.zoom/100;
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(src,-w*k/2,-h*k/2,w*k,h*k);
    ctx.restore()
  }finally{free(src)}
  return c
}
function imagePage(data,b,j,edge){
  const opts=pageSettings(b,j);
  return paintPage(tunedPage(data,opts,edge),opts,edge)
}
function pageThumb(src,settings){
  const small=scaled(src,1024);
  let c;
  try{
    c=paintPage(tunedPage(pixels(small),settings,365),settings,365);
    return c.toDataURL('image/jpeg',.83)
  }finally{free(small);free(c)}
}
// Build a proposed book without mutating the open one. Removing an output
// page never removes a shared photo while its other side is still in use.
function pageChange(p,{settings,thumb,replacement,remove=false,to=p.index}){
  const list=bookPages(),b=p.b,j=p.j;
  if(!Number.isInteger(to)||to<0||to>=list.length)throw problem('Ungültige Seitenposition.');
  if(list[p.index]?.key!==p.key||draft[p.spread]!==b)throw problem('Die Seite wurde geändert. Öffne sie erneut.');
  const order=list.map(x=>x.key),next=draft.slice();
  let key=p.key,drop=null;
  if(remove||replacement){
    order.splice(p.index,1);
    if(b.keep[1-j]){
      const other={...b,keep:b.keep.slice(),marks:[...(b.marks||['',''])],
        thumbs:b.thumbs.slice(),adjust:[...(b.adjust||[])],detached:true};
      other.keep[j]=false;other.thumbs[j]='';other.marks[j]='';other.adjust[j]=null;
      delete other.alternate;
      next[p.spread]=other
    }else{next.splice(p.spread,1);drop=b.id}
    if(remove)return {next,order,drop};
    const r={id:replacement.id,turn:0,keep:[true,false],reversed:false,single:true,
      marks:[p.title,''],confidence:1,mode:settings.mode||replacement.mode||b.mode,thumbs:[thumb],
      points:replacement.points,adjust:[settings]};
    next.splice(p.spread+(drop?0:1),0,r);
    key=pageKey(r,0)
  }else{
    order.splice(p.index,1);
    if(settings){
      const edited={...b,thumbs:b.thumbs.slice(),adjust:[...(b.adjust||[])]};
      edited.thumbs[j]=thumb;edited.adjust[j]=settings;
      next[p.spread]=edited
    }
  }
  order.splice(to,0,key);
  return {next,order,drop,add:replacement}
}
async function commitPage(change){
  const {next,order,add,drop}=change;
  await flushBook();
  const data={id:bookId,draft:next,title,pdfName,filter,nextChapter,single:singlePage,order,modified:Date.now()};
  const bytes=add?[[add.id,await add.blob.arrayBuffer()]]:[];
  try{
    await writeRevision(data,bytes,drop?[drop]:[]);
  }catch(e){
    if(conflict)warning('Das Buch wurde in einem anderen Fenster geändert. Lade die Seite neu.');
    throw problem(conflict?'Bitte öffne das Buch neu.':'Änderung nicht gespeichert. Das bisherige Bild bleibt erhalten. Prüfe den freien Speicher.')
  }
  draft=next;pageOrder=order
}
