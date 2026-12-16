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
    let light=0,count=0,edge=0,lap=0,detail=0;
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
      if(g>13) {edge+=g; lap+=Math.abs(4*v-a-b-c-e); detail++;}
    }
    return {gray,w,h,t,p,light:light/(count||1),sharp:lap/(edge||1),detail:detail/(count||1)};
  }
  function moved(f,ref) {
    if(ref.w!==f.w||ref.h!==f.h) return true;
    let distance=0;
    for(let n=0;n<10;n+=1) {
      distance+=(ref.p[n][0]-f.p[n][0])**2+(ref.p[n][1]-f.p[n][1])**2;
    }
    if(distance>.0036 || Math.abs(f.light-ref.light)>15) return true;
    const w=f.w, x0=Math.floor(w*.16), y0=Math.floor(f.h*.2);
    let sum=0,count=0;
    for(let y=y0;y<f.h-y0-2;y+=3) for(let x=x0;x<w-x0-2;x+=3) {
      const i=y*w+x, a=f.gray,b=ref.gray;
      sum+=Math.abs(a[i]+a[i+1]+a[i+w]+a[i+w+1]-b[i]-b[i+1]-b[i+w]-b[i+w+1]);
      count++;
    }
    return sum>count*4*9;
  }

  // Fingerprint each page independently in book coordinates. Horizontal
  // contrast separates the words even on similarly typeset pages, while
  // removing lighting gradients and the common pattern of horizontal lines.
  const N=72;
  function fingerprint({p,gray,w,h}) {
    const pages=[];
    for(const side of [0,2]) {
      const grid=new Float32Array(N*N), out=new Float32Array(N*N);
      for(let y=0;y<N;y++) {
        const v=.075+.85*(y+.5)/N;
        const l=p[side],r=p[side+2],bl=p[side+5],br=p[side+7];
        const lx=l[0]*(1-v)+bl[0]*v, rx=r[0]*(1-v)+br[0]*v;
        const ly=l[1]*(1-v)+bl[1]*v, ry=r[1]*(1-v)+br[1]*v;
        for(let x=0;x<N;x++) {
          const u=.065+.87*(x+.5)/N;
          const X=clamp(w*(lx*(1-u)+rx*u),0,w-2), Y=clamp(h*(ly*(1-u)+ry*u),0,h-2);
          const i=Math.floor(Y)*w+Math.floor(X), a=X%1,b=Y%1;
          grid[y*N+x]=(gray[i]*(1-a)+gray[i+1]*a)*(1-b)+(gray[i+w]*(1-a)+gray[i+w+1]*a)*b;
        }
      }
      for(let y=0;y<N;y++) for(let x=4;x<N-4;x++) {
        const i=y*N+x;
        out[i]=(2*grid[i]+grid[i-1]+grid[i+1])*.25-
               (grid[i-3]+grid[i-4]+grid[i+3]+grid[i+4])*.25;
      }
      pages.push(out);
    }
    return pages;
  }
  // Local normalized correlation tolerates a small handheld shift, a tilt,
  // exposure changes and slightly different edge estimates on a second look.
  function similarity(a,b) {
    let sum=0,used=0;
    for(let y0=6;y0<66;y0+=20) for(let x0=6;x0<66;x0+=20) {
      let best=0,energy=0;
      for(let dy=-2;dy<=2;dy++) for(let dx=-2;dx<=2;dx++) {
        let ab=0,aa=0,bb=0;
        for(let y=y0;y<y0+20;y++) for(let x=x0;x<x0+20;x++) {
          const i=y*N+x, s=a[i], t=b[i+dy*N+dx];
          aa+=s*s; bb+=t*t; ab+=s*t;
        }
        energy=Math.max(energy,aa,bb);
        if(aa*bb>1) best=Math.max(best,ab/Math.sqrt(aa*bb));
      }
      if(energy>400*11) {sum+=best;used++;}
    }
    return used?sum/used:1;
  }
  globalThis.ScanGate=class ScanGate {
    constructor(){this.reset();}
    reset() {
      this.last=this.anchor=this.lock=null;
      this.frames=0; this.nextCheck=0;
      this.same=false;
    }
    captured() {
      if(this.last) this.lock=fingerprint(this.last);
      this.anchor=null; this.frames=0; this.same=true;
    }
    step(imageData,detection,timestampMs) {
      const wait=hint=>({ready:false,progress:0,hint});
      const stop=hint=>{this.anchor=null;this.frames=0;return wait(hint);};
      if(!detection?.points || detection.points.length!==13) return stop(hints.book);
      const f=sample(imageData,detection,timestampMs);
      const prev=this.last, p=f.p;
      this.last=f;
      if(f.light<76) return stop(hints.light);
      if(!(detection.confidence>=.60)) return stop(hints.book);
      if([0,2,4,5,7,9].some(i=>p[i].some(x=>x<=.001||x>=.999))) return stop(hints.edge);
      if(p[12][0]-p[10][0]<.5 || p[7][1]-p[2][1]<.37) return stop(hints.fill);
      if(f.sharp<.54 || f.detail<.015) return stop(hints.focus);
      if(!this.anchor || !prev || f.t<=prev.t || f.t-prev.t>540 || moved(f,this.anchor) || moved(f,prev)) {
        this.anchor=f; this.frames=1;
        this.same=false;
      } else this.frames++;
      const elapsed=f.t-this.anchor.t;
      if(this.lock) {
        if(elapsed<260 || (this.same && f.t<this.nextCheck)) return wait(hints.turn);
        const digest=fingerprint(f);
        const a=similarity(this.lock[0],digest[0]),b=similarity(this.lock[1],digest[1]);
        if((a+b)/2>.33 || Math.max(a,b)>.48) {
          this.same=true; this.nextCheck=f.t+440;
          return wait(hints.turn);
        }
        // Very similar layouts can change between samples with little apparent
        // motion. In that case start a fresh hold instead of firing immediately.
        if(this.same) {
          this.same=false; this.anchor=f; this.frames=1;
          return wait(hints.hold);
        }
        // Keep the lock until a different spread is actually captured.
      }
      const progress=clamp(Math.min(elapsed/600,(this.frames-1)/3),0,1);
      return {ready:progress>=1,progress,hint:progress>=1?'Aufnahme':hints.hold};
    }
  };
}
installScanGate();
