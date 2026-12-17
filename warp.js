// All geometry is in image fractions. This file runs in a window or a worker.
(() => {
  'use strict';
  const clip = (n, lo, hi) => n < lo ? lo : n > hi ? hi : n;
  const unit = n => clip(n, 0, 1);
  const ok = p => p && Number.isFinite(p[0]) && Number.isFinite(p[1]);
  const between = (a,b) => [(a[0]+b[0])/2, (a[1]+b[1])/2];

  // The straight part is an exact quadrilateral homography. Each handle
  // adds a quadratic displacement perpendicular to its edge. Moving a handle
  // along a straight edge therefore cannot undo perspective correction.
  function geometry(p, side, fallback=side) {
    // Map a full page onto the same projective surface as one book half.
    // The top/bottom midpoints describe curvature, never a dividing line.
    if(side==='single')p=[p[0],p[2],p[4],null,null,p[5],p[7],p[9],null,null,p[10],p[12]];
    const j = side === 'right' ? 2 : 0;
    function point(i, fallback) {
      const a = p && p[i];
      return ok(a) ? [unit(a[0]),unit(a[1])] : fallback;
    }
    let a = point(j,[j/4,0]), b = point(j+2,[j/4+0.5,0]);
    let c = point(j+5,[j/4,1]), d = point(j+7,[j/4+0.5,1]);
    function cross(A,B,C) {
      return (B[0]-A[0])*(C[1]-A[1]) - (B[1]-A[1])*(C[0]-A[0]);
    }
    const det = cross(d,b,c);
    let g = cross(a,c,d)/det - 1;
    let h = cross(a,d,b)/det - 1;
    let k = 1+g+h;
    // Crossed or collapsed corners have no valid projective solution.
    // Keep the entire half visible instead of sampling through a pole.
    let weight = 1;
    if (!(det < -1e-6 && g > -0.94 && h > -0.94 && k > 0.06 && k < 18)) {
      const x0=fallback==='right'?.5:0,x1=fallback==='left'?.5:1;
      a = [x0,0]; b = [x1,0]; c = [x0,1]; d = [x1,1];
      g = h = 0; k = 1; weight = 0;
    }
    function normal(A,B,index,startWeight,endWeight) {
      const M = point(index,between(A,B));
      const x = B[0]-A[0], y = B[1]-A[1];
      const rx = M[0]-A[0], ry = M[1]-A[1];
      const len = x*x+y*y || 1;
      const t = clip((rx*x+ry*y)/len, 0.08, 0.92);
      const n = clip((ry*x-rx*y)/len/(t*(1-t)), -1, 1)*startWeight*endWeight;
      return [-y*n,x*n];
    }
    const t = normal(a,b,j+1,1,1+g), z = normal(c,d,j+6,1+h,k);
    const l = normal(a,c,10+j/2,1,1+h), r = normal(b,d,11+j/2,1+g,k);
    // Coons blend of four boundary corrections in homogeneous coordinates.
    // Work for each column can be cached once for the full raster.
    function column(u,q,i) {
      const s = 1-u, f = s*u*weight, D = 1+u*g;
      const ft = f/D, fz = f/(D+h);
      q[i]   = a[0]*s + b[0]*u*(1+g) + t[0]*ft;
      q[i+1] = a[1]*s + b[1]*u*(1+g) + t[1]*ft;
      q[i+2] = c[0]*s*(1+h) + d[0]*u*k + z[0]*fz;
      q[i+3] = c[1]*s*(1+h) + d[1]*u*k + z[1]*fz;
    }
    function row(v) {
      const D = 1+h*v, f = v*(1-v)*weight;
      const fl = f/D, fr = f/(D+g);
      return [l[0]*fl,l[1]*fl,r[0]*fr,r[1]*fr,D];
    }
    function at(u,v) {
      const q = [], w = row(v), D = w[4] + g*u;
      column(u,q,0);
      return [((1-v)*q[0]+v*q[2]+(1-u)*w[0]+u*w[2])/D,
              ((1-v)*q[1]+v*q[3]+(1-u)*w[1]+u*w[3])/D];
    }
    function folded() {
      for (let y=0;y<=4;y++) for (let x=0;x<=4;x++) {
        const u=x/4,v=y/4;
        if (cross(at(u,v),at(u+0.001,v),at(u,v+0.001)) <= 1e-11) return true;
      }
      return false;
    }
    // Tame extreme manual edits, never fold the text back onto itself.
    if (weight && folded()) {
      weight = 0.5;
      if (folded()) weight = 0;
    }
    return {at, column, row, g};
  }

  globalThis.makeBookGrid = function makeBookGrid(points,side) {
    const surface=geometry(points,side);
    return (u,v)=>surface.at(unit(+u||0),unit(+v||0)).map(unit);
  };
  globalThis.bookGrid = (points,side,u,v)=>makeBookGrid(points,side)(u,v);

  // Robust local white estimate. A high quantile ignores most ink, unlike a
  // mean, and a smoothed coarse grid avoids a full-size illumination buffer.
  function paper(out,w,h,mono) {
    const block = Math.max(12, Math.round(Math.min(w,h)/42));
    const nx = Math.ceil(w/block), ny = Math.ceil(h/block);
    const cells = new Float32Array(nx*ny), hist = new Uint32Array(256);
    const dx = w/nx, dy = h/ny;
    for (let j=0;j<ny;j++) for (let i=0;i<nx;i++) {
      hist.fill(0);
      const l = Math.round(i*dx), r = Math.round((i+1)*dx);
      const t = Math.round(j*dy), b = Math.round((j+1)*dy);
      for (let y=t;y<b;y++) {
        for (let a=(y*w+l)*4, end=a+(r-l)*4;a<end;a+=4)
          hist[(out[a]*77+out[a+1]*150+out[a+2]*29+128)>>8]++;
      }
      let n = (r-l)*(b-t)*0.1, q = 255;
      while (q>0 && (n-=hist[q])>0) q--;
      cells[j*nx+i] = q;
    }
    const bg = new Float32Array(cells.length);
    for (let j=0;j<ny;j++) for (let i=0;i<nx;i++) {
      let sum=0;
      for (let y=-1;y<=1;y++) for (let x=-1;x<=1;x++)
        sum += cells[clip(j+y,0,ny-1)*nx+clip(i+x,0,nx-1)]*(x?1:2)*(y?1:2);
      // Bound the gain in dark areas so photographs and deep shadows
      // cannot be mistaken for white paper.
      const value = Math.max(sum/16, cells[j*nx+i]*0.96);
      bg[j*nx+i] = mono ? 266/Math.max(90,value) : Math.pow(252/Math.max(129,value),0.84);
    }
    const ix = new Int32Array(w), frac = new Float32Array(w);
    for (let x=0;x<w;x++) {
      const f=clip((x+0.5)/dx-0.5,0,nx-1);
      ix[x]=Math.floor(f); frac[x]=f-ix[x];
    }
    for (let y=0;y<h;y++) {
      const f=clip((y+0.5)/dy-0.5,0,ny-1), j=Math.floor(f), ry=f-j;
      const k=j*nx, l=Math.min(j+1,ny-1)*nx;
      for (let x=0,o=y*w*4;x<w;x++,o+=4) {
        const i=ix[x], n=Math.min(i+1,nx-1), rx=frac[x];
        const gain=(1-ry)*((1-rx)*bg[k+i]+rx*bg[k+n])+ry*((1-rx)*bg[l+i]+rx*bg[l+n]);
        if (mono) {
          const v=(out[o]*77+out[o+1]*150+out[o+2]*29)/256;
          out[o]=out[o+1]=out[o+2]=v*gain*1.12-30;
        } else {
          const s=gain*1.045;
          out[o]=out[o]*s-10; out[o+1]=out[o+1]*s-10; out[o+2]=out[o+2]*s-10;
        }
      }
    }
  }

  // Adaptive Sauvola threshold with sliding sums, using only a strip
  // of untouched luminance rows while the output is written in place.
  function binary(out,w,h) {
    const r = Math.max(7,Math.round(Math.min(w,h)/66));
    const sums = new Float64Array(w), squares = new Float64Array(w);
    const rows = new Uint8Array((2*r+1)*w);
    function addRow(y,sign) {
      for (let x=0,i=y*w*4,p=(y%(2*r+1))*w;x<w;x++,i+=4,p++) {
        const z=sign>0 ? (rows[p]=(out[i]*77+out[i+1]*150+out[i+2]*29+128)>>8) : rows[p];
        sums[x]+=sign*z; squares[x]+=sign*z*z;
      }
    }
    for (let y=0;y<Math.min(h,r);y++) addRow(y,1);
    for (let y=0;y<h;y++) {
      if (y>r) addRow(y-r-1,-1);
      if (y+r<h) addRow(y+r,1);
      const n=Math.min(h,y+r+1)-Math.max(0,y-r);
      let s=0,q=0;
      for (let x=0;x<Math.min(w,r);x++) { s+=sums[x]; q+=squares[x]; }
      for (let x=0,p=(y%(2*r+1))*w,i=y*w*4;x<w;x++,p++,i+=4) {
        if (x>r) { s-=sums[x-r-1]; q-=squares[x-r-1]; }
        if (x+r<w) { s+=sums[x+r]; q+=squares[x+r]; }
        const count=n*(Math.min(w,x+r+1)-Math.max(0,x-r));
        const avg=s/count, sd=Math.sqrt(Math.max(0,q/count-avg*avg));
        const threshold=Math.max(54,avg*(0.8+sd/640));
        out[i]=out[i+1]=out[i+2]=rows[p]<threshold ? 0 : 255;
      }
    }
  }

  // Limited luminance sharpening in the document filters. Use original
  // neighbours from a rolling row buffer, so there is no directional smear.
  function sharpenInk(out,w,h,strength){
    if(w<6||h<6)return;
    const factor=strength/40;
    const r=Math.max(1,Math.round(Math.max(w,h)/1450));
    const span=2*r+1,rows=new Uint8Array(span*w);
    for(let y=0;y<h;y++){
      const row=(y%span)*w;
      for(let x=0,i=y*w*4;x<w;x++,i+=4)
        rows[row+x]=(77*out[i]+150*out[i+1]+29*out[i+2]+128)>>8;
      if(y<r*2)continue;
      const top=((y-2*r)%span)*w,mid=((y-r)%span)*w;
      for(let x=r,i=((y-r)*w+r)*4;x<w-r;x++,i+=4){
        const v=rows[mid+x];
        if(v<12||v>246)continue;
        // Do not increase colour fringing in illustrations or fine noise
        // in near-uniform paper. Never move an edge or reconstruct a glyph.
        if(Math.max(out[i],out[i+1],out[i+2])-Math.min(out[i],out[i+1],out[i+2])>52)continue;
        const delta=v-(rows[mid+x-r]+rows[mid+x+r]+rows[top+x]+rows[row+x])*.25;
        if(Math.abs(delta)<5)continue;
        const gain=clip(delta*.44*factor,-Math.min(36,20*factor),Math.min(22,12*factor));
        out[i]+=gain;out[i+1]+=gain;out[i+2]+=gain
      }
    }
  }

  // Null means the filter's original setting. Explicit zero must remain zero.
  globalThis.pageSharpness = function pageSharpness(mode,value){
    return Number.isFinite(value)?clip(value,0,100):(mode==='clean'||mode==='gray'?40:0)
  };
  // Sliders work on a copy of the rectified, unsharpened image. This avoids
  // warping again on each touch and prevents sharpening the previous preview.
  globalThis.applyPageDetail = function applyPageDetail(raw,mode,value,copy=false){
    const {width:w,height:h}=raw;
    const strength=value==null&&Math.max(w,h)<460?0:pageSharpness(mode,value);
    if(!strength&&mode!=='bw')return raw;
    const data=copy?new Uint8ClampedArray(raw.data):raw.data;
    if(strength)sharpenInk(data,w,h,strength);
    if(mode==='bw')binary(data,w,h);
    return {width:w,height:h,data}
  };

  globalThis.warpPage = function warpPage(source,points,side,mode='color',maxEdge=2400,fallbackSide=side,sharpness=null,deferDetail=false) {
    if (!source || !Number.isInteger(source.width) || !Number.isInteger(source.height) ||
        source.width<1 || source.height<1 || !source.data ||
        !(source.data.length>=source.width*source.height*4)) throw new TypeError('Ungültige Bilddaten.');
    const {width:W,height:H,data:src} = source, geom = geometry(points,side,fallbackSide);
    function arc(u,v,du,dv) {
      let len=0, p=geom.at(u,v);
      for (let i=1;i<=12;i++) {
        const q=geom.at(u+du*i/12,v+dv*i/12);
        len+=Math.hypot((q[0]-p[0])*W,(q[1]-p[1])*H); p=q;
      }
      return len;
    }
    const width=(arc(0,0,1,0)+arc(0,1,1,0))/2;
    const height=(arc(0,0,0,1)+arc(1,0,0,1))/2;
    const limit=clip(Math.floor(+maxEdge||2400),1,4096);
    const scale=Math.min(1,limit/Math.max(width,height));
    const w=Math.max(1,Math.round(width*scale)), h=Math.max(1,Math.round(height*scale));
    const out=new Uint8ClampedArray(w*h*4), cols=new Float64Array(4*w);
    for (let x=0;x<w;x++) geom.column((x+0.5)/w,cols,x*4);
    for (let y=0,o=0;y<h;y++) {
      const v=(y+0.5)/h, a=1-v, [lx,ly,rx,ry,D]=geom.row(v);
      for (let i=0;i<w*4;i+=4,o+=4) {
        const u=(i+2)/(w*4), inv=1/(D+geom.g*u);
        const X=clip((a*cols[i]+v*cols[i+2]+lx+u*(rx-lx))*inv*W-0.5,0,W-1);
        const Y=clip((a*cols[i+1]+v*cols[i+3]+ly+u*(ry-ly))*inv*H-0.5,0,H-1);
        const x0=X|0,y0=Y|0, fx=X-x0, fy=Y-y0;
        const A=(y0*W+x0)*4, B=A+(x0<W-1?4:0);
        const delta=y0<H-1?W*4:0, C=A+delta, E=B+delta;
        const wa=(1-fx)*(1-fy), wb=fx*(1-fy), wc=(1-fx)*fy, we=fx*fy;
        out[o]=src[A]*wa+src[B]*wb+src[C]*wc+src[E]*we;
        out[o+1]=src[A+1]*wa+src[B+1]*wb+src[C+1]*wc+src[E+1]*we;
        out[o+2]=src[A+2]*wa+src[B+2]*wb+src[C+2]*wc+src[E+2]*we;
        out[o+3]=255;
      }
    }
    if (mode==='clean'||mode==='gray')paper(out,w,h,mode==='gray');
    const raw={width:w,height:h,data:out};
    return deferDetail?raw:applyPageDetail(raw,mode,sharpness);
  };
})();
