// GMRS Helper 1.1 features: Reference hub, Morse, comms plan, quick comms, check log + offline map,
// gear checklist, printable channel card, share-with-group (.gmrs) and data migrations.
import * as M from './morse.js';
import { installGrid } from './gridui.js';

// ---------------------------------------------------------------- migrations
const OLD_UV32_IMG = 'manuals/seed-baofeng-uv-32/82595bd7-ce99-58c8-a639-3d0de5d6687e.img';
const CH8_RADIOS = ['seed-baofeng-uv-5r','seed-baofeng-uv-5r-mini','seed-baofeng-uv-32','seed-wouxun-kg-uv9px'];
export const MIGRATIONS = [{
  id: 'ch8-110.9-2026-11-27',
  // Channel 8 "8 RPT" now transmits CTCSS 110.9. Only touch channel 8 if it still has the old bundled values.
  async run({db, L, SEED_VERSION}){
    const seed = await (await fetch('seed/data.gmrs.json')).json();
    const radios = await db.all('radios'); let patched=0, kept=0;
    for(const sr of seed.radios.filter(r=>CH8_RADIOS.includes(r.uuid))){
      const r = radios.find(x=>x.uuid===sr.uuid) || radios.find(x=>L.normName(x.name)===L.normName(sr.name)); if(!r) continue;
      const chans = await db.byIndex('channels','radioUuid',r.uuid);
      const c = chans.find(x=>x.location===8 && x.frequencyMhz!=null && Math.abs(x.frequencyMhz-462.725)<1e-6);
      if(c){
        const oldBundled = L.normName(c.name)==='8 rpt' && !(c.toneMode||'').trim() && ['','88.5'].includes((c.txToneHz||'').trim()) && (c.duplex||'').trim()==='+';
        if(oldBundled){ c.toneMode='Tone'; c.txToneHz='110.9'; await db.put('channels', c); patched++; } else kept++;
      }
      // attach the updated CHIRP files; drop the superseded bundled UV-32 image entry
      const mans = await db.byIndex('manuals','radioUuid',r.uuid);
      for(const m of mans){ if(m.storedPath===OLD_UV32_IMG && !(await db.get('files', m.storedPath))) await db.del('manuals', m.uuid); }
      for(const bm of sr.manuals.filter(m=>/\.(csv|img)$/i.test(m.storedPath))){
        if(!mans.some(m=>m.uuid===bm.uuid)) await db.put('manuals', {...bm, radioUuid:r.uuid, createdAt:Date.now()});
      }
    }
    await db.setMeta('seedVersion', SEED_VERSION);
    if(!patched && !kept) return '';
    return `Updated: CH 8 “8 RPT” now transmits tone 110.9 on ${patched} radio${patched===1?'':'s'}.` + (kept?` ${kept} radio${kept===1?'':'s'} kept your own CH 8 settings.`:'') + ' Updated CHIRP files are on each radio’s page.';
  }
},{
  id: 'ch6-110.9-2026-12-02',
  // Channel 6 "6 RPT" now transmits CTCSS 110.9 (same as CH 8). Only touch channel 6 if it still has the old bundled values.
  async run({db, L, SEED_VERSION}){
    const seed = await (await fetch('seed/data.gmrs.json')).json();
    const radios = await db.all('radios'); let patched=0, kept=0;
    for(const sr of seed.radios.filter(r=>CH8_RADIOS.includes(r.uuid))){
      const r = radios.find(x=>x.uuid===sr.uuid) || radios.find(x=>L.normName(x.name)===L.normName(sr.name)); if(!r) continue;
      const chans = await db.byIndex('channels','radioUuid',r.uuid);
      const c = chans.find(x=>x.location===6 && x.frequencyMhz!=null && Math.abs(x.frequencyMhz-462.675)<1e-6);
      if(c){
        const oldBundled = L.normName(c.name)==='6 rpt' && !(c.toneMode||'').trim() && ['','88.5'].includes((c.txToneHz||'').trim()) && (c.duplex||'').trim()==='+';
        if(oldBundled){ c.toneMode='Tone'; c.txToneHz='110.9'; await db.put('channels', c); patched++; } else kept++;
      }
      // Refresh the CHIRP file names on each radio’s page so the download shows the updated files.
      const mans = await db.byIndex('manuals','radioUuid',r.uuid);
      for(const bm of sr.manuals.filter(m=>/\.(csv|img)$/i.test(m.storedPath))){
        const ex = mans.find(m=>m.uuid===bm.uuid) || mans.find(m=>m.storedPath===bm.storedPath);
        if(ex){ await db.put('manuals', {...ex, displayName:bm.displayName, storedPath:bm.storedPath, mimeType:bm.mimeType, sizeBytes:bm.sizeBytes||ex.sizeBytes||0}); }
        else { await db.put('manuals', {...bm, radioUuid:r.uuid, createdAt:Date.now()}); }
      }
    }
    await db.setMeta('seedVersion', SEED_VERSION);
    if(!patched) return '';
    return `Updated: CH 6 “6 RPT” now transmits tone 110.9 on ${patched} radio${patched===1?'':'s'}.` + (kept?` ${kept} radio${kept===1?'':'s'} kept your own CH 6 settings.`:'') + ' Updated CHIRP files are on each radio’s page.';
  }
}];

// ---------------------------------------------------------------- defaults & helpers
const TZS = {'America/New_York':'ET','America/Chicago':'CT','America/Denver':'MT','America/Phoenix':'MST','America/Los_Angeles':'PT','America/Anchorage':'AKT','Pacific/Honolulu':'HT'};
export const DEFAULT_PLAN = {
  tiers:[
    {role:'Primary',   ch:8,  name:'8 RPT',   desc:'GMRS 22 repeater', out:'462.725', in:'467.725', tone:'TX tone 110.9 · RX no tone', short:'TX 110.9'},
    {role:'Secondary', ch:1,  name:'PRIM RP', desc:'GMRS 15 repeater', out:'462.550', in:'467.550', tone:'No tone', short:'no tone'},
    {role:'Tertiary',  ch:28, name:'GMRS 20', desc:'Radio-to-radio simplex · no repeater', out:'462.675', in:'', tone:'No tone', short:'no tone', suggested:true}],
  tries:2, window:{start:0,end:5}, fallback:['08:00','12:00','18:00','21:00'], tz:'America/New_York', emergency:'GMRS 20 · 462.675'
};
const DEFAULT_GEAR = ['Radios charged','Spare batteries','Antennas','Programming cable','CHIRP files current','Earpieces','Car chargers','Printed channel card'];
const SIGNALS = {5:'Full quieting',3:'Scratchy',1:'No copy'};
const SIGCOLOR = {5:'#F5A524',3:'#E3C48A',1:'#EF9A9A'};
const ICON = {
  table:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 9v11M14 9v11"/>',
  wave:'<path d="M3 12c2-5 4-5 6 0s4 5 6 0 4-5 6 0"/>',
  warn:'<path d="M12 4.2 21 19.5H3L12 4.2z"/><path d="M12 9.5v5"/><circle cx="12" cy="16.6" r=".75" fill="currentColor" stroke="none"/>',
  morse:'<circle cx="4" cy="12" r="1.7" fill="currentColor" stroke="none"/><rect x="8" y="10.4" width="7" height="3.2" rx="1.2" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.7" fill="currentColor" stroke="none"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.6" r=".8" fill="currentColor" stroke="none"/>',
  plan:'<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  log:'<path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  gridc:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
  map:'<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>',
  gear:'<path d="M4 6h16M4 12h16M4 18h10"/><path d="m16 17 2 2 3-4"/>',
  card:'<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h6M7 14h10"/>',
  share:'<path d="M12 3v12"/><path d="m7 8 5-5 5 5"/><path d="M5 13v7h14v-7"/>'
};
const svg = (k,cls='') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;
const chev = '<svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 5 7 7-7 7"/></svg>';

let C; // context from app.js
let timers=[]; const later=(fn,ms)=>{ const t=setInterval(fn,ms); timers.push(t); return t; };
window.addEventListener('hashchange', ()=>{ timers.forEach(clearInterval); timers=[]; M.stop(); stopMic(); releaseWake(); });

