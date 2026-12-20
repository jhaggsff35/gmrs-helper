import * as db from './db.js';
import * as L from './lib.js';
import { APP_VERSION, SEED_VERSION } from './version.js';
import { install as installFeatures, MIGRATIONS } from './features.js';

const $ = s => document.querySelector(s);
const view = $('#view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-'+Date.now().toString(36)+Math.random().toString(36).slice(2));
const fmtBytes = n => n>=1048576 ? (n/1048576).toFixed(1)+' MB' : n>=1024 ? Math.round(n/1024)+' KB' : n+' B';
const now = () => Date.now();

function toast(msg, ms=2600){ const t=$('#toast'); t.textContent=msg; t.hidden=false; clearTimeout(toast._t); toast._t=setTimeout(()=>t.hidden=true, ms); }
function banner(html){ const b=$('#banner'); if(!html){ b.hidden=true; document.body.classList.remove('hasbanner'); return null; } b.innerHTML=html; b.hidden=false; document.body.classList.add('hasbanner'); return b; }

function pickFile(accept){
  return new Promise(res=>{
    const i=document.createElement('input'); i.type='file'; if(accept) i.accept=accept;
    i.style.display='none'; document.body.appendChild(i);
    i.onchange=()=>{ const f=i.files[0]; i.remove(); res(f||null); };
    i.click();
  });
}
async function saveBlob(blob, filename){
  try{
    const file=new File([blob], filename, {type: blob.type||'application/octet-stream'});
    if(navigator.canShare && navigator.share && navigator.canShare({files:[file]})){
      await navigator.share({files:[file], title: filename}); return;
    }
  }catch(e){ if(e && e.name==='AbortError') return; }
  const url=URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download=filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 60000);
}

// ---------------- Repository ----------------
async function fileBlob(path){
  const f=await db.get('files', path); if(f) return f.blob || new Blob([f.data],{type:f.type||'application/octet-stream'});
  const r=await fetch('seed/'+path); if(!r.ok) throw new Error('File not available offline: '+path); return await r.blob();
}
async function radiosWithCounts(){
  const radios=await db.all('radios');
  const chans=await db.all('channels'); const mans=await db.all('manuals');
  for(const r of radios){ r._ch=chans.filter(c=>c.radioUuid===r.uuid).length; r._man=mans.filter(m=>m.radioUuid===r.uuid).length; }
  return radios.sort((a,b)=>(a.order??999)-(b.order??999) || a.name.localeCompare(b.name));
}
async function channelsFor(ru){ const c=await db.byIndex('channels','radioUuid',ru); return c.sort((a,b)=>(a.location??1e9)-(b.location??1e9)||a.id-b.id); }
async function deleteRadio(ru){
  const mans=await db.byIndex('manuals','radioUuid',ru);
  await db.tx(['radios','channels','manuals','files','repeaters'],'readwrite',async(s,p)=>{
    const ids=await p(s.channels.index('radioUuid').getAllKeys(ru)); ids.forEach(id=>s.channels.delete(id));
    for(const m of mans){ s.manuals.delete(m.uuid); s.files.delete(m.storedPath); }
    s.radios.delete(ru);
    const reps=await p(s.repeaters.getAll());
    for(const r of reps){ if((r.linkedRadioUuids||[]).includes(ru)){ r.linkedRadioUuids=r.linkedRadioUuids.filter(x=>x!==ru); s.repeaters.put(r); } }
  });
}
function chFromBundle(c, radioUuid){
  return { radioUuid, location:c.location??null, name:c.name||'', frequencyMhz:c.frequencyMhz??null, duplex:c.duplex||'', offsetMhz:c.offsetMhz??null, toneMode:c.toneMode||'',
    txToneHz:c.txToneHz||'', rxToneHz:c.rxToneHz||'', dtcsCode:c.dtcsCode||'', dtcsPolarity:c.dtcsPolarity||'NN', rxDtcsCode:c.rxDtcsCode||'', crossMode:c.crossMode||'',
    mode:c.mode||'FM', tStep:c.tStep||'12.50', skip:c.skip||'', power:c.power||'', comment:c.comment||'' };
}
const chToBundle = c => { const o=chFromBundle(c,null); delete o.radioUuid; return o; };

