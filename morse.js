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
  // Goertzel tone detector on 5 ms blocks + adaptive threshold. Mark/space durations are kept and the
  // whole recent timeline is re-decoded whenever the speed estimate changes, so the first characters
  // get corrected once the decoder has locked on to the sender's speed.
  constructor(sampleRate, {freq=700, sensitivity=0.68, onText=null}={}){
    this.sr=sampleRate; this.freq=freq; this.sens=sensitivity; this.onText=onText;
    this.block=Math.round(sampleRate*0.005); this.buf=new Float32Array(0);
    this.noise=null; this.peak=0; this.on=false; this.runMs=0; this.dotMs=1200/18;
    this.ev=[]; this.marks=[]; this.gaps=[]; this.nMarks=0; this.base=''; this.text=''; this.level=0; this.blockMs=this.block/sampleRate*1000; this.warm=0;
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
    if(this.warm<40){ this.warm++; this.noise=Math.max(1e-6, this.warm===1?mag:this.noise*0.85+mag*0.15); this.peak=this.noise; return; } // learn the noise floor first (200 ms)
    this.peak = Math.max(mag, this.peak*0.995);
    this.noise = mag < this.noise ? this.noise*0.9 + mag*0.1 : this.noise*0.997 + mag*0.003;
    const span=this.peak-this.noise; const th=this.noise + span*(1.05-this.sens); const thOff=this.noise + span*(0.9-this.sens*0.9);
    const isOn = mag > this.noise*3 && span > this.noise*2 && (this.on ? mag>Math.min(th,thOff) : mag>th);
    if(isOn!==this.on){ this.push(this.on, this.runMs); this.on=isOn; this.runMs=0; }
    this.runMs+=this.blockMs;
    if(!this.on && this.ev.length) this.render(this.runMs);
  }
  push(on, d){
    const ev=this.ev, last=ev[ev.length-1];
    // glitch filter: very short marks are noise, very short gaps are dropouts inside a mark
    if(on && d<Math.min(20,0.35*this.dotMs)){ if(last&&!last[0]){ last[1]+=d; this._merge=true; } return; }
    if(!on && ev.length && d<Math.min(12,0.3*this.dotMs)){ if(last&&last[0]){ last[1]+=d; this._merge=true; } return; }
    let extended=false;
    if(this._merge && last && last[0]===on){ last[1]+=d; extended=true; }
    else { if(!ev.length && !on){ this._merge=false; return; } ev.push([on,d]); }
    this._merge=false;
    const e=ev[ev.length-1];
    if(on){ if(extended && this.marks.length) this.marks[this.marks.length-1]=e[1]; else { this.marks.push(e[1]); if(this.marks.length>16) this.marks.shift(); this.nMarks++; } this.estimate(); }
    else if(!extended && e[1]<2.2*this.dotMs){ this.gaps.push(e[1]); if(this.gaps.length>24) this.gaps.shift(); }
    // once locked on (12+ marks), freeze each finished word so a later speed change can't rewrite it
    if(!on && this.nMarks>=12 && e[1]>=5*this.dotMs){ this.base+=this.decode(ev); this.ev=[]; }
  }
  estimate(){
    const marks=this.marks; if(marks.length<2) return;
    let c1=Math.min(...marks), c2=Math.max(...marks);
    if(c2/c1>=2){
      for(let k=0;k<8;k++){ const t=(c1+c2)/2; const a=marks.filter(x=>x<t), b=marks.filter(x=>x>=t); if(!a.length||!b.length) break;
        c1=a.reduce((p,q)=>p+q,0)/a.length; c2=b.reduce((p,q)=>p+q,0)/b.length; }
      if(c2/c1>=2) { this.dotMs=Math.min(240,Math.max(25,(c1+c2/3)/2)); return; }
    }
    // only one kind of mark so far: use the short gaps inside characters (about one dot long)
    const gaps=this.gaps.slice().sort((a,b)=>a-b);
    if(gaps.length>=2){ const g=gaps.slice(0,Math.max(1,Math.ceil(gaps.length/3))); const gm=g[Math.floor(g.length/2)];
      const m=marks.reduce((p,q)=>p+q,0)/marks.length; this.dotMs=Math.min(240,Math.max(25, m>2*gm? gm : (m+gm)/2)); }
  }
  decode(ev, tail=0){
    const dot=this.dotMs; let out='', code='';
    const flush=()=>{ if(code){ out+=REV[code]||'?'; code=''; } };
    for(const [on,d] of ev){ if(on) code += d<2*dot?'.':'-'; else if(d>=5*dot){ flush(); out+=' '; } else if(d>=2.2*dot) flush(); }
    if(tail>=2.2*dot) flush(); if(tail>=5.5*dot && !out.endsWith(' ')) out+=' ';
    return out;
  }
  render(tail){ const t=(this.base+this.decode(this.ev,tail)).replace(/ +/g,' '); if(t!==this.text){ this.text=t; this.onText && this.onText(t); } }
  get wpm(){ return Math.round(1200/this.dotMs); }
  clear(){ this.ev=[]; this.base=''; this.text=''; this.onText && this.onText(''); }
}
