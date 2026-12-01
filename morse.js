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
// leadIn: for sending over a radio — 0.6 s of 1800 Hz (keys VOX, ignored by decoders) then 0.4 s quiet
export const LEAD_IN={hz:1800, tone:0.6, gap:0.4};
export function play(words, {wpm=18, freq=700, onSym=null, leadIn=false}={}){
  stop();
  const ctx=audioCtx(); const osc=ctx.createOscillator(); const g=ctx.createGain();
  osc.frequency.value=freq; osc.type='sine'; g.gain.value=0; osc.connect(g).connect(ctx.destination);
  let t=ctx.currentTime+0.08; const t0=t;
  if(leadIn){ osc.frequency.setValueAtTime(LEAD_IN.hz,t); g.gain.setValueAtTime(0,t); g.gain.linearRampToValueAtTime(0.28,t+0.005); g.gain.setValueAtTime(0.28,t+LEAD_IN.tone-0.005); g.gain.linearRampToValueAtTime(0,t+LEAD_IN.tone);
    osc.frequency.setValueAtTime(freq,t+LEAD_IN.tone+0.01); t+=LEAD_IN.tone+LEAD_IN.gap; } const tl=timeline(words,wpm); const timers=[];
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
  // Built for audio from a radio speaker as well as a phone held to a phone:
  //  • Tone: a bank of Goertzel filters (Hann window, 10 ms, 5 ms hop) scans 400–1200 Hz and locks on to the
  //    bin that keeps standing out above the rest of the spectrum, so hiss, CTCSS hum or a squelch burst
  //    can't pull it away. A fixed tone can still be set with setFreq(f, true).
  //  • Level: on/off is decided on tone-to-background contrast (dB), not raw loudness, so volume, AGC and
  //    compression don't matter. Thresholds adapt to the measured on/off levels, with hysteresis.
  //  • Timing: glitch filter for short noise blips and squelch dropouts, speed learned from the marks
  //    (2-cluster) or the gaps, re-decoding the start until locked, and long carriers/lead-in tones ignored.
  constructor(sampleRate, {freq=700, sensitivity=0.68, onText=null, auto=true}={}){
    this.sr=sampleRate; this.sens=sensitivity; this.onText=onText; this.auto=auto;
    this.hop=Math.round(sampleRate*0.005); this.win=this.hop*2; this.blockMs=this.hop/sampleRate*1000;
    this.hann=new Float32Array(this.win).map((_,i)=>0.5-0.5*Math.cos(2*Math.PI*i/(this.win-1)));
    this.scan=[]; for(let f=400; f<=1200; f+=25) this.scan.push(f);
    this.refs=[]; for(let f=300; f<=3000; f+=100) this.refs.push(f);
    const co=f=>2*Math.cos(2*Math.PI*f/sampleRate);
    this.scanC=this.scan.map(co); this.refC=this.refs.map(co);
    this.score=new Float32Array(this.scan.length);
    this.fi=this.nearest(freq); this.freq=this.scan[this.fi];
    this.buf=new Float32Array(0); this.tmp=new Float32Array(this.win);
    this.on=false; this.runMs=0; this.dotMs=1200/18;
    this.onDb=22; this.offDb=3; this.snrDb=0; this.level=0; this.peak=1; this.rmsDb=-100;
    this.ev=[]; this.marks=[]; this.gaps=[]; this.nMarks=0; this.base=''; this.text=''; this.warm=0;
  }
  nearest(f){ let b=0; this.scan.forEach((x,i)=>{ if(Math.abs(x-f)<Math.abs(this.scan[b]-f)) b=i; }); return b; }
  setFreq(f, lock=true){ this.fi=this.nearest(f); this.freq=this.scan[this.fi]; if(lock) this.auto=false; this.score.fill(0); }
  setAuto(a){ this.auto=a; }
  g(x,c){ let s1=0,s2=0; for(let i=0;i<x.length;i++){ const s=x[i]+c*s1-s2; s2=s1; s1=s; } return Math.sqrt(Math.max(0,s1*s1+s2*s2-c*s1*s2)); }
  process(samples){
    const all=new Float32Array(this.buf.length+samples.length); all.set(this.buf); all.set(samples,this.buf.length);
    let i=0; for(; i+this.win<=all.length; i+=this.hop) this.frame(all.subarray(i,i+this.win));
    this.buf=all.slice(i);
  }
  frame(x){
    const w=this.tmp; let e=0; for(let i=0;i<x.length;i++){ w[i]=x[i]*this.hann[i]; e+=x[i]*x[i]; }
    this.rmsDb=10*Math.log10(e/x.length+1e-12);
    // background: median of reference bins away from the tone
    const ref=[]; for(let k=0;k<this.refs.length;k++) if(Math.abs(this.refs[k]-this.freq)>250) ref.push(this.g(w,this.refC[k]));
    ref.sort((a,b)=>a-b); const floor=ref[ref.length>>1]+1e-9;
    let mags;
    if(this.auto){
      mags=this.scanC.map(c=>this.g(w,c)); let b=0; for(let k=1;k<mags.length;k++) if(mags[k]>mags[b]) b=k;
      const c=mags[b]/floor; for(let k=0;k<this.score.length;k++) this.score[k]*=0.998;
      if(c>5) this.score[b]+=Math.min(c,60);
      let best=0; for(let k=1;k<this.score.length;k++) if(this.score[k]>this.score[best]) best=k;
      if(best!==this.fi && this.score[best]>1.5*this.score[this.fi]+20 && Math.abs(best-this.fi)>1){ this.fi=best; this.freq=this.scan[best]; }
      else if(best!==this.fi && Math.abs(best-this.fi)===1 && this.score[best]>1.2*this.score[this.fi]){ this.fi=best; this.freq=this.scan[best]; }
    }
    const m=k=> k<0||k>=this.scan.length?0: mags? mags[k] : this.g(w,this.scanC[k]);
    const mag=Math.max(m(this.fi), m(this.fi-1), m(this.fi+1));
    const db=20*Math.log10(mag/floor);
    this.snrDb=db; this.level=Math.max(0,Math.min(1,db/30));
    if(this.warm<20){ this.warm++; return; }
    // adaptive thresholds with hysteresis on contrast
    const minOn=15-this.sens*9;            // sensitivity 68% → about 9 dB
    const span=Math.max(0,this.onDb-this.offDb);
    const thOn=Math.max(minOn, this.offDb+span*0.5), thOff=Math.max(minOn-4, this.offDb+span*0.3);
    const isOn = this.on ? db>thOff : db>thOn;
    if(isOn) this.onDb+= (db-this.onDb)*0.02; else this.offDb+= (Math.min(db,this.onDb-6)-this.offDb)*0.01;
    this.step(isOn);
  }
  step(isOn){
    if(isOn!==this.on){ this.push(this.on, this.runMs); this.on=isOn; this.runMs=0; }
    this.runMs+=this.blockMs;
    if(this.on && this.runMs>Math.max(1200, 10*this.dotMs)) this.longMark=true;
    if(!this.on && this.ev.length) this.render(this.runMs);
  }
  push(on, d){
    const ev=this.ev, last=ev[ev.length-1];
    if(on && this.longMark){ this.longMark=false; // steady carrier / lead-in tone: not Morse, acts as a word break
      if(last && !last[0]) last[1]=Math.max(last[1], 7*this.dotMs); this._merge=false; return; }
    // glitch filter: very short marks are noise, very short gaps are dropouts inside a mark
    if(on && d<Math.min(22,0.35*this.dotMs)){ if(last&&!last[0]){ last[1]+=d; this._merge=true; } return; }
    if(!on && ev.length && d<Math.min(20,0.35*this.dotMs)){ if(last&&last[0]){ last[1]+=d; this._merge=true; } return; }
    let extended=false;
    if(this._merge && last && last[0]===on){ last[1]+=d; extended=true; }
    else { if(!ev.length && !on){ this._merge=false; return; } ev.push([on,d]); }
    this._merge=false;
    const e=ev[ev.length-1];
    if(on){ if(extended && this.marks.length) this.marks[this.marks.length-1]=e[1]; else { this.marks.push(e[1]); if(this.marks.length>16) this.marks.shift(); this.nMarks++; } this.estimate(); }
    else if(!extended && e[1]<2.2*this.dotMs){ this.gaps.push(e[1]); if(this.gaps.length>24) this.gaps.shift(); }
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
