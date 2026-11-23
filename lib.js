// Ported from the Android app (importcsv/*, reference/*, MergeRules)
export const GMRS = (() => {
  const out = [];
  [[1,462.5625],[2,462.5875],[3,462.6125],[4,462.6375],[5,462.6625],[6,462.6875],[7,462.7125]].forEach(([n,f])=>out.push({number:String(n),f,w:5,bw:12.5,kind:'Simplex',notes:'GMRS up to 5 W. Shared with FRS (FRS limit 2 W).'}));
  [[8,467.5625],[9,467.5875],[10,467.6125],[11,467.6375],[12,467.6625],[13,467.6875],[14,467.7125]].forEach(([n,f])=>out.push({number:String(n),f,w:0.5,bw:12.5,kind:'Simplex',notes:'0.5 W only. No repeater use. 12.5 kHz bandwidth.'}));
  [[15,462.55],[16,462.575],[17,462.6],[18,462.625],[19,462.65],[20,462.675],[21,462.7],[22,462.725]].forEach(([n,f])=>out.push({number:String(n),f,w:50,bw:20,kind:'Simplex / repeater output',notes:'GMRS up to 50 W. 20 kHz bandwidth allowed. Also used as repeater output.'}));
  [['15R',467.55],['16R',467.575],['17R',467.6],['18R',467.625],['19R',467.65],['20R',467.675],['21R',467.7],['22R',467.725]].forEach(([n,f])=>out.push({number:n,f,w:50,bw:20,kind:'Repeater input',notes:`Input for the matching 462 MHz output (ch ${n.replace('R','')}). Offset +5 MHz.`}));
  return out;
})();
export const RULES = `GMRS licensing and ID (FCC Part 95E) — short summary, not legal advice

• A GMRS license from the FCC is required. There is no exam. The license is issued to a person and also covers their immediate family. It is typically valid for 10 years.

• Identify with your FCC callsign after each transmission, and at least once every 15 minutes during a longer conversation.

• Channels 1–7 (462 MHz interstitial): GMRS up to 5 watts, 12.5 kHz bandwidth, simplex only.

• Channels 8–14 (467 MHz interstitial): 0.5 watts, 12.5 kHz, simplex only. These may not be used as repeater inputs or outputs.

• Channels 15–22 (462 MHz main): GMRS up to 50 watts, 20 kHz bandwidth allowed. Used for simplex or as a repeater output.

• Repeater inputs 15R–22R are 467.550–467.725 MHz, 5 MHz above the matching output (a “+ 5 MHz” offset).

• CTCSS / DCS “privacy codes” only mute other traffic on your radio. They do not make a conversation private, and they are not a substitute for identifying with your callsign.

• Channel 20 (462.675 MHz) is a widely used travel / emergency calling channel, but you may use any authorized channel for an emergency.

Rules change. Check the current FCC Part 95 Subpart E text if you need the official wording.`;
export const CTCSS = "67.0 69.3 71.9 74.4 77.0 79.7 82.5 85.4 88.5 91.5 94.8 97.4 100.0 103.5 107.2 110.9 114.8 118.8 123.0 127.3 131.8 136.5 141.3 146.2 151.4 156.7 159.8 162.2 165.5 167.9 171.3 173.8 177.3 179.9 183.5 186.2 189.9 192.8 196.6 199.5 203.5 206.5 210.7 218.1 225.7 229.1 233.6 241.8 250.3 254.1".split(' ');
export const DCS = "023 025 026 031 032 036 043 047 051 053 054 065 071 072 073 074 114 115 116 122 125 131 132 134 143 145 152 155 156 162 165 172 174 205 212 223 225 226 243 244 245 246 251 252 255 261 263 265 266 271 274 306 311 315 325 331 332 343 346 351 356 364 365 371 411 412 413 423 431 432 445 446 452 454 455 462 464 465 466 503 506 516 523 526 532 546 565 606 612 624 627 631 632 654 662 664 703 712 723 731 732 734 743 754".split(' ');
export const RADIO_TYPES = {handheld:'Handheld',mobile:'Mobile',base:'Base',repeater:'Repeater'};

