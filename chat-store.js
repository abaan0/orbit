// Local-only chat persistence. No network access, cloud sync or Redis calls.
export const LEGACY_KEY = 'orbit-code-chats-v1';
export const DB_NAME = 'orbit-chat-v2';
const VALID_MODELS = new Set(['gemini-3.8-flash','gemini-3.5-flash-lite']);
export const DEFAULT_MODEL = 'gemini-3.8-flash';
export function normalizeThread(t) {
  if (!t || typeof t.id !== 'string' || !Array.isArray(t.messages)) return null;
  return {...t,title:typeof t.title==='string'?t.title:'Conversation',model:VALID_MODELS.has(t.model)?t.model:DEFAULT_MODEL,
    created:Number.isFinite(t.created)?t.created:0,messages:t.messages.filter(m=>m&&['user','assistant'].includes(m.role)&&typeof m.content==='string')};
}
export function parseLegacy(raw) {
  if(raw==null)return {threads:[],activeId:null};
  const s=JSON.parse(raw);
  if(!s||!Array.isArray(s.threads))throw Error('Invalid legacy chat history. The original copy was kept.');
  const threads=s.threads.map(normalizeThread).filter(Boolean);
  return {threads,activeId:threads.some(t=>t.id===s.activeId)?s.activeId:null};
}
const request = r => new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error||Error('IndexedDB request failed'));});
function complete(tx){return new Promise((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error||Error('IndexedDB transaction aborted'));tx.onerror=()=>{};});}
function openDB(factory,dbName){return new Promise((resolve,reject)=>{
  const r=factory.open(dbName,1);let settled=false;
  r.onupgradeneeded=()=>{const db=r.result;db.createObjectStore('threads',{keyPath:'id'});db.createObjectStore('settings');};
  r.onerror=()=>{settled=true;reject(r.error||Error('IndexedDB unavailable'));};
  r.onblocked=()=>{settled=true;reject(Error('Close other Orbit tabs and reload to enable local storage.'));};
  r.onsuccess=()=>{if(settled){r.result.close();return;}settled=true;resolve(r.result);};
});}
async function migrate(db,storage,legacyKey){
  // Check the migration marker inside the same write transaction as the import.
  // Remove old data only after a successful commit; do not overwrite an existing IDB record.
  const raw=storage?.getItem(legacyKey)??null;
  const tx=db.transaction(['threads','settings'],'readwrite');const done=complete(tx);
  const settings=tx.objectStore('settings'),threads=tx.objectStore('threads');
  let imported=false,migrationError=null;
  const marker=settings.get('migrated');
  marker.onsuccess=()=>{
    if(marker.result===true)return;
    let old;try{old=parseLegacy(raw);}catch(e){migrationError=e;tx.abort();return;}
    for(const t of old.threads){const get=threads.get(t.id);get.onsuccess=()=>{if(get.result===undefined)threads.put(t);};}
    settings.put(old.activeId,'activeId');settings.put(true,'migrated');imported=true;
  };
  try{await done;}catch(e){throw migrationError||e;}
  if(imported&&raw!==null){try{if(storage.getItem(legacyKey)===raw)storage.removeItem(legacyKey);}catch{/* The backup is harmless if removal fails. */}}
}
export function chatStorageKeys(workspaceId){
  if(workspaceId==='owner')return {dbName:DB_NAME,legacyKey:LEGACY_KEY};
  if(workspaceId==='colleague')return {dbName:DB_NAME+'-colleague',legacyKey:LEGACY_KEY+'-colleague'};
  throw Error('Invalid workspace for chat storage.');
}
export async function openChatStore({factory=globalThis.indexedDB,storage=globalThis.localStorage,workspaceId}={}){
  if(!factory)throw Error('IndexedDB is unavailable.');
  const {dbName,legacyKey}=chatStorageKeys(workspaceId);
  const db=await openDB(factory,dbName);
  try{await migrate(db,storage,legacyKey);}catch(e){db.close();throw e;}
  db.onversionchange=()=>db.close();
  let tail=Promise.resolve();
  // Each write is serialized, and each transaction touches only the changed conversation.
  const enqueue=fn=>{const next=tail.catch(()=>{}).then(fn);tail=next;return next;};
  function write(thread,activeId,removeId){
    const snapshot=thread?structuredClone(thread):null;
    return enqueue(async()=>{
      const tx=db.transaction(['threads','settings'],'readwrite');const done=complete(tx);
      if(snapshot)tx.objectStore('threads').put(snapshot);
      if(removeId)tx.objectStore('threads').delete(removeId);
      tx.objectStore('settings').put(activeId??null,'activeId');
      await done;
    });
  }
  return {
    async load(){
      await tail.catch(()=>{});
      const tx=db.transaction(['threads','settings'],'readonly');const done=complete(tx);
      const both=Promise.all([request(tx.objectStore('threads').getAll()),request(tx.objectStore('settings').get('activeId'))]);
      const [[all,activeId]]=await Promise.all([both,done]);
      return {threads:all.map(normalizeThread).filter(Boolean).sort((a,b)=>b.created-a.created),activeId:activeId??null};
    },
    saveThread:(thread,activeId)=>write(thread,activeId,null),
    setActive:activeId=>write(null,activeId,null),
    deleteThread:(threadId,activeId)=>write(null,activeId,threadId),
    close:()=>db.close()
  };
}
