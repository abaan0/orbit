// Authenticated workspace preferences; no vault content or credentials in local storage.
(() => {
  'use strict';
  const pages=['vault','screenshots','files','chat','compare','usage','last'];
  const fields=['openingPage',...['code','screenshots'].flatMap(kind=>Array.from({length:5},(_,i)=>kind+(i+1)))];
  const defaults=()=>Object.fromEntries(fields.map(field=>[field,field==='openingPage'?'vault':'']));
  let data=defaults(),loaded=false,inflight=null,epoch=0,lastRead=0;
  const subscribers=new Set();
  const workspace=()=>window.OrbitSession?.workspaceId();
  const snapshot=()=>({...data});
  function emit(){for(const fn of subscribers){try{fn(snapshot(),loaded);}catch{}}}
  function subscribe(fn){subscribers.add(fn);fn(snapshot(),loaded);return ()=>subscribers.delete(fn);}
  function valid(p){return p&&fields.every(f=>typeof p[f]==='string'&&(f==='openingPage'?pages.includes(p[f]):p[f].length<=32&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(p[f])));}
  async function request(method,changes){
    const id=workspace(),generation=epoch;
    if(!id)throw Error('Sign in to Orbit.');
    const r=await fetch('/api/vault?kind=preferences',{method,headers:{...window.OrbitSession.headers(),...(changes?{'Content-Type':'application/json'}:{})},...(changes?{body:JSON.stringify({changes})}:{}),credentials:'same-origin',cache:'no-store',signal:typeof AbortSignal.timeout==='function'?AbortSignal.timeout(8000):undefined});
    if(generation!==epoch||id!==workspace())throw Error('Workspace changed.');
    if(r.status===401){window.OrbitSession.localLock();throw Error('Sign in again.');}
    const result=await r.json().catch(()=>null);
    if(generation!==epoch||id!==workspace())throw Error('Workspace changed.');
    if(!r.ok||!valid(result?.preferences))throw Error(result?.error||'Could not load workspace preferences. Please retry.');
    data=Object.fromEntries(fields.map(f=>[f,result.preferences[f]]));loaded=true;lastRead=Date.now();emit();return snapshot();
  }
  function refresh(force=false){
    if(inflight)return inflight;
    if(!force&&loaded&&Date.now()-lastRead<15000)return Promise.resolve(snapshot());
    const task=request('GET');inflight=task;
    const clear=()=>{if(inflight===task)inflight=null;};task.then(clear,clear);return task;
  }
  async function save(changes){
    if(inflight)await inflight;
    const task=request('PUT',changes);inflight=task;
    try{return await task;}finally{if(inflight===task)inflight=null;}
  }
  function clear(){epoch++;data=defaults();loaded=false;lastRead=0;inflight=null;emit();subscribers.clear();}
  function storageKey(){return 'orbit-last-view-v28:'+workspace();}
  function remember(view){if(workspace()&&pages.includes(view)&&view!=='last'){try{localStorage.setItem(storageKey(),view);}catch{}}}
  function openingView(){
    if(data.openingPage!=='last')return data.openingPage;
    try{const view=localStorage.getItem(storageKey());if(pages.includes(view)&&view!=='last')return view;}catch{}
    return 'vault';
  }
  function slotSource(){
    try{if(window.top!==window&&window.top.OrbitSession?.workspaceId()===workspace()&&window.top.OrbitPreferences)return window.top.OrbitPreferences;}catch{}
    return window.OrbitPreferences;
  }
  function refreshSlotLabels(){return slotSource().refresh(true);}
  function attachSlotLabels(kind){
    const source=slotSource();
    const buttons=[...document.querySelectorAll('[data-slot]')];
    const unsubscribe=source.subscribe(p=>{
      for(const button of buttons){
        const n=Number(button.dataset.slot),name=p[kind+n];
        const target=button.querySelector('.slot-name')||button;
        target.textContent=name?n+' · '+name:'Slot '+n;
        if(kind==='code')button.setAttribute('aria-label','Slot '+n+(name?': '+name:''));
      }
    });
    const reload=()=>{if(document.visibilityState==='visible'&&workspace())source.refresh().catch(()=>{});};
    // Top-level workspace already refreshes on return; standalone vaults do so themselves.
    if(source===window.OrbitPreferences){
      source.refresh().catch(()=>{});
      document.addEventListener('visibilitychange',reload);
      window.addEventListener('pageshow',reload);
    }
    window.addEventListener('pagehide',event=>{if(!event.persisted){unsubscribe();document.removeEventListener('visibilitychange',reload);window.removeEventListener('pageshow',reload);}});
  }
  window.OrbitPreferences={snapshot,subscribe,refresh,save,clear,openingView,remember,attachSlotLabels,refreshSlotLabels,loaded:()=>loaded};
  if(window!==window.top)document.documentElement.setAttribute('data-orbit-embedded','');
})();