async function getPlan(){ return (await C.db.getMeta('commsPlan')) || structuredClone(DEFAULT_PLAN); }
async function getGear(){ return (await C.db.getMeta('gear')) || {items:DEFAULT_GEAR.map((n,i)=>({id:'g'+i,name:n,done:false})), lastCompleted:null}; }
async function getLog(){ return (await C.db.getMeta('checkLog')) || []; }
async function getCallsign(){ const cs=await C.db.getMeta('callsign'); if(cs) return cs; const r=(await C.db.all('radios')).find(x=>x.callsign); return r?.callsign||''; }
const tzAbbr = tz => TZS[tz]||tz;
function tzParts(tz, d=new Date()){ const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:tz,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(d).map(x=>[x.type,x.value])); return {h:+p.hour,m:+p.minute,s:+p.second}; }
function fmt12(hhmm){ const [h,m]=hhmm.split(':').map(Number); return `${((h+11)%12)+1}:${String(m).padStart(2,'0')} ${h<12?'AM':'PM'}`; }
function short12(hhmm){ const [h,m]=hhmm.split(':').map(Number); return `${((h+11)%12)+1}${m?':'+String(m).padStart(2,'0'):''}${h<12?'a':'p'}`; }
function fmtWhen(ts, tz='America/New_York'){
  const d=new Date(ts), now=new Date(); const day=x=>new Intl.DateTimeFormat('en-CA',{timeZone:tz}).format(x);
  const t=new Intl.DateTimeFormat('en-US',{timeZone:tz,hour:'numeric',minute:'2-digit'}).format(d);
  const y=new Date(now-86400000);
  const pre = day(d)===day(now)?'Today': day(d)===day(y)?'Yesterday': new Intl.DateTimeFormat('en-US',{timeZone:tz,month:'short',day:'numeric'}).format(d);
  return `${pre}, ${t} ${tzAbbr(tz)}`;
}
function fmtFull(ts,tz='America/New_York'){ return new Intl.DateTimeFormat('en-US',{timeZone:tz,weekday:'short',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(ts))+' '+tzAbbr(tz); }
export function nextCheckins(plan, d=new Date()){
  const {h,m,s}=tzParts(plan.tz,d); const {start,end}=plan.window; const nowS=h*3600+m*60+s;
  let open=false, hourly;
  if(m>=start && m<end){ open=true; hourly=(end-m)*60-s; } else hourly = (m<start? (start-m)*60 : (60-m+start)*60) - s;
  const fb = plan.fallback.map(t=>{ const [H,Mi]=t.split(':').map(Number); let diff=H*3600+Mi*60-nowS; if(diff<=0) diff+=86400; return {t,diff}; }).sort((a,b)=>a.diff-b.diff);
  return {open, hourly, nextFallback: fb[0]||null};
}
const mmss = sec => { sec=Math.max(0,Math.round(sec)); const h=Math.floor(sec/3600), m=Math.floor(sec%3600/60), s=sec%60; return (h?h+':'+String(m).padStart(2,'0'):String(m))+':'+String(s).padStart(2,'0'); };
let wake=null; async function keepAwake(){ try{ wake=await navigator.wakeLock?.request('screen'); }catch{} } function releaseWake(){ try{ wake?.release(); }catch{} wake=null; }

// ---------------------------------------------------------------- install routes
export function install(ctx){
  C=ctx; const {setChrome, $, esc, toast} = ctx;
  const route=(re,fn)=>ctx.route(re, async m=>{ timers.forEach(clearInterval); timers=[]; M.stop(); stopMic(); releaseWake(); return fn(m); });
  installGrid({...ctx, route});
  const page = (html) => { C.view.innerHTML = html; };

  // ---------- Reference landing (01)
  route(/^\/reference$/, async()=>{
    setChrome({title:'Reference', tab:'reference'});
    const used = await usedTones();
    const cs = await getCallsign();
    const item=(href,ic,title,body)=>`<a class="card hub" href="${href}"><span class="hubic">${svg(ic)}</span><span class="grow"><h2>${title}</h2><span class="muted">${body}</span></span>${chev}</a>`;
    page(`<p class="muted" style="margin:0 2px 12px">Quick lookup for channels, tones, Morse, emergency frequencies, and the basic rules. Nothing here needs a signal.</p>
      ${item('#/ref/channels','table','GMRS channels','Channels 1–22 with frequencies and power limits, plus repeater pairs 15R–22R.')}
      ${item('#/ref/tones','wave','Tones',`CTCSS and DCS lists. Marked as used: ${used.map(t=>`<span class="tonepill">${t}</span>`).join(' ')}`)}
      ${item('#/ref/emergency','warn','Emergency frequencies','GMRS/FRS, MURS, CB, ham calling, marine, and NOAA — marked by license.')}
      ${item('#/ref/morse','morse','Morse code','A–Z, 0–9 and prosigns, with tap-to-hear and listen-to-text.')}
      ${item('#/grid','gridc','Grid code','Row-and-column beep code (HECLA GHOST grid) — send, listen, tap, or text.')}
      ${item('#/ref/rules','info','Rules and tips',`ID every 15 minutes. Call sign ${esc(cs||'<CALLSIGN>')}.`)}
      <h3 class="sect">Field tools</h3>
      ${item('#/comms','plan','Comms plan','Primary CH 8, secondary CH 1, tertiary CH 28 and check-in times.')}
      ${item('#/checklog','log','Radio check log','Log who heard whom, on what channel, how well — with location.')}
      ${item('#/map','map','Coverage map','Check-log pins on a map you can save for offline use.')}
      ${item('#/gear','gear','Gear checklist','Tick these off before a trip or a storm.')}
      ${item('#/card','card','Print channel card','Wallet card and radio sticker with the comms plan.')}
      ${item('#/share','share','Share with group','Send or import a .gmrs update file — no server.')}`);
  });
  async function usedTones(){
    const plan=await getPlan(); const set=new Set();
    plan.tiers.forEach(t=>{ (t.tone.match(/\d{2,3}\.\d/g)||[]).forEach(x=>set.add(x)); });
    const cnt={}; for(const c of await C.db.all('channels')) if(/^(Tone|TSQL)$/i.test(c.toneMode||'') && c.txToneHz) cnt[c.txToneHz]=(cnt[c.txToneHz]||0)+1;
    const top=Object.entries(cnt).sort((a,b)=>b[1]-a[1])[0]; if(top) set.add(top[0]);
    return [...set];
  }

  // ---------- GMRS channels (02)
  route(/^\/ref\/channels$/, async()=>{
    setChrome({title:'GMRS channels', back:'#/reference', tab:'reference'});
    const g=C.L.GMRS;
    page(`<p class="muted small" style="margin:0 2px 10px">FCC Part 95E · 1–7: 5 W · 8–14: 0.5 W simplex · 15–22: 50 W or repeater output.</p>
     <div class="card" style="padding:6px 10px"><h3 style="margin:8px 4px">Channels 1–22</h3><table class="ref"><tr><th>Ch</th><th>MHz</th><th>Max W</th><th>BW</th><th>Use</th></tr>
      ${g.filter(x=>!x.number.endsWith('R')).map(x=>`<tr><td><b>${x.number}</b></td><td class="acc">${x.f.toFixed(4)}</td><td>${x.w}</td><td>${x.bw}</td><td class="small">${x.kind.replace('repeater output','output')}</td></tr>`).join('')}</table></div>
     <div class="card" style="padding:6px 10px"><h3 style="margin:8px 4px">Repeater pairs 15R–22R <span class="muted small">+5 MHz offset</span></h3>
      <table class="ref"><tr><th>Ch</th><th>Input → output</th></tr>${g.filter(x=>x.number.endsWith('R')).map(x=>`<tr><td><b>${x.number}</b></td><td class="acc">${x.f.toFixed(4)} → ${(x.f-5).toFixed(4)}</td></tr>`).join('')}</table></div>`);
  });

  // ---------- Tones
  route(/^\/ref\/tones$/, async()=>{
    setChrome({title:'Tones', back:'#/reference', tab:'reference'});
    const used=await usedTones();
    page(`<div class="card"><h3>CTCSS tones (Hz)</h3><div class="muted small" style="margin-bottom:8px">Highlighted: used in your comms plan or channels.</div><div class="tones">${C.L.CTCSS.map(t=>`<span class="${used.includes(t)?'used':''}">${t}</span>`).join('')}</div></div>
      <div class="card"><h3>DCS codes</h3><div class="tones">${C.L.DCS.map(t=>`<span>${t}</span>`).join('')}</div></div>`);
  });

  // ---------- Emergency frequencies (05)
  route(/^\/ref\/emergency$/, async()=>{
    setChrome({title:'Emergency frequencies', back:'#/reference', tab:'reference'});
    const B={gmrs:['GMRS license','b-gmrs'],ham:['Ham license','b-ham'],free:['License-free','b-free'],rx:['Receive only','b-rx']};
    const badge=k=>`<span class="lic ${B[k][1]}">${B[k][0]}</span>`;
    const tag=t=>`<span class="lic b-note">${t}</span>`;
    const E=[
      ['GMRS / FRS channel 20','462.675 MHz',[badge('gmrs'),tag('FRS: license-free')],'De facto emergency and travel channel. 141.3 Hz CTCSS is common for REACT and emergency monitors, but not universal.'],
      ['GMRS ch 1 / FRS 1 calling','462.5625 MHz',[badge('gmrs'),tag('FRS: license-free')],'Common calling channel; FRS 1 is the same frequency at FRS limits.'],
      ['MURS','151.820 · 151.880 · 151.940 · 154.570 · 154.600',[badge('free')],'151.940 is often cited for calling. License-free (Part 95) on a MURS radio.'],
      ['CB channel 9 & 19','Ch 9 27.065 AM · Ch 19 27.185',[badge('free')],'Ch 9 is the CB emergency channel (AM). Ch 19 is the common highway channel.'],
      ['Ham national simplex calling','2 m 146.520 · 70 cm 446.000',[badge('ham')],'Technician class includes both bands. ID with your amateur call sign.'],
      ['Marine VHF channel 16','156.800 MHz',[badge('rx'),tag('Shipboard TX only')],'Distress and calling. TX is shipboard only, not land, GMRS, or ham.'],
      ['NOAA Weather Radio','162.400 · 162.425 · 162.450 · 162.475 · 162.500 · 162.525 · 162.550',[badge('rx')],'Continuous weather and hazard broadcasts.'],
      ['Public safety','Local — check RadioReference',[badge('rx')],'Police, fire, and EMS are local. Do not transmit.'],
    ];
    page(`<p class="muted small" style="margin:0 2px 8px">Labels show which license you need to transmit. A field reminder, not legal advice.</p>
      <div class="row" style="margin-bottom:10px;gap:6px">${badge('gmrs')}${badge('ham')}${badge('free')}${badge('rx')}</div>
      ${E.map(([t,f,b,n])=>`<div class="card"><h2>${t}</h2><div class="acc" style="font-weight:600;margin:2px 0 6px">${f}</div><div class="row" style="gap:6px">${b.join('')}</div><p class="small muted" style="margin:8px 0 0">${n}</p></div>`).join('')}`);
  });

  // ---------- Morse reference (03)
  route(/^\/ref\/morse$/, async()=>{
    setChrome({title:'Morse code', back:'#/reference', tab:'reference', actions:`<a class="toplink" href="#/ref/decode">Listen &amp; decode</a>`});
    const cs=await getCallsign(); let radioMode=!!(await C.db.getMeta('morseRadio'));
    const cell=(k,code)=>`<button class="mcell" data-k="${k}"><b>${k}</b><span class="mcode">${M.pretty(code)}</span><span class="mplay">▶</span></button>`;
    page(`<div class="card"><label class="f" style="margin-top:0">Text to Morse</label><input id="mt" value="CQ DE ${esc(cs||'<CALLSIGN>')}" autocapitalize="characters">
      <div id="mout" class="mout"></div>
      <label class="row small" style="margin-top:8px;gap:8px"><input type="checkbox" id="mradio" style="width:auto" ${radioMode?'checked':''}> Sending over a radio (lead-in tone for VOX, 15 WPM)</label>
      <div class="row" style="margin-top:8px"><label class="small muted">Speed <select id="wpm" style="width:auto;padding:6px">${[5,10,13,15,18,20,25].map(w=>`<option ${w===(radioMode?15:18)?'selected':''}>${w}</option>`).join('')}</select> WPM</label><span class="grow"></span>
      <button class="btn primary small" id="mplay">▶ Play</button><button class="btn small" id="mflash">Flashlight</button></div>
      <div class="muted small" id="mnote"></div></div>
      <div class="mgrid">${Object.keys(M.MORSE).filter(k=>/[A-Z]/.test(k)).map(k=>cell(k,M.MORSE[k])).join('')}</div>
      <div class="mgrid" style="margin-top:8px">${'0123456789'.split('').map(k=>cell(k,M.MORSE[k])).join('')}</div>
      <h3 class="sect">Prosigns</h3><div class="mgrid two">${Object.entries(M.PROSIGNS).map(([k,v])=>cell(k,v)).join('')}</div>
      <div id="flash" hidden></div>`);
    const upd=()=>{ const t=$('#mt').value; const w=M.textToCode(t);
      $('#mout').innerHTML = w.map(x=>x.map(M.pretty).join('  ')).join('   /   ') || '—';
      $('#mnote').textContent = /<[^>]+>/.test(t) ? 'Placeholders like <CALLSIGN> are skipped. Set your call sign in Rules and tips.' : ''; };
    upd(); $('#mt').oninput=upd;
    const wpm=()=>Number($('#wpm').value);
    $('#mradio').onchange=async()=>{ radioMode=$('#mradio').checked; await C.db.setMeta('morseRadio',radioMode); $('#wpm').value=radioMode?15:18; };
    $('#mplay').onclick=()=>M.play(M.textToCode($('#mt').value),{wpm:wpm(), leadIn:radioMode});
    $('#mflash').onclick=async()=>{ const f=$('#flash'); f.hidden=false; f.onclick=()=>{ M.stop(); f.hidden=true; };
      await M.play(M.textToCode($('#mt').value),{wpm:Math.min(wpm(),10), onSym:on=>f.classList.toggle('on',on)}); f.hidden=true; };
    C.view.querySelectorAll('.mcell').forEach(b=>b.onclick=()=>{ const k=b.dataset.k; const code=M.PROSIGNS[k]&&k.length>1?M.PROSIGNS[k]:M.MORSE[k]; M.play([[code]],{wpm:wpm()}); });
  });

  // ---------- Listen and decode (04)
  route(/^\/ref\/decode$/, async()=>{
    setChrome({title:'Listen and decode', back:'#/ref/morse', tab:'reference'});
    page(`<div class="card"><div class="row"><span id="lstate" class="pill">Not listening</span><span class="grow"></span><button class="btn primary small" id="lgo">🎙 Start listening</button></div>
      <div class="grid2" style="margin-top:10px"><div class="stat"><b id="ltone">—</b><span>Tone heard</span></div><div class="stat"><b id="lwpm">—</b><span>Estimated speed</span></div></div>
      <div class="lmrow"><span class="lamp" id="llamp"></span><span class="small grow">Tone strength <b id="lsnr">—</b></span></div>
      <div class="meter"><i id="lmeter"></i></div>
      <div class="lmrow" style="margin-top:8px"><span class="small grow">Mic level <b id="lrms">—</b></span></div>
      <div class="meter thin"><i id="lvol"></i></div>
      <div class="muted small" style="margin-top:6px" id="lhint"></div></div>
      <div class="card"><h3>Decoded text</h3><div id="ltext" class="decoded">…</div>
      <label class="f">Sensitivity <span id="lsensv">68%</span></label><input type="range" id="lsens" min="10" max="95" value="68" style="padding:0">
      <div class="btns"><button class="btn chipbtn on" id="lauto">Auto tone</button><button class="btn chipbtn" id="llock">Lock this tone</button></div>
      <div class="btns"><button class="btn" id="lclear">Clear</button><button class="btn" id="lcopy">Copy</button></div>
      <p class="muted small">Hold the phone 5–30 cm from the radio speaker with the volume about half way. The lamp should flash with each dot and dash. Auto tone finds tones from 400–1200 Hz; speed is learned in the first few letters. Your iPhone will ask for microphone permission; audio never leaves the phone.</p>
      <p class="muted small" id="lproc"></p></div>`);
    const sens=()=>Number($('#lsens').value)/100;
    $('#lsens').oninput=()=>{ $('#lsensv').textContent=$('#lsens').value+'%'; if(mic.dec) mic.dec.sens=sens(); };
    $('#lauto').onclick=()=>{ mic.dec?.setAuto(true); $('#lauto').classList.add('on'); $('#llock').classList.remove('on'); };
    $('#llock').onclick=()=>{ if(!mic.dec){ toast('Start listening first'); return; } mic.dec.setFreq(mic.dec.freq,true); $('#llock').classList.add('on'); $('#lauto').classList.remove('on'); toast('Locked to '+mic.dec.freq+' Hz'); };
    $('#lclear').onclick=()=>{ mic.dec?.clear(); $('#ltext').textContent='…'; };
    $('#lcopy').onclick=async()=>{ try{ await navigator.clipboard.writeText($('#ltext').textContent); toast('Copied'); }catch{ toast('Copy not allowed here'); } };
    $('#lgo').onclick=async()=>{
      if(mic.stream){ stopMic(); $('#lgo').textContent='🎙 Start listening'; $('#lstate').textContent='Not listening'; $('#lstate').classList.remove('live'); $('#llamp').classList.remove('on'); return; }
      try{ await startMic({sens:sens(), auto:$('#lauto').classList.contains('on'), onText:t=>{ $('#ltext').textContent=t||'…'; },
            onStat:d=>{ const el=document.getElementById('ltone'); if(!el) return;
              el.textContent=d.freq+' Hz'+(d.auto?'':' 🔒'); $('#lwpm').textContent=d.wpm+' WPM';
              $('#lsnr').textContent=Math.max(0,Math.round(d.snr))+' dB'; $('#lmeter').style.width=Math.min(100,Math.max(0,d.snr/30*100))+'%';
              $('#lrms').textContent=Math.round(d.rms)+' dB'; $('#lvol').style.width=Math.min(100,Math.max(0,(d.rms+70)/60*100))+'%';
              $('#llamp').classList.toggle('on',d.on);
              $('#lhint').textContent = d.rms<-62 ? 'Very quiet — turn the radio up or move the phone closer.' : d.rms>-8 ? 'Very loud — turn the radio down a little.' : d.snr<6 ? 'Listening for a tone…' : ''; }});
        $('#lgo').textContent='■ Stop'; $('#lstate').textContent='Listening'; $('#lstate').classList.add('live');
        $('#lproc').textContent=mic.procNote||'';
      }catch(e){ toast(e.name==='NotAllowedError'?'Microphone permission was denied. Allow it in Settings → Safari → Microphone.':'Microphone not available: '+e.message, 6000); }
    };
  });

  // ---------- Rules and tips (+ notes)
  route(/^\/ref\/rules$/, async()=>{
    setChrome({title:'Rules and tips', back:'#/reference', tab:'reference'});
    const cs=await getCallsign(); const notes=await C.db.all('notes'); const CS=esc(cs||'<CALLSIGN>');
    page(`<div class="card"><h3>Your call sign</h3><div class="row"><input id="cs" value="${esc(cs)}" placeholder="e.g. WRAB123" autocapitalize="characters" class="grow" style="width:auto;flex:1"><button class="btn small primary" id="cssave">Save</button></div>
       <div class="muted small" style="margin-top:6px">Used in Morse practice and these tips. Stays on this phone.</div></div>
      <div class="card"><h3>Field tips</h3><ul class="tips">
        <li>Say <b>${CS}</b> at the end of a conversation and at least every 15 minutes.</li>
        <li>Listen first. Keep transmissions short and leave gaps for emergency traffic.</li>
        <li>On a repeater, your radio must send the right TX tone (CH 8 “8 RPT” sends <b>110.9</b>).</li>
        <li>No answer after 2 tries? Move down the comms plan: CH 8 → CH 1 → CH 28.</li>
        <li>Use the lowest power that works; save battery during outages.</li>
        <li>Privacy tones only mute other traffic — anyone can still hear you.</li></ul></div>
      <div class="card"><pre class="rules">${esc(C.L.RULES)}</pre></div>
      <h3 class="sect">My notes</h3>
      ${notes.map(n=>`<div class="card"><div class="row"><h2 class="grow">${esc(n.title)}</h2><a class="btn small" href="#/note/${encodeURIComponent(n.uuid)}">Edit</a></div><p class="small" style="white-space:pre-wrap">${esc(n.body)}</p></div>`).join('') || '<div class="muted small" style="margin:0 2px 8px">No notes yet.</div>'}
      <a class="btn block" href="#/note/new">+ Add note</a>`);
    $('#cssave').onclick=async()=>{ await C.db.setMeta('callsign', $('#cs').value.trim().toUpperCase()); toast('Call sign saved'); C.render(); };
  });
  route(/^\/note\/(.+)$/, async(m)=>{
    const id=decodeURIComponent(m[1]); const isNew=id==='new';
    const n = isNew ? {uuid:C.uuid(),title:'',body:''} : await C.db.get('notes',id); if(!n){ location.hash='#/ref/rules'; return; }
    setChrome({title:isNew?'New note':'Edit note', back:'#/ref/rules', tab:'reference'});
    page(`<div class="card"><label class="f">Title</label><input id="t" value="${esc(n.title)}"><label class="f">Note</label><textarea id="b" style="min-height:200px">${esc(n.body)}</textarea>
      <button class="btn primary block" id="save">Save</button>${isNew?'':'<button class="btn danger block" id="del">Delete</button>'}</div>`);
    $('#save').onclick=async()=>{ n.title=$('#t').value.trim()||'Note'; n.body=$('#b').value; n.updatedAt=Date.now(); await C.db.put('notes',n); location.hash='#/ref/rules'; };
    if(!isNew) $('#del').onclick=async()=>{ if(confirm('Delete this note?')){ await C.db.del('notes',n.uuid); location.hash='#/ref/rules'; } };
  });

  // ---------- Comms plan (06)
  route(/^\/comms$/, async()=>{
    setChrome({title:'Comms plan', back:'#/reference', tab:'reference', actions:`<a class="toplink" href="#/comms/edit">Edit</a>`});
    const p=await getPlan(); const n=nextCheckins(p);
    const tier=(t,i)=>`<div class="tier ${i===0?'prim':''}"><div class="row"><span class="role">${t.role}</span>${t.suggested?'<span class="sugg">suggested</span>':''}</div>
      <div class="row" style="align-items:flex-start;gap:12px;margin-top:6px"><span class="chbox">CH<b>${t.ch}</b></span><div class="grow"><div class="tname">${esc(t.name)} <span class="muted small">· ${esc(t.desc)}</span></div>
      <div class="acc small">${t.in?`RX ${t.out} · TX ${t.in}`:`${t.out} simplex`}</div><div class="small muted">${esc(t.tone)}</div></div></div></div>`;
    page(`<a class="btn primary block big" href="#/comms/quick" id="quickgo">📡 Start comms check</a>
      <div class="card">${p.tiers.map(tier).join('<div class="down">↓ no answer after ${p.tries} tries</div>'.replace('${p.tries}',p.tries))}</div>
      <div class="card"><h3>Check-in times</h3>
        <div class="slot"><b>Hourly</b> <span class="muted">:${String(p.window.start).padStart(2,'0')}–:${String(p.window.end).padStart(2,'0')} every hour</span> <span class="pill ${n.open?'live':''}">${n.open?'Open now · '+mmss(n.hourly)+' left':'Opens in '+mmss(n.hourly)}</span></div>
        <div class="slot"><b>If hourly fails</b> <span class="row" style="gap:6px;margin-top:6px">${p.fallback.map(t=>`<span class="timechip ${n.nextFallback?.t===t?'on':''}">${short12(t)}</span>`).join('')}</span></div>
        <div class="muted small" style="margin-top:6px">Times are ${tzAbbr(p.tz)}. Emergency calling: ${esc(p.emergency)}.</div></div>
      <div class="card small"><b>How it works:</b> call on the primary. No answer after ${p.tries} tries, move down one channel and try again. Keep going down the list, then wait for the next check-in.</div>
      <p class="muted small">Tip: on iPhone, open “Start comms check”, tap Share → Add to Home Screen for a one-tap icon.</p>`);
  });
  route(/^\/comms\/edit$/, async()=>{
    setChrome({title:'Edit comms plan', back:'#/comms', tab:'reference'});
    const p=await getPlan();
    page(p.tiers.map((t,i)=>`<div class="card"><h3>${t.role}</h3><div class="grid2">
        <div><label class="f">Channel #</label><input data-i="${i}" data-k="ch" type="number" value="${t.ch}"></div><div><label class="f">Name</label><input data-i="${i}" data-k="name" value="${esc(t.name)}"></div>
        <div><label class="f">Output / RX MHz</label><input data-i="${i}" data-k="out" value="${esc(t.out)}" inputmode="decimal"></div><div><label class="f">Input / TX MHz (blank = simplex)</label><input data-i="${i}" data-k="in" value="${esc(t.in)}" inputmode="decimal"></div></div>
        <label class="f">Description</label><input data-i="${i}" data-k="desc" value="${esc(t.desc)}"><label class="f">Tone</label><input data-i="${i}" data-k="tone" value="${esc(t.tone)}"></div>`).join('')+
      `<div class="card"><h3>Check-ins</h3><div class="grid2"><div><label class="f">Tries before moving down</label><input id="tries" type="number" min="1" max="9" value="${p.tries}"></div>
        <div><label class="f">Time zone</label><select id="tz">${Object.entries(TZS).map(([k,v])=>`<option value="${k}" ${k===p.tz?'selected':''}>${v} (${k})</option>`).join('')}</select></div>
        <div><label class="f">Hourly window start (min)</label><input id="ws" type="number" min="0" max="59" value="${p.window.start}"></div><div><label class="f">Hourly window end (min)</label><input id="we" type="number" min="1" max="60" value="${p.window.end}"></div></div>
        <label class="f">Fallback times (24h, comma separated)</label><input id="fb" value="${p.fallback.join(', ')}"></div>
      <button class="btn primary block" id="save">Save plan</button><button class="btn block" id="reset">Reset to default plan</button>`);
    $('#save').onclick=async()=>{
      C.view.querySelectorAll('input[data-k]').forEach(el=>{ const t=p.tiers[+el.dataset.i]; t[el.dataset.k]= el.dataset.k==='ch'?Number(el.value):el.value.trim(); });
      p.tiers.forEach(t=>{ const hz=(t.tone.match(/\d{2,3}\.\d/)||[])[0]; t.short=hz?'TX '+hz:'no tone'; });
      p.tries=Math.max(1,Number($('#tries').value)||2); p.tz=$('#tz').value;
      p.window={start:Math.max(0,Math.min(59,Number($('#ws').value)||0)), end:Math.max(1,Math.min(60,Number($('#we').value)||5))};
      const fb=$('#fb').value.split(',').map(s=>s.trim()).filter(s=>/^\d{1,2}:\d{2}$/.test(s)).map(s=>s.padStart(5,'0'));
      p.fallback=fb; await C.db.setMeta('commsPlan',p); toast('Comms plan saved'); location.hash='#/comms'; };
    $('#reset').onclick=async()=>{ if(confirm('Reset the comms plan to the default (CH 8 → CH 1 → CH 28)?')){ await C.db.setMeta('commsPlan',null); location.hash='#/comms'; } };
  });

  // ---------- One-tap comms check (10)
  route(/^\/comms\/quick$/, async()=>{
    setChrome({title:'Comms check', back:'#/comms', tab:null});
    const p=await getPlan(); let ti=0, tries=0;
    keepAwake();
    const draw=()=>{
      const t=p.tiers[ti], n=nextCheckins(p), nxt=p.tiers[ti+1];
      page(`<div class="qc"><div class="qcstat"><span class="pill ${n.open?'live':''}">${n.open?'Check-in window open':'Window closed'}</span>
        <div class="qcbig" id="qct">${mmss(n.hourly)}</div><div class="muted small" id="qcsub">${n.open?'left in this check-in window':'until the next hourly check-in'}</div></div>
        <div class="qcch"><span class="role">${t.role}</span><div class="chbox big">CH<b>${t.ch}</b></div><div class="tname">${esc(t.name)}</div>
          <div class="acc">${t.in?`TX ${t.in} · RX ${t.out}`:`${t.out} simplex`}</div><div class="muted small">${esc(t.tone)}</div></div>
        <div class="qctries">${Array.from({length:p.tries},(_,i)=>`<span class="dotq ${i<tries?'on':''}"></span>`).join('')} <span class="muted small">Try ${Math.min(tries+1,p.tries)} of ${p.tries}</span></div>
        <div class="muted small qcsay">Say: “This is ${'${callsign}'} on channel ${t.ch}, radio check.”</div>
        <button class="btn primary block big" id="qcok">✓ Contact made</button>
        <button class="btn block big" id="qcno">No answer${tries+1>=p.tries&&nxt?` → move to CH ${nxt.ch}`:''}</button>
        <div class="muted small" style="text-align:center;margin-top:8px">${nxt?`Next: CH ${nxt.ch} ${esc(nxt.name)} · ${esc(nxt.short||'')}`:`Last channel. If no answer, try again at ${n.nextFallback?fmt12(n.nextFallback.t):'the next check-in'} ${tzAbbr(p.tz)}.`}</div></div>`);
      getCallsign().then(cs=>{ const el=C.view.querySelector('.qcsay'); if(el) el.textContent=el.textContent.replace('${callsign}', cs||'<CALLSIGN>'); });
      $('#qcok').onclick=()=>{ location.hash='#/checklog?ch='+t.ch+'&tier='+encodeURIComponent(t.role); };
      $('#qcno').onclick=()=>{ tries++; if(tries>=p.tries){ if(nxt){ ti++; tries=0; toast(`No answer — move to CH ${p.tiers[ti].ch} ${p.tiers[ti].name}`); } else { tries=p.tries; toast('No answer on any channel. Wait for the next check-in.',4000); } } draw(); };
    };
    draw();
    later(()=>{ const el=document.getElementById('qct'); if(!el) return; const n=nextCheckins(p); el.textContent=mmss(n.hourly); }, 1000);
  });

  // ---------- Radio check log (07)
  route(/^\/checklog(?:\?(.*))?$/, async(m)=>{
    setChrome({title:'Radio check log', back:'#/reference', tab:'reference', actions:`<a class="toplink" href="#/map">Map</a>`});
    const q=new URLSearchParams(m[1]||''); const p=await getPlan(); const log=await getLog();
    const unit=(await C.db.getMeta('unitName'))||'';
    const chOpts=p.tiers.map(t=>`<option value="${t.ch}" ${String(t.ch)===q.get('ch')?'selected':''}>CH ${t.ch} · ${esc(t.name)}</option>`).join('')+'<option value="other">Other…</option>';
    page(`<div class="card"><h3>New check${q.get('tier')?` <span class="muted small">· from comms check (${esc(q.get('tier'))})</span>`:''}</h3>
      <div class="grid2"><div><label class="f">I am</label><input id="me" value="${esc(unit)}" placeholder="e.g. Base"></div><div><label class="f">Heard / talked to</label><input id="them" placeholder="e.g. Truck 2"></div></div>
      <label class="f">Channel</label><select id="ch">${chOpts}</select><input id="choth" placeholder="Channel / frequency" hidden style="margin-top:6px">
      <label class="f">Signal</label><div class="seg" id="sig">${[5,3,1].map(v=>`<button class="segb ${v===5?'on':''}" data-v="${v}">${SIGNALS[v]}</button>`).join('')}</div>
      <label class="f">Note</label><input id="note" placeholder="optional">
      <label class="row small" style="margin-top:10px;gap:8px"><input type="checkbox" id="gps" style="width:auto" checked> Add my location (GPS)</label>
      <button class="btn primary block" id="add">Add to log</button></div>
      <div class="card"><div class="row"><h3 class="grow">Coverage</h3><a class="btn small" href="#/map">Open map</a></div><canvas class="mini" id="mini" width="600" height="260"></canvas>
       <div class="muted small" id="minil"></div></div>
      <h3 class="sect">Log <span class="muted small">(${log.length})</span></h3>
      <div id="loglist">${log.slice().reverse().map(e=>`<div class="logrow"><span class="dot" style="background:${SIGCOLOR[e.signal]||'#999'}"></span><div class="grow"><b>${esc(e.from||'Me')} → ${esc(e.to||'?')}</b> <span class="muted small">CH ${esc(String(e.ch))}</span>
        <div class="muted small">${SIGNALS[e.signal]||''} · ${fmtWhen(e.ts,p.tz)}${e.lat!=null?` · ${e.lat.toFixed(4)}, ${e.lon.toFixed(4)}`:' · no location'}${e.note?' · '+esc(e.note):''}</div></div><button class="btn small" data-del="${e.id}" aria-label="Delete">✕</button></div>`).join('')||'<div class="muted small" style="margin:0 2px">No checks yet.</div>'}</div>
      ${log.length?'<button class="btn block" id="logcsv">Export log (CSV)</button>':''}`);
    let sig=5; C.view.querySelectorAll('#sig .segb').forEach(b=>b.onclick=()=>{ sig=+b.dataset.v; C.view.querySelectorAll('#sig .segb').forEach(x=>x.classList.toggle('on',x===b)); });
    $('#ch').onchange=()=>{ $('#choth').hidden=$('#ch').value!=='other'; };
    drawMini($('#mini'), log, $('#minil'));
    $('#add').onclick=async()=>{
      const e={id:C.uuid(), ts:Date.now(), from:$('#me').value.trim(), to:$('#them').value.trim(), ch:$('#ch').value==='other'?($('#choth').value.trim()||'?'):Number($('#ch').value), signal:sig, note:$('#note').value.trim(), lat:null, lon:null};
      if(e.from) await C.db.setMeta('unitName', e.from);
      if($('#gps').checked && navigator.geolocation){
        $('#add').disabled=true; $('#add').textContent='Getting location…';
        try{ const pos=await new Promise((res,rej)=>navigator.geolocation.getCurrentPosition(res,rej,{enableHighAccuracy:true,timeout:15000,maximumAge:60000}));
          e.lat=+pos.coords.latitude.toFixed(5); e.lon=+pos.coords.longitude.toFixed(5); e.acc=Math.round(pos.coords.accuracy); }
        catch(err){ toast(err.code===1?'Location permission denied — saved without location.':'No GPS fix — saved without location.',4000); }
      }
      const L2=await getLog(); L2.push(e); await C.db.setMeta('checkLog',L2); toast('Check logged'); if(location.hash==='#/checklog') C.render(); else location.hash='#/checklog';
    };
    C.view.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{ if(!confirm('Delete this entry?')) return; const L2=(await getLog()).filter(x=>x.id!==b.dataset.del); await C.db.setMeta('checkLog',L2); C.render(); });
    const ex=document.getElementById('logcsv'); if(ex) ex.onclick=()=>{
      const rows=[['time','from','to','channel','signal','lat','lon','note'],...log.map(e=>[new Date(e.ts).toISOString(),e.from,e.to,e.ch,SIGNALS[e.signal],e.lat??'',e.lon??'',e.note])];
      C.saveBlob(new Blob([rows.map(r=>r.map(C.L.csvEscape).join(',')).join('\r\n')],{type:'text/csv'}), 'radio-check-log.csv'); };
  });
  function drawMini(cv, log, lab){
    const ctx=cv.getContext('2d'); const W=cv.width,H=cv.height; ctx.fillStyle='#14181c'; ctx.fillRect(0,0,W,H);
    ctx.strokeStyle='rgba(255,255,255,.06)'; for(let x=0;x<W;x+=40){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();} for(let y=0;y<H;y+=40){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}
    const pts=log.filter(e=>e.lat!=null);
    if(!pts.length){ ctx.fillStyle='#8a939c'; ctx.font='22px system-ui'; ctx.textAlign='center'; ctx.fillText('Checks with GPS show up here',W/2,H/2); lab.textContent=''; return; }
    let a=Math.min(...pts.map(e=>e.lat)),b=Math.max(...pts.map(e=>e.lat)),c=Math.min(...pts.map(e=>e.lon)),d=Math.max(...pts.map(e=>e.lon));
    const pad=Math.max(.003,(b-a)*.15,(d-c)*.15); a-=pad;b+=pad;c-=pad;d+=pad;
    const k=Math.min(W/(d-c)/Math.cos(((a+b)/2)*Math.PI/180), H/(b-a));
    const X=lon=>W/2+(lon-(c+d)/2)*k*Math.cos(((a+b)/2)*Math.PI/180), Y=lat=>H/2-(lat-(a+b)/2)*k;
    for(const e of pts){ ctx.beginPath(); ctx.arc(X(e.lon),Y(e.lat),9,0,7); ctx.fillStyle=SIGCOLOR[e.signal]||'#999'; ctx.fill(); ctx.lineWidth=2; ctx.strokeStyle='#0b0d0f'; ctx.stroke(); }
    const mi=haversine(a,c,b,d)/1609.34; lab.textContent=`${pts.length} check${pts.length===1?'':'s'} with location · area about ${mi.toFixed(1)} mi across`;
  }
  const haversine=(la1,lo1,la2,lo2)=>{ const R=6371000,r=Math.PI/180,dl=(la2-la1)*r,dn=(lo2-lo1)*r; const x=Math.sin(dl/2)**2+Math.cos(la1*r)*Math.cos(la2*r)*Math.sin(dn/2)**2; return 2*R*Math.asin(Math.sqrt(x)); };

  // ---------- Coverage map with offline area (11)
  route(/^\/map$/, async()=>{
    setChrome({title:'Coverage map', back:'#/checklog', tab:'reference'});
    const log=await getLog(); const area=await C.db.getMeta('mapArea'); const pts=log.filter(e=>e.lat!=null);
    page(`<div class="mapwrap"><div id="map"></div><div class="mappill" id="mpill">${area?'Offline area saved':'Online map'}</div></div>
      <div class="row small" style="gap:10px;margin:8px 2px">${[5,3,1].map(v=>`<span><span class="dot" style="background:${SIGCOLOR[v]}"></span> ${SIGNALS[v]}</span>`).join('')}</div>
      <div class="card"><h3>Offline map area</h3>
        <div id="areaInfo" class="small">${area?`Saved: ${area.radiusMi} mi around ${area.lat.toFixed(3)}, ${area.lon.toFixed(3)} · ${area.tiles} tiles · about ${C.fmtBytes(area.bytes||area.tiles*TILE_EST)} · zoom ${area.zmin}–${area.zmax} · ${fmtWhen(area.savedAt)}`:'No offline area yet. Pan the map to the area you need, pick a radius and tap Download.'}</div>
        <label class="f">Radius <span id="radv">10</span> mi around the map center</label><input type="range" id="rad" min="1" max="25" value="${area?.radiusMi||10}" style="padding:0">
        <div class="muted small" id="est"></div>
        <div class="meter" hidden id="dlbar"><i id="dlfill"></i></div>
        <div class="btns"><button class="btn primary" id="dl">Download area</button>${area?'<button class="btn danger" id="rm">Remove</button>':''}</div>
        <p class="muted small">Map: USGS The National Map (public domain). Download while on Wi-Fi; tiles are kept on this phone for use with no signal. Limit ${MAX_TILES} tiles.</p></div>`);
    let map=null;
    try{ await loadLeaflet(); }catch{ $('#map').innerHTML='<div class="muted small" style="padding:20px">Map library not available.</div>'; return; }
    const Lf=window.L;
    const start = area ? [area.lat,area.lon] : pts.length ? [pts[pts.length-1].lat, pts[pts.length-1].lon] : [39.5,-98.35];
    const mapEl=$('#map');
    if(mapEl && mapEl._leaflet_id){ mapEl._leaflet_id=undefined; mapEl.innerHTML=''; mapEl.className=''; }
    map=Lf.map('map',{zoomControl:true, attributionControl:true}).setView(start, area||pts.length?12:4);
    Lf.tileLayer(TILE_URL,{maxZoom:16, maxNativeZoom:15, attribution:'USGS The National Map'}).addTo(map);
    for(const e of pts) Lf.circleMarker([e.lat,e.lon],{radius:8,color:'#0b0d0f',weight:2,fillColor:SIGCOLOR[e.signal]||'#999',fillOpacity:1})
      .bindPopup(`<b>${esc(e.from||'Me')} → ${esc(e.to||'?')}</b><br>CH ${esc(String(e.ch))} · ${SIGNALS[e.signal]||''}<br>${fmtWhen(e.ts)}`).addTo(map);
    if(pts.length>1 && !area) map.fitBounds(pts.map(e=>[e.lat,e.lon]),{padding:[30,30],maxZoom:14});
    let circle=null;
    const upd=()=>{ const r=Number($('#rad').value); $('#radv').textContent=r; const c=map.getCenter();
      const plan=planTiles(c.lat,c.lng,r); $('#est').textContent=`${plan.tiles.length} tiles · about ${C.fmtBytes(plan.tiles.length*TILE_EST)} · zoom ${plan.zmin}–${plan.zmax}${plan.capped?' (detail reduced to stay under the limit)':''}`;
      if(circle) circle.remove(); circle=Lf.circle(c,{radius:r*1609.34,color:'#F5A524',weight:1.5,fill:false,dashArray:'4 4'}).addTo(map); };
    map.on('moveend',upd); $('#rad').oninput=upd; upd();
    $('#dl').onclick=async()=>{
      if(!navigator.onLine){ toast('You are offline. Connect to download the map.'); return; }
      const c=map.getCenter(), r=Number($('#rad').value), plan=planTiles(c.lat,c.lng,r);
      $('#dl').disabled=true; $('#dlbar').hidden=false;
      try{
        const res=await downloadTiles(plan.tiles,(d,t)=>{ $('#dlfill').style.width=(d/t*100)+'%'; $('#est').textContent=`Downloading ${d} of ${t} tiles…`; });
        const a={lat:c.lat,lon:c.lng,radiusMi:r,zmin:plan.zmin,zmax:plan.zmax,tiles:res.ok,bytes:res.bytes,failed:res.failed,savedAt:Date.now(),urls:plan.tiles};
        const old=await C.db.getMeta('mapArea'); if(old?.urls) await removeTiles(old.urls.filter(u=>!plan.tiles.includes(u)));
        await C.db.setMeta('mapArea',a);
        toast(res.failed?`Saved ${res.ok} tiles (${res.failed} failed — try again on better Wi-Fi)`:`Offline map saved: ${res.ok} tiles`,5000); C.render();
      }catch(e){ toast('Download failed: '+e.message,5000); $('#dl').disabled=false; }
    };
    const rm=document.getElementById('rm'); if(rm) rm.onclick=async()=>{ if(!confirm('Remove the saved offline map area?')) return; await caches.delete(TILE_CACHE); await C.db.setMeta('mapArea',null); toast('Offline map removed'); C.render(); };
  });

  // ---------- Gear checklist (08)
  route(/^\/gear$/, async()=>{
    setChrome({title:'Gear checklist', back:'#/reference', tab:'reference'});
    const g=await getGear(); const done=g.items.filter(i=>i.done).length;
    page(`<div class="card"><div class="row"><b class="grow">${done} of ${g.items.length} ready</b><span class="muted small">${g.lastCompleted?'Last completed '+fmtWhen(g.lastCompleted):'Not completed yet'}</span></div>
        <div class="meter"><i style="width:${g.items.length?done/g.items.length*100:0}%"></i></div></div>
      <div class="card" style="padding:4px 14px">${g.items.map(i=>`<div class="gearrow ${i.done?'done':''}"><button class="tick" data-t="${i.id}" aria-label="Toggle">${i.done?'✓':''}</button><span class="grow" data-t="${i.id}">${esc(i.name)}</span><button class="btn small" data-x="${i.id}" aria-label="Remove">✕</button></div>`).join('')}</div>
      <div class="row" style="gap:8px"><input id="newg" placeholder="Add an item" style="flex:1;width:auto"><button class="btn primary" id="addg">Add</button></div>
      <div class="btns"><button class="btn" id="resetg">Uncheck all</button><button class="btn" id="defg">Restore default list</button></div>`);
    const save=async()=>{ if(g.items.length && g.items.every(i=>i.done)) g.lastCompleted=Date.now(); await C.db.setMeta('gear',g); C.render(); };
    C.view.querySelectorAll('[data-t]').forEach(el=>el.onclick=()=>{ const i=g.items.find(x=>x.id===el.dataset.t); i.done=!i.done; save(); });
    C.view.querySelectorAll('[data-x]').forEach(el=>el.onclick=()=>{ g.items=g.items.filter(x=>x.id!==el.dataset.x); save(); });
    const add=()=>{ const v=$('#newg').value.trim(); if(!v) return; g.items.push({id:C.uuid(),name:v,done:false}); save(); };
    $('#addg').onclick=add; $('#newg').onkeydown=e=>{ if(e.key==='Enter') add(); };
    $('#resetg').onclick=()=>{ g.items.forEach(i=>i.done=false); save(); };
    $('#defg').onclick=()=>{ const have=new Set(g.items.map(i=>C.L.normName(i.name))); DEFAULT_GEAR.forEach(n=>{ if(!have.has(C.L.normName(n))) g.items.push({id:C.uuid(),name:n,done:false}); }); save(); };
  });

  // ---------- Printable channel card (09)
  route(/^\/card$/, async()=>{
    setChrome({title:'Print channel card', back:'#/reference', tab:'reference'});
    const p=await getPlan(); let size=(await C.db.getMeta('cardSize'))||'wallet';
    const radios=(await C.db.all('radios')).filter(r=>r._skip!==true); const chans=await C.db.all('channels');
    const withPlan=radios.filter(r=>p.tiers.every(t=>chans.some(c=>c.radioUuid===r.uuid && c.location===t.ch && Math.abs((c.frequencyMhz||0)-Number(t.out))<1e-6))).map(r=>r.name.replace(/^Baofeng |^Wouxun /,''));
    const draw=()=>{
      page(`<div class="seg big"><button class="segb ${size==='wallet'?'on':''}" data-s="wallet">Wallet card</button><button class="segb ${size==='sticker'?'on':''}" data-s="sticker">Radio sticker</button></div>
        <div class="cardstage">${size==='wallet'?walletCard(p):stickerCard(p)}</div>
        <div class="btns three"><button class="btn primary" id="pp">Print</button><button class="btn" id="pdf">Save PDF</button><button class="btn" id="psh">Share</button></div>
        <p class="muted small" style="text-align:center">${withPlan.length?`Same CH ${p.tiers.map(t=>t.ch).join(' / ')} on ${withPlan.join(', ')}.`:''}</p>
        <p class="muted small">Wallet card prints at 3.375 × 2.125 in, sticker at 1.75 × 1.75 in. On iPhone, Save PDF opens the print sheet — pinch out on the preview, then Share → Save to Files.</p>`);
      C.view.querySelectorAll('[data-s]').forEach(b=>b.onclick=async()=>{ size=b.dataset.s; await C.db.setMeta('cardSize',size); draw(); });
      $('#pp').onclick=()=>doPrint(size); $('#pdf').onclick=()=>{ toast('Choose “Save to Files” or pinch the preview to make a PDF',4000); doPrint(size); };
      $('#psh').onclick=async()=>{ const blob=await cardPng(p,size); const name=`gmrs-${size}-card.png`;
        const file=new File([blob],name,{type:'image/png'});
        try{ if(navigator.canShare?.({files:[file]})){ await navigator.share({files:[file],title:'GMRS comms plan'}); return; } }catch(e){ if(e.name==='AbortError') return; }
        C.saveBlob(blob,name); };
    };
    draw();
  });

  // ---------- Share with group (12)
  route(/^\/share$/, async()=>{
    setChrome({title:'Share with group', back:'#/reference', tab:'reference', actions:`<a class="toplink" href="#/share/import">Import</a>`});
    const unit=(await C.db.getMeta('unitName'))||'';
    const S=[['commsPlan','Comms plan','Channels, tries rule, check-in times',true],['gear','Gear checklist','Items and last completed',true],['channels','Channel data or CHIRP files','Radio memories and CHIRP files',false],['checkLog','Check log','Radio checks and coverage pins',false]];
    page(`<p class="muted" style="margin:0 2px 12px">No server. This makes a <b>.gmrs</b> file you can send in a text message, AirDrop, or any share sheet.</p>
      <div class="card" style="padding:4px 14px">${S.map(([k,t,d,on])=>`<label class="sharerow"><input type="checkbox" data-k="${k}" ${on?'checked':''}><span class="grow"><b>${t}</b><span class="muted small">${d}</span></span></label>`).join('')}</div>
      <div class="card" id="radpick" hidden><h3>Radios to include</h3>${(await C.radiosWithCounts()).filter(r=>r._ch).map(r=>`<label class="sharerow"><input type="checkbox" data-r="${esc(r.uuid)}" checked><span class="grow"><b>${esc(r.name)}</b><span class="muted small">${r._ch} channels</span></span></label>`).join('')}</div>
      <label class="f">From (your unit name)</label><input id="unit" value="${esc(unit)}" placeholder="e.g. Unit 2">
      <button class="btn primary block big" id="go">Share file</button>
      <a class="btn block" href="#/share/import">Import an update file…</a>
      <p class="muted small">To receive: save the .gmrs file to Files, then tap “Import an update file”. You choose what to apply.</p>`);
    const sync=()=>{ $('#radpick').hidden=!C.view.querySelector('[data-k="channels"]').checked; };
    C.view.querySelector('[data-k="channels"]').onchange=sync; sync();
    $('#go').onclick=async()=>{
      const keys=[...C.view.querySelectorAll('[data-k]:checked')].map(x=>x.dataset.k); if(!keys.length){ toast('Pick at least one thing to share'); return; }
      const from=$('#unit').value.trim(); if(from) await C.db.setMeta('unitName',from);
      $('#go').disabled=true; $('#go').textContent='Preparing…';
      try{ const doc=await buildUpdate(keys,from,[...C.view.querySelectorAll('[data-r]:checked')].map(x=>x.dataset.r));
        const name=`${keys.length===1?{commsPlan:'comms-plan',gear:'gear',channels:'channels',checkLog:'check-log'}[keys[0]]:'gmrs-update'}-${new Date().toISOString().slice(0,10)}.gmrs`;
        await C.saveBlob(new Blob([JSON.stringify(doc)],{type:'application/octet-stream'}), name);
      }catch(e){ toast('Could not make the file: '+e.message,5000); }
      $('#go').disabled=false; $('#go').textContent='Share file';
    };
  });
  let pending=null;
  route(/^\/share\/import$/, async()=>{
    setChrome({title:'Import update', back:'#/share', tab:'reference'});
    if(!pending){
      page(`<div class="card"><p>Pick a <b>.gmrs</b> update file someone sent you. Nothing changes until you tap Accept on each item.</p><button class="btn primary block" id="pick">Choose file…</button></div>
        <p class="muted small">Works offline. If the file came in a text message, long-press it → Save to Files first.</p>`);
      $('#pick').onclick=async()=>{ const f=await C.pickFile(''); if(!f) return;
        try{ const doc=JSON.parse(await f.text()); if(doc.format!=='gmrs-helper-update') throw new Error('This is not a GMRS Helper update file.');
          pending={doc, items:await diffUpdate(doc), name:f.name}; C.render(); }
        catch(e){ toast(e.message.startsWith('This is')?e.message:'Could not read that file.',5000); } };
      return;
    }
    const {doc,items}=pending;
    page(`<p class="muted small" style="margin:0 2px 10px">From <b>${esc(doc.from||'someone')}</b> · made ${fmtWhen(Date.parse(doc.createdAt)||Date.now())} · no server used</p>
      ${items.map((it,i)=>`<div class="card" data-i="${i}"><h2>${esc(it.title)}</h2><p class="muted small" style="margin:4px 0 10px">${esc(it.summary)}</p>
        ${it.state?`<div class="pill ${it.state==='Applied'?'live':''}">${it.state}</div>`:it.noop?'<div class="muted small">Nothing new.</div>':`<div class="btns"><button class="btn primary" data-a="${i}">Accept</button><button class="btn" data-s="${i}">Skip</button></div>`}</div>`).join('')||'<div class="card">This file has nothing to import.</div>'}
      <button class="btn block" id="done">Done</button>
      <p class="muted small">Accepting channels adds or updates matching memory slots on the radio with the same name; your other channels are kept. Back up first if unsure.</p>`);
    C.view.querySelectorAll('[data-a]').forEach(b=>b.onclick=async()=>{ const it=items[+b.dataset.a]; try{ await it.apply(); it.state='Applied'; toast(it.title+' applied'); }catch(e){ toast('Failed: '+e.message,5000); } C.render(); });
    C.view.querySelectorAll('[data-s]').forEach(b=>b.onclick=()=>{ items[+b.dataset.s].state='Skipped'; C.render(); });
    $('#done').onclick=()=>{ pending=null; location.hash='#/reference'; };
  });
}

