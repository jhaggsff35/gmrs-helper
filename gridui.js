// Grid code screens (Reference → Grid code)
import * as GC from './gridcode.js';
import { audioCtx } from './morse.js';

let C, S;  // app context, settings
const esc = s => String(s??'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const save = () => GC.saveSettings(S);
const gridNow = (yesterday=false) => { const d=new Date(); if(yesterday) d.setDate(d.getDate()-1); return GC.gridFor(S,d); };
const opts = (yesterday=false) => ({grid:gridNow(yesterday), quick:S.quick});
const beeps = n => n===0 ? '•'.repeat(10) : '•'.repeat(n);
const fmtTime = d => String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
const TZ = () => { try{ return new Intl.DateTimeFormat('en-US',{timeZoneName:'short'}).formatToParts(new Date()).find(p=>p.type==='timeZoneName')?.value||''; }catch{ return ''; } };
const NOTE = '<div class="note"><span>ⓘ</span><span>A simple code, not private. Anyone with the keyword (or patience) can read it, and you still need to ID with your call sign.</span></div>';
const toggle = (id,on,title,sub) => `<label class="sw" for="${id}" style="cursor:pointer"><input type="checkbox" id="${id}" ${on?'checked':''} hidden><span class="tg ${on?'on':''}"><i></i></span><span class="grow"><b style="font-size:15px">${title}</b><div class="muted small">${sub}</div></span></label>`;
function bindToggle(id, fn){ const el=document.getElementById(id); if(!el) return; el.onchange=()=>{ el.nextElementSibling.classList.toggle('on',el.checked); fn(el.checked); }; }

function gridHtml(grid, {hl=new Set(), kw=null, big=false, cls=''}={}){
  const kws=kw?new Set(GC.keywordLetters(kw)):null;
  let h=`<div class="gc ${big?'big':''} ${cls}"><span></span>`+[1,2,3,4,5].map(c=>`<span class="h">${c}</span>`).join('');
  for(let r=0;r<5;r++){ h+=`<span class="h">${r+1}</span>`; for(let c=0;c<5;c++){ const ch=grid[r*5+c]; h+=`<span class="c ${hl.has(ch)?'hl':''} ${kws&&kws.has(ch)?'kw':''}">${ch}</span>`; } }
  return h+'</div>';
}
function pairChips(words, {partial=null}={}){
  const out=[];
  words.forEach((w,wi)=>{ if(wi) out.push('<span class="pair sp">/</span>');
    for(const t of w){
      if(t.type==='letter') out.push(`<span class="pair ${t.pair?'':'bad'}"><b>${esc(t.ch||t.label)}</b><span class="rc">${t.pair?t.pair.join('-'):'?'}</span><span class="bp">${t.pair?beeps(t.pair[0])+' '+beeps(t.pair[1]):''}</span></span>`);
      else if(t.type==='quick') out.push(`<span class="pair"><b style="font-size:12px">${esc(t.phrase||t.label)}</b><span class="rc">${t.pair.join('-')}</span><span class="bp">quick code</span></span>`);
      else if(t.type==='num') out.push(`<span class="pair"><b>${esc(t.digits?GC.fmtDigits(t.digits.length%2?'0'+t.digits:t.digits):t.label)}</b><span class="rc">6-6 ${(t.pairs||[]).map(p=>p.join('-')).join(' ')}</span><span class="bp">numbers</span></span>`);
      else out.push(`<span class="pair bad"><b>?</b><span class="rc">${(t.pair||[]).join('-')}</span><span class="bp">not on grid</span></span>`);
    } });
  if(partial) out.push(`<span class="pair cur"><b>?</b><span class="rc">${esc(partial)}</span><span class="bp">listening…</span></span>`);
  return `<div class="seq">${out.join('')}</div>`;
}
const decodedChips = words => pairChips(words.map(w=>w.map(t=>t.type==='letter'?{type:'letter',ch:t.label,pair:t.pair}:t.type==='quick'?{type:'quick',phrase:t.label,pair:t.pair}:t.type==='num'?{type:'num',label:t.label,pairs:t.pairs}:t)));
const missing = words => words.flat().filter(t=>t.type==='letter'&&!t.pair).map(t=>t.ch);

async function shareText(text){
  try{ if(navigator.share){ await navigator.share({text}); return 'shared'; } }catch(e){ if(e.name==='AbortError') return 'cancel'; }
  try{ await navigator.clipboard.writeText(text); C.toast('Copied — paste it into a text message'); return 'copied'; }catch{}
  location.href='sms:?&body='+encodeURIComponent(text); return 'sms';
}
const outgoing = (text) => S.hint ? text+'\n'+GC.HINT : text;

// ---------------------------------------------------------------- install
export function installGrid(ctx){
  C=ctx; S=GC.loadSettings();
  const {route, setChrome, $, toast} = ctx;
  const page = html => { C.view.innerHTML = `<div class="gcp">${html}</div>`; };
  window.addEventListener('hashchange', ()=>{ GC.stop(); stopGridMic(); });

  // ---------- Send (01) + check-in (08)
  route(/^\/grid$/, async()=>{
    S=GC.loadSettings();
    setChrome({title:'Grid code', back:'#/reference', tab:'reference', actions:'<a class="toplink" href="#/grid/listen">Listen</a>'});
    const ci=S.quick.find(q=>q.code===S.checkin.code)||S.quick[0];
    page(`<button class="ci" id="ci">✓ One-tap check-in<small>${esc(ci?ci.phrase:'Check-in')} + time · ${{beeps:'beeps',text:'text',both:'beeps & text'}[S.checkin.via]}</small></button><div style="height:12px"></div>
      <div class="card"><label class="f" style="margin-top:0" for="gt">Text to send</label><input id="gt" value="${esc(S.lastText??'HI JIM')}" autocapitalize="characters" autocomplete="off">
      <div class="gchips">${S.quick.slice(0,6).map(q=>`<span data-q="${esc(q.code)}" style="cursor:pointer"><b>${q.code}</b>${esc(q.phrase)}</span>`).join('')}<a href="#/grid/quick" style="color:var(--accent);font-size:13px;padding:4px 6px;text-decoration:none">Edit…</a></div>
      <div id="gpairs"></div><div class="muted small" id="gwarn"></div>
      ${toggle('grad',S.radio,'Sending over a radio','1 s lead-in so the first letter isn’t cut off · slower beeps · '+S.tone+' Hz')}
      <div class="btns"><button class="btn primary" id="gplay">▶ Play</button><button class="btn" id="gsend" style="color:var(--accent);border-color:var(--accent)">💬 Send as text</button><a class="btn" href="#/grid/tap?send=1">Tap it</a></div>
      <div class="txtprev"><span class="muted small">Text:</span> <b class="acc" id="gtxt"></b></div></div>
      <div class="card" style="padding:10px 14px"><div class="row"><h3 class="grow" style="margin:0">Grid · keyword ${esc(S.keyword||'—')}${S.scramble?` <span class="pill live">scrambled · shift ${GC.dayShift()}</span>`:''}</h3><a class="toplink" style="font-size:13px" href="#/grid/keyword">Change</a></div><div style="margin-top:8px" id="ggrid"></div></div>
      <a class="btn block" href="#/grid/text" style="margin:-4px 0 12px">Decode a text…</a>
      ${NOTE}
      <div class="dim" id="cidim" hidden></div><div class="sheet" id="cisheet" hidden></div>`);
    const upd=()=>{ const t=$('#gt').value; S.lastText=t; save(); const words=GC.encode(t,opts());
      $('#gpairs').innerHTML=pairChips(words); const miss=missing(words);
      $('#gwarn').textContent= miss.length?`Not on the grid: ${miss.join(' ')}`:'';
      $('#gtxt').textContent=GC.toText(words.map(w=>w.filter(x=>x.type!=='letter'||x.pair)).filter(w=>w.length))||'—';
      $('#ggrid').innerHTML=gridHtml(gridNow(),{hl:new Set(words.flat().filter(x=>x.type==='letter').map(x=>x.ch))}); };
    upd(); $('#gt').oninput=upd;
    C.view.querySelectorAll('[data-q]').forEach(el=>el.onclick=()=>{ const q=S.quick.find(x=>x.code===el.dataset.q); const v=$('#gt').value.trim(); $('#gt').value=(v?v+' ':'')+q.phrase.toUpperCase(); upd(); });
    bindToggle('grad', v=>{ S.radio=v; save(); });
    const play=async(text)=>{ const words=GC.encode(text,opts()); const nums=GC.wordsToNumbers(words.map(w=>w.filter(x=>x.type!=='letter'||x.pair)).filter(w=>w.length));
      if(!nums.length){ toast('Nothing to send'); return; }
      const b=$('#gplay'); if(b){ b.textContent='■ Stop'; b.onclick=()=>GC.stop(); }
      await GC.playBeeps(nums,{unitMs:GC.unitFor(S),freq:S.tone,leadIn:S.radio});
      const b2=document.getElementById('gplay'); if(b2){ b2.textContent='▶ Play'; b2.onclick=()=>play($('#gt').value); } };
    $('#gplay').onclick=()=>play($('#gt').value);
    $('#gsend').onclick=()=>{ location.hash='#/grid/sendtext'; };
    $('#ci').onclick=()=>openCheckin(play);
  });
  function openCheckin(play){
    const q=S.quick.find(x=>x.code===S.checkin.code)||S.quick[0]; const now=new Date(); const msg=`${q?q.phrase:''} ${fmtTime(now)}`;
    const code=GC.toText(GC.encode(msg,opts()));
    const sh=document.getElementById('cisheet'), dim=document.getElementById('cidim');
    const via=()=>S.checkin.via;
    const draw=()=>{ sh.innerHTML=`<div class="grab"></div><h2 style="margin:0 0 4px;font-size:19px">Send check-in?</h2>
      <div class="muted small">Sends exactly this — nothing goes out until you hold the button.</div>
      <div class="txtprev" style="margin-top:10px;font:600 17px ui-monospace,Menlo,monospace;color:var(--accent)">${esc(code)}</div>
      <div class="small" style="margin:6px 2px 10px"><b>${esc(q?q.phrase:'')}</b> · <b>${fmtTime(now)}</b> ${TZ()}</div>
      <label class="f" style="margin-top:0">Send as</label><div class="seg">${['beeps','text','both'].map(v=>`<button class="segb ${via()===v?'on':''}" data-v="${v}">${v[0].toUpperCase()+v.slice(1)}</button>`).join('')}</div>
      <div class="muted small" style="margin:6px 2px 10px">${via()==='text'?'Opens the share sheet with the text.':via()==='beeps'?(S.radio?'Beeps with radio lead-in — key the radio first.':'Plays the beeps.'):'Beeps'+(S.radio?' with radio lead-in (key the radio first)':'')+', and the share sheet opens with the text.'}</div>
      <button class="hold" id="hold"><i></i><span>Hold to send…</span></button><button class="btn block" id="cicancel">Cancel</button>
      <div class="muted small" style="text-align:center;margin-top:6px">Change the message in <a href="#/grid/quick" style="color:var(--accent)">Quick codes</a></div>`;
      sh.querySelectorAll('[data-v]').forEach(b=>b.onclick=()=>{ S.checkin.via=b.dataset.v; save(); draw(); });
      sh.querySelector('#cicancel').onclick=close;
      const hold=sh.querySelector('#hold'), bar=hold.querySelector('i'), lab=hold.querySelector('span'); let t=null, ready=false;
      const start=e=>{ e.preventDefault(); ready=false; bar.style.transition='width 1.2s linear'; bar.style.width='100%'; lab.textContent='Keep holding…';
        t=setTimeout(()=>{ ready=true; lab.textContent='Release to send'; navigator.vibrate?.(30); },1200); };
      const end=async e=>{ e.preventDefault(); clearTimeout(t); if(!ready){ bar.style.transition='width .2s'; bar.style.width='0'; lab.textContent='Hold to send…'; return; }
        ready=false; close(); const v=via();
        if(v!=='text') play(msg);
        if(v!=='beeps'){ const r=await shareText(outgoing(code)); if(r==='shared'||r==='copied'||r==='sms') toast('Check-in ready to send'); }
        else toast('Check-in sent as beeps'); };
      hold.addEventListener('pointerdown',start); hold.addEventListener('pointerup',end); hold.addEventListener('pointerleave',e=>{ if(!ready){ clearTimeout(t); bar.style.transition='width .2s'; bar.style.width='0'; lab.textContent='Hold to send…'; } });
      hold.addEventListener('contextmenu',e=>e.preventDefault());
    };
    const close=()=>{ sh.hidden=true; dim.hidden=true; document.body.classList.remove('notabs-sheet'); };
    dim.onclick=close; sh.hidden=false; dim.hidden=false; draw();
  }

  // ---------- Send as text (06)
  route(/^\/grid\/sendtext$/, async()=>{
    S=GC.loadSettings();
    setChrome({title:'Send as text', back:'#/grid', tab:'reference'});
    const code=GC.toText(GC.encode(S.lastText||'',opts()).map(w=>w.filter(x=>x.type!=='letter'||x.pair)).filter(w=>w.length));
    const draw=()=>{ const msg=outgoing(code);
      page(`<div class="phone"><div class="mhead"><span style="color:#0B84FF;font-size:22px">‹</span><span class="av">✉</span><span class="grow"><b>Preview</b><div style="color:#8e8e93;font-size:11px">How it looks in Messages</div></span></div>
        <div class="mbody"><span class="mtime">Now</span><span class="bub me">${esc(code||'—')}${S.hint?`<br><span style="opacity:.85;font-size:13px">${esc(GC.HINT)}</span>`:''}</span></div></div>
        <div class="card" style="margin-top:12px"><h3>Outgoing message</h3>
        <div class="txtprev" style="font:600 15px ui-monospace,Menlo,monospace;color:var(--accent);word-break:break-word">${esc(code||'—')}</div>
        <div class="muted small" style="margin-top:4px">${msg.length} characters${msg.length<=160?' · fits in one text':''} · from “${esc(S.lastText||'')}”</div>
        ${toggle('ghint',S.hint,'Include a tiny decoder hint','Adds “Grid code · decode in GMRS Helper” + link. Never includes the keyword.')}
        <div class="btns"><button class="btn primary" id="gshare">Share…</button><a class="btn" id="gsms" href="sms:?&body=${encodeURIComponent(msg)}">Open Messages</a><button class="btn" id="gcopy">Copy</button></div>
        <div class="muted small">Share opens the share sheet (Messages, WhatsApp, Mail…). You pick who to send it to.${S.scramble?' Scramble is on: the other person needs to decode it on the same day.':''}</div></div>`);
      bindToggle('ghint',v=>{ S.hint=v; save(); draw(); });
      $('#gshare').onclick=()=>{ if(!code){ toast('Type a message on the Grid code screen first'); return; } shareText(msg); };
      $('#gcopy').onclick=async()=>{ try{ await navigator.clipboard.writeText(msg); toast('Copied'); }catch{ toast('Copy not allowed here'); } };
    };
    draw();
  });

  // ---------- Decode a text (05)
  route(/^\/grid\/text(?:\?(.*))?$/, async(m)=>{
    S=GC.loadSettings();
    setChrome({title:'Decode a text', back:'#/grid', tab:'reference'});
    const q=new URLSearchParams(m[1]||''); let yest=false;
    page(`<div id="offer"></div><div class="card"><h3>Paste a coded text</h3>
      <textarea class="ta" id="gin" placeholder="1-1 3-3 // 3-4 3-3 3-5">${esc(q.get('c')||'')}</textarea>
      <div class="btns"><button class="btn primary" id="gdec">Decode</button><button class="btn" id="gpaste">📋 Paste</button><button class="btn" id="gclr">Clear</button></div>
      <div class="hint"><span>↗</span><span>Got it in Messages? Long-press the text → <b>Copy</b>, then tap <b>Paste</b> here. A copied code is offered when you open this screen (if your phone allows it).</span></div></div>
      <div class="card"><div class="row"><h3 class="grow" style="margin:0">Decoded</h3><span class="pill">Keyword ${esc(S.keyword||'—')}</span></div>
      ${S.scramble?toggle('gyest',false,'Use yesterday’s grid','For texts sent before midnight · scramble is on'):''}
      <div class="decoded" style="margin-top:8px" id="gout">…</div><div id="gchips"></div>
      <div class="btns"><button class="btn" id="gcopy">Copy text</button><a class="btn" href="#/grid">Reply in code</a></div></div>
      <div class="card"><h3>Text format</h3><div class="fmt"><b>1-1</b> = row 1, column 1 · space between letters<br><b>//</b> between words · 7-1…9-9 quick codes · <b>6-6</b> numbers follow<br>dashes, dots or spaces all work (11 33 / 1.1 3.3)</div>
      <div class="muted small" style="margin-top:6px">Pairs that aren’t on the grid show as <b style="color:var(--error)">?</b>.</div></div>`);
    const run=()=>{ const r=GC.decodeText($('#gin').value,opts(yest)); $('#gout').textContent=r.text||'…'; $('#gchips').innerHTML=r.words.length?decodedChips(r.words):''; };
    $('#gdec').onclick=run; $('#gin').oninput=run; run();
    bindToggle('gyest',v=>{ yest=v; run(); });
    $('#gclr').onclick=()=>{ $('#gin').value=''; run(); };
    $('#gcopy').onclick=async()=>{ try{ await navigator.clipboard.writeText($('#gout').textContent); toast('Copied'); }catch{ toast('Copy not allowed here'); } };
    const looksCode=t=>/\d\s*[-.]?\s*\d/.test(t)&&GC.parseText(t).length>0;
    $('#gpaste').onclick=async()=>{ try{ const t=await navigator.clipboard.readText(); if(!t){ toast('Clipboard is empty'); return; } $('#gin').value=t; run(); }catch{ toast('Long-press the box and choose Paste'); $('#gin').focus(); } };
    // offer a copied code (works where the browser allows reading the clipboard without a tap)
    if(!q.get('c') && navigator.clipboard?.readText && !/iPhone|iPad/.test(navigator.userAgent)){
      navigator.clipboard.readText().then(t=>{ if(t && looksCode(t) && document.getElementById('offer')){ $('#offer').innerHTML=`<div class="offer"><span class="grow">Found a code on your clipboard: <b>${esc(t.slice(0,40))}</b></span><button class="btn small primary" id="ouse">Decode</button></div>`; $('#ouse').onclick=()=>{ $('#gin').value=t; run(); $('#offer').innerHTML=''; }; } }).catch(()=>{});
    }
  });

  // ---------- Listen & decode (02)
  route(/^\/grid\/listen$/, async()=>{
    S=GC.loadSettings();
    setChrome({title:'Grid code · Listen', back:'#/grid', tab:'reference', actions:'<a class="toplink" href="#/grid/tap">Tap in</a>'});
    let yest=false;
    page(`<div class="card"><div class="row"><span class="pill" id="lstate">Not listening</span><span class="grow"></span><button class="btn primary small" id="lgo">🎙 Start listening</button></div>
      <div class="grid2" style="margin-top:10px"><div class="stat"><b id="ltone">—</b><span>Tone heard</span></div><div class="stat"><b id="lspd">—</b><span id="lspd2">Speed</span></div></div>
      <div class="lmrow"><span class="lamp" id="llamp"></span><span class="small grow">Tone strength <b id="lsnr">—</b></span></div><div class="meter"><i id="lmeter"></i></div>
      <div class="lmrow" style="margin-top:8px"><span class="small grow">Mic level <b id="lrms">—</b></span></div><div class="meter thin"><i id="lvol"></i></div>
      <div class="muted small" style="margin-top:6px" id="lhint"></div></div>
      <div class="card"><h3>Now hearing</h3><div class="rcbox"><div id="rbox"><b id="rnum">–</b><span id="rlab">Row</span></div><div id="cbox"><b id="cnum">–</b><span id="clab">Column</span></div></div>
      <div class="beeps" id="lbeeps"></div><div class="muted small" style="text-align:center" id="lposs">&nbsp;</div></div>
      <div class="card"><h3>Decoded text</h3><div class="decoded" id="ltext">…</div><div id="lchips"></div>
      ${S.scramble?toggle('lyest',false,'Use yesterday’s grid','Scramble is on'):''}
      <label class="f">Sensitivity <span id="lsensv">68%</span></label><input type="range" id="lsens" min="10" max="95" value="68" style="padding:0">
      <div class="btns"><button class="btn chipbtn on" id="lauto">Auto tone</button><button class="btn chipbtn" id="llock">Lock this tone</button></div>
      <div class="btns"><button class="btn" id="lclear">Clear</button><button class="btn" id="lcopy">Copy</button></div>
      <p class="muted small">Hold the phone near the radio speaker. Each number is a burst of beeps: row first, then column. The lamp flashes with each beep.</p></div>`);
    const show=c=>{ const all=c.all(); const r=GC.decodeNumbers(all,opts(yest)); const cur=c.cur, n=c.count;
      const inQuick=false; const atRow=cur.length%2===0;
      $('#rnum').textContent= atRow ? (n||'–') : cur[cur.length-1]; $('#cnum').textContent= atRow ? '–' : (n||'–');
      $('#rlab').textContent= atRow ? (n?'Row · counting':'Row') : 'Row (done)'; $('#clab').textContent= atRow ? 'Column' : (n?'Column · counting':'Column');
      $('#rbox').classList.toggle('act',atRow&&n>0); $('#cbox').classList.toggle('act',!atRow);
      $('#lbeeps').innerHTML=Array.from({length:Math.max(5,n)},(_, i)=>`<span class="${i<n?'on':''}"></span>`).join('');
      const g=gridNow(yest); const row=atRow?null:cur[cur.length-1];
      $('#lposs').textContent= row>=1&&row<=5 ? `${row}-? → ${g.slice((row-1)*5,row*5).join(' ')}` : row===6?'numbers…':row>=7?'quick code…':'\u00a0';
      const partial = !atRow ? `${row}-${n||'?'}` : n ? `${n}-?` : null;
      $('#ltext').textContent=(r.text||'')+(partial?'_':'')||'…'; $('#lchips').innerHTML=decodedChips(r.words.filter(w=>w.length))+(partial?`<div class="seq"><span class="pair cur"><b>?</b><span class="rc">${partial}</span><span class="bp">listening…</span></span></div>`:''); };
    bindToggle('lyest',v=>{ yest=v; if(gmic.dec) show(gmic.dec.counter); });
    const sens=()=>Number($('#lsens').value)/100;
    $('#lsens').oninput=()=>{ $('#lsensv').textContent=$('#lsens').value+'%'; if(gmic.dec) gmic.dec.sens=sens(); };
    $('#lauto').onclick=()=>{ gmic.dec?.setAuto(true); $('#lauto').classList.add('on'); $('#llock').classList.remove('on'); };
    $('#llock').onclick=()=>{ if(!gmic.dec){ toast('Start listening first'); return; } gmic.dec.setFreq(gmic.dec.freq,true); $('#llock').classList.add('on'); $('#lauto').classList.remove('on'); toast('Locked to '+gmic.dec.freq+' Hz'); };
    $('#lclear').onclick=()=>{ gmic.dec?.counter.clear(); $('#ltext').textContent='…'; $('#lchips').innerHTML=''; };
    $('#lcopy').onclick=async()=>{ try{ await navigator.clipboard.writeText($('#ltext').textContent.replace(/_$/,'')); toast('Copied'); }catch{ toast('Copy not allowed here'); } };
    $('#lgo').onclick=async()=>{
      if(gmic.stream){ stopGridMic(); $('#lgo').textContent='🎙 Start listening'; $('#lstate').textContent='Not listening'; $('#lstate').classList.remove('live'); $('#llamp').classList.remove('on'); return; }
      try{ await startGridMic({sens:sens(), auto:$('#lauto').classList.contains('on'), onChange:c=>{ if(document.getElementById('rnum')) show(c); },
          onStat:d=>{ const el=document.getElementById('ltone'); if(!el) return; el.textContent=d.freq+' Hz'+(d.auto?'':' 🔒');
            $('#lspd').textContent=d.unit<70?'Fast':d.unit<100?'Normal':'Slow'; $('#lspd2').textContent=`Speed · ${(1000/(2*d.unit)).toFixed(0)} beeps/s`;
            $('#lsnr').textContent=Math.max(0,Math.round(d.snr))+' dB'; $('#lmeter').style.width=Math.min(100,Math.max(0,d.snr/30*100))+'%';
            $('#lrms').textContent=Math.round(d.rms)+' dB'; $('#lvol').style.width=Math.min(100,Math.max(0,(d.rms+70)/60*100))+'%'; $('#llamp').classList.toggle('on',d.on);
            $('#lhint').textContent=d.rms<-62?'Very quiet — turn the radio up or move the phone closer.':d.rms>-8?'Very loud — turn the radio down a little.':d.snr<6?'Listening for beeps…':''; }});
        $('#lgo').textContent='■ Stop'; $('#lstate').textContent='Listening'; $('#lstate').classList.add('live');
      }catch(e){ toast(e.name==='NotAllowedError'?'Microphone permission was denied. Allow it in Settings → Safari → Microphone.':'Microphone not available: '+e.message, 6000); }
    };
  });

  // ---------- Tap in (04)
  route(/^\/grid\/tap(?:\?(.*))?$/, async(m)=>{
    S=GC.loadSettings();
    setChrome({title:'Grid code · Tap in', back:'#/grid', tab:'reference'});
    let mode=new URLSearchParams(m[1]||'').get('send')?'send':'decode';
    const tc={words:[],cur:[],count:0,last:0};
    page(`<div class="seg big"><button class="segb" data-m="decode">Tap to decode</button><button class="segb" data-m="send">Tap to send</button></div>
      <div class="tappad" id="pad">TAP<small id="padsub"></small></div>
      <div class="rcbox"><div id="trb"><b id="tr">–</b><span>Row</span></div><div id="tcb"><b id="tcn">–</b><span>Column</span></div></div>
      <div class="muted small" style="text-align:center;margin-top:6px">Pause ½ s → next number · 2 s → space</div>
      <div class="card" style="margin-top:12px"><h3>Decoded</h3><div class="decoded" id="tout">…</div><div id="tchips"></div>
      <div class="btns"><button class="btn" id="tsp">Space</button><button class="btn" id="tundo">⌫ Undo</button><button class="btn" id="tclr">Clear</button></div></div>`);
    const setMode=v=>{ mode=v; C.view.querySelectorAll('[data-m]').forEach(b=>b.classList.toggle('on',b.dataset.m===v)); $('#padsub').textContent= v==='send'?'Each tap beeps · hold the phone to the radio mic':'Tap what you hear or a knock pattern'; };
    C.view.querySelectorAll('[data-m]').forEach(b=>b.onclick=()=>setMode(b.dataset.m)); setMode(mode);
    const closeNum=()=>{ if(tc.count){ tc.cur.push(tc.count>=10?0:tc.count); tc.count=0; } };
    const closeWord=()=>{ closeNum(); if(tc.cur.length){ tc.words.push(tc.cur); tc.cur=[]; } };
    const draw=()=>{ const all=tc.words.concat(tc.cur.length?[tc.cur]:[]); const r=GC.decodeNumbers(all,opts());
      const atRow=tc.cur.length%2===0; $('#tr').textContent=atRow?(tc.count||'–'):tc.cur[tc.cur.length-1]; $('#tcn').textContent=atRow?'–':(tc.count||'–');
      $('#trb').classList.toggle('act',atRow); $('#tcb').classList.toggle('act',!atRow);
      $('#tout').textContent=r.text||'…'; $('#tchips').innerHTML=decodedChips(r.words.filter(w=>w.length)); };
    const pad=$('#pad');
    pad.addEventListener('pointerdown',e=>{ e.preventDefault(); const now=performance.now(); const gap=now-tc.last;
      if(tc.last && gap>=2000) closeWord(); else if(tc.last && gap>=500) closeNum();
      tc.count++; tc.last=now; pad.classList.add('on'); if(mode==='send'){ try{ audioCtx(); GC.beepOnce(S.tone,90); }catch{} } navigator.vibrate?.(15); draw(); });
    pad.addEventListener('pointerup',()=>pad.classList.remove('on')); pad.addEventListener('pointerleave',()=>pad.classList.remove('on'));
    clearInterval(tapTimer); tapTimer=setInterval(()=>{ if(!document.getElementById('pad')){ clearInterval(tapTimer); return; } if(!tc.last) return; const gap=performance.now()-tc.last;
      if(gap>=2000 && (tc.count||tc.cur.length)){ closeWord(); draw(); } else if(gap>=500 && tc.count){ closeNum(); draw(); } },100);
    $('#tsp').onclick=()=>{ closeWord(); draw(); };
    $('#tundo').onclick=()=>{ if(tc.count) tc.count=0; else if(tc.cur.length) tc.cur.pop(); else if(tc.words.length){ tc.cur=tc.words.pop(); tc.cur.pop(); } draw(); };
    $('#tclr').onclick=()=>{ tc.words=[]; tc.cur=[]; tc.count=0; tc.last=0; draw(); };
    draw();
  });

  // ---------- Keyword (03)
  route(/^\/grid\/keyword$/, async()=>{
    S=GC.loadSettings();
    setChrome({title:'Grid keyword', back:'#/grid', tab:'reference'});
    page(`<div class="card"><label class="f" style="margin-top:0" for="kw">Keyword</label><input id="kw" value="${esc(S.keyword)}" autocapitalize="characters" autocomplete="off">
      <div class="muted small" style="margin-top:6px" id="kwnote"></div>
      <div style="margin-top:12px" id="kwgrid"></div>
      <div class="legend"><span style="color:var(--accent)">■ keyword letters</span><span>■ rest of alphabet</span></div>
      <div class="btns"><button class="btn primary" id="kwsave">Save keyword</button><button class="btn" id="kwreset">Reset to HECLA GHOST</button></div></div>
      <a class="card" href="#/grid/scramble" style="display:block;text-decoration:none;color:inherit"><div class="sw" style="margin-top:0"><span class="tg ${S.scramble?'on':''}"><i></i></span><span class="grow"><b style="font-size:15px">Scramble by date</b><div class="muted small">${S.scramble?`On · today (${new Date().getDate()}) the grid is shifted ${GC.dayShift()}`:'Off'} · light protection only</div></span><span style="color:var(--muted)">›</span></div></a>
      <div class="card"><h3>Check it</h3><div class="row small" style="gap:14px" id="kwcheck"></div><div class="muted small" style="margin-top:4px">Grid shown without scramble.</div></div>
      <div class="card"><h3>Sending speed</h3><div class="seg" id="spd">${['slow','normal','fast'].map(v=>`<button class="segb ${S.speed===v?'on':''}" data-v="${v}">${v[0].toUpperCase()+v.slice(1)}</button>`).join('')}</div>
      <label class="f">Beep tone</label><div class="seg" id="tone">${GC.TONES.map(v=>`<button class="segb ${S.tone===v?'on':''}" data-v="${v}">${v} Hz</button>`).join('')}</div></div>
      <div class="muted small" style="margin:0 2px 10px">Everyone in your group needs the same keyword. Tell them in person, not over the air.</div>${NOTE}`);
    const upd=()=>{ const kw=$('#kw').value; const g=GC.buildGrid(kw,0); const L=GC.keywordLetters(kw);
      $('#kwgrid').innerHTML=gridHtml(g,{kw,big:true});
      $('#kwnote').textContent=(L.length?`Each letter is used once (${L.join(' ')}), then the rest of the alphabet in order. `:'No keyword: the alphabet in order. ')+'K is dropped and typed as C.';
      const t=s=>GC.toText(GC.encode(s,{grid:g})); $('#kwcheck').innerHTML=`<span><b>HI</b> → <span class="acc">${t('HI')}</span></span><span><b>LOVE</b> → <span class="acc">${t('LOVE')}</span></span>`; };
    upd(); $('#kw').oninput=upd;
    $('#kwsave').onclick=()=>{ S.keyword=$('#kw').value.trim().toUpperCase(); save(); toast('Keyword saved'); };
    $('#kwreset').onclick=()=>{ $('#kw').value=GC.DEFAULT_KEYWORD; upd(); S.keyword=GC.DEFAULT_KEYWORD; save(); toast('Keyword reset to HECLA GHOST'); };
    C.view.querySelectorAll('#spd [data-v]').forEach(b=>b.onclick=()=>{ S.speed=b.dataset.v; save(); C.view.querySelectorAll('#spd .segb').forEach(x=>x.classList.toggle('on',x===b)); });
    C.view.querySelectorAll('#tone [data-v]').forEach(b=>b.onclick=()=>{ S.tone=Number(b.dataset.v); save(); C.view.querySelectorAll('#tone .segb').forEach(x=>x.classList.toggle('on',x===b)); });
  });

  // ---------- Scramble (09)
  route(/^\/grid\/scramble$/, async()=>{
    S=GC.loadSettings();
    setChrome({title:'Scramble', back:'#/grid/keyword', tab:'reference'});
    const today=new Date(), tom=new Date(); tom.setDate(tom.getDate()+1);
    const fd=d=>d.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'});
    const gT=GC.buildGrid(S.keyword,GC.dayShift(today)), gM=GC.buildGrid(S.keyword,GC.dayShift(tom));
    const hi=GC.toText(GC.encode('HI',{grid:gT})), hi0=GC.toText(GC.encode('HI',{grid:GC.buildGrid(S.keyword,0)}));
    page(`<div class="card">${toggle('scr',S.scramble,'Scramble by date',`Shifts the ${esc(S.keyword||'alphabet')} grid by the day of the month`)}</div>
      <div class="card"><div class="row"><h3 class="grow" style="margin:0">Today · ${fd(today)}</h3><span class="pill live">shift ${GC.dayShift(today)}</span></div><div style="margin-top:8px">${gridHtml(gT,{hl:new Set('HI')})}</div>
      <div class="small" style="margin-top:8px"><b>HI</b> today → <span class="acc">${hi}</span> <span class="muted">(normally ${hi0})</span></div></div>
      <div class="card gmini"><div class="row"><h3 class="grow" style="margin:0">Tomorrow · ${fd(tom)}</h3><span class="pill">shift ${GC.dayShift(tom)}</span></div><div style="margin-top:8px">${gridHtml(gM)}</div></div>
      <div class="warnbox"><b>Light protection only — not private.</b> It stops casual listeners, not anyone determined. Both sides need the same keyword <b>and</b> the same date on their phones. Near midnight, use “Use yesterday’s grid” when decoding.</div>`);
    bindToggle('scr',v=>{ S.scramble=v; save(); toast(v?'Scramble on':'Scramble off'); });
  });

  // ---------- Quick codes (07)
  route(/^\/grid\/quick(?:\?(.*))?$/, async(m)=>{
    S=GC.loadSettings();
    setChrome({title:'Quick codes', back:'#/grid', tab:'reference', actions:'<a class="toplink" href="#/grid">Done</a>'});
    const sel=new URLSearchParams(m[1]||'').get('edit');
    const all=[]; for(let a=7;a<=9;a++) for(let b=1;b<=9;b++) all.push(`${a}-${b}`);
    const list=S.quick.slice().sort((a,b)=>a.code.localeCompare(b.code));
    const row=q=> q.code===sel ? `<div class="qrow sel" style="flex-wrap:wrap"><span class="gqc">${q.code}</span><input id="qp" value="${esc(q.phrase)}" style="flex:1;width:auto;padding:7px 10px" maxlength="40">
        <div style="width:100%;display:flex;gap:8px;margin-top:6px"><select id="qc" style="width:96px;padding:7px 10px">${all.filter(c=>c===q.code||!S.quick.some(x=>x.code===c)).map(c=>`<option ${c===q.code?'selected':''}>${c}</option>`).join('')}</select>
        <button class="btn small primary" id="qsave" style="flex:1">Save</button><button class="btn small danger" id="qdel">Delete</button></div>
        <label class="row small" style="width:100%;margin-top:6px;gap:8px"><input type="checkbox" id="qci" style="width:auto" ${S.checkin.code===q.code?'checked':''}> Use for one-tap check-in</label></div>`
      : `<a class="qrow" href="#/grid/quick?edit=${q.code}" style="text-decoration:none;color:inherit"><span class="gqc">${q.code}</span><span class="grow">${esc(q.phrase)}${S.checkin.code===q.code?' <span class="pill live">check-in</span>':''}</span><span class="ed">›</span></a>`;
    page(`<div class="card" style="padding:2px 14px">${list.map(row).join('')||'<div class="muted small" style="padding:12px 0">No quick codes yet.</div>'}</div>
      <div class="btns" style="margin-top:-4px"><button class="btn" id="qadd">+ Add quick code</button><button class="btn" id="qshare">Share list</button><button class="btn" id="qimp">Import</button></div>
      <div id="qimpbox"></div>
      <div class="card"><h3>How they’re sent</h3><div class="mk">
      <span class="gqc">1-1…5-5</span><span>Grid letters (both numbers 1–5)</span>
      <span class="gqc">7-1…9-9</span><span>Quick codes: first number 7, 8 or 9, so they never clash with letters</span>
      <span class="gqc">6-6</span><span>“Numbers follow”: then digits in pairs (0 = 10 beeps)</span></div>
      <div class="muted small" style="margin-top:8px"><b class="acc">7-1 // 6-6 2-2 3-0</b> = I'm OK · 22:30</div></div>
      <div class="muted small" style="margin:0 2px">Everyone in the group needs the same list. Share list sends a small file; Import lets them Accept or Skip each change.</div>`);
    if(sel && document.getElementById('qsave')){
      $('#qp').focus();
      $('#qsave').onclick=()=>{ const q=S.quick.find(x=>x.code===sel); const p=$('#qp').value.trim(); if(!p){ toast('Enter a phrase'); return; }
        const nc=$('#qc').value; if(S.checkin.code===q.code||$('#qci').checked) S.checkin.code=nc; if(!$('#qci').checked && S.checkin.code===nc && sel!==nc){} q.code=nc; q.phrase=p;
        if($('#qci').checked) S.checkin.code=nc; save(); toast('Saved'); location.hash='#/grid/quick'; };
      $('#qdel').onclick=()=>{ if(!confirm(`Delete quick code ${sel}?`)) return; S.quick=S.quick.filter(x=>x.code!==sel); if(S.checkin.code===sel) S.checkin.code=S.quick[0]?.code||''; save(); location.hash='#/grid/quick'; };
    }
    $('#qadd').onclick=()=>{ const free=all.find(c=>!S.quick.some(x=>x.code===c)); if(!free){ toast('All 27 quick codes are used'); return; } S.quick.push({code:free,phrase:'New phrase'}); save(); location.hash='#/grid/quick?edit='+free; };
    $('#qshare').onclick=()=>C.saveBlob(new Blob([JSON.stringify({format:'gmrs-grid-quick-codes',version:1,quick:S.quick},null,1)],{type:'application/json'}),'grid-quick-codes.json');
    $('#qimp').onclick=async()=>{ const f=await C.pickFile(''); if(!f) return;
      let doc; try{ doc=JSON.parse(await f.text()); if(doc.format!=='gmrs-grid-quick-codes'||!Array.isArray(doc.quick)) throw 0; }catch{ toast('That isn’t a quick codes file'); return; }
      const items=doc.quick.filter(q=>GC.isQuickCode(q.code)&&q.phrase).map(q=>{ const ex=S.quick.find(x=>x.code===q.code); return {q,ex,state:ex&&ex.phrase===q.phrase?'Same':null}; });
      const draw=()=>{ $('#qimpbox').innerHTML=`<div class="card"><h3>Import ${items.length} codes</h3>${items.map((it,i)=>`<div class="qrow"><span class="gqc">${it.q.code}</span><span class="grow">${esc(it.q.phrase)}${it.ex&&it.ex.phrase!==it.q.phrase?`<div class="muted small">yours: ${esc(it.ex.phrase)}</div>`:''}</span>${it.state?`<span class="pill">${it.state}</span>`:`<button class="btn small primary" data-a="${i}">Accept</button><button class="btn small" data-s="${i}">Skip</button>`}</div>`).join('')}</div>`;
        C.view.querySelectorAll('[data-a]').forEach(b=>b.onclick=()=>{ const it=items[+b.dataset.a]; if(it.ex) it.ex.phrase=it.q.phrase; else S.quick.push({code:it.q.code,phrase:it.q.phrase}); save(); it.state='Added'; draw(); });
        C.view.querySelectorAll('[data-s]').forEach(b=>b.onclick=()=>{ items[+b.dataset.s].state='Skipped'; draw(); }); };
      draw(); };
  });
}

// ---------------------------------------------------------------- microphone
const gmic={stream:null,node:null,dec:null,timer:null};
async function startGridMic({sens,auto=true,onChange,onStat}){
  let stream;
  try{ stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:1}}); }
  catch(e){ if(e.name==='NotAllowedError'||e.name==='SecurityError') throw e; stream=await navigator.mediaDevices.getUserMedia({audio:true}); }
  const ctx=audioCtx(); if(ctx.state==='suspended') await ctx.resume().catch(()=>{});
  const src=ctx.createMediaStreamSource(stream);
  const dec=new GC.GridDecoder(ctx.sampleRate,{freq:S.tone||700,sensitivity:sens,auto,onChange});
  const node=ctx.createScriptProcessor(2048,1,1); node.onaudioprocess=e=>dec.process(e.inputBuffer.getChannelData(0));
  const sink=ctx.createGain(); sink.gain.value=0; src.connect(node); node.connect(sink); sink.connect(ctx.destination);
  gmic.timer=setInterval(()=>onStat({freq:dec.freq,auto:dec.auto,unit:dec.unit,snr:dec.snrDb,rms:dec.rmsDb,on:dec.on}),100);
  Object.assign(gmic,{stream,node,dec,src,sink});
}
function stopGridMic(){ if(!gmic.stream) return; clearInterval(gmic.timer); try{ gmic.node.disconnect(); gmic.src.disconnect(); gmic.sink.disconnect(); }catch{} gmic.stream.getTracks().forEach(t=>t.stop()); Object.assign(gmic,{stream:null,node:null,dec:null,timer:null}); }
let tapTimer=null;
window.__grid=GC;
// keep the live mic graph reachable from the page so the browser never collects it mid-listen
window.__gmic=gmic;