// Same rules as the Android app (Repository.importBundle + MergeRules)
async function importBundle(doc, files, replace){
  if(!doc || doc.format && doc.format!=='gmrs-helper-bundle') throw new Error('This is not a GMRS Helper backup.');
  const stats={radios:0,channels:0,manuals:0,repeaters:0,notes:0};
  await db.tx(['radios','channels','manuals','files','repeaters','notes'],'readwrite',async(s,p)=>{
    if(replace){ for(const n of ['radios','channels','manuals','files','repeaters','notes']) s[n].clear(); }
    for(const [path,f] of files) s.files.put(f);
    let existingRadios = replace ? [] : await p(s.radios.getAll());
    const uuidMap={};
    let order=0;
    for(const br of doc.radios||[]){
      order++;
      let ex = existingRadios.find(r=>br.uuid && r.uuid===br.uuid) || (L.normName(br.name) && existingRadios.find(r=>L.normName(r.name)===L.normName(br.name)));
      const radio={ uuid: ex?.uuid || br.uuid || uuid(), name: ex?.name || br.name || 'Radio', makeModel: br.makeModel || ex?.makeModel || '', type: br.type || ex?.type || 'handheld',
        callsign: ex?.callsign || br.callsign || '', serial: ex?.serial || br.serial || '', notes: ex?.notes || br.notes || '', photo: ex?.photo || br.photo || null,
        order: ex?.order ?? order, createdAt: ex?.createdAt || now(), updatedAt: now() };
      s.radios.put(radio); if(!ex){ existingRadios.push(radio); stats.radios++; }
      uuidMap[br.uuid]=radio.uuid;
      const exCh = ex ? await p(s.channels.index('radioUuid').getAll(radio.uuid)) : [];
      for(const c of br.channels||[]){ const n=chFromBundle(c, radio.uuid); if(!exCh.some(e=>L.channelsMatch(e,n))){ s.channels.add(n); stats.channels++; } }
      const exMan = ex ? await p(s.manuals.index('radioUuid').getAll(radio.uuid)) : [];
      for(const bm of br.manuals||[]){
        const a = exMan.find(m=>bm.uuid&&m.uuid===bm.uuid) || exMan.find(m=>bm.storedPath&&m.storedPath===bm.storedPath) || exMan.find(m=>L.normName(m.displayName)===L.normName(bm.displayName));
        if(a){ s.manuals.put({...a, displayName:bm.displayName, storedPath:bm.storedPath, mimeType:bm.mimeType, sizeBytes:bm.sizeBytes||0}); }
        else { s.manuals.put({uuid:bm.uuid||uuid(), radioUuid:radio.uuid, displayName:bm.displayName, storedPath:bm.storedPath, mimeType:bm.mimeType||'application/pdf', sizeBytes:bm.sizeBytes||0, createdAt:now()}); stats.manuals++; }
      }
    }
    for(const br of doc.repeaters||[]){
      const ex=await p(s.repeaters.get(br.uuid));
      s.repeaters.put({uuid:br.uuid||uuid(), name:br.name||'', location:br.location||'', outputMhz:br.outputMhz??null, inputMhz:br.inputMhz??null, tone:br.tone||'', notes:br.notes||'',
        linkedRadioUuids:(br.linkedRadioUuids||[]).map(u=>uuidMap[u]||u), createdAt:ex?.createdAt||now(), updatedAt:now()});
      if(!ex) stats.repeaters++;
    }
    for(const bn of doc.notes||[]){ const ex=await p(s.notes.get(bn.uuid)); s.notes.put({uuid:bn.uuid||uuid(), title:bn.title||'', body:bn.body||'', updatedAt:now()}); if(!ex) stats.notes++; }
  });
  return stats;
}
async function unpackBundle(file){
  const buf=new Uint8Array(await file.arrayBuffer());
  const isZip = buf[0]===0x50&&buf[1]===0x4B&&buf[2]===0x03&&buf[3]===0x04;
  if(!isZip) return {doc: JSON.parse(new TextDecoder().decode(buf)), files: new Map()};
  const zip=await JSZip.loadAsync(buf); let doc=null; const files=new Map();
  for(const [name,entry] of Object.entries(zip.files)){
    if(entry.dir) continue; const path=name.trim().replace(/^\/+/,'');
    if(path==='data.gmrs.json'||path.endsWith('.gmrs.json')) doc=JSON.parse(await entry.async('string'));
    else { const mime = /\.pdf$/i.test(path)?'application/pdf':/\.jpe?g$/i.test(path)?'image/jpeg':/\.png$/i.test(path)?'image/png':'application/octet-stream';
      files.set(path, {path, data:await entry.async('arraybuffer'), type:mime}); }
  }
  if(!doc) throw new Error('The zip does not contain data.gmrs.json');
  return {doc, files};
}
async function buildBundleDoc(){
  const radios=await radiosWithCounts(); const mans=await db.all('manuals');
  const doc={format:'gmrs-helper-bundle',version:1,exportedAt:new Date().toISOString(),radios:[],repeaters:[],notes:[]};
  const paths=new Set();
  for(const r of radios){
    const ch=await channelsFor(r.uuid); const rm=mans.filter(m=>m.radioUuid===r.uuid);
    rm.forEach(m=>paths.add(m.storedPath)); if(r.photo) paths.add(r.photo);
    doc.radios.push({uuid:r.uuid,name:r.name,makeModel:r.makeModel||'',type:r.type||'handheld',callsign:r.callsign||'',serial:r.serial||'',notes:r.notes||'',photo:r.photo||null,
      channels:ch.map(chToBundle), manuals:rm.map(m=>({uuid:m.uuid,displayName:m.displayName,storedPath:m.storedPath,mimeType:m.mimeType,sizeBytes:m.sizeBytes||0}))});
  }
  doc.repeaters=(await db.all('repeaters')).map(r=>({uuid:r.uuid,name:r.name,location:r.location||'',outputMhz:r.outputMhz??null,inputMhz:r.inputMhz??null,tone:r.tone||'',notes:r.notes||'',linkedRadioUuids:r.linkedRadioUuids||[]}));
  doc.notes=(await db.all('notes')).map(n=>({uuid:n.uuid,title:n.title,body:n.body}));
  return {doc, paths:[...paths]};
}
async function exportBundleZip(onProgress){
  const {doc,paths}=await buildBundleDoc(); const zip=new JSZip();
  zip.file('data.gmrs.json', JSON.stringify(doc,null,2));
  let i=0; for(const p of paths){ try{ zip.file(p, await fileBlob(p)); }catch(e){ console.warn(e); } onProgress && onProgress(++i, paths.length); }
  return await zip.generateAsync({type:'blob', mimeType:'application/zip', compression:'STORE'});
}
async function loadSeed(replace){
  const r=await fetch('seed/data.gmrs.json'); if(!r.ok) throw new Error('Bundled data is not available.');
  const st=await importBundle(await r.json(), new Map(), replace);
  await db.setMeta('seeded', true); await db.setMeta('seedVersion', SEED_VERSION);
  return st;
}

// ---------------- UI helpers ----------------
function setChrome({title='GMRS Helper', back=null, tab=null, actions=''}){
  $('#title').textContent=title;
  const bb=$('#backBtn'); bb.hidden=!back; bb.onclick = back ? ()=>{ if(typeof back==='function') back(); else location.hash=back; } : null;
  $('#topAction').innerHTML=actions;
  document.body.classList.toggle('notabs', !tab);
  document.body.dataset.tab = tab || '';
  document.querySelectorAll('#tabs a').forEach(a=>a.classList.toggle('on', a.dataset.tab===tab));
}
const statsMsg = st => `Added ${st.radios} radio(s), ${st.channels} channel(s), ${st.manuals} manual(s)` + (st.repeaters?`, ${st.repeaters} repeater(s)`:'') + '.';

// ---------------- Views ----------------
const routes = [];
const route = (re, fn) => routes.push([re, fn]);
let importState=null;   // pending CSV import
const chFilter={};      // per radio {q, f, all}

route(/^\/?$|^\/radios$/, async()=>{
  setChrome({title:'My Radios', tab:'radios', actions:`<a class="btn small primary" href="#/radio-edit/new">+ Add</a>`});
  const radios=await radiosWithCounts();
  view.innerHTML = `<a class="btn primary block" id="openComms" href="#/comms" style="margin:0 0 10px">Open comms plan</a><div class="btns"><button class="btn" id="impCsv">Import CHIRP / CSV</button></div>` + (radios.length ? `<div class="radiolist">${radios.map(r=>`
    <a class="card row" href="#/radio/${encodeURIComponent(r.uuid)}" data-radio="${esc(r.uuid)}">
      ${r.photo?`<img class="thumb" data-photo="${esc(r.photo)}" alt="">`:''}
      <div class="grow"><h2>${esc(r.name)}</h2>
      <div class="muted">${esc(r.makeModel && r.makeModel!==r.name ? r.makeModel+' · ' : '')}${esc(L.RADIO_TYPES[r.type]||r.type)}${r.callsign?' · '+esc(r.callsign):''}</div>
      <div style="margin-top:6px"><span class="pill">${r._ch} channels</span><span class="pill">${r._man} manual${r._man===1?'':'s'}</span></div></div>
      <span class="muted" style="font-size:22px">›</span></a>`).join('')}</div>` : `<div class="empty">No radios yet. Tap <b>+ Add</b> to add one.</div>`);
  view.querySelectorAll('img[data-photo]').forEach(async img=>{ try{ img.src=URL.createObjectURL(await fileBlob(img.dataset.photo)); }catch{} });
  view.insertAdjacentHTML('beforeend', `<p class="muted small homehint">One tap from here, or add a Comms plan shortcut to your Home Screen (open <b>Comms plan</b> in Safari → Share → Add to Home Screen).</p>
    <a class="fab" href="#/comms/quick" id="fab"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>Comms plan</a>`);
  $('#impCsv').onclick=()=>startCsvImport(null);
});

