'use strict';
// Review suggestions only. Compare the source photos, independent of filters,
// crops and PDF order. Never keep a decoded book in memory.
async function findDuplicates(captures,{progress=()=>{},cancelled=()=>false}={}){
  const seen=[],pairs=[],total=captures.length;
  let skipped=0;
  // Pool local contrast from each side separately. Only two small vectors
  // (~2.6 KB total) per photo survive until the end of this search.
  function descriptor(grid){
    const n=Math.sqrt(grid.length),margin=8,block=4;
    const side=Math.floor((n-2*margin)/block),v=new Float32Array(side*side);
    let at=0,energy=0;
    for(let row=0;row<side;row++)for(let col=0;col<side;col++){
      const origin=(margin+row*block)*n+margin+col*block;
      let sum=0;
      for(let y=0;y<block;y++)for(let x=0;x<block;x++)sum+=grid[origin+y*n+x];
      v[at++]=sum;energy+=sum*sum
    }
    const length=Math.sqrt(energy);
    if(length<side*block*block)return null;
    for(let i=0;i<at;i++)v[i]/=length;
    return v
  }
  function score(a,b){
    let sum=0,count=0;
    for(let k=0;k<2;k++){
      const l=a[k],r=b[k];
      if(!l&&!r)continue;
      if(!l||!r)return 0;
      let similarity=0;
      for(let i=0;i<l.length;i++)similarity+=l[i]*r[i];
      // A repeated illustration, page template or hand on one side must
      // not be enough to match a spread with different text opposite it.
      if(similarity<.43)return 0;
      sum+=similarity;count++
    }
    return count===2?sum/2:sum>.73?sum:0
  }
  async function inspect(item){
    const blob=await sourceOf(item.id);
    if(cancelled())return;
    const src=await decode(blob,960);
    try{
      if(cancelled())return;
      const frame=pixels(src);
      const outline=ScanGate.locate(frame,!!item.single);
      return ScanGate.signature(frame,outline).map(descriptor)
    }finally{free(src)}
  }
  for(let i=0;i<total;i++){
    if(cancelled())return {pairs:[],skipped};
    const item=captures[i];
    let print;
    try{print=await inspect(item)}catch{skipped++}
    if(cancelled())return {pairs:[],skipped};
    if(print){
      const layout=(item.single?'single':'double')+':'+item.keep.map(Number).join('');
      let best=.56,match=null;
      for(const entry of seen){
        if(entry.layout!==layout)continue;
        const value=score(entry.print,print);
        if(value>best){best=value;match=entry.id}
      }
      if(match!==null)pairs.push({a:match,b:item.id});
      seen.push({id:item.id,layout,print})
    }
    progress(i+1,total);
    if(i+1<total)await nextFrame()
  }
  return {pairs,skipped}
}
