// A one-shot flash and an illuminated preview are different capabilities.
(() => {
  function limited(p,ms) {
    let timer;
    return Promise.race([p,new Promise((_,fail)=>{timer=setTimeout(fail,ms)})])
      .finally(()=>clearTimeout(timer));
  }
  globalThis.WebFlash=class WebFlash {
    constructor(track){
      this.track=track;
      this.kind='none';this.mode='auto';this.lit=false;this.closed=false;
      this.until=0;this.change=null;this.mark=null;this.allowOff=true;
      this.lastOff=-Infinity;this.fills=[];
    }
    async init(){
      try{
        const c=this.track.getCapabilities?.().torch;
        this.torch=!!this.track.applyConstraints&&(c===true||(Array.isArray(c)&&c.includes(true)&&c.includes(false)));
      }catch{}
      try{
        this.capture=new ImageCapture(this.track);
        const caps=await limited(this.capture.getPhotoCapabilities(),650);
        if(Array.isArray(caps.fillLightMode))this.fills=caps.fillLightMode;
      }catch{}
      if(this.closed)return this;
      if(this.capture?.takePhoto&&['auto','flash','off'].every(m=>this.fills.includes(m)))this.kind='flash';
      else if(this.torch){
        this.kind='torch';
        try{this.lit=this.track.getSettings?.().torch===true}catch{}
      }
      return this;
    }
    get settling(){return !this.closed&&(!!this.change||performance.now()<this.until)}
    async setMode(mode){
      if(this.closed||!['auto','on','off'].includes(mode))return false;
      this.mode=mode;this.mark=null;this.allowOff=true;this.lastOff=-Infinity;
      if(this.kind==='none')return mode==='off';
      if(this.kind==='flash')return true;
      if(this.change)await this.change;
      if(this.mode!==mode||this.closed||this.kind!=='torch')return false;
      return mode==='auto'||this._switch(mode==='on');
    }
    async _apply(on){
      // applyConstraints replaces earlier requests. Preserve focus and resolution.
      let constraints={};
      try{constraints=this.track.getConstraints?.()||{}}catch{}
      const {advanced=[],torch,...base}=constraints;
      const rest=advanced.map(({torch,...other})=>other).filter(x=>Object.keys(x).length);
      await this.track.applyConstraints({...base,advanced:[...rest,{torch:on}]});
    }
    _switch(on){
      if(this.lit===on||this.closed)return Promise.resolve(!this.closed);
      this.mark=null;
      this.change=limited(this._apply(on),1400).then(()=>{
        this.lit=on;
        this.until=performance.now()+430;
        return true;
      }).catch(()=>{
        this.kind='none';this.lit=false;
        this._apply(false).catch(()=>{});
        return false;
      }).finally(()=>{this.change=null});
      return this.change;
    }
    observe({width:w,height:h,data},now=performance.now()){
      if(this.closed||this.kind!=='torch'||this.mode!=='auto'||this.settling)return;
      // Sample the central paper area. A dark table or a black illustration
      // on one side should not by itself turn on the camera light.
      let n=0,dark=0,white=0;
      for(let y=Math.floor(h*.2);y<h*.8;y+=4)for(let x=Math.floor(w*.16);x<w*.84;x+=4){
        const i=(y*w+x)*4,v=(data[i]+2*data[i+1]+data[i+2])/4;
        n++;if(v<127)dark++;if(v>237)white++;
      }
      const candidate=this.lit?this.allowOff&&white>.62*n:dark>.72*n;
      if(!candidate){this.mark=null;return}
      if(this.mark===null||now-this.last>600||now<this.last)this.mark=now;
      this.last=now;
      if(now-this.mark<(this.lit?2400:360))return;
      // If the bright reading came from the lamp itself, do not oscillate.
      if(this.lit)this.lastOff=now;
      else if(now-this.lastOff<2400)this.allowOff=false;
      this._switch(!this.lit);
    }
    async photo(){
      if(!this.capture?.takePhoto||this.closed)return null;
      if(this.change)await this.change;
      if(this.closed)return null;
      const fillLightMode=this.kind==='flash'?(this.mode==='on'?'flash':this.mode):'off';
      try{
        const params=this.fills.includes(fillLightMode)?{fillLightMode}:{};
        const blob=await limited(this.capture.takePhoto(params),2600);
        return !this.closed&&blob?.size?blob:null;
      }catch{
        if(this.kind==='flash')this.kind=this.torch?'torch':'none';
        return null;
      }
    }
    async close(){
      if(this.closed)return;
      this.closed=true;
      const wasChanging=this.change;
      if(wasChanging)await wasChanging;
      if(this.lit)try{await limited(this._apply(false),700)}catch{}
      this.lit=false;
    }
  };
})();