route(/^\/radio\/(.+)$/, async(m)=>{
  const ru=decodeURIComponent(m[1]); const r=await db.get('radios', ru);
  if(!r){ location.hash='#/radios'; return; }
  setChrome({title:r.name, back:'#/radios', tab:'radios', actions:`<a class="btn small" href="#/radio-edit/${encodeURIComponent(ru)}">Edit</a>`});
  const [chans, allMans] = await Promise.all([channelsFor(ru), db.byIndex('manuals','radioUuid',ru)]);
  const isChirp = x => /\.(csv|img|chirp)$/i.test(x.storedPath||'') || /\.(csv|img)$/i.test(x.displayName||'');
  const mans = allMans.filter(x=>!isChirp(x)), chirps = allMans.filter(isChirp);
  const chirpBlobs = {}; await Promise.all(chirps.map(async x=>{ try{ chirpBlobs[x.uuid]=await fileBlob(x.storedPath); }catch{} }));
  const st = chFilter[ru] ||= {q:'', f:'all', all:false};
  view.innerHTML = `
  <div class="card">
    <div class="row">${r.photo?`<img class="thumb" id="ph" alt="">`:''}<div class="grow"><h2>${esc(r.name)}</h2>
    <div class="muted">${esc(r.makeModel||'')} · ${esc(L.RADIO_TYPES[r.type]||r.type)}</div></div></div>
    ${r.callsign||r.serial?`<div class="small" style="margin-top:8px">${r.callsign?'Callsign: <b>'+esc(r.callsign)+'</b> ':''}${r.serial?' Serial: '+esc(r.serial):''}</div>`:''}
    ${r.notes?`<p class="small" style="white-space:pre-wrap;margin:8px 0 0">${esc(r.notes)}</p>`:''}
  </div>
  <div class="card"><h3>Manuals & files</h3>
    ${mans.length? mans.map(x=>`<a class="row" style="padding:8px 0;border-bottom:1px solid var(--outline);color:inherit;text-decoration:none" href="#/manual/${encodeURIComponent(x.uuid)}">
      <span style="font-size:22px">${/pdf/.test(x.mimeType)?'📄':'🗂️'}</span><span class="grow">${esc(x.displayName)}<br><span class="muted small">${fmtBytes(x.sizeBytes||0)}</span></span><span class="muted">›</span></a>`).join('') : '<div class="muted">No manuals yet.</div>'}
    <button class="btn block" id="addMan">+ Add manual (PDF or file)</button>
  </div>
  <div class="card"><h3>CHIRP files</h3>
    ${chirps.length ? chirps.map(x=>`<div class="row" style="padding:8px 0;border-bottom:1px solid var(--outline)">
      <span style="font-size:20px">${/\.img$/i.test(x.storedPath)?'💾':'📑'}</span><span class="grow small"><b>${esc(x.displayName)}</b><br><span class="muted">${/\.img$/i.test(x.storedPath)?'CHIRP radio image — open in CHIRP':'CHIRP CSV'} · ${fmtBytes(x.sizeBytes||0)}</span></span>
      <button class="btn small" data-dl="${esc(x.uuid)}" ${chirpBlobs[x.uuid]?'':'disabled'}>Download</button></div>`).join('') : '<div class="muted small">No CHIRP files attached.</div>'}
    <button class="btn block" id="exp2" ${chans.length?'':'disabled'}>Download current channels (CHIRP CSV)</button>
    <p class="muted small" style="margin:6px 0 0">“Current channels” includes any edits you made in this app.</p>
  </div>
  <div class="card"><h3>Channels (${chans.length})</h3>
    <div class="btns"><button class="btn" id="imp">Import CSV</button><button class="btn" id="exp" ${chans.length?'':'disabled'}>Export CHIRP CSV</button><a class="btn" href="#/channel/${encodeURIComponent(ru)}/new">+ Channel</a></div>
    ${chans.length?`<input id="q" type="search" placeholder="Search name, frequency, tone…" value="${esc(st.q)}" autocomplete="off">
    <div class="chips" id="chips">${[['all','All'],['gmrs','GMRS/FRS'],['rpt','Repeater (+/−)'],['tone','Has tone'],['other','Other bands']].map(([k,l])=>`<button class="chip ${st.f===k?'on':''}" data-f="${k}">${l}</button>`).join('')}</div>
    <div id="chcount" class="muted small" style="margin-bottom:6px"></div><div class="chlist" id="chlist"></div><div id="more"></div>`:'<div class="muted">No channels yet. Import a CHIRP CSV or add channels by hand.</div>'}
  </div>
  <button class="btn danger block" id="delRadio">Delete this radio</button>`;
  if(r.photo){ try{ $('#ph').src=URL.createObjectURL(await fileBlob(r.photo)); }catch{} }
  const isGmrs = f => f!=null && f>=462.5 && f<=467.75;
  function renderList(){
    const q=st.q.trim().toLowerCase();
    let list=chans.filter(c=>{
      if(st.f==='gmrs' && !isGmrs(c.frequencyMhz)) return false;
      if(st.f==='rpt' && !['+','-'].includes((c.duplex||'').trim())) return false;
      if(st.f==='tone' && !(c.toneMode||'').trim()) return false;
      if(st.f==='other' && isGmrs(c.frequencyMhz)) return false;
      if(!q) return true;
      return (c.name||'').toLowerCase().includes(q) || L.fmtMhz(c.frequencyMhz,6).includes(q) || String(c.location??'')===q || L.toneLabel(c).toLowerCase().includes(q) || (c.comment||'').toLowerCase().includes(q);
    });
    $('#chcount').textContent = `${list.length} of ${chans.length} shown`;
    const lim = st.all ? list.length : 200;
    $('#chlist').innerHTML = list.slice(0,lim).map(c=>{
      const tx=L.txMhz(c); const d=(c.duplex||'').trim();
      return `<a class="ch" href="#/channel/${encodeURIComponent(ru)}/${c.id}"><span class="loc">${c.location??''}</span><span class="nm">${esc(c.name||'(no name)')}</span><span class="fq">${L.fmtMhz(c.frequencyMhz)}</span>
      <span class="sub">${d==='+'||d==='-'?`TX ${L.fmtMhz(tx)} (${d}${L.fmtMhz(c.offsetMhz)})`:d==='split'?`Split TX ${L.fmtMhz(tx)}`:d==='off'?'RX only':'Simplex'} · ${esc(L.toneLabel(c))} · ${esc(c.mode||'FM')}${c.power?' · '+esc(c.power):''}</span></a>`;
    }).join('') || '<div class="empty">No matching channels.</div>';
    $('#more').innerHTML = list.length>lim ? `<button class="btn block" id="showAll">Show all ${list.length}</button>` : '';
    if(list.length>lim) $('#showAll').onclick=()=>{ st.all=true; renderList(); };
  }
  if(chans.length){
    renderList();
    $('#q').oninput=e=>{ st.q=e.target.value; st.all=false; renderList(); };
    $('#chips').onclick=e=>{ const b=e.target.closest('.chip'); if(!b) return; st.f=b.dataset.f; st.all=false; $('#chips').querySelectorAll('.chip').forEach(x=>x.classList.toggle('on',x===b)); renderList(); };
  }
  $('#imp').onclick=()=>startCsvImport(ru);
  const expCur=()=>{ const csv=L.exportChirp(chans); saveBlob(new Blob([csv],{type:'text/csv'}), r.name.replace(/[^\w\- ]+/g,'').replace(/\s+/g,'_')+'_chirp.csv'); };
  $('#exp').onclick=expCur; $('#exp2').onclick=expCur;
  view.querySelectorAll('[data-dl]').forEach(b=>b.onclick=()=>{ const x=chirps.find(y=>y.uuid===b.dataset.dl); const bl=chirpBlobs[x.uuid]; if(bl) saveBlob(new Blob([bl],{type:/\.img$/i.test(x.storedPath)?'application/octet-stream':'text/csv'}), x.displayName); });
  $('#addMan').onclick=async()=>{
    const f=await pickFile(); if(!f) return;
    const mu=uuid(); const ext=(f.name.match(/\.[A-Za-z0-9]{1,6}$/)||[''])[0].toLowerCase();
    const path=`manuals/${ru}/${mu}${ext}`; const mime=f.type || (ext==='.pdf'?'application/pdf':'application/octet-stream');
    await db.put('files',{path, data:await f.arrayBuffer(), type:mime});
    await db.put('manuals',{uuid:mu, radioUuid:ru, displayName:f.name, storedPath:path, mimeType:mime, sizeBytes:f.size, createdAt:now()});
    toast('Manual added'); render();
  };
  $('#delRadio').onclick=async()=>{ if(!confirm(`Delete ${r.name} and its ${chans.length} channels and manuals?`)) return; await deleteRadio(ru); toast('Radio deleted'); location.hash='#/radios'; };
});

