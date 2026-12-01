// Grid code: a Polybius-square code (row then column, 1-5) with quick codes, numbers and an optional date scramble.
import { MorseDecoder, audioCtx, LEAD_IN } from './morse.js';

export const DEFAULT_KEYWORD = 'HECLA GHOST';
export const DEFAULT_QUICK = [
  {code:'7-1', phrase:"I'm OK"}, {code:'7-2', phrase:'Need help'}, {code:'7-3', phrase:'Switch to CH 1'},
  {code:'7-4', phrase:'Switch to CH 28'}, {code:'7-5', phrase:'Check in next hour'}, {code:'8-1', phrase:'Heading home'},
  {code:'8-2', phrase:'Stay put'}, {code:'9-9', phrase:'Emergency - call 911'}];
export const NUM_MARK = '6-6';
export const SPEEDS = {slow:120, normal:80, fast:60};   // beep length in ms (one unit)
export const TONES = [700, 900, 1100];
// gaps in units: between beeps 1 · between row and column 4 · between letters 8 · between words 14
export const GAP = {beep:1, num:4, letter:8, word:14};

const ALPHA = 'ABCDEFGHIJLMNOPQRSTUVWXYZ'; // no K
export function cleanKeyword(k){ return String(k||'').toUpperCase().replace(/K/g,'C').replace(/[^A-Z]/g,''); }
export function buildGrid(keyword=DEFAULT_KEYWORD, shift=0){
  const out=[]; for(const ch of cleanKeyword(keyword)+ALPHA) if(!out.includes(ch)) out.push(ch);
  const n=((shift%25)+25)%25; return out.slice(n).concat(out.slice(0,n));
}
export function keywordLetters(keyword){ const out=[]; for(const ch of cleanKeyword(keyword)) if(!out.includes(ch)) out.push(ch); return out; }
export const dayShift = (date=new Date()) => date.getDate() % 25;
export function gridFor(settings, date=new Date()){ return buildGrid(settings.keyword, settings.scramble ? dayShift(date) : 0); }
const pairOf = (grid,ch) => { const i=grid.indexOf(ch); return i<0?null:[Math.floor(i/5)+1, i%5+1]; };
const norm = s => String(s||'').toUpperCase().replace(/(\d)[:.](?=\d)/g,'$1').replace(/[’']/g,'').replace(/[^A-Z0-9 ]+/g,' ').replace(/\s+/g,' ').trim();
export const isQuickCode = c => /^[7-9]-[1-9]$/.test(c);

// Encode text → words of tokens. Token: {type:'letter',ch,pair:[r,c]} | {type:'quick',code,phrase,pair} | {type:'num',digits,pairs}
export function encode(text, {grid, quick=[]}){
  let s=' '+norm(text)+' ';
  const qs=quick.filter(q=>norm(q.phrase)).map(q=>({...q,n:norm(q.phrase)})).sort((a,b)=>b.n.length-a.n.length);
  const marks=[];
  for(const q of qs){ let i; while((i=s.indexOf(' '+q.n+' '))>=0){ const id=marks.length; marks.push(q); s=s.slice(0,i)+' \u0001'+id+'\u0001 '+s.slice(i+q.n.length+2); } }
  const words=[];
  for(const w of s.trim().split(' ').filter(Boolean)){
    const m=w.match(/^\u0001(\d+)\u0001$/);
    if(m){ const q=marks[+m[1]]; words.push([{type:'quick',code:q.code,phrase:q.phrase,pair:q.code.split('-').map(Number)}]); continue; }
    for(const part of w.match(/[A-Z]+|\d+/g)||[]){
      if(/^\d/.test(part)){ const d=part.length%2?'0'+part:part; const pairs=[]; for(let i=0;i<d.length;i+=2) pairs.push([+d[i],+d[i+1]]);
        words.push([{type:'num',digits:part,pairs}]); }
      else words.push([...part].map(ch0=>{ const ch=ch0==='K'?'C':ch0; return {type:'letter',ch,pair:pairOf(grid,ch)}; }));
    }
  }
  return words;
}
// flat list of numbers per word, used for beeps and text
export function wordsToNumbers(words){ return words.map(w=>{ const out=[]; for(const t of w){ if(t.type==='num'){ out.push(6,6); t.pairs.forEach(p=>out.push(...p)); } else out.push(...t.pair); } return out; }); }
export function toText(words){
  return words.map(w=>w.map(t=> t.type==='num' ? [NUM_MARK,...t.pairs.map(p=>p.join('-'))].join(' ') : t.pair.join('-')).join(' ')).join(' // ');
}
export const HINT = 'Grid code · decode in GMRS Helper: jhaggsff35.github.io/gmrs-helper/#/grid/text';
// Parse pasted text → words of numbers. Accepts 1-1, 1.1, 11, "1 1"; words split by // (or a lone /). Lines with letters are ignored.
export function parseText(text){
  const lines=String(text||'').split(/\r?\n/).filter(l=>!/[A-Za-z]/.test(l));
  const words=[];
  for(const chunk of lines.join(' // ').split(/\/\/|(?:^|\s)\/(?:\s|$)|\|/)){
    const nums=[]; const re=/(\d)\s*[-.·:]?\s*(\d)/g; let m; while((m=re.exec(chunk))) nums.push(+m[1],+m[2]);
    if(nums.length) words.push(nums);
  }
  return words;
}
// Decode words of numbers → {text, words:[[{type,label,pair,ok}]]}
export function decodeNumbers(numWords, {grid, quick=[]}){
  const out=[]; const words=[];
  for(const nums of numWords){
    const toks=[]; let i=0;
    while(i<nums.length){
      const r=nums[i], c=nums[i+1];
      if(c===undefined){ toks.push({type:'bad',label:'?',pair:[r]}); break; }
      if(r===6 && c===6){ // numbers follow until end of word
        let d=''; i+=2; const pairs=[]; while(i+1<nums.length){ d+=String(nums[i]%10)+String(nums[i+1]%10); pairs.push([nums[i],nums[i+1]]); i+=2; }
        if(i<nums.length){ d+=String(nums[i]%10); i++; }
        toks.push({type:'num',label:fmtDigits(d),pair:[6,6],pairs}); continue; }
      const code=`${r}-${c}`;
      if(isQuickCode(code)){ const q=quick.find(x=>x.code===code); toks.push({type:'quick',label:q?q.phrase:`[${code}]`,pair:[r,c],ok:!!q}); }
      else if(r>=1&&r<=5&&c>=1&&c<=5) toks.push({type:'letter',label:grid[(r-1)*5+(c-1)],pair:[r,c],ok:true});
      else toks.push({type:'bad',label:'?',pair:[r,c]});
      i+=2;
    }
    words.push(toks);
    // letters join into a word; quick phrases and numbers stand alone
    let w='', parts=[]; for(const t of toks){ if(t.type==='letter'||t.type==='bad') w+=t.label; else { if(w){parts.push(w); w='';} parts.push(t.label); } } if(w) parts.push(w);
    out.push(parts.join(' '));
  }
  return {text: out.join(' ').trim(), words};
}
export function fmtDigits(d){
  if(d.length===4 && +d.slice(0,2)<24 && +d.slice(2)<60) return d.slice(0,2)+':'+d.slice(2);
  return d.length>1 && d[0]==='0' ? d.slice(1) : d;
}
export const decodeText = (text, opts) => decodeNumbers(parseText(text), opts);

// ---------------------------------------------------------------- settings (localStorage)
const KEY='gmrs-gridcode';
export function loadSettings(){
  let s={}; try{ s=JSON.parse(localStorage.getItem(KEY)||'{}'); }catch{}
  return {keyword:DEFAULT_KEYWORD, scramble:false, speed:'normal', tone:700, radio:false, hint:false,
    quick:DEFAULT_QUICK.map(q=>({...q})), checkin:{code:'7-1', via:'both'}, ...s};
}
export function saveSettings(s){ localStorage.setItem(KEY, JSON.stringify(s)); }

// ---------------------------------------------------------------- audio
export function timeline(numWords, unitMs){ // [[on, ms]]
  const tl=[];
  numWords.forEach((nums,wi)=>{ nums.forEach((n,ni)=>{ const beeps=n===0?10:n; for(let b=0;b<beeps;b++){ tl.push([true,unitMs]); if(b<beeps-1) tl.push([false,unitMs*GAP.beep]); }
      if(ni<nums.length-1) tl.push([false, unitMs*(ni%2===0?GAP.num:GAP.letter)]); });
    if(wi<numWords.length-1) tl.push([false, unitMs*GAP.word]); });
  return tl;
}
export const unitFor = s => s.radio ? Math.max(SPEEDS[s.speed]||80, 100) : (SPEEDS[s.speed]||80);
let stopFn=null;
export function stop(){ if(stopFn){ stopFn(); stopFn=null; } }
export function playBeeps(numWords, {unitMs=80, freq=700, leadIn=false, onBeep=null, onDone=null}={}){
  stop();
  const ctx=audioCtx(); const osc=ctx.createOscillator(); const g=ctx.createGain();
  osc.frequency.value=freq; osc.type='sine'; g.gain.value=0; osc.connect(g).connect(ctx.destination);
  let t=ctx.currentTime+0.08; const t0=t; const timers=[];
  if(leadIn){ osc.frequency.setValueAtTime(LEAD_IN.hz,t); g.gain.setValueAtTime(0,t); g.gain.linearRampToValueAtTime(0.28,t+0.005); g.gain.setValueAtTime(0.28,t+LEAD_IN.tone-0.005); g.gain.linearRampToValueAtTime(0,t+LEAD_IN.tone);
    osc.frequency.setValueAtTime(freq,t+LEAD_IN.tone+0.01); t+=LEAD_IN.tone+LEAD_IN.gap; }
  for(const [on,ms] of timeline(numWords,unitMs)){ const d=ms/1000;
    if(on){ g.gain.setValueAtTime(0,t); g.gain.linearRampToValueAtTime(0.35,t+0.004); g.gain.setValueAtTime(0.35,t+d-0.004); g.gain.linearRampToValueAtTime(0,t+d);
      if(onBeep){ timers.push(setTimeout(()=>onBeep(true),(t-t0+0.08)*1000)); timers.push(setTimeout(()=>onBeep(false),(t-t0+0.08+d)*1000)); } }
    t+=d; }
  osc.start(t0); osc.stop(t+0.05);
  return new Promise(res=>{ const done=setTimeout(()=>{ stopFn=null; onDone&&onDone(); res(); }, (t-t0+0.1)*1000);
    stopFn=()=>{ try{osc.stop();}catch{} timers.forEach(clearTimeout); clearTimeout(done); onBeep&&onBeep(false); onDone&&onDone(); res(); }; });
}
export function beepOnce(freq=700, ms=70){ const ctx=audioCtx(); const o=ctx.createOscillator(), g=ctx.createGain(); o.frequency.value=freq; g.gain.value=0; o.connect(g).connect(ctx.destination);
  const t=ctx.currentTime+0.005; g.gain.linearRampToValueAtTime(0.35,t+0.004); g.gain.setValueAtTime(0.35,t+ms/1000-0.004); g.gain.linearRampToValueAtTime(0,t+ms/1000); o.start(t); o.stop(t+ms/1000+0.02); }

// ---------------------------------------------------------------- beep counting (shared by the tone listener and the tap pad)
// Feed marks (beeps) and gaps in ms; learns the beep unit from the beeps themselves.
export class BeepCounter {
  constructor({onChange=null, unitMs=null}={}){ this.onChange=onChange; this.fixedUnit=unitMs; this.unit=unitMs||80; this.marks=[]; this.gaps=[];
    this.words=[]; this.cur=[]; this.count=0; }
  mark(ms){ this.marks.push(ms); if(this.marks.length>16) this.marks.shift();
    if(!this.fixedUnit){ const s=this.marks.slice().sort((a,b)=>a-b); const med=s[s.length>>1]; this.unit=Math.max(30,Math.min(400,med)); }
    this.count++; this.emit(); }
  // classify a gap; final=true when the gap is still running (used to close numbers/words in time)
  gap(ms, final=false){
    if(!this.count && !this.cur.length) return;
    // learn: short in-number gaps are about one unit too
    if(!final && ms<2.5*this.unit){ this.gaps.push(ms); if(this.gaps.length>16) this.gaps.shift(); }
    const u=this.unitFromGaps();
    if(ms>=11*u){ this.closeNumber(); this.closeWord(); }
    else if(ms>=2.5*u){ this.closeNumber(); }
    this.emit();
  }
  unitFromGaps(){ if(this.gaps.length<3) return this.unit; const s=this.gaps.slice().sort((a,b)=>a-b); return Math.max(this.unit*0.7, Math.min(this.unit*1.6, s[s.length>>1])); }
  closeNumber(){ if(this.count){ this.cur.push(this.count===10?0:this.count); this.count=0; } }
  closeWord(){ this.closeNumber(); if(this.cur.length){ this.words.push(this.cur); this.cur=[]; } }
  all(){ const w=this.words.slice(); if(this.cur.length) w.push(this.cur.slice()); return w; }
  emit(){ this.onChange&&this.onChange(this); }
  clear(){ this.words=[]; this.cur=[]; this.count=0; this.emit(); }
  undo(){ if(this.count) this.count=0; else if(this.cur.length) this.cur.pop(); else if(this.words.length){ this.cur=this.words.pop(); this.cur.pop(); } this.emit(); }
  space(){ this.closeWord(); this.emit(); }
}

// Tone listener: Morse tone-lock (auto tone 400–1200 Hz, contrast threshold, hysteresis, lead-in rejection) + beep counting.
export class GridDecoder extends MorseDecoder {
  constructor(sampleRate, opts={}){ super(sampleRate, opts); this.counter=new BeepCounter({onChange:opts.onChange}); this.dotMs=80; this.pend=0; this.closed=0; this.lastWasMark=false; }
  push(on, d){
    const c=this.counter, u=c.unit;
    if(!on){ this.pend+=d; return; }                       // gap ended: hold it until we know the next beep is real
    if(this.longMark){ this.longMark=false; c.gap(100000); this.pend=0; this.lastWasMark=false; return; } // lead-in / carrier
    if(d<Math.min(22,0.35*u)){ this.pend+=d; return; }      // noise blip: part of the gap
    if(this.lastWasMark && this.pend>0 && this.pend<Math.min(20,0.3*u)){ c.marks[c.marks.length-1]+=this.pend+d; this.pend=0; return; } // dropout inside a beep
    if(this.pend>0) c.gap(this.pend);
    this.pend=0; c.mark(d); this.dotMs=c.unit; this.lastWasMark=true; this.closed=0;
  }
  step(isOn){
    super.step(isOn);
    if(!this.on && this.lastWasMark){ const run=this.pend+this.runMs, u=this.counter.unitFromGaps();
      if(run>=11*u && this.closed<2){ this.counter.gap(run,true); this.closed=2; }
      else if(run>=2.5*u && this.closed<1){ this.counter.gap(run,true); this.closed=1; } }
  }
  render(){}
  get unit(){ return this.counter.unit; }
}
