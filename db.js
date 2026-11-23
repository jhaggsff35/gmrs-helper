// Tiny IndexedDB wrapper
const DB_NAME='gmrs-helper', DB_VER=1;
let dbp=null;
export function open(){
  if(dbp) return dbp;
  dbp=new Promise((res,rej)=>{
    const r=indexedDB.open(DB_NAME,DB_VER);
    r.onupgradeneeded=()=>{
      const db=r.result;
      db.createObjectStore('radios',{keyPath:'uuid'});
      const ch=db.createObjectStore('channels',{keyPath:'id',autoIncrement:true}); ch.createIndex('radioUuid','radioUuid');
      const m=db.createObjectStore('manuals',{keyPath:'uuid'}); m.createIndex('radioUuid','radioUuid');
      db.createObjectStore('files',{keyPath:'path'});
      db.createObjectStore('repeaters',{keyPath:'uuid'});
      db.createObjectStore('notes',{keyPath:'uuid'});
      db.createObjectStore('meta',{keyPath:'key'});
    };
    r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error);
  });
  return dbp;
}
const prom = req => new Promise((res,rej)=>{ req.onsuccess=()=>res(req.result); req.onerror=()=>rej(req.error); });
export async function tx(stores, mode, fn){
  const db=await open(); const t=db.transaction(stores,mode);
  const s = Array.isArray(stores) ? Object.fromEntries(stores.map(n=>[n,t.objectStore(n)])) : t.objectStore(stores);
  const out = await fn(s, prom);
  await new Promise((res,rej)=>{ t.oncomplete=res; t.onerror=()=>rej(t.error); t.onabort=()=>rej(t.error); });
  return out;
}
export const all = store => tx(store,'readonly',(s,p)=>p(s.getAll()));
export const get = (store,key) => tx(store,'readonly',(s,p)=>p(s.get(key)));
export const put = (store,val) => tx(store,'readwrite',(s,p)=>p(s.put(val)));
export const del = (store,key) => tx(store,'readwrite',(s,p)=>p(s.delete(key)));
export const byIndex = (store,idx,key) => tx(store,'readonly',(s,p)=>p(s.index(idx).getAll(key)));
export const countByIndex = (store,idx,key) => tx(store,'readonly',(s,p)=>p(s.index(idx).count(key)));
export async function getMeta(k){ const r=await get('meta',k); return r?r.value:undefined; }
export const setMeta = (k,v) => put('meta',{key:k,value:v});