route(/^\/radio-edit\/(.+)$/, async(m)=>{
  const id=decodeURIComponent(m[1]); const isNew=id==='new';
  const r = isNew ? {uuid:uuid(), name:'', makeModel:'', type:'handheld', callsign:'', serial:'', notes:'', photo:null, createdAt:now()} : await db.get('radios', id);
  if(!r){ location.hash='#/radios'; return; }
  setChrome({title:isNew?'Add radio':'Edit radio', back: isNew?'#/radios':'#/radio/'+encodeURIComponent(id)});
  view.innerHTML=`<div class="card">
    <label class="f">Name *</label><input id="name" value="${esc(r.name)}" placeholder="e.g. Truck radio">
    <label class="f">Make / model</label><input id="mm" value="${esc(r.makeModel)}" placeholder="e.g. Baofeng UV-5R">
    <label class="f">Type</label><select id="type">${Object.entries(L.RADIO_TYPES).map(([k,v])=>`<option value="${k}" ${r.type===k?'selected':''}>${v}</option>`).join('')}</select>
    <div class="grid2"><div><label class="f">Callsign</label><input id="cs" value="${esc(r.callsign)}" autocapitalize="characters"></div>
    <div><label class="f">Serial</label><input id="sn" value="${esc(r.serial)}"></div></div>
    <label class="f">Notes</label><textarea id="notes">${esc(r.notes)}</textarea>
    <label class="f">Photo</label><div class="row"><img class="thumb" id="ph" alt="" ${r.photo?'':'hidden'}><button class="btn" id="pickPh">Choose photo</button></div>
    <button class="btn primary block" id="save">Save</button></div>`;
  let photoBlob=null;
  if(r.photo){ try{ $('#ph').src=URL.createObjectURL(await fileBlob(r.photo)); }catch{} }
  $('#pickPh').onclick=async()=>{ const f=await pickFile('image/*'); if(!f) return; photoBlob=f; const ph=$('#ph'); ph.src=URL.createObjectURL(f); ph.hidden=false; };
  $('#save').onclick=async()=>{
    const name=$('#name').value.trim(); if(!name){ toast('Please enter a name'); return; }
    Object.assign(r,{name, makeModel:$('#mm').value.trim(), type:$('#type').value, callsign:$('#cs').value.trim().toUpperCase(), serial:$('#sn').value.trim(), notes:$('#notes').value, updatedAt:now()});
    if(photoBlob){ const ext=(photoBlob.type.includes('png')?'.png':'.jpg'); const path=`photos/${r.uuid}${ext}`; await db.put('files',{path, data:await photoBlob.arrayBuffer(), type:photoBlob.type||'image/jpeg'}); r.photo=path; }
    await db.put('radios', r); toast('Saved'); location.hash='#/radio/'+encodeURIComponent(r.uuid);
  };
});

const CH_FIELDS=[['location','Location (slot)','number'],['name','Name','text'],['frequencyMhz','RX frequency (MHz)','decimal'],['duplex','Duplex','sel:|+|-|split|off'],['offsetMhz','Offset (MHz) / TX freq for split','decimal'],
 ['toneMode','Tone mode','sel:|Tone|TSQL|DTCS|Cross|TSQL-R|DTCS-R'],['txToneHz','TX CTCSS (rToneFreq)','ctcss'],['rxToneHz','RX CTCSS (cToneFreq)','ctcss'],['dtcsCode','DCS code','dcs'],['dtcsPolarity','DCS polarity','sel:NN|NR|RN|RR'],
 ['rxDtcsCode','RX DCS code','dcs'],['crossMode','Cross mode','text'],['mode','Mode','sel:FM|NFM|AM|DMR|DV'],['tStep','Tuning step','text'],['skip','Skip','sel:|S|P'],['power','Power','text'],['comment','Comment','text']];