// ---------------------------------------------------------------- map helpers
const TILE_URL='https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}';
const TILE_CACHE='tiles-gmrs-v1', MAX_TILES=2500, TILE_EST=22*1024;
function loadLeaflet(){
  if(window.L?.map) return Promise.resolve();
  if(!document.querySelector('link[data-leaflet]')){ const l=document.createElement('link'); l.rel='stylesheet'; l.href='vendor/leaflet/leaflet.css'; l.dataset.leaflet='1'; document.head.appendChild(l); }
  return new Promise((res,rej)=>{ const s=document.createElement('script'); s.src='vendor/leaflet/leaflet.js'; s.onload=res; s.onerror=rej; document.head.appendChild(s); });
}
const lon2x=(lon,z)=>Math.floor((lon+180)/360*2**z);
const lat2y=(lat,z)=>{ const r=lat*Math.PI/180; return Math.floor((1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*2**z); };
export function planTiles(lat,lon,radiusMi){
  const dLat=radiusMi*1609.34/111320, dLon=dLat/Math.cos(lat*Math.PI/180);
  const zmin=8; let zmax = radiusMi<=5?15:14; let tiles, capped=false;
  for(;;){
    tiles=[];
    for(let z=zmin;z<=zmax;z++){
      const x0=lon2x(lon-dLon,z),x1=lon2x(lon+dLon,z),y0=lat2y(lat+dLat,z),y1=lat2y(lat-dLat,z);
      for(let x=x0;x<=x1;x++) for(let y=y0;y<=y1;y++) tiles.push(TILE_URL.replace('{z}',z).replace('{y}',y).replace('{x}',x));
    }
    if(tiles.length<=MAX_TILES || zmax<=zmin+2) break;
    zmax--; capped=true;
  }
  if(tiles.length>MAX_TILES){ tiles=tiles.slice(0,MAX_TILES); capped=true; }
  return {tiles,zmin,zmax,capped};
}
async function downloadTiles(urls,onProg){
  const cache=await caches.open(TILE_CACHE); let i=0,done=0,ok=0,failed=0,bytes=0;
  async function worker(){ while(i<urls.length){ const u=urls[i++];
    try{ let r=await cache.match(u); if(!r){ const resp=await fetch(u,{mode:'cors'}); if(!resp.ok) throw 0; const b=await resp.clone().blob(); bytes+=b.size; await cache.put(u,resp); } else bytes+=TILE_EST; ok++; }
    catch{ failed++; } done++; onProg(done,urls.length); } }
  await Promise.all([worker(),worker(),worker(),worker()]);
  return {ok,failed,bytes};
}
async function removeTiles(urls){ const cache=await caches.open(TILE_CACHE); for(const u of urls) await cache.delete(u); }

// ---------------------------------------------------------------- channel card
function tierLine(t){ return t.in?`${t.out} out / ${t.in} in · ${t.short||''}`:`${t.out} · no repeater · ${t.short||''}`; }
function walletCard(p){
  return `<div class="pcard wallet" id="pcard"><div class="pchead"><span>GMRS HELPER · COMMS PLAN</span><span>WALLET CARD</span></div>
    ${p.tiers.map(t=>`<div class="pcrow"><div class="pcch"><small>${t.role.toUpperCase()}</small><b>CH ${t.ch}</b></div><div><b>${esc(t.name)}${t.in?'':' simplex'}</b><div>${esc(tierLine(t))}</div></div></div>`).join('')}
    <div class="pcfoot">If no answer in <b>${p.tries} tries</b>, move down. Check-in <b>:${String(p.window.start).padStart(2,'0')}–:${String(p.window.end).padStart(2,'0')}</b> hourly · <b>${p.fallback.map(short12).join(' / ')}</b> ${tzAbbr(p.tz)}
    <div class="pcemer">Emergency line: ${esc(p.emergency)}</div></div></div>`;
}
function stickerCard(p){
  return `<div class="pcard sticker" id="pcard"><div class="pchead c">RADIO STICKER</div>
    ${p.tiers.map(t=>`<div class="psrow"><span class="psch">CH ${t.ch}</span><span><b>${t.role}</b><small>${esc(t.name)}</small></span></div>`).join('')}</div>`;
}
const esc = s => String(s??'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function doPrint(size){
  document.body.dataset.print=size;
  const off=()=>{ delete document.body.dataset.print; window.removeEventListener('afterprint',off); };
  window.addEventListener('afterprint',off); setTimeout(()=>window.print(),50); setTimeout(off,60000);
}
async function cardPng(p,size){
  const wallet=size==='wallet'; const W=wallet?1012:600, H=wallet?638:600; const cv=document.createElement('canvas'); cv.width=W; cv.height=H; const x=cv.getContext('2d');
  x.fillStyle='#F4EEE2'; x.beginPath(); x.roundRect?x.roundRect(0,0,W,H,28):x.rect(0,0,W,H); x.fill();
  const font=(w,s)=>`${w} ${s}px Inter, system-ui, -apple-system, sans-serif`;
  x.fillStyle='#6b6152'; x.font=font(700,wallet?20:22); x.fillText(wallet?'GMRS HELPER · COMMS PLAN':'RADIO STICKER', 34, 46);
  const rowH=wallet?118:150; let y=wallet?70:80;
  for(const t of p.tiers){
    x.fillStyle='#1d1a16'; x.beginPath(); x.roundRect?x.roundRect(34,y,wallet?160:170,rowH-18,14):x.rect(34,y,160,rowH-18); x.fill();
    x.fillStyle='#F5A524'; x.font=font(800,wallet?40:46); x.textAlign='center'; x.fillText('CH '+t.ch, 34+(wallet?80:85), y+(rowH-18)/2+(wallet?24:16)); x.textAlign='left';
    if(wallet){ x.fillStyle='#fff'; x.font=font(700,15); x.textAlign='center'; x.fillText(t.role.toUpperCase(),114,y+26); x.textAlign='left'; }
    x.fillStyle='#1d1a16'; x.font=font(700,wallet?32:36); x.fillText(wallet?(t.name+(t.in?'':' simplex')):t.role, wallet?214:224, y+(wallet?40:52));
    x.fillStyle='#4d463c'; x.font=font(400,wallet?24:28); x.fillText(wallet?tierLine(t):t.name, wallet?214:224, y+(wallet?76:92));
    y+=rowH;
  }
  if(wallet){ x.fillStyle='#1d1a16'; x.font=font(500,22); x.fillText(`No answer in ${p.tries} tries → move down. Check-in :${String(p.window.start).padStart(2,'0')}–:${String(p.window.end).padStart(2,'0')} hourly · ${p.fallback.map(short12).join('/')} ${tzAbbr(p.tz)}`,34,y+20);
    x.fillStyle='#A4471A'; x.font=font(700,22); x.fillText('Emergency line: '+p.emergency,34,y+52); }
  return await new Promise(r=>cv.toBlob(r,'image/png'));
}

// ---------------------------------------------------------------- share update files
const b64 = buf => { let s=''; const u=new Uint8Array(buf); for(let i=0;i<u.length;i+=0x8000) s+=String.fromCharCode.apply(null,u.subarray(i,i+0x8000)); return btoa(s); };
const unb64 = s => { const b=atob(s); const u=new Uint8Array(b.length); for(let i=0;i<b.length;i++) u[i]=b.charCodeAt(i); return u; };
const CH_KEYS=['location','name','frequencyMhz','duplex','offsetMhz','toneMode','txToneHz','rxToneHz','dtcsCode','dtcsPolarity','rxDtcsCode','crossMode','mode','tStep','skip','power','comment'];
async function buildUpdate(keys, from, radioIds){
  const doc={format:'gmrs-helper-update', version:1, from, createdAt:new Date().toISOString(), app:C.APP_VERSION};
  if(keys.includes('commsPlan')) doc.commsPlan=await getPlan();
  if(keys.includes('gear')) doc.gear=await getGear();
  if(keys.includes('checkLog')) doc.checkLog=await getLog();
  if(keys.includes('channels')){
    doc.radios=[];
    for(const r of (await C.db.all('radios')).filter(r=>radioIds.includes(r.uuid))){
      const ch=(await C.channelsFor(r.uuid)).map(c=>Object.fromEntries(CH_KEYS.map(k=>[k,c[k]??null])));
      const files=[];
      for(const m of (await C.db.byIndex('manuals','radioUuid',r.uuid)).filter(m=>/\.(csv|img)$/i.test(m.storedPath))){
        try{ const bl=await C.fileBlob(m.storedPath); files.push({uuid:m.uuid,displayName:m.displayName,ext:m.storedPath.split('.').pop(),mimeType:m.mimeType,data:b64(await bl.arrayBuffer())}); }catch{}
      }
      doc.radios.push({uuid:r.uuid,name:r.name,makeModel:r.makeModel||'',channels:ch,files});
    }
  }
  return doc;
}
const tierDesc=t=>`CH ${t.ch} (${t.name}${t.in?'':' simplex'})`;
async function diffUpdate(doc){
  const items=[];
  if(doc.commsPlan){ const cur=await getPlan(), nw=doc.commsPlan; const ch=[];
    nw.tiers?.forEach((t,i)=>{ const o=cur.tiers[i]; if(!o||o.ch!==t.ch||o.out!==t.out||o.in!==t.in||o.tone!==t.tone||o.name!==t.name) ch.push(`${t.role} changed to radio ${tierDesc(t)}`); });
    if(nw.tries!==cur.tries) ch.push(`${nw.tries} tries before moving down`);
    if(JSON.stringify(nw.window)!==JSON.stringify(cur.window)||JSON.stringify(nw.fallback)!==JSON.stringify(cur.fallback)||nw.tz!==cur.tz) ch.push(`check-ins :${String(nw.window.start).padStart(2,'0')}–:${String(nw.window.end).padStart(2,'0')} + ${nw.fallback.map(short12).join('/')} ${tzAbbr(nw.tz)}`);
    items.push({title:'Comms plan', summary: ch.length? ch.join('; ')+'.' : 'Same as yours.', noop:!ch.length, apply:async()=>C.db.setMeta('commsPlan', nw)});
  }
  if(doc.gear){ const cur=await getGear(); const have=new Set(cur.items.map(i=>C.L.normName(i.name)));
    const add=doc.gear.items.filter(i=>!have.has(C.L.normName(i.name)));
    items.push({title:'Gear checklist', summary: add.length?`${add.length} item${add.length===1?'':'s'} added: ${add.map(i=>i.name.toLowerCase()).join(', ')}.`:'No new items.', noop:!add.length,
      apply:async()=>{ const g=await getGear(); add.forEach(i=>g.items.push({id:C.uuid(),name:i.name,done:false})); await C.db.setMeta('gear',g); }});
  }
  if(doc.checkLog){ const cur=await getLog(); const ids=new Set(cur.map(e=>e.id)); const add=doc.checkLog.filter(e=>!ids.has(e.id));
    items.push({title:'Check log', summary: add.length?`${add.length} radio check${add.length===1?'':'s'}${add.filter(e=>e.lat!=null).length?`, ${add.filter(e=>e.lat!=null).length} with map pins`:''}.`:'No new checks.', noop:!add.length,
      apply:async()=>{ const L2=await getLog(); const have=new Set(L2.map(e=>e.id)); add.forEach(e=>{ if(!have.has(e.id)) L2.push(e); }); L2.sort((a,b)=>a.ts-b.ts); await C.db.setMeta('checkLog',L2); }});
  }
  for(const br of doc.radios||[]){
    const radios=await C.db.all('radios'); const r=radios.find(x=>x.uuid===br.uuid)||radios.find(x=>C.L.normName(x.name)===C.L.normName(br.name));
    const cur=r?await C.channelsFor(r.uuid):[]; let add=0, chg=0, changedSlots=[];
    for(const c of br.channels){ const ex=cur.find(x=>x.location===c.location); if(!ex) add++; else if(CH_KEYS.some(k=>String(ex[k]??'')!==String(c[k]??''))){ chg++; if(changedSlots.length<4) changedSlots.push(`CH ${c.location}${c.name?' '+c.name:''}`); } }
    const newFiles=(br.files||[]).filter(f=>!r||true);
    const parts=[]; if(!r) parts.push('new radio'); if(add) parts.push(`${add} new channel${add===1?'':'s'}`); if(chg) parts.push(`${chg} changed (${changedSlots.join(', ')}${chg>changedSlots.length?'…':''})`); if(newFiles.length) parts.push(`${newFiles.length} CHIRP file${newFiles.length===1?'':'s'}`);
    items.push({title:`Channels · ${br.name}`, summary: parts.length?parts.join(', ')+'.':'Same as yours.', noop:!add&&!chg&&!newFiles.length&&r,
      apply:async()=>{
        let rr=r; if(!rr){ rr={uuid:C.uuid(),name:br.name,makeModel:br.makeModel||'',type:'handheld',callsign:'',serial:'',notes:'',photo:null,createdAt:Date.now()}; await C.db.put('radios',rr); }
        const cur2=await C.channelsFor(rr.uuid);
        for(const c of br.channels){ const ex=cur2.find(x=>x.location===c.location); const o={...(ex||{}), radioUuid:rr.uuid};
          for(const k of CH_KEYS) o[k]=c[k]??(['frequencyMhz','offsetMhz','location'].includes(k)?null:''); await C.db.put('channels',o); }
        const mans=await C.db.byIndex('manuals','radioUuid',rr.uuid);
        for(const f of br.files||[]){
          const bytes=unb64(f.data); const existing=mans.find(m=>m.displayName===f.displayName);
          const id=existing?.uuid||C.uuid(); const path=existing?.storedPath&&existing.storedPath.endsWith('.'+f.ext)?existing.storedPath:`manuals/${rr.uuid}/${id}.${f.ext}`;
          await C.db.put('files',{path,data:bytes.buffer,type:f.mimeType||'application/octet-stream'});
          await C.db.put('manuals',{uuid:id,radioUuid:rr.uuid,displayName:f.displayName||('CHIRP file.'+f.ext),storedPath:path,mimeType:f.mimeType||'',sizeBytes:bytes.length,createdAt:Date.now()});
        }
      }});
  }
  return items;
}

// ---------------------------------------------------------------- microphone Morse decoder
const mic={stream:null,ctx:null,node:null,dec:null,timer:null,procNote:''};
async function startMic({sens,auto=true,onText,onStat}){
  // Ask iOS for the raw mic: no echo cancellation, noise suppression or auto gain (they smear and duck tones).
  let stream;
  try{ stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:1}}); }
  catch(e){ if(e.name==='NotAllowedError'||e.name==='SecurityError') throw e; stream=await navigator.mediaDevices.getUserMedia({audio:true}); }
  const st=stream.getAudioTracks()[0]?.getSettings?.()||{};
  const on=['echoCancellation','noiseSuppression','autoGainControl'].filter(k=>st[k]===true);
  mic.procNote = on.length ? `Note: this browser kept ${on.join(', ')} on; the decoder copes, but results may vary.` : '';
  const ctx=M.audioCtx(); if(ctx.state==='suspended') await ctx.resume().catch(()=>{});
  const src=ctx.createMediaStreamSource(stream);
  const dec=new M.MorseDecoder(ctx.sampleRate,{freq:700,sensitivity:sens,onText,auto});
  const node=ctx.createScriptProcessor(2048,1,1); node.onaudioprocess=e=>dec.process(e.inputBuffer.getChannelData(0));
  const sink=ctx.createGain(); sink.gain.value=0; src.connect(node); node.connect(sink); sink.connect(ctx.destination);
  mic.timer=setInterval(()=>onStat({freq:dec.freq, auto:dec.auto, wpm:dec.wpm||0, snr:dec.snrDb, rms:dec.rmsDb, on:dec.on}), 100);
  Object.assign(mic,{stream,ctx,node,dec,src,sink});
}
function stopMic(){ if(!mic.stream) return; clearInterval(mic.timer); try{ mic.node.disconnect(); mic.src.disconnect(); mic.sink.disconnect(); }catch{} mic.stream.getTracks().forEach(t=>t.stop()); Object.assign(mic,{stream:null,node:null,dec:null,timer:null}); }

window.__morse = M;
