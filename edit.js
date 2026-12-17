function outline(g,pts,w,h,x0=0,y0=0,editMode=false,single=false){
  const grids=single?{single:makeBookGrid(pts,'single')}:
    {left:makeBookGrid(pts,'left'),right:makeBookGrid(pts,'right')};
  const pt=(side,u,v)=>{
    const [x,y]=grids[side](u,v);g.lineTo(x0+x*w,y0+y*h)
  };
  g.save();g.lineWidth=editMode?2:Math.max(2,w/340);g.strokeStyle='#38fac0';g.shadowColor='#063120';g.shadowBlur=3;
  g.beginPath();
  const N=16;
  if(single){
    for(let k=0;k<=N;k++)pt('single',k/N,0);
    for(let k=0;k<=N;k++)pt('single',1,k/N);
    for(let k=0;k<=N;k++)pt('single',1-k/N,1);
    for(let k=0;k<=N;k++)pt('single',0,1-k/N)
  }else{
  for(let k=0;k<=N;k++)pt('left',k/N,0);
  for(let k=0;k<=N;k++)pt('right',k/N,0);
  for(let k=0;k<=N;k++)pt('right',1,k/N);
  for(let k=0;k<=N;k++)pt('right',1-k/N,1);
  for(let k=0;k<=N;k++)pt('left',1-k/N,1);
  for(let k=0;k<=N;k++)pt('left',0,1-k/N);
  }
  g.closePath();g.stroke();
  if(editMode){
    g.shadowBlur=0;g.rect(x0,y0,w,h);g.fillStyle='rgba(0,14,9,.53)';g.fill('evenodd')
  }
  if(single){g.restore();return}
  g.beginPath();for(let k=0;k<=N;k++)pt('left',1,k/N);
  g.setLineDash([6,4]);g.strokeStyle='#ffb347';g.shadowBlur=2;g.stroke();g.restore()
}
const mid=[[1,0,2],[3,2,4],[6,5,7],[8,7,9],[10,0,5],[11,2,7],[12,4,9]];
function flatPoints(){return Array.from({length:10},(_,i)=>[i%5/4,i<5?0:1]).concat([[0,.5],[.5,.5],[1,.5]])}
async function edit(id){
  busy('Original öffnen …');
  try{
    const b=draft.find(item=>item.id===id);
    if(b.detached)return await openPage(bookPages().find(p=>p.b===b).index,'crop');
    const src=await decode(await sourceOf(id),1900,b.turn);
    editor={item:JSON.parse(JSON.stringify(b)),src,scroll:window.scrollY};
    if(b.keep.every(Boolean))editor.item.reversed=bookPages().find(p=>p.b===b)?.j===1;
    editView('crop')
  }finally{busy()}
}
function editView(tab){
  const {item:b,src}=editor;
  editor.tab=tab;
  const crop=tab==='crop',index=draft.findIndex(s=>s.id===b.id)+1;
  const pages=orderedPages([b]),pageLinks=pages.map(({j})=>{
    const num=bookPages().find(p=>p.b.id===b.id&&p.j===j)?.index;
    const label=b.single?'Seite bearbeiten':j?'Rechts bearbeiten':'Links bearbeiten';
    return btn('editSide',label,'pen','tool','data-side="'+j+'"'+(num!=null?' aria-label="Seite '+(num+1)+' bearbeiten"':''))
  }).join('');
  let content;
  if(crop){
    content=layoutSwitch(b.single)+'<div class="workarea"><div id="frame"><canvas id="picture"></canvas><canvas id="handles" aria-label="Zuschnitt mit den Punkten anpassen"></canvas></div><canvas id="lens" hidden width="240" height="240"></canvas></div>'+
      '<p>'+(b.confidence<.60?'Bitte prüfe die Ränder. ':'')+(b.single?'Ziehe die Punkte auf den äußeren Seitenrand.':'Ziehe die Punkte auf den Buchrand und den Falz.')+'</p>'+
      '<div class="tools">'+btn('auto-crop','Erkennen','scan')+btn('rotate','Drehen','rotate')+btn('full','Ganzes Foto','crop')+'</div>'
  }else{
    const data=pixels(src);
    const pair=(b.single?[0]:b.reversed?[1,0]:[0,1]).map(j=>{
      const c=imagePage(data,b,j,1120),u=c.toDataURL('image/jpeg',.94);free(c);
      return '<button data-act="zoom" class="page '+(b.keep[j]?'':'omit')+'"><img alt="'+(b.single?'Ganze':j?'Rechte':'Linke')+' Seite" src="'+u+'"><span>'+(b.single?'Einzelseite':j?'Rechts':'Links')+'</span></button>'
    }).join('');
    content='<div class="workarea preview"><div class="pair">'+pair+'</div></div><p>Tippe auf eine Seite, um sie zu vergrößern.</p>'+
      '<div class="filters">'+Object.entries(modes).map(([m,t])=>btn('filter',t,'','','data-mode="'+m+'" aria-pressed="'+(b.mode===m)+'"')).join('')+'</div>'+
      (b.single?'':'<div class="tools">'+btn('swap',b.reversed?'Rechts zuerst':'Links zuerst','swap')+btn('keep',b.keep.every(Boolean)?'Beide Seiten':b.keep[0]?'Nur links':'Nur rechts','doc')+'</div>')
  }
  screen('edit','<section class="edit"><div class="bar"><h1>Aufnahme '+index+' von '+draft.length+'</h1>'+square('cancel','close','Ohne Änderungen zurück')+'</div><div class="switch">'+
    btn('crop','Zuschnitt','crop','','aria-pressed="'+crop+'"')+btn('preview','Vorschau','doc','','aria-pressed="'+!crop+'"')+'</div>'+content+
    '<div class="edit-links">'+pageLinks+btn('saveScan','Weiter scannen','camera','tool')+'</div>'+
    '<div class="dock">'+(index<draft.length?btn('next','Sichern & weiter','','secondary'):'')+btn('save','Übernehmen','check','primary')+'</div></section>',document.body.dataset.screen==='edit');
  if(crop){
    const pic=$('#picture');pic.width=src.width;pic.height=src.height;pic.getContext('2d').drawImage(src,0,0);
    installHandles()
  }
}
function installHandles(b=editor.item,onChange=null){
  const o=$('#handles'),p=$('#picture'),lens=$('#lens'),g=o.getContext('2d');
  let drag=null,W,H;
  const clamp=n=>Math.min(1,Math.max(0,n));
  function redraw(){
    // Explicitly fit the rotated image. Object-fit letterboxing would
    // displace handles and the touch magnifier on narrow screens.
    if(onChange){
      const frame=p.parentElement,area=frame.parentElement;
      const scale=Math.min((area.clientWidth-38)/p.width,(area.clientHeight-38)/p.height);
      if(scale>0){
        frame.style.width=p.style.width=p.width*scale+'px';
        frame.style.height=p.style.height=p.height*scale+'px'
      }
    }
    const rect=p.getBoundingClientRect(),dpr=Math.min(window.devicePixelRatio||1,3);
    W=rect.width;H=rect.height;
    if(!W||!H)return;
    const w=Math.round((W+32)*dpr),h=Math.round((H+32)*dpr);
    if(o.width!==w||o.height!==h){o.width=w;o.height=h;o.style.width=(W+32)+'px';o.style.height=(H+32)+'px'}
    g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,W+32,H+32);
    outline(g,b.points,W,H,16,16,true,b.single);
    b.points.forEach(([x,y],i)=>{
      if(b.single&&!singleHandles.includes(i))return;
      const spine=!b.single&&[2,7,11].includes(i),r=(i===drag?.i?10:([0,2,4,5,7,9].includes(i)?8:6));
      g.fillStyle=spine?'#f1921d':'#006d52';g.strokeStyle='white';g.lineWidth=2;g.shadowColor='#0517119e';g.shadowBlur=4;
      g.beginPath();g.arc(x*W+16,y*H+16,r,0,Math.PI*2);g.fill();g.shadowBlur=0;g.stroke()
    });
    if(!drag){lens.hidden=true;return}
    const [x,y]=b.points[drag.i];
    lens.hidden=false;lens.style.left=x<.5?'auto':'7px';lens.style.right=x<.5?'7px':'auto';
    const m=lens.getContext('2d'),k=Math.min(1,p.width/W/3),r=85*k;
    m.fillStyle='#192e29';m.fillRect(0,0,240,240);m.drawImage(p,p.width*x-r,p.height*y-r,2*r,2*r,0,0,240,240);
    m.strokeStyle='#10dca4';m.lineWidth=4;m.beginPath();m.moveTo(120,72);m.lineTo(120,168);m.moveTo(72,120);m.lineTo(168,120);m.stroke()
  }
  editor.redraw=redraw;
  const getXY=e=>{const r=p.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]};
  o.onpointerdown=e=>{
    if(drag)return;
    const [x,y]=getXY(e);let nearest=30,idx=-1;
    b.points.forEach(([u,v],j)=>{if(b.single&&!singleHandles.includes(j))return;const d=Math.hypot(u*W-x,v*H-y);if(d<nearest){nearest=d;idx=j}});
    if(idx<0)return;
    e.preventDefault();o.setPointerCapture(e.pointerId);drag={i:idx,id:e.pointerId,x,y,start:b.points.map(q=>q.slice())};redraw()
  };
  o.onpointermove=e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const [x,y]=getXY(e),{i,start}=drag,points=start.map(q=>q.slice());
    const dx=(x-drag.x)/W,dy=(y-drag.y)/H;
    const move=(j,a,z)=>points[j]=[clamp(start[j][0]+a),clamp(start[j][1]+z)];
    move(i,dx,dy);
    if(i===11){
      // A single horizontal drag moves the whole binding, tip handles still slant it.
      for(const j of [2,7])move(j,dx,0);
      for(const j of [1,3,6,8])move(j,dx/2,0);
      move(11,dx,dy)
    }else{
      for(const [j,l,r] of (b.single?singleMid:mid))if(i===l||i===r)move(j,dx/2,dy/2)
    }
    for(const row of (b.single?[[0,2,4],[5,7,9],[10,12]]:[[0,1,2,3,4],[5,6,7,8,9],[10,11,12]]))for(let j=1;j<row.length;j++)if(points[row[j]][0]-points[row[j-1]][0]<.025)return;
    for(let j=0;j<5;j++)if(points[j+5][1]-points[j][1]<.14)return;
    for(let j=0;j<3;j+=b.single?2:1)if(points[j+10][1]<points[j*2][1]+.045||points[j+10][1]>points[j*2+5][1]-.045)return;
    b.points=points;b.confidence=1;
    if(onChange)onChange(points);
    else resetSharedCrop();
    redraw()
  };
  o.onlostpointercapture=o.onpointerup=o.onpointercancel=()=>{drag=null;redraw()};
  redraw();requestAnimationFrame(()=>{if(editor?.redraw===redraw)redraw()})
}
window.addEventListener('resize',()=>{if(editor?.tab==='crop')editor.redraw?.()});
function resetSharedCrop(){
  const b=editor.item;
  if(!b.adjust?.some(x=>x?.points))return;
  b.adjust=b.adjust.map(s=>{
    if(!s)return s;
    const next={...s};delete next.points;return next
  });
  editor.resetCrop=true;
  toast('Der gemeinsame Zuschnitt ersetzt die einzelnen Zuschnitte beim Speichern.')
}
async function saveEdit(next,side=null,scan=false,confirmed=false){
  const {item,src,scroll}=editor;
  if(editor.resetCrop&&!confirmed){
    sheet('Zuschnitte ersetzen?','<p>Der gemeinsame Zuschnitt ersetzt die einzelnen Zuschnitte dieser Aufnahme. Helligkeit, Drehung und Größe bleiben erhalten.</p><div class="actions">'+
      btn('yes','Zuschnitte übernehmen','check','primary')+btn('close','Abbrechen','','secondary')+'</div>');
    modalAction=()=>saveEdit(next,side,scan,true);return
  }
  busy('Aufnahme speichern …');
  try{
    const i=draft.findIndex(b=>b.id===item.id);
    item.thumbs=miniatures(src,item);item.confidence=1;filter=item.mode;
    changeCaptureOrder(draft[i],item);draft[i]=item;
    free(src);editor=null;const ok=await persist();
    if(!ok){home();toast('Nicht gespeichert. Prüfe den freien Speicher.');return}
    if(side!=null){
      const p=bookPages().find(p=>p.b===item&&p.j===side);
      if(p){await openPage(p.index,'tools',scroll);return}
    }
    if(next&&draft[i+1]){await edit(draft[i+1].id);editor.scroll=scroll}
    else {home();window.scrollTo(0,scroll)}
  }catch(err){if(!editor)home();throw err}finally{busy()}
  if(scan)await openCamera()
}