route(/^\/channel\/([^/]+)\/(.+)$/, async(m)=>{
  const ru=decodeURIComponent(m[1]); const cid=m[2]; const isNew=cid==='new';
  const radio=await db.get('radios',ru); if(!radio){ location.hash='#/radios'; return; }
  let c;
  if(isNew){ const ex=await channelsFor(ru); const max=ex.reduce((a,x)=>Math.max(a,x.location??0),0); c=chFromBundle({location:max+1},ru); }
  else c=await db.get('channels', Number(cid));
  if(!c){ location.hash='#/radio/'+m[1]; return; }
  setChrome({title:isNew?'New channel':(c.name||'Channel'), back:'#/radio/'+m[1]});
  const field=([k,label,t])=>{ const v=c[k]??'';
    if(t.startsWith('sel:')){ const opts=t.slice(4).split('|'); if(v&&!opts.includes(v)) opts.push(v); return `<label class="f">${label}</label><select id="f_${k}">${opts.map(o=>`<option value="${esc(o)}" ${o===v?'selected':''}>${o||'(none)'}</option>`).join('')}</select>`; }
    const list = t==='ctcss'?'dl_ctcss':t==='dcs'?'dl_dcs':'';
    return `<label class="f">${label}</label><input id="f_${k}" value="${esc(v)}" ${t==='number'?'inputmode="numeric"':t==='decimal'||t==='ctcss'?'inputmode="decimal"':''} ${list?`list="${list}"`:''}>`; };
  const tx=L.txMhz(c);
  view.innerHTML=`<div class="card"><div class="muted small">${esc(radio.name)} · TX ${L.fmtMhz(tx)} MHz · ${esc(L.toneLabel(c))}</div>
    <div class="grid2">${CH_FIELDS.slice(0,2).map(field).join('')}</div>${CH_FIELDS.slice(2).map(field).join('')}
    <datalist id="dl_ctcss">${L.CTCSS.map(t=>`<option value="${t}">`).join('')}</datalist><datalist id="dl_dcs">${L.DCS.map(t=>`<option value="${t}">`).join('')}</datalist>
    <div id="across"></div>
    <button class="btn primary block" id="save">Save channel</button>${isNew?'':'<button class="btn danger block" id="del">Delete channel</button>'}</div>`;
  // Same memory slot on other radios (e.g. CH 8 "8 RPT" on all four handhelds)
  const others=[];
  if(!isNew && c.location!=null){
    for(const r2 of await db.all('radios')){ if(r2.uuid===ru) continue;
      const m2=(await db.byIndex('channels','radioUuid',r2.uuid)).find(x=>x.location===c.location);
      if(m2) others.push({radio:r2, ch:m2, same: L.normName(m2.name)===L.normName(c.name) || L.channelsMatch(m2,c)}); }
  }
  if(others.length) $('#across').innerHTML=`<div class="card" style="background:var(--surface2);margin:12px 0 0"><h3>Also change CH ${c.location} on</h3>
    ${others.map((o,i)=>`<label class="row small" style="padding:4px 0"><input type="checkbox" style="width:auto" data-o="${i}" ${o.same?'checked':''}> ${esc(o.radio.name)} <span class="muted">· ${esc(o.ch.name||'(no name)')} ${L.fmtMhz(o.ch.frequencyMhz)}</span></label>`).join('')}
    <div class="muted small">Only the fields you change here are copied. Other settings on those radios stay the same.</div></div>`;
  const before={...c};
  $('#save').onclick=async()=>{
    for(const [k,,t] of CH_FIELDS){ const v=$('#f_'+k).value.trim(); c[k]= k==='location'?L.parseIntish(v) : (k==='frequencyMhz'||k==='offsetMhz')?L.parseMhz(v) : v; }
    if(c.frequencyMhz==null && !c.name){ toast('Enter a frequency or a name'); return; }
    if(isNew) delete c.id; await db.put('channels', c);
    const changed=CH_FIELDS.map(f=>f[0]).filter(k=>k!=='location' && before[k]!==c[k]);
    let n=0;
    for(const cb of view.querySelectorAll('#across input[data-o]:checked')){ const o=others[Number(cb.dataset.o)]; const upd={...o.ch}; changed.forEach(k=>upd[k]=c[k]); await db.put('channels', upd); n++; }
    toast(n?`Saved on this radio and ${n} other${n>1?'s':''}`:'Channel saved'); location.hash='#/radio/'+m[1];
  };
  if(!isNew) $('#del').onclick=async()=>{ if(!confirm('Delete this channel?')) return; await db.del('channels', c.id); toast('Deleted'); location.hash='#/radio/'+m[1]; };
});

// ---- CSV import flow ----
async function startCsvImport(targetUuid){
  const f=await pickFile('.csv,text/csv,text/comma-separated-values,text/plain,.img,.chirp,application/octet-stream'); if(!f) return;
  const bytes=new Uint8Array(await f.arrayBuffer()); const name=f.name.toLowerCase();
  const text = L.isMostlyText(bytes) ? new TextDecoder().decode(bytes) : null;
  const first = text ? (text.split(/\r?\n/).find(l=>l.trim())||'') : '';
  const looksCsv = text && first.includes(',') && (/frequency|location/i.test(first) || ['location','name','frequency'].includes(L.normalizeHeader(first.split(',')[0])));
  if(!looksCsv && (name.endsWith('.img')||name.endsWith('.chirp')||!text)){
    alert("This looks like a CHIRP radio image (.img). Those files are different for every radio, so GMRS Helper can't read them directly.\n\nIn CHIRP, open the image, then choose File → Export → CSV and import that CSV here.\n\n(Tip: you can still keep the .img with a radio by adding it under “Manuals & files”.)");
    return;
  }
  const parsed=L.parseCsv(text);
  importState={fileName:f.name, text, parsed, mapping:parsed.mapping, targetUuid, mode:'add'};
  location.hash = parsed.recognized ? '#/import/preview' : '#/import/map';
}
route(/^\/import\/map$/, async()=>{
  if(!importState){ location.hash='#/radios'; return; }
  const st=importState; const hs=st.parsed.headers;
  setChrome({title:'Match columns', back:()=>history.back()});
  view.innerHTML=`<div class="card"><p class="small" style="margin-top:0">“${esc(st.fileName)}” isn't a standard CHIRP CSV. Tell me which column holds each value (Frequency is required).</p>
  ${L.FIELDS.map(k=>`<div class="maprow"><span class="small">${L.FIELD_LABELS[k]}</span><select data-k="${k}"><option value="">—</option>${hs.map((h,i)=>`<option value="${i}" ${st.mapping[k]===i?'selected':''}>${esc(h||'Column '+(i+1))}</option>`).join('')}</select></div>`).join('')}
  <button class="btn primary block" id="go">Preview</button></div>`;
  $('#go').onclick=()=>{
    const mp={}; view.querySelectorAll('select[data-k]').forEach(s=>mp[s.dataset.k]= s.value===''?null:Number(s.value));
    if(mp.frequency==null){ toast('Pick the Frequency column'); return; }
    st.mapping=mp; st.parsed=L.parseCsv(st.text, mp); location.hash='#/import/preview';
  };
});
route(/^\/import\/preview$/, async()=>{
  if(!importState){ location.hash='#/radios'; return; }
  const st=importState; const ch=st.parsed.channels; const radios=await radiosWithCounts();
  setChrome({title:'Import preview', back:()=>history.back()});
  const guess = st.fileName.replace(/\.csv$/i,'').replace(/_\d{8}$/,'').replace(/_/g,' ');
  view.innerHTML=`<div class="card"><h3>${esc(st.fileName)}</h3>
    <div class="small">${ch.length} channel(s) found${st.parsed.recognized?' · CHIRP format':''}</div>
    ${st.parsed.warnings.length?`<details class="small muted"><summary>${st.parsed.warnings.length} note(s)</summary>${st.parsed.warnings.slice(0,50).map(esc).join('<br>')}</details>`:''}
    <div class="chlist" style="margin-top:8px">${ch.slice(0,8).map(c=>`<div class="ch"><span class="loc">${c.location??''}</span><span class="nm">${esc(c.name)}</span><span class="fq">${L.fmtMhz(c.frequencyMhz)}</span><span class="sub">${esc(L.toneLabel(c))}</span></div>`).join('')}</div>
    ${ch.length>8?`<div class="muted small" style="margin-top:4px">…and ${ch.length-8} more</div>`:''}</div>
  <div class="card"><h3>Put them in</h3>
    <select id="tgt">${radios.map(r=>`<option value="${esc(r.uuid)}" ${r.uuid===st.targetUuid?'selected':''}>${esc(r.name)} (${r._ch} ch)</option>`).join('')}<option value="__new" ${st.targetUuid?'':'selected'}>➕ New radio…</option></select>
    <div id="newName"><label class="f">New radio name</label><input id="nn" value="${esc(guess)}"></div>
    <label class="f">How</label><select id="how"><option value="add">Add to existing channels (skip duplicates)</option><option value="replace">Replace this radio's channels</option></select>
    <button class="btn primary block" id="go" ${ch.length?'':'disabled'}>Import ${ch.length} channels</button></div>`;
  const sync=()=>{ $('#newName').hidden = $('#tgt').value!=='__new'; }; sync(); $('#tgt').onchange=sync;
  $('#go').onclick=async()=>{
    let ru=$('#tgt').value;
    if(ru==='__new'){ const name=$('#nn').value.trim()||'Imported radio'; ru=uuid(); await db.put('radios',{uuid:ru,name,makeModel:name,type:'handheld',callsign:'',serial:'',notes:`Imported from ${st.fileName}`,photo:null,createdAt:now(),updatedAt:now()}); }
    const replace=$('#how').value==='replace';
    let added=0, skipped=0;
    await db.tx('channels','readwrite',async(s,p)=>{
      const ex = await p(s.index('radioUuid').getAll(ru));
      if(replace) ex.forEach(e=>s.delete(e.id));
      for(const c of ch){ const n=chFromBundle(c, ru); if(!replace && ex.some(e=>L.channelsMatch(e,n))){ skipped++; continue; } s.add(n); added++; }
    });
    importState=null; toast(`Imported ${added} channel(s)${skipped?`, skipped ${skipped} duplicate(s)`:''}`, 3500);
    location.replace('#/radio/'+encodeURIComponent(ru));
  };
});

