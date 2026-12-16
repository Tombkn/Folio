function startMeter(){
  const meter=new ScanGate();
  onmessage=({data})=>{
    if(data==='stop'){meter.captured();return}
    if(data==='reset'){meter.reset();return}
    if(data.signature){meter.captured(data.signature,data.time,data.preview);return}
    const d=ScanGate.locate(data.frame,data.single);
    postMessage({d,gate:meter.step(data.frame,d,data.time),size:data.size,epoch:data.epoch})
  }
}
