// Automatic shutter for the book camera. No DOM access, no timers and no photos
// retained after reset. Every input frame must use the same upright orientation.
function installScanGate(){
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(n,hi));
  const hints={
    book:'Buch vor dunklem Hintergrund ausrichten',
    edge:'Alle vier Ecken ins Bild nehmen',
    fill:'Etwas näher ans Buch',
    light:'Mehr Licht aufs Buch',
    focus:'Auf den Text scharf stellen',
    hold:'Ruhig halten',
    turn:'Bitte umblättern'
  };
  function sample({width:w,height:h,data},d,t) {
    const gray=new Uint8Array(w*h);
    for(let i=0,k=0;i<gray.length;i++,k+=4) gray[i]=(data[k]+2*data[k+1]+data[k+2])>>2;
    const p=d.points;
    let light=0,count=0;
    const edge=[0,0],lap=[0,0],detail=[0,0],area=[0,0];
    // Focus is a ratio of high to medium frequency detail inside the book.
    // Ignore exterior edges so a crisp desk edge cannot mask blurred text.
    const x0=clamp(Math.round(w*(Math.max(p[0][0],p[5][0])+.055)),2,w-3);
    const x1=clamp(Math.round(w*(Math.min(p[4][0],p[9][0])-.055)),2,w-3);
    const y0=clamp(Math.round(h*(Math.max(p[0][1],p[2][1],p[4][1])+.04)),2,h-3);
    const y1=clamp(Math.round(h*(Math.min(p[5][1],p[7][1],p[9][1])-.04)),2,h-3);
    for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++) {
      const i=y*w+x, v=gray[i], a=gray[i-1], b=gray[i+1], c=gray[i-w], e=gray[i+w];
      count++; light+=v;
      const g=Math.abs(a-b)+Math.abs(c-e);
      const side=x<w*p[11][0]?0:1;area[side]++;
      if(g>22) {edge[side]+=g;lap[side]+=Math.abs(4*v-a-b-c-e);detail[side]++;}
    }
    // One sharp illustration cannot vouch for the opposite page.
    // A genuinely blank half has no text edges to measure.
    let sharp=Infinity;
    for(let i=0;i<2;i++)if(detail[i]>area[i]*.013)sharp=Math.min(sharp,lap[i]/(edge[i]||1));
    return {gray,w,h,t,p,light:light/(count||1),sharp:Number.isFinite(sharp)?sharp:0,
      detail:(detail[0]+detail[1])/(count||1)};
  }
  function moved(f,ref) {
    if(ref.w!==f.w||ref.h!==f.h) return true;
    let distance=0;
    for(let n=0;n<10;n+=1) {
      distance+=(ref.p[n][0]-f.p[n][0])**2+(ref.p[n][1]-f.p[n][1])**2;
    }
    if(distance>.0036 || Math.abs(f.light-ref.light)>15) return true;
    const w=f.w, x0=Math.floor(w*.16), y0=Math.floor(f.h*.2);
    // Compare small areas rather than individual pixels of the type.
    // The preview has more detail than the frame used to find the edges.
    const a=f.gray,b=ref.gray,step=w>650?9:6;
    let sum=0,count=0;
    for(let y=y0;y<f.h-y0-4;y+=step)for(let x=x0;x<w-x0-4;x+=step){
      const offset=y*w+x;
      let delta=0;
      for(let k=0;k<4;k++){
        const i=offset+k*w;
        delta+=a[i]+a[i+1]+a[i+2]+a[i+3]-b[i]-b[i+1]-b[i+2]-b[i+3]
      }
      sum+=Math.abs(delta);count++
    }
    return sum>count*16*10;
  }

  // Fingerprint each page independently in book coordinates. Horizontal
  // contrast separates the words even on similarly typeset pages, while
  // removing lighting gradients and the common pattern of horizontal lines.
  // Integrate small patches of ink in book coordinates. A single sample
  // per patch aliases text as soon as the phone tilts a few degrees.
  const N=88;
  function fingerprint({p,gray,w,h}) {
    const pages=[];
    for(const side of [0,2]) {
      const grid=new Float32Array(N*N), out=new Float32Array(N*N);
      const n=Math.max(2,Math.min(5,Math.round(Math.max(w,h)/210)));
      const step=1/n;
      for(let y=0;y<N;y++) for(let a=0;a<n;a++){
        const v=.07+.86*(y+(a+.5)*step)/N;
        const l=p[side],r=p[side+2],bl=p[side+5],br=p[side+7];
        const lx=l[0]*(1-v)+bl[0]*v, rx=r[0]*(1-v)+br[0]*v;
        const ly=l[1]*(1-v)+bl[1]*v, ry=r[1]*(1-v)+br[1]*v;
        const dx=(rx-lx)*w*.86/N*step, dy=(ry-ly)*h*.86/N*step;
        let X=(lx+.07*(rx-lx))*w+dx*.5-.5, Y=(ly+.07*(ry-ly))*h+dy*.5-.5;
        for(let x=0;x<N;x++){
          let sum=0;
          for(let b=0;b<n;b++,X+=dx,Y+=dy){
            const xx=clamp(X,0,w-2),yy=clamp(Y,0,h-2);
            const i=(yy|0)*w+(xx|0),fx=xx-(xx|0),fy=yy-(yy|0);
            sum+=(gray[i]*(1-fx)+gray[i+1]*fx)*(1-fy)+(gray[i+w]*(1-fx)+gray[i+w+1]*fx)*fy;
          }
          grid[y*N+x]+=sum*step*step;
        }
      }
      for(let y=1;y<N-1;y++) for(let x=4;x<N-4;x++) {
        const i=y*N+x;
        const v=(grid[i]*2+grid[i-1]+grid[i+1])*.25-
               (grid[i-3]+grid[i-4]+grid[i+3]+grid[i+4])*.25;
        out[i]=clamp(v,-42,42)
      }
      pages.push(out);
    }
    return pages;
  }
  function similarity(a,b) {
    let sum=0,used=0;
    for(let y0=8;y0<=62;y0+=18) for(let x0=8;x0<=62;x0+=18) {
      let best=0,energy=0;
      for(let dy=-3;dy<=3;dy++) for(let dx=-3;dx<=3;dx++) {
        let ab=0,aa=0,bb=0;
        for(let y=y0;y<y0+18;y++) for(let x=x0;x<x0+18;x++) {
          const i=y*N+x, s=a[i], t=b[i+dy*N+dx];
          aa+=s*s; bb+=t*t; ab+=s*t;
        }
        energy=Math.max(energy,aa,bb);
        if(aa*bb>1) best=Math.max(best,ab/Math.sqrt(aa*bb));
      }
      if(energy>324*4) {sum+=best;used++;}
    }
    return used?sum/used:null;
  }

  function matches(a,b) {
    if(!a||!b)return false;
    const l=similarity(a[0],b[0]),r=similarity(a[1],b[1]);
    if(l===null||r===null)return (l??r??1)>.395;
    return (l+r)/2>.395||Math.max(l,r)>.52;
  }
  // Edge detection is intentionally cheap. Retain the detailed frame
  // separately so changes in glyphs are measurable before triggering.
  function reduced(frame){
    const {width:w,height:h,data}=frame;
    const step=Math.max(1,Math.round(Math.max(w,h)/320));
    if(step===1)return frame;
    const width=Math.floor(w/step),height=Math.floor(h/step);
    const out=new Uint8ClampedArray(width*height*4);
    for(let y=0,dst=0;y<height;y++)for(let x=0;x<width;x++,dst+=4){
      const i=(y*w+x)*4*step,ofs=(step-1)*4;
      for(let c=0;c<3;c++){
        const u=i+c;
        out[dst+c]=(data[u]+data[u+ofs]+data[u+ofs*w]+data[u+ofs*w+ofs]+2)>>2
      }
      out[dst+3]=255
    }
    return {width,height,data:out}
  }
  globalThis.ScanGate=class ScanGate {
    static locate(frame,single){return detectBook(reduced(frame),single)}
    static signature(frame,detection){return fingerprint(sample(frame,detection,0))}
    static matches(a,b){return matches(a,b)}
    constructor(){this.reset()}
    reset() {
      this.last=this.anchor=this.lock=this.previewLock=this.candidate=null;
      this.frames=0; this.nextCheck=0;this.readyAt=0;this.turnSeen=false;
    }
    captured(signature=null,time=this.last?.t||0,preview=false) {
      // A full-resolution still can have a different field of view to the
      // video. Retain the matching preview as a second reference as well.
      this.previewLock=preview&&this.last?fingerprint(this.last):null;
      this.lock=signature||(this.last?fingerprint(this.last):null);
      this.anchor=this.candidate=null;this.frames=0;this.turnSeen=false;
      this.readyAt=time+1100;this.nextCheck=0
    }
    step(imageData,detection,timestampMs) {
      const wait=hint=>({ready:false,progress:0,hint});
      const stop=hint=>{this.anchor=this.candidate=null;this.frames=0;return wait(hint)};
      if(!detection?.points||detection.points.length!==13)return stop(hints.book);
      const f=sample(imageData,detection,timestampMs),prev=this.last,p=f.p;
      this.last=f;
      const changed=prev&&moved(f,prev);
      if(this.lock&&(changed||detection.confidence<.45))this.turnSeen=true;
      if(f.light<76)return stop(hints.light);
      if(!(detection.confidence>=.60))return stop(hints.book);
      if([0,2,4,5,7,9].some(i=>p[i].some(x=>x<=.001||x>=.999)))return stop(hints.edge);
      if(p[12][0]-p[10][0]<.5||p[7][1]-p[2][1]<.37)return stop(hints.fill);
      if(f.sharp<.52||f.detail<.012)return stop(hints.focus);
      if(!this.anchor||!prev||f.t<=prev.t||f.t-prev.t>600||changed||moved(f,this.anchor)){
        this.anchor=f;this.frames=1;this.candidate=null;this.nextCheck=0
      }else this.frames++;
      const elapsed=f.t-this.anchor.t;
      if(this.lock){
        if(elapsed<180||f.t<this.nextCheck||f.t<this.readyAt-250)return wait(hints.turn);
        const digest=fingerprint(f);
        if(matches(this.lock,digest)||matches(this.previewLock,digest)){
          this.nextCheck=f.t+320;this.candidate=null;this.turnSeen=false;
          return wait(hints.turn)
        }
        // On very small previews ink patterns alias. Require an actual
        // interruption of the view as well as a changed signature.
        if(Math.max(f.w,f.h)<600&&!this.turnSeen)return wait(hints.turn);
        // A transient hand, an exposure change or an old worker reply must
        // not release the shutter. Confirm the new print in another frame.
        if(!this.candidate||!matches(this.candidate,digest)){
          this.candidate=digest;this.nextCheck=f.t+145;
          return wait(hints.hold)
        }
        if(f.t<this.readyAt)return wait(hints.hold)
      }
      const hold=f.sharp>=.68?420:560;
      const progress=clamp(Math.min(elapsed/hold,(this.frames-1)/3),0,1);
      return {ready:progress>=1,progress,hint:progress>=1?'Aufnahme':hints.hold}
    }
  };
}
installScanGate();