// ---- Manual viewer (pdf.js) ----
let pdfjsP=null;
const loadPdfjs = () => pdfjsP ||= import('./vendor/pdfjs/pdf.min.mjs').then(m=>{ m.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdfjs/pdf.worker.min.mjs', location.href).href; return m; });
route(/^\/manual\/(.+)$/, async(m)=>{
  const mu=decodeURIComponent(m[1]); const man=await db.get('manuals', mu); if(!man){ location.hash='#/radios'; return; }
  const radio=await db.get('radios', man.radioUuid);
  setChrome({title:man.displayName, back:'#/radio/'+encodeURIComponent(man.radioUuid), actions:`<button class="btn small" id="shareMan">Share</button>`});
  view.innerHTML=`<div class="muted small">${esc(radio?.name||'')} · ${fmtBytes(man.sizeBytes||0)}</div><div id="pdfarea"><div class="empty">Loading…</div></div>`;
  let blob;
  try{ blob=await fileBlob(man.storedPath); }catch(e){ $('#pdfarea').innerHTML=`<div class="empty">${esc(e.message)}<br>Open the app once while online so it can save the manuals.</div>`; return; }
  $('#shareMan').onclick=()=>saveBlob(blob, man.displayName);
  const isPdf = /pdf/i.test(man.mimeType) || /\.pdf$/i.test(man.storedPath);
  if(!isPdf){ $('#pdfarea').innerHTML=`<div class="card"><p>This file (${esc(man.displayName)}) can't be shown inside the app.</p><p class="small muted">Tap <b>Share</b> to save it to Files or send it to another app (for example CHIRP on a computer).</p></div>`; return; }
  const pdfjs=await loadPdfjs();
  const doc=await pdfjs.getDocument({data:new Uint8Array(await blob.arrayBuffer()), isEvalSupported:false}).promise;
  if(!location.hash.startsWith('#/manual/')) return;
  let zoom=1;
  $('#pdfarea').innerHTML=`<div class="pdfbar"><button class="btn small" id="zo">−</button><span class="small" id="zl">100%</span><button class="btn small" id="zi">+</button><span class="grow"></span><span class="muted small" id="pg">${doc.numPages} pages</span></div><div class="pdfwrap" id="pw"></div>`;
  const pw=$('#pw'); const first=await doc.getPage(1); const vp1=first.getViewport({scale:1});
  const pages=[];
  const dpr=Math.min(window.devicePixelRatio||1, 2);
  function layout(){
    const cssW=Math.floor(pw.clientWidth*zoom)-8; const ratio=vp1.height/vp1.width;
    pw.innerHTML=''; pages.length=0; io.disconnect();
    for(let i=1;i<=doc.numPages;i++){ const cv=document.createElement('canvas'); cv.className='pdfpage'; cv.style.width=cssW+'px'; cv.style.height=Math.round(cssW*ratio)+'px'; cv.dataset.p=i; pw.appendChild(cv); pages.push(cv); io.observe(cv); }
    $('#zl').textContent=Math.round(zoom*100)+'%';
  }
  const rendering=new Map();
  async function renderPage(cv){
    const i=Number(cv.dataset.p); if(cv.dataset.done==='1'||rendering.has(i)) return;
    rendering.set(i,true);
    try{ const page=await doc.getPage(i); const cssW=parseFloat(cv.style.width); const vp=page.getViewport({scale:1}); const scale=cssW/vp.width*dpr;
      const v=page.getViewport({scale}); cv.width=Math.floor(v.width); cv.height=Math.floor(v.height); cv.style.height=(v.height/dpr)+'px';
      await page.render({canvasContext:cv.getContext('2d'), viewport:v}).promise; cv.dataset.done='1'; }
    catch(e){ console.warn(e); } finally{ rendering.delete(i); }
  }
  const io=new IntersectionObserver(ents=>{ for(const e of ents){ const cv=e.target;
      if(e.isIntersecting) renderPage(cv);
      else if(cv.dataset.done==='1' && Math.abs(e.boundingClientRect.top) > window.innerHeight*4){ cv.width=1; cv.height=1; cv.dataset.done='0'; } // free memory on iPhone
    } }, {rootMargin:'800px 0px'});
  layout();
  $('#zi').onclick=()=>{ zoom=Math.min(3, zoom+0.5); layout(); };
  $('#zo').onclick=()=>{ zoom=Math.max(1, zoom-0.5); layout(); };
});

// ---- Repeaters ----
route(/^\/repeaters$/, async()=>{
  setChrome({title:'Repeaters', tab:'repeaters', actions:`<a class="btn small primary" href="#/repeater/new">+ Add</a>`});
  const reps=(await db.all('repeaters')).sort((a,b)=>a.name.localeCompare(b.name)); const radios=await db.all('radios');
  view.innerHTML = reps.length ? reps.map(r=>`<a class="card" href="#/repeater/${encodeURIComponent(r.uuid)}"><h2>${esc(r.name)}</h2>
    <div class="muted">${esc(r.location||'')}</div>
    <div class="small" style="margin-top:4px">Out ${L.fmtMhz(r.outputMhz)} · In ${L.fmtMhz(r.inputMhz)}${r.tone?' · Tone '+esc(r.tone):''}</div>
    ${(r.linkedRadioUuids||[]).length?`<div style="margin-top:6px">${r.linkedRadioUuids.map(u=>radios.find(x=>x.uuid===u)).filter(Boolean).map(x=>`<span class="pill">${esc(x.name)}</span>`).join('')}</div>`:''}</a>`).join('')
    : `<div class="empty">No repeaters saved yet.<br>Tap <b>+ Add</b> to save a local GMRS repeater (output, input, tone).</div>`;
});
route(/^\/repeater\/(.+)$/, async(m)=>{
  const id=decodeURIComponent(m[1]); const isNew=id==='new';
  const r = isNew ? {uuid:uuid(),name:'',location:'',outputMhz:null,inputMhz:null,tone:'',notes:'',linkedRadioUuids:[],createdAt:now()} : await db.get('repeaters',id);
  if(!r){ location.hash='#/repeaters'; return; }
  const radios=await radiosWithCounts();
  setChrome({title:isNew?'Add repeater':r.name, back:'#/repeaters'});
  view.innerHTML=`<div class="card"><label class="f">Name *</label><input id="name" value="${esc(r.name)}">
   <label class="f">Location</label><input id="loc" value="${esc(r.location)}">
   <div class="grid2"><div><label class="f">Output MHz</label><input id="out" inputmode="decimal" list="dl_gm" value="${r.outputMhz??''}"></div><div><label class="f">Input MHz</label><input id="in" inputmode="decimal" value="${r.inputMhz??''}" placeholder="auto +5"></div></div>
   <label class="f">Tone (CTCSS/DCS)</label><input id="tone" list="dl_ctcss" value="${esc(r.tone)}">
   <label class="f">Notes</label><textarea id="notes">${esc(r.notes)}</textarea>
   <label class="f">Programmed in</label>${radios.map(x=>`<label class="row small" style="padding:4px 0"><input type="checkbox" style="width:auto" value="${esc(x.uuid)}" ${(r.linkedRadioUuids||[]).includes(x.uuid)?'checked':''}> ${esc(x.name)}</label>`).join('')}
   <datalist id="dl_ctcss">${L.CTCSS.map(t=>`<option value="${t}">`).join('')}</datalist><datalist id="dl_gm">${L.GMRS.filter(g=>g.kind.includes('output')).map(g=>`<option value="${g.f.toFixed(3)}">`).join('')}</datalist>
   <button class="btn primary block" id="save">Save</button>${isNew?'':'<button class="btn danger block" id="del">Delete repeater</button>'}</div>`;
  $('#save').onclick=async()=>{
    const name=$('#name').value.trim(); if(!name){ toast('Please enter a name'); return; }
    const out=L.parseMhz($('#out').value); let inp=L.parseMhz($('#in').value); if(inp==null && out!=null && out>=462.5 && out<463) inp=Math.round((out+5)*10000)/10000;
    Object.assign(r,{name,location:$('#loc').value.trim(),outputMhz:out,inputMhz:inp,tone:$('#tone').value.trim(),notes:$('#notes').value,linkedRadioUuids:[...view.querySelectorAll('input[type=checkbox]:checked')].map(x=>x.value),updatedAt:now()});
    await db.put('repeaters',r); toast('Saved'); location.hash='#/repeaters';
  };
  if(!isNew) $('#del').onclick=async()=>{ if(!confirm('Delete this repeater?')) return; await db.del('repeaters',r.uuid); location.hash='#/repeaters'; };
});

// ---- Reference ----
// ---- Backup ----
let preparedBackup=null;
route(/^\/backup$/, async()=>{
  setChrome({title:'Backup & sharing', tab:'backup'});
  const radios=await radiosWithCounts(); const chCount=radios.reduce((a,r)=>a+r._ch,0);
  let est=''; try{ const e=await navigator.storage.estimate(); est=`Using ${fmtBytes(e.usage||0)} of storage.`; }catch{}
  view.innerHTML=`
  <a class="card row" href="#/share"><div class="grow"><h2>Share with group</h2><div class="muted small">Send your comms plan, gear list, channels or check log as a small .gmrs file — or import one you received.</div></div><span class="muted" style="font-size:22px">›</span></a>
  <div class="card"><h3>Offline</h3><div id="offl" class="small">Checking…</div><div class="progress" id="offbar" hidden><i></i></div></div>
  <div class="card"><h3>Back up / share my data</h3>
    <p class="small muted" style="margin-top:0">Saves all ${radios.length} radios, ${chCount} channels, manuals, repeaters and notes in one <b>.gmrs.zip</b> file. It opens in this app or the Android GMRS Helper app.</p>
    <button class="btn primary block" id="prep">Create backup file</button><div id="prepOut"></div></div>
  <div class="card"><h3>Restore from a backup</h3>
    <p class="small muted" style="margin-top:0">Pick a .gmrs.zip (or .gmrs.json) file from Files.</p>
    <button class="btn block" id="imp">Choose backup file…</button><div id="impOut"></div></div>
  <div class="card"><h3>Bundled data</h3>
    <p class="small muted" style="margin-top:0">The radios, channels and manuals that come with this app. Merge adds anything missing without touching your changes.</p>
    <button class="btn block" id="seedMerge">Reload bundled data (merge)</button>
    <button class="btn danger block" id="seedReplace">Reset everything to bundled data</button></div>
  <div class="muted small" style="text-align:center">GMRS Helper web ${APP_VERSION} · data ${SEED_VERSION}<br>${est}</div>`;
  refreshOffline();
  $('#prep').onclick=async()=>{
    const out=$('#prepOut'); const b=$('#prep'); b.disabled=true; out.innerHTML='<div class="small" style="margin-top:8px">Packing… <span id="pp"></span></div>';
    try{
      const blob=await exportBundleZip((i,n)=>{ const pp=$('#pp'); if(pp) pp.textContent=`${i}/${n} files`; });
      const d=new Date(); const name=`GMRS-Helper-${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}.gmrs.zip`;
      preparedBackup={blob,name};
      out.innerHTML=`<p class="small ok">Ready: ${esc(name)} (${fmtBytes(blob.size)})</p><button class="btn primary block" id="shareB">Save or share backup…</button>`;
      $('#shareB').onclick=()=>saveBlob(preparedBackup.blob, preparedBackup.name);
    }catch(e){ out.innerHTML=`<p class="small" style="color:var(--error)">${esc(e.message)}</p>`; }
    b.disabled=false;
  };
  $('#imp').onclick=async()=>{
    const f=await pickFile('.zip,.json,application/zip,application/json,application/octet-stream'); if(!f) return;
    const out=$('#impOut'); out.innerHTML='<p class="small">Reading…</p>';
    try{
      const pk=await unpackBundle(f);
      out.innerHTML=`<p class="small">${esc(f.name)}: ${pk.doc.radios?.length||0} radios, ${(pk.doc.radios||[]).reduce((a,r)=>a+(r.channels?.length||0),0)} channels, ${pk.files.size} files.</p>
        <div class="btns"><button class="btn primary" id="mg">Merge</button><button class="btn danger" id="rp">Replace everything</button></div>`;
      $('#mg').onclick=async()=>{ try{ const st=await importBundle(pk.doc, pk.files, false); toast('Merged. '+statsMsg(st), 4000); render(); }catch(e){ toast('Import failed: '+e.message, 6000); } };
      $('#rp').onclick=async()=>{ if(!confirm('Erase everything in this app and replace it with the backup?')) return; try{ const st=await importBundle(pk.doc, pk.files, true); toast('Replaced. '+statsMsg(st), 4000); render(); }catch(e){ toast('Import failed: '+e.message, 6000); } };
    }catch(e){ out.innerHTML=`<p class="small" style="color:var(--error)">${esc(e.message)}</p>`; }
  };
  $('#seedMerge').onclick=async()=>{ const st=await loadSeed(false); banner(null); toast('Merged bundled data. '+statsMsg(st), 4000); render(); };
  $('#seedReplace').onclick=async()=>{ if(!confirm('Erase everything you added and go back to the bundled radios?')) return; await loadSeed(true); toast('Reset to bundled data'); render(); };
});

// ---------------- Router ----------------
let renderChain = Promise.resolve();
async function renderNow(){
  const path=(location.hash||'#/radios').slice(1);
  for(const [re,fn] of routes){ const m=path.match(re); if(m){ try{ await fn(m); }catch(e){ console.error(e); view.innerHTML=`<div class="card">Something went wrong: ${esc(e.message)}</div>`; } window.scrollTo(0,0); return; } }
  location.hash='#/radios';
}
function render(){
  renderChain = renderChain.then(renderNow, renderNow);
  return renderChain;
}
window.addEventListener('hashchange', render);

// ---------------- Service worker / offline ----------------
let swStatus={cached:0,total:0,done:false};
function refreshOffline(){
  const el=$('#offl'); if(!el) return; const bar=$('#offbar');
  if(!('serviceWorker' in navigator)){ el.textContent='This browser can’t save the app for offline use.'; return; }
  if(swStatus.done){ el.innerHTML='<span class="ok">✓ Ready to use offline</span> — all screens and manuals are saved on this phone.'; bar.hidden=true; }
  else if(swStatus.total){ el.textContent=`Saving for offline… ${swStatus.cached} of ${swStatus.total} files. Keep the app open on Wi-Fi.`; bar.hidden=false; bar.firstElementChild.style.width=(100*swStatus.cached/swStatus.total)+'%'; }
  else el.textContent='Preparing offline copy…';
}
async function setupSW(){
  if(!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', e=>{
    const d=e.data||{};
    if(d.type==='progress'||d.type==='status'){ swStatus={cached:d.cached,total:d.total,done:d.cached>=d.total && d.total>0}; refreshOffline();
      if(d.type==='progress'){
        if(!swStatus.done){ setupSW.ourBanner=true; banner(`<span class="grow">Saving for offline use… ${d.cached}/${d.total} files</span>`); }
        else { if(setupSW.ourBanner){ banner(null); setupSW.ourBanner=false; } if(!setupSW.toasted){ setupSW.toasted=true; toast('✓ Saved for offline use'); } }
      } }
  });
  try{
    const reg=await navigator.serviceWorker.register('sw.js', {updateViaCache:'none'});
    const ask=()=>{ (navigator.serviceWorker.controller||reg.active)?.postMessage({type:'status'}); };
    navigator.serviceWorker.ready.then(ask);
    const showUpdate=()=>{ const b=banner(`<span class="grow">A new version of GMRS Helper is ready.</span><button class="btn small primary" id="upd">Update</button>`);
      $('#upd').onclick=()=>{ reg.waiting?.postMessage({type:'skipWaiting'}); }; };
    if(reg.waiting && navigator.serviceWorker.controller) showUpdate();
    reg.addEventListener('updatefound', ()=>{ const nw=reg.installing; nw?.addEventListener('statechange', ()=>{ if(nw.state==='installed' && navigator.serviceWorker.controller) showUpdate(); }); });
    let reloading=false; navigator.serviceWorker.addEventListener('controllerchange', ()=>{ if(!setupSW.hadController){ navigator.serviceWorker.controller?.postMessage({type:'status'}); return; } if(reloading) return; reloading=true; location.reload(); });
    setupSW.hadController=!!navigator.serviceWorker.controller;
    document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState==='visible') reg.update().catch(()=>{}); });
  }catch(e){ console.warn('SW failed', e); }
}

