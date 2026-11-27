// Morse code: table, WebAudio player, and a simple tone decoder (Goertzel + adaptive timing)
export const MORSE = {A:'.-',B:'-...',C:'-.-.',D:'-..',E:'.',F:'..-.',G:'--.',H:'....',I:'..',J:'.---',K:'-.-',L:'.-..',M:'--',N:'-.',O:'---',P:'.--.',Q:'--.-',R:'.-.',S:'...',T:'-',U:'..-',V:'...-',W:'.--',X:'-..-',Y:'-.--',Z:'--..',
 '0':'-----','1':'.----','2':'..---','3':'...--','4':'....-','5':'.....','6':'-....','7':'--...','8':'---..','9':'----.',
 '.':'.-.-.-',',':'--..--','?':'..--..','/':'-..-.','=':'-...-','+':'.-.-.','-':'-....-'};
export const PROSIGNS = {AR:'.-.-.',SK:'...-.-',BT:'-...-',SOS:'...---...'};
const REV = Object.fromEntries(Object.entries(MORSE).map(([k,v])=>[v,k]));
REV['...-.-']='<SK>'; REV['...---...']='SOS';
export const pretty = code => code.replace(/\./g,'•').replace(/-/g,'▬');
export function textToCode(text){
  // returns array of words, each an array of codes; skips placeholders like <CALLSIGN>
  return String(text||'').toUpperCase().replace(/<[^>]*>/g,' ').trim().split(/\s+/).filter(Boolean)
    .map(w=> PROSIGNS[w] && w.length>1 && !MORSE[w] ? [PROSIGNS[w]] : [...w].map(ch=>MORSE[ch]).filter(Boolean)).filter(w=>w.length);
}
// timeline of [on(bool), seconds]
export function timeline(words, wpm=18){
  const u=1.2/wpm, out=[];
  words.forEach((w,wi)=>{ w.forEach((code,ci)=>{ [...code].forEach((sym,si)=>{ out.push([true, sym==='.'?u:3*u]); if(si<code.length-1) out.push([false,u]); }); if(ci<w.length-1) out.push([false,3*u]); }); if(wi<words.length-1) out.push([false,7*u]); });
  return out;
}
let actx=null;
export function audioCtx(){ actx ||= new (window.AudioContext||window.webkitAudioContext)(); if(actx.state==='suspended') actx.resume(); return actx; }
let stopFn=null;
export function stop(){ if(stopFn){ stopFn(); stopFn=null; } }
export function play(words, {wpm=18, freq=700, onSym=null}={}){
  stop();
  const ctx=audioCtx(); const osc=ctx.createOscillator(); const g=ctx.createGain();
  osc.frequency.value=freq; osc.type='sine'; g.gain.value=0; osc.connect(g).connect(ctx.destination);
  let t=ctx.currentTime+0.08; const t0=t; const tl=timeline(words,wpm); const timers=[];
  for(const [on,d] of tl){ if(on){ g.gain.setValueAtTime(0,t); g.gain.linearRampToValueAtTime(0.35,t+0.004); g.gain.setValueAtTime(0.35,t+d-0.004); g.gain.linearRampToValueAtTime(0,t+d);
      if(onSym){ timers.push(setTimeout(()=>onSym(true),(t-t0+0.08)*1000)); timers.push(setTimeout(()=>onSym(false),(t-t0+0.08+d)*1000)); } }
    t+=d; }
  osc.start(t0); osc.stop(t+0.05);
  const total=(t-t0+0.1)*1000;
  return new Promise(res=>{ const done=setTimeout(()=>{ stopFn=null; res(); }, total); stopFn=()=>{ try{osc.stop();}catch{} timers.forEach(clearTimeout); clearTimeout(done); onSym&&onSym(false); res(); }; });
}
export function synth(text, {wpm=18, freq=700, sr=48000, noise=0.05}={}){
  const tl=timeline(textToCode(text),wpm); const pre=0.3, post=1.0;
  const n=Math.ceil((pre+post+tl.reduce((a,x)=>a+x[1],0))*sr); const out=new Float32Array(n);
  let i=Math.floor(pre*sr);
  for(const [on,d] of tl){ const len=Math.floor(d*sr); if(on) for(let k=0;k<len;k++) out[i+k]=0.5*Math.sin(2*Math.PI*freq*(i+k)/sr); i+=len; }
  for(let k=0;k<n;k++) out[k]+=noise*(Math.random()*2-1);
  return out;
}
export class MorseDecoder {
  constructor(sampleRate, {freq=700, sensitivity=0.68, onText=null}={}){
    this.sr=sampleRate; this.freq=freq; this.sens=sensitivity; this.onText=onText;
    this.block=Math.round(sampleRate*0.005); this.buf=new Float32Array(0);
    this.noise=null; this.peak=0; this.on=false; this.runMs=0; this.dotMs=1200/18; this.hist=[];
    this.code=''; this.text=''; this.offMs=0; this.emittedSpace=true; this.level=0; this.blockMs=this.block/sampleRate*1000;
  }
  setFreq(f){ this.freq=f; }
  goertzel(x){ const w=2*Math.PI*this.freq/this.sr, c=2*Math.cos(w); let s1=0,s2=0; for(let i=0;i<x.length;i++){ const s=x[i]+c*s1-s2; s2=s1; s1=s; } return Math.sqrt(Math.max(0,s1*s1+s2*s2-c*s1*s2))/x.length; }
  process(samples){
    const all=new Float32Array(this.buf.length+samples.length); all.set(this.buf); all.set(samples,this.buf.length);
    let i=0; for(; i+this.block<=all.length; i+=this.block) this.step(this.goertzel(all.subarray(i,i+this.block)));
    this.buf=all.slice(i);
  }
  step(mag){
    this.level=mag;
    if(this.noise===null){ this.noise=mag||1e-6; }
    this.peak = Math.max(mag, this.peak*0.995);
    this.noise = mag < this.noise ? this.noise*0.9 + mag*0.1 : this.noise*0.997 + mag*0.003;
    const span=this.peak-this.noise; const th=this.noise + span*(1.05-this.sens); const thOff=this.noise + span*(0.9-this.sens*0.9);
    const isOn = mag > this.noise*3 && span > this.noise*2 && (this.on ? mag>Math.min(th,thOff) : mag>th);
    const dt=this.blockMs;
    if(isOn!==this.on){
      if(this.on){ // mark ended
        const d=this.runMs; if(d>=15){
          this.hist.push(d); if(this.hist.length>24) this.hist.shift();
          const mn=Math.min(...this.hist), mx=Math.max(...this.hist);
          if(mx/mn>2.2){ const thr=Math.sqrt(mn*mx); const dots=this.hist.filter(x=>x<thr), dashes=this.hist.filter(x=>x>=thr);
            const est=(dots.reduce((a,b)=>a+b,0)/dots.length + dashes.reduce((a,b)=>a+b,0)/dashes.length/3)/2; this.dotMs=0.5*this.dotMs+0.5*est; }
          this.dotMs=Math.min(240,Math.max(25,this.dotMs));
          this.code += d<2*this.dotMs ? '.' : '-'; }
        this.offMs=0;
      }
      this.on=isOn; this.runMs=0;
    }
    this.runMs+=dt;
    if(!this.on){
      this.offMs+=dt;
      if(this.code && this.offMs>=2.2*this.dotMs){ this.emit(REV[this.code]||'?'); this.code=''; this.emittedSpace=false; }
      if(!this.emittedSpace && !this.code && this.offMs>=5.5*this.dotMs){ this.emit(' '); this.emittedSpace=true; }
    }
  }
  emit(ch){ this.text+=ch; this.onText && this.onText(this.text); }
  get wpm(){ return Math.round(1200/this.dotMs); }
  clear(){ this.text=''; this.code=''; this.onText && this.onText(''); }
}
