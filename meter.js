function startMeter(){
const meter=new ScanGate();
onmessage=({data})=>{
  if(data==='stop'){meter.captured();return}
  if(data==='reset'){meter.reset();return}
  const d=detectBook(data.frame);
  postMessage({d,gate:meter.step(data.frame,d,data.time),size:data.size})
};
}