installFeatures({route, setChrome, view, $, esc, uuid, toast, banner, pickFile, saveBlob, fileBlob, db, L, render, radiosWithCounts, channelsFor, fmtBytes, APP_VERSION});

// ---------------- Boot ----------------
(async function boot(){
  try{ navigator.storage?.persist?.(); }catch{}
  setupSW();
  try{
    if(!(await db.getMeta('seeded'))){ view.innerHTML='<div class="empty">Loading radios…</div>'; const st=await loadSeed(false); await db.setMeta('migrations', MIGRATIONS.map(x=>x.id)); toast(`Loaded ${st.radios} radios and ${st.channels} channels`, 3500); }
    else {
      const done = (await db.getMeta('migrations')) || [];
      for(const mg of MIGRATIONS){ if(done.includes(mg.id)) continue;
        try{ const msg=await mg.run({db, L, fileBlob, SEED_VERSION}); done.push(mg.id); await db.setMeta('migrations', done); if(msg) toast(msg, 6000); }catch(e){ console.error('migration', mg.id, e); } }
    }
    if((await db.getMeta('seeded')) && (await db.getMeta('seedVersion'))!==SEED_VERSION){
      const b=banner(`<span class="grow">New bundled data is available (CHIRP files / channels).</span><button class="btn small primary" id="sm">Merge</button><button class="btn small" id="sx">Later</button>`);
      $('#sm').onclick=async()=>{ const st=await loadSeed(false); banner(null); toast(statsMsg(st), 4000); render(); };
      $('#sx').onclick=async()=>{ await db.setMeta('seedVersion', SEED_VERSION); banner(null); };
    }
  }catch(e){ console.error(e); toast('Could not load bundled data: '+e.message, 5000); }
  render();
})();
window.__gmrs={importBundle, loadSeed, exportBundleZip, db};