// ---- CSV ----
export function csvParse(text){
  text = text.replace(/^\uFEFF/,'');
  const rows=[]; let row=[]; let cell=''; let q=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(q){ if(c==='"'){ if(text[i+1]==='"'){cell+='"';i++;} else q=false; } else cell+=c; }
    else if(c==='"') q=true;
    else if(c===','){ row.push(cell); cell=''; }
    else if(c==='\n'||c==='\r'){ if(c==='\r'&&text[i+1]==='\n') i++; row.push(cell); rows.push(row); row=[]; cell=''; }
    else cell+=c;
  }
  if(cell!==''||row.length){ row.push(cell); rows.push(row); }
  return rows.filter(r=>!(r.length===1&&r[0].trim()===''));
}
export const csvEscape = v => { v = v==null?'':String(v); return /[",\r\n]/.test(v) ? '"'+v.replace(/"/g,'""')+'"' : v; };

export const FIELDS = ["location","name","frequency","duplex","offset","tone","rToneFreq","cToneFreq","dtcsCode","dtcsPolarity","rxDtcsCode","crossMode","mode","tStep","skip","power","comment"];
export const FIELD_LABELS = {location:"Location (memory slot)",name:"Name",frequency:"Frequency",duplex:"Duplex",offset:"Offset",tone:"Tone mode",rToneFreq:"TX CTCSS (rToneFreq)",cToneFreq:"RX CTCSS (cToneFreq)",dtcsCode:"DCS code",dtcsPolarity:"DCS polarity",rxDtcsCode:"RX DCS code",crossMode:"Cross mode",mode:"Mode",tStep:"Tuning step",skip:"Skip",power:"Power",comment:"Comment"};
const ALIASES = {
  location:["location","loc","memory","mem","channel","ch","slot #","slot"], name:["name","alpha","label","tag"],
  frequency:["frequency","freq","rx frequency","rx freq","rxfrequency","mhz"], duplex:["duplex","dup","shift"],
  offset:["offset","off","tx offset","shift offset","tx frequency","tx freq"], tone:["tone","tone mode","tonemode","squelch type","sq type"],
  rToneFreq:["rtonefreq","r tone freq","tx tone","tx ctcss","ctcss","tone freq","rtone"], cToneFreq:["ctonefreq","c tone freq","rx tone","rx ctcss","tsql","ctone"],
  dtcsCode:["dtcscode","dtcs code","dcs","dcs code","dtcs"], dtcsPolarity:["dtcspolarity","dtcs polarity","dcs polarity","dtcs pol"],
  rxDtcsCode:["rxdtcscode","rx dtcs code","rx dcs","rxdtcs"], crossMode:["crossmode","cross mode","cross"], mode:["mode","mod","modulation"],
  tStep:["tstep","t step","step","tuning step"], skip:["skip","scan skip"], power:["power","pwr","tx power"], comment:["comment","comments","notes","note","remark"]
};
export const normalizeHeader = h => h.replace(/\uFEFF/g,'').trim().toLowerCase().replace(/_/g,' ').replace(/-/g,' ').replace(/\s+/g,' ');
export function mappingFromHeaders(headers){
  const used=new Set(), m={};
  for(const k of FIELDS){
    m[k]=null;
    for(let i=0;i<headers.length;i++){ if(used.has(i)) continue; if(ALIASES[k].includes(normalizeHeader(headers[i]))){ used.add(i); m[k]=i; break; } }
  }
  return m;
}
export function looksLikeChirp(m){
  if(m.frequency==null) return false;
  const c=['location','duplex','offset','rToneFreq','cToneFreq','dtcsCode','tStep'].filter(k=>m[k]!=null).length;
  return m.location!=null && c>=3;
}
export function parseMhz(raw){ const t=String(raw||'').trim().replace(/mhz$/i,'').trim(); if(!t) return null; const n=Number(t); return isFinite(n)?n:null; }
export function parseIntish(raw){ const t=String(raw||'').trim(); if(!t) return null; const n=Number(t); return isFinite(n)?Math.trunc(n):null; }
export function applyMapping(m,row){
  const cell=k=> m[k]==null ? '' : String(row[m[k]]??'').trim();
  return { location:parseIntish(cell('location')), name:cell('name'), frequencyMhz:parseMhz(cell('frequency')), duplex:cell('duplex'), offsetMhz:parseMhz(cell('offset')),
    toneMode:cell('tone'), txToneHz:cell('rToneFreq'), rxToneHz:cell('cToneFreq'), dtcsCode:cell('dtcsCode'), dtcsPolarity:cell('dtcsPolarity')||'NN',
    rxDtcsCode:cell('rxDtcsCode'), crossMode:cell('crossMode'), mode:cell('mode')||'FM', tStep:cell('tStep'), skip:cell('skip'), power:cell('power'), comment:cell('comment') };
}
export function parseCsv(text, override){
  const table=csvParse(text);
  if(!table.length) return {channels:[],warnings:['The file is empty.'],recognized:false,headers:[],rows:[]};
  const headers=table[0], rows=table.slice(1).filter(r=>r.some(c=>c.trim()));
  const m=override||mappingFromHeaders(headers);
  const recognized=!!override||looksLikeChirp(m);
  if(m.frequency==null && !override) return {channels:[],warnings:['Could not find a Frequency column. Map the columns and try again.'],recognized:false,headers,rows,mapping:m};
  const warnings=[], channels=[];
  rows.forEach((r,i)=>{ const ch=applyMapping(m,r); if(ch.frequencyMhz==null && !ch.name) warnings.push(`Skipped row ${i+2}: no frequency or name.`); else channels.push(ch); });
  if(!channels.length) warnings.push('No channels were found in this file.');
  return {channels,warnings,recognized,headers,rows,mapping:m};
}
export function isMostlyText(bytes){ if(!bytes.length) return false; const s=bytes.subarray(0,4096); let w=0; for(const u of s){ if(u<9||(u>=14&&u<=31)) w++; } return w < s.length/10; }

export const CHIRP_HEADERS=["Location","Name","Frequency","Duplex","Offset","Tone","rToneFreq","cToneFreq","DtcsCode","DtcsPolarity","RxDtcsCode","CrossMode","Mode","TStep","Skip","Power","Comment"];
export function exportChirp(channels){
  const lines=[CHIRP_HEADERS.map(csvEscape).join(',')];
  for(const ch of channels){
    const tm=ch.toneMode||'';
    lines.push([ ch.location==null?'':String(ch.location), ch.name||'', ch.frequencyMhz==null?'':ch.frequencyMhz.toFixed(6), ch.duplex||'', ch.offsetMhz==null?'':ch.offsetMhz.toFixed(6), tm,
      tm? (ch.txToneHz||'88.5') : '88.5', tm? (ch.rxToneHz||'88.5') : '88.5', ch.dtcsCode||'023', ch.dtcsPolarity||'NN', ch.rxDtcsCode||ch.dtcsCode||'023',
      ch.crossMode||'Tone->Tone', ch.mode||'FM', ch.tStep||'12.50', ch.skip||'', ch.power||'', ch.comment||'' ].map(csvEscape).join(','));
  }
  return lines.join('\r\n')+'\r\n';
}

// ---- tones ----
export function prettyHz(raw){ const t=String(raw||'').trim(); if(!t||t==='0'||t==='0.0'||t==='0.00') return ''; const n=Number(t); if(!isFinite(n)) return t; return Number.isInteger(n)? String(n)+(t.includes('.')?'.0':'') : t.replace(/0+$/,'').replace(/\.$/,''); }
export function formatDcs(code,pol){ let c=String(code||'').trim()||'???'; if(/^\d+$/.test(c)) c=c.padStart(3,'0'); const p=String(pol||'').trim().toUpperCase();
  if(p.length===2 && /^[NR]{2}$/.test(p)) return c+(p[0]==='R'?'I':'N');
  return c+((p.startsWith('R')||(p.endsWith('R')&&p!=='NN')||p.includes('I'))?'I':'N'); }
export function toneLabel(ch){
  const mode=(ch.toneMode||'').trim(); if(!mode||mode.toLowerCase()==='none') return 'None';
  switch(mode.toUpperCase()){
    case 'TONE': { const hz=prettyHz(ch.txToneHz); return hz?`CTCSS ${hz} (TX)`:'CTCSS (TX)'; }
    case 'TSQL': case 'TONE SQL': case 'CTCSS': { const hz=prettyHz(ch.rxToneHz||ch.txToneHz); return hz?`CTCSS ${hz} (TQ)`:'CTCSS (TQ)'; }
    case 'TSQL-R': case 'TSQLR': { const hz=prettyHz(ch.rxToneHz||ch.txToneHz); return hz?`CTCSS ${hz} (RX)`:'CTCSS (RX)'; }
    case 'DTCS': case 'DCS': return 'DCS '+formatDcs(ch.dtcsCode,ch.dtcsPolarity);
    case 'DTCS-R': case 'DTCSR': return 'DCS '+formatDcs(ch.rxDtcsCode||ch.dtcsCode,ch.dtcsPolarity)+' (RX)';
    case 'CROSS': { const cross=ch.crossMode||'Cross'; const ex=[]; const a=prettyHz(ch.txToneHz), b=prettyHz(ch.rxToneHz); if(a) ex.push('TX '+a); if(b) ex.push('RX '+b); if(ch.dtcsCode) ex.push('DCS '+formatDcs(ch.dtcsCode,ch.dtcsPolarity)); return ex.length?`Cross (${cross}) ${ex.join(', ')}`:`Cross (${cross})`; }
    default: { const hz=prettyHz(ch.txToneHz||ch.rxToneHz); return hz?`${mode} ${hz}`:mode; }
  }
}
export function txMhz(ch){ const rx=ch.frequencyMhz; if(rx==null) return null; const d=(ch.duplex||'').trim().toLowerCase();
  if(['','simplex','none'].includes(d)) return rx; if(d==='off') return null; if(d==='split') return ch.offsetMhz;
  if(['+','pos','plus'].includes(d)) return rx+(ch.offsetMhz||0); if(['-','neg','minus'].includes(d)) return rx-(ch.offsetMhz||0); return rx; }
export function fmtMhz(v,d=4){ if(v==null||!isFinite(v)) return '—'; return v.toFixed(d).replace(/0+$/,'').replace(/\.$/,''); }

export const channelsMatch=(a,b)=> a.location===b.location && ((a.frequencyMhz==null&&b.frequencyMhz==null)||(a.frequencyMhz!=null&&b.frequencyMhz!=null&&Math.abs(a.frequencyMhz-b.frequencyMhz)<1e-6));
export const normName = s => String(s||'').trim().toLowerCase();
