// Deterministic two-page test target. The two pages are curved independently.
function makeBook(canvas,large=false,single=false) {
  const scale=large?2:1, W=1100,H=780;
  canvas.width=W*scale; canvas.height=H*scale;
  const g=canvas.getContext('2d'); g.scale(scale,scale);
  let seed=76241; function rand(){seed=(1664525*seed+1013904223)>>>0;return seed/4294967296}
  const ink='#192e29';
  const page=document.createElement('canvas');
  page.width=480*scale;page.height=642*scale;
  const p=page.getContext('2d');p.scale(scale,scale);
  function circle(ctx,x,y,r,color){ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill()}
  function type(t,x,y,size,style='',color=ink,align='center',family='Georgia,serif'){
    p.textAlign=align;p.font=style+' '+size+'px '+family;p.fillStyle=color;p.fillText(t,x,y)
  }
  function landscape(){
    p.save();p.translate(46,41);const w=388,h=510;
    p.beginPath();p.rect(0,0,w,h);p.clip();
    const sky=p.createLinearGradient(0,0,0,h);
    sky.addColorStop(0,'#83b5ac');sky.addColorStop(.52,'#f8eaca');sky.addColorStop(1,'#93b7a9');
    p.fillStyle=sky;p.fillRect(0,0,w,h);
    circle(p,266,108,52,'#f57e46');
    for(let i=0;i<32;i++){
      const x=rand()*w,y=100+rand()*120;
      p.fillStyle='rgba(255,251,226,.44)';p.fillRect(x,y,rand()*105,rand()*3);
    }
    function tree(x,y,height,c){
      p.fillStyle=c;p.fillRect(x-height*.009,y-height,.018*height,height);
      for(let j=0;j<10;j++){
        const a=height*(.18+.082*j), r=a*(.07+.15*rand()),b=y-height+a;
        p.beginPath();p.moveTo(x,b-.27*height);
        p.lineTo(x-r,b+rand()*a*.06);p.lineTo(x,b-.058*height);p.lineTo(x+r*.96,b);p.fill()
      }
    }
    function range(heights,col,rough,forest=0){
      p.fillStyle=col;p.beginPath();p.moveTo(0,h);let d=0;
      const pos=[];
      for(let x=0;x<w;x++){
        const q=(heights.length-1)*x/w,n=q|0;d=d*.89+(rand()-.5)*rough;
        const y=heights[n]+(heights[n+1]-heights[n])*(q-n)+d;
        p.lineTo(x,y);pos.push(y)
      }
      p.lineTo(w,h);p.lineTo(0,h);p.fill();
      if(forest)for(let k=0;k<460;k++){let x=Math.floor(rand()*w);tree(x,pos[x]+4,6+rand()*forest,col)}
    }
    range([204,185,225,230,218,191,224,208,182,142], '#95b3a5',4);
    range([160,208,234,264,254,232,193,166,210,239,222], '#618e86',5);
    range([210,171,129,182,224,272,259,227,233,193,230], '#366662',6);
    p.fillStyle='#efe9cf';p.beginPath();
    for(const [x,y] of [[37,177],[77,127],[151,218],[113,185],[99,179],[88,155],[94,188],[67,153],[44,192],[50,168]])p.lineTo(x,y);
    p.fill();
    range([229,248,260,297,315,285,270,218,214], '#234b45',2,14);
    p.fillStyle='#a3c6b7';p.fillRect(0,313,w,197);
    for(let i=0;i<600;i++){
      p.fillStyle=rand()>.42?'rgba(246,236,206,.67)':'rgba(38,81,69,.38)';
      p.fillRect(rand()*w,315+rand()*176,3+rand()*45,rand()*2)
    }
    range([327,368,374,398,436,448,430,382,365], '#326757',1,21);
    range([383,402,451,479,471,458,439,418,383], '#103b32',2,34);
    for(const x of [15,34,51,87,110,299,331,352,368,386])tree(x,455+rand()*60,80+rand()*146,'#103b32');
    p.strokeStyle='#203e35';p.lineWidth=2;
    for(const [x,y,r] of [[115,68,12],[150,78,8],[171,51,9]]){
      p.beginPath();p.moveTo(x-r,y-3);p.quadraticCurveTo(x-3,y-3,x,y+3);
      p.quadraticCurveTo(x+2,y-2,x+r,y-4);p.stroke()
    }
    p.restore();
  }
  function printPage(left){
    p.fillStyle='#fffcf0';p.fillRect(0,0,480,642);
    if(left){landscape();type('Der See im Morgenlicht',240,576,16,'italic')}
    else{
      type('K A P I T E L   D R E I',240,83,12,'bold','#577067','center','Arial, sans-serif');
      type('Über den Pass',240,151,49);
      p.fillStyle='#c7774d';p.fillRect(206,180,68,2);
      const lines=['Als wir am frühen Morgen aufbrachen, lag','über dem See noch ein schmaler Streifen','Nebel. Der Weg führte uns zuerst zwischen','den dunklen Stämmen der Tannen hindurch.','Über unseren Köpfen zogen die ersten Vögel','ihre Kreise. Wir blieben stehen und sahen','ihnen nach, bis sie hinter dem Grat ver-','schwunden waren.','','Weiter oben wurde der Wald lichter. Zum','ersten Mal konnten wir das andere Ufer','sehen. Ein winziges Boot zog eine helle Spur','durch das grüne Wasser. Auf der Karte war','der See kaum größer als mein Daumen.'];
      for(let i=0;i<lines.length;i++){
        let words=lines[i].split(' '),x=54;
        p.font='19px Georgia, serif';
        let size=p.measureText(words.join('')).width,sp=(372-size)/(words.length-1);
        if(i===7||i===13)sp=5;
        for(let word of words){
          type(word,x,235+i*24.3,19,'',ink,'left');
          x+=p.measureText(word).width+sp
        }
      }
    }
    type(left?'24':'25',240,612,16);
  }
  if(single){
    printPage(!large);
    canvas.width=560*scale;canvas.height=722*scale;
    g.scale(scale,scale);
    if(large){g.fillStyle='#435752';g.fillRect(0,0,560,722)}
    g.fillStyle='#184b3e';g.fillRect(36,38,489,652);
    g.drawImage(page,40,40,480,642);page.width=page.height=1;
    return canvas
  }
  // Cover and individual leaves
  g.fillStyle='#184b3e';g.beginPath();g.roundRect(44,63,1012,683,13);g.fill();
  g.fillStyle='#0a322a';g.fillRect(518,65,64,682);
  for(let i=10;i>=0;i--){
    const y=51+i*3.5,b=y+642,l=70-i*1.6,r=1100-l;
    g.beginPath();g.moveTo(l,y);g.quadraticCurveTo(319,y-58,550,y+7);
    g.quadraticCurveTo(780,y-58,r,y);g.lineTo(r,b);
    g.quadraticCurveTo(780,b-56,550,b+12);g.quadraticCurveTo(320,b-56,l,b);g.closePath();
    g.fillStyle=i%2?'#f0eada':'#bcb8a9';g.fill();
  }
  for(const left of [true,false]){
    printPage(left);
    for(let j=0;j<480*scale;j++){
      const u=j/(480*scale),v=left?1-u:u;
      const x=(left?70:550)+j/scale, y=51-114*v*(1-v)+7*(1-v);
      g.drawImage(page,j,0,1,642*scale,x,Math.round(y*scale)/scale,1/scale,642)
    }
  }
  const shade=g.createLinearGradient(70,0,1030,0);
  for(const [pos,a] of [[0,.09],[.15,0],[.32,.01],[.425,.045],[.485,.17],[.498,.38],[.5,.57],[.505,.38],[.538,.13],[.61,.02],[.84,0],[1,.09]])shade.addColorStop(pos,'rgba(46,36,19,'+a+')');
  g.globalCompositeOperation='source-atop';g.fillStyle=shade;g.fillRect(70,0,960,730);
  g.globalCompositeOperation='source-over';page.width=page.height=1;
  if(large){g.globalCompositeOperation='destination-over';g.fillStyle='#435752';g.fillRect(0,0,W,H)}
  return canvas
}
