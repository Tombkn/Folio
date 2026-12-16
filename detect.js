// Geometry of a horizontal spread. Coordinates are fractions of the upright photo.
// The two half-page points are samples on each edge, not Bezier control points.
globalThis.detectBook = function detectBook({width, height, data},single=false) {
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const flat = {points:[[0,0],[.25,0],[.5,0],[.75,0],[1,0],
                        [0,1],[.25,1],[.5,1],[.75,1],[1,1],[0,.5],[.5,.5],[1,.5]], confidence:0};
  if (!data || width < 50 || height < 50) return flat;
  const scale = Math.min(1, 480 / Math.max(width, height));
  const W = Math.round(width * scale), H = Math.round(height * scale);
  if (W < 50 || H < 50) return flat;
  const raw = new Uint8Array(W*H), hist = new Uint32Array(256);
  let count = 0;
  for (let y=0; y<H; y++) {
    const row = Math.floor((y+.5) * height / H)*width;
    for (let x=0; x<W; x++) {
      const i = 4*(row + Math.floor((x+.5) * width / W));
      const r=data[i], g=data[i+1], b=data[i+2];
      // Suppress saturated backgrounds while retaining warm paper and shadows.
      const val=raw[y*W+x] = (r+2*g+b+2*Math.min(r,g,b))/6;
      if (x>.2*W && x<.8*W && y>.2*H && y<.8*H) {hist[val]++; count++;}
    }
  }
  let paper=0;
  count*=.83;
  while (paper<255 && (count-=hist[paper])>0) paper++;
  if (paper<20) return flat;
  const lum = new Float32Array(raw.length);
  const gain = Math.min(3, 225 / paper);
  for (let y=1; y<H-1; y++) for (let x=1; x<W-1; x++) {
    const i=y*W+x;
    lum[i]=gain*(4*raw[i]+raw[i-1]+raw[i+1]+raw[i-W]+raw[i+W])/8;
  }

  // Fit a border as a function of distance along it. Each scan line votes
  // once, so a single dark title or illustration cannot dominate the vote.
  function border(horizontal, reverse, start, end, allowCurve) {
    const U=horizontal?H:W, V=horizontal?W:H;
    const mid=(start+end)/2, half=(end-start)/2;
    const n=64, limit=Math.ceil(U*.44), size=limit+2;
    const score=new Float32Array(size*n), base=new Int32Array(n);
    const z=new Float32Array(n);
    const step=(horizontal?W:1)*(reverse?-1:1);
    const wide=clamp(Math.round(U*.015),4,9);
    for (let k=0;k<n;k++) {
      const v=Math.round(start+(k+.5)/n*(end-start));
      z[k]=(v-mid)/half;
      const p=v*(horizontal?1:W)+(reverse?(U-1)*(-step):0);
      base[k]=k*size;
      if (v<2 || v>V-3) continue;
      for (let u=3;u<limit;u++) {
        const i=p+u*step;
        const near=lum[i+step]-lum[i-step];
        const outside=lum[i-step*Math.min(u-1,wide)];
        const inside=lum[i+step*wide];
        const delta=inside-outside;
        const light=clamp((.55*inside+.45*lum[i+step*3]-80)/102,0,1);
        const contrast=clamp((Math.abs(delta)-5)/42,0,1);
        const sharp=clamp((Math.abs(near)-3)/40,0,1);
        const agree=near*delta<0?.42:1;
        score[base[k]+u]=light*(.6*contrast+.4*sharp)*agree*(delta<0?.72:1);
      }
    }
    // Search a straight line, then allow smooth bending on each page.
    // a = center, b = slope times half-span, c = endpoint curvature.
    let best=-1, a=0, b=0, c=0;
    function vote(A,B,C,spread) {
      let sum=0;
      for(let k=0;k<n;k++) {
        const q=z[k], u=Math.round(A+q*(B+C*q));
        if (u<2 || u>=limit) continue;
        const i=base[k]+u;
        let value=score[i];
        if(spread) value=Math.max(value,.93*score[i-1],.93*score[i+1],.80*score[i-2],.80*score[i+2]);
        sum+=value;
      }
      const merit=sum/n - .12*Math.abs(B)/half - .40*Math.abs(C)/half - .18*A/U;
      if (merit>best) {best=merit; a=A; b=B; c=C;}
    }
    const maxB=half*.46;
    for (let A=3;A<U*.355;A+=2) for (let B=-Math.floor(maxB);B<=maxB;B+=3)
      vote(A,B,0,true);
    const A0=a,B0=b, maxC=allowCurve ? Math.min(half*.24,U*.09) : Math.min(half*.06,U*.028);
    if (best>.065) {
      for (let C=-Math.floor(maxC);C<=maxC;C+=2) {
        for(let shift=-6;shift<=6;shift+=2) for (let tilt=-6;tilt<=6;tilt+=2)
          vote(A0-C*.32+shift, B0+tilt, C,true);
      }
      for(let iteration=0;iteration<3;iteration++) {
        const A=a,B=b,C=c, d=iteration===0?2:1;
        best=-1;
        for(let t=-2;t<=2;t++) for(let s=-2;s<=2;s++) for(let l=-2;l<=2;l++)
          vote(A+t*d,B+s*d,C+l*d,iteration===0);
      }
    }
    const quality=clamp((best-.135)*1.6,0,1);
    // Weak edge? Prefer extra background over removing a line of type.
    function at(v) {
      const t=clamp((v-mid)/half,-1.72,1.72);
      const inset=quality>.82 ? 2.2 : 2.2-(.82-quality)*9;
      const distance=quality>.30 ? clamp(a+t*(b+c*t)+inset-U*.028*(1-quality)**3, 0,U*.40):0;
      return reverse ? U-distance:distance;
    }
    return {at,quality};
  }
  const L=border(false,false,H*.16,H*.84,false);
  const R=border(false,true,H*.16,H*.84,false);
  const midX=y=>(L.at(y)+R.at(y))*.5;
  const spread=R.at(H/2)-L.at(H/2);
  if (spread<W*.34) return flat;

  if(single){
    // Use all four outside edges without searching text columns for a seam.
    // Keep two quarter points per edge only for the stability sampler.
    const left=L.at(H/2),right=R.at(H/2);
    const top=border(true,false,left+.04*spread,right-.04*spread,true);
    const bottom=border(true,true,left+.04*spread,right-.04*spread,true);
    const edges=[L,R,top,bottom];
    const pts=[];
    for(const edge of [top,bottom]){
      let x1=left,x2=right;
      for(let i=0;i<5;i++){
        x1=L.at(edge.at(x1));x2=R.at(edge.at(x2))
      }
      if(x2-x1<.3*W)return flat;
      for(let i=0;i<5;i++){
        const x=x1+(x2-x1)*i/4;
        pts.push([x/W,edge.at(x)/H])
      }
    }
    for(let i=0;i<5;i++)if(pts[5+i][1]-pts[i][1]<.28)return flat;
    for(const i of [0,2,4]){
      const y=(pts[i][1]+pts[5+i][1])/2;
      pts.push([(i===0?L.at(y*H):i===4?R.at(y*H):midX(y*H))/W,y])
    }
    const confidence=edges.reduce((s,e)=>s+e.quality,0)/4;
    return {points:pts,confidence:edges.some(e=>e.quality<=.30)?Math.min(.5,confidence):confidence}
  }

  // A gutter is a narrow persistent valley between lighter patches.
  // A weak valley falls back to the geometric middle of the visible book.
  const offsets=[.018,.047,.09].map(r=>Math.max(3,Math.round(r*spread)));
  const n=80, p=new Int32Array(n), positions=new Float32Array(n), rows=new Float32Array(W*n);
  for(let k=0;k<n;k++) {
    const y=Math.round(H*(.213+.574*k/(n-1)));
    p[k]=k*W;
    positions[k]=(y-H/2)/H;
    for(let x=Math.round(W*.2);x<W*.8;x++) {
      const i=y*W+x;
      let sum=0;
      for (const d of offsets) {
        const l=lum[i-d], r=lum[i+d];
        sum+=clamp((.65*Math.min(l,r)+.175*(l+r)-lum[i]-3)/40,0,1);
      }
      rows[p[k]+x]=sum/3;
    }
  }
  let best=-1, spineX=midX(.5*H), spineSlope=0;
  const expected=spineX, expectedSlope=(midX(.8*H)-midX(.2*H))/.6;
  for(let x=expected-.15*spread;x<=expected+.15*spread;x+=1) {
    for(let b=expectedSlope-.33*H;b<=expectedSlope+.33*H;b+=2) {
      let sum=0;
      for(let k=0;k<n;k++) {
        const xx=Math.round(x+b*positions[k]);
        if (xx<2 || xx>=W-2) continue;
        const i=p[k]+xx;
        sum+=Math.max(rows[i],.94*rows[i-1],.94*rows[i+1]);
      }
      const merit=sum/n-1.6*Math.abs(x-expected)/spread-.42*Math.abs(b-expectedSlope)/H;
      if (merit>best) {best=merit; spineX=x; spineSlope=b;}
    }
  }
  // Printed letters can look like a valley on some scanlines. A fold should
  // persist through the spaces between printed lines as well.
  let support=0;
  for(let k=0;k<n;k++) {
    const x=Math.round(spineX+spineSlope*positions[k]);
    if(x<2 || x>=W-2) continue;
    const i=p[k]+x;
    if(Math.max(rows[i],rows[i-1],rows[i+1])>.085) support++;
  }
  const seamQuality=support/n>.55 ? clamp((best-.09)*1.65,0,1):0;
  const seam=y=>seamQuality>.07 ? spineX+spineSlope*(y/H-.5):midX(y);
  const rowsOut=[];
  let quality=L.quality+R.quality;
  for (const bottom of [false,true]) {
    const y0=H*(bottom?.88:.12);
    const l=L.at(y0), m=seam(y0), r=R.at(y0);
    if (m-l<W*.105 || r-m<W*.105) return flat;
    const left=border(true,bottom,l+.035*(m-l),m-.05*(m-l),true);
    const right=border(true,bottom,m+.05*(r-m),r-.035*(r-m),true);
    quality+=left.quality+right.quality;
    function intersect(side,edge) {
      let y=y0;
      for (let k=0;k<5;k++) y=edge(side(y));
      return [side(y),y];
    }
    const A=intersect(L.at,left.at), C=intersect(R.at,right.at);
    const B=intersect(seam,x=>{
      const yl=left.at(x), yr=right.at(x);
      if (Math.abs(yl-yr)>.12*H) return bottom?Math.max(yl,yr):Math.min(yl,yr);
      return (yl+yr)/2;
    });
    const ab=.5*(A[0]+B[0]), bc=.5*(B[0]+C[0]);
    rowsOut.push([A,[ab,left.at(ab)],B,[bc,right.at(bc)],C]);
  }
  const [top,bottom]=rowsOut;
  const points=top.concat(bottom);
  for (let i=0;i<5;i++) {
    if (bottom[i][1]-top[i][1]<H*.27) return flat;
    if (i%2===0) {
      const y=(bottom[i][1]+top[i][1])/2;
      points.push([[L.at,seam,R.at][i/2](y),y]);
    }
  }
  for (const row of [top,bottom]) {
    if (row[2][0]-row[0][0]<W*.12 || row[4][0]-row[2][0]<W*.12) return flat;
  }
  return {points:points.map(([x,y])=>[clamp(x/W,0,1),clamp(y/H,0,1)]),
          confidence:clamp((quality/6)*.58+seamQuality*.42,0,1)};
};
