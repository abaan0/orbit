(() => {
'use strict';
const $=id=>document.getElementById(id), lockKey='orbit-vault-manually-locked-v1';
const MAX=10, maxBytes=2500000;
const feedback=()=>typeof window!=='undefined'?window.OrbitFeedback:undefined;
const copying=new WeakSet();
const bulkDownloadUrls=new Set(), selectedImages=new Map();
function reconcileSelection(){for(const [index,token] of selectedImages){const image=saved.get(index);if(!image||image.syncToken!==token||expired(image))selectedImages.delete(index);}}
function paintSelection(){reconcileSelection();const all=$('selectAllImages'),count=selectedImages.size;all.checked=!!saved.size&&count===saved.size;all.indeterminate=count>0&&count<saved.size;all.disabled=busy||!unlocked||!ready||!saved.size;$('selectedImageCount').textContent=count+' selected';for(const id of ['downloadSelectedImages','deleteSelectedImages'])$(id).disabled=busy||!unlocked||!ready||!count;if(!busy){const button=$('downloadSelectedImages');feedback()?.clear?.(button);button.textContent='Download selected';}}
function toggleAllImages(){if(busy||!unlocked||!ready)return;selectedImages.clear();if($('selectAllImages').checked){for(const [i,image] of saved)if(!expired(image))selectedImages.set(i,image.syncToken);}paint();}

let lastCheck=0, summary=null, lastCopiedIndex=0, copyNextBusy=false, fileUsage=null, fileUsageTime=0, usageBusy=false, usageTimer=null;
function savedSequence(){return [...saved].filter(([,img])=>!expired(img)).sort((a,b)=>a[0]-b[0]);}
function nextCopy(){return savedSequence().find(([i])=>i>lastCopiedIndex);}
function paintNext(){
 const button=$('copyNextImage');if(!button)return;
 if(!copyNextBusy)feedback()?.clear?.(button);const next=nextCopy();button.disabled=busy||copyNextBusy||!unlocked||!ready||!saved.size;
 button.textContent=next?'Copy next · Screenshot '+next[0]:'Restart copying';
}
function viewerSequence(){return [...savedSequence().map(([i,image])=>({image,title:'Screenshot '+i})),...pending.map((image,i)=>({image,title:'Pending '+(i+1)}))];}
function viewerPosition(list){return list.findIndex(x=>x.image===viewerImage?.image||(x.image.syncToken&&x.image.syncToken===viewerImage?.image.syncToken)||(!x.image.syncToken&&x.image.data===viewerImage?.image.data));}
function paintViewerNav(){const list=viewerSequence(),i=viewerPosition(list);if($('viewerPrevious'))$('viewerPrevious').disabled=busy||i<=0;if($('viewerNext'))$('viewerNext').disabled=busy||i<0||i>=list.length-1;}
function moveViewer(delta){const list=viewerSequence(),i=viewerPosition(list),next=list[i+delta];if(i>=0&&next)void openImage(next.image,next.title);}
function usageVisible(){return document.documentElement?.hasAttribute?.('data-orbit-usage')||(typeof location!=='undefined'&&location.hash==='#usage');}
function localUsage(){
 if($('usageSession')){const mins=Math.max(0,Math.ceil((sessionDeadline-Date.now())/60000));$('usageSession').textContent=unlocked&&sessionDeadline?Math.floor(mins/60)+'h '+mins%60+'m':'—';}
 if($('usageConnection'))$('usageConnection').textContent=typeof navigator==='undefined'?'—':navigator.onLine===false?'Offline':'Online (browser)';
}
async function refreshFileUsage(){
 if(!unlocked||usageBusy)return;usageBusy=true;const epoch=sessionEpoch;fileUsage=null;paintUsage();
 try{const r=await fetch('/api/vault?kind=file&slot=list',{headers:window.OrbitSession.headers(),credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(20000)});
 if(r.status===401){if(epoch===sessionEpoch)fail(Object.assign(Error('Sign in again'),{status:401}));return;}
 const d=await r.json();if(!r.ok||!Array.isArray(d.files)||d.files.length>5||d.files.some(f=>!Number.isSafeInteger(f.bytes)||f.bytes<1||!Number.isSafeInteger(f.expiresAt)))throw Error('Invalid file list');
 if(epoch===sessionEpoch&&unlocked){fileUsage=d.files;fileUsageTime=Date.now();paintUsage();}
 }catch{if(epoch===sessionEpoch&&unlocked){fileUsage=null;paintUsage();}}finally{if(epoch===sessionEpoch)usageBusy=false;}
}
async function refreshHealth(){
 if(!unlocked||busy||healthRead)return;
 const epoch=sessionEpoch,version=[...galleryVersions].map(x=>x.join(':')).join(',');
 const job=(async()=>{try{
  const next=await fetchSummary();
  if(epoch!==sessionEpoch||!unlocked||busy||version!==[...galleryVersions].map(x=>x.join(':')).join(','))return;
  summary=next;sessionDeadline=next.deadline;cacheReconcile(next);scheduleExpiry();paintUsage();
 }catch(e){if(epoch===sessionEpoch&&unlocked&&e.status===401)fail(e);else if(epoch===sessionEpoch&&summary){summary.stale=true;paintUsage();}}})();
 healthRead=job;try{await job;}finally{if(healthRead===job)healthRead=null;}
}
function usageOpened(){if(usageTimer!==null)clearTimeout(usageTimer);localUsage();if(usageVisible()&&unlocked){if(!summary||Date.now()-summary.checkedAt>=10000)void refreshHealth();const tick=()=>{if(!usageVisible()||!unlocked){usageTimer=null;return;}localUsage();usageTimer=setTimeout(tick,30000);};usageTimer=setTimeout(tick,30000);if(!fileUsage||Date.now()-fileUsageTime>10000)void refreshFileUsage();}}

let labelsAttached=false;
function attachLabels(){if(!labelsAttached){labelsAttached=true;window.OrbitPreferences?.attachSlotLabels('screenshots');try{const compact=localStorage.getItem('orbit-gallery-compact:'+window.OrbitSession.workspaceId())==='true';$('galleryCompact').setAttribute('aria-pressed',String(compact));$('gallery').classList.toggle('compact',compact);}catch{}}}
let slot=1, saved=new Map(), pending=[], busy=false, unlocked=false, ready=false, viewerImage=null;
// Session-only LRU cache. Count data URLs as two bytes per character, plus
// a small allowance for metadata. The active gallery/pending files and decoded
// image surfaces are separate from this cache's conservative 32 MiB budget.
const CACHE_LIMIT=32*1024*1024;
const imageCache=new Map(),inFlightOriginals=new Map();let cacheBytes=0,expiryTimer=null,sessionEpoch=0,sessionDeadline=0;
const cacheKey=(target,index)=>target+':'+index;
// All galleries, not all full-resolution images, fit in a small session snapshot.
const galleries=new Map(),galleryReads=new Map(),galleryVersions=new Map();
let warmOriginalsRunning=false,originalWarmBudget=8000000,healthRead=null;
function invalidateGallery(target){galleryVersions.set(target,(galleryVersions.get(target)||0)+1);galleryReads.delete(target);}
function rememberGallery(target,images){galleries.set(target,{images,at:Date.now()});}
function pruneGallery(images){for(const [i,image] of images)if(expired(image))images.delete(i);return images;}
function galleryChanged(a,b){return a.size!==b.size||[...a].some(([i,img])=>b.get(i)?.syncToken!==img.syncToken||b.get(i)?.expiresAt!==img.expiresAt);}
function refreshGallery(target){
 const existing=galleries.get(target);
 if(existing&&Date.now()-existing.at<2000)return Promise.resolve(existing.images);
 if(galleryReads.has(target))return galleryReads.get(target);
 const epoch=sessionEpoch,version=galleryVersions.get(target)||0;
 const job=(async()=>{
  try{
   const next=await fetchSlot(target,existing?.images||new Map());
   if(epoch!==sessionEpoch||!unlocked||(galleryVersions.get(target)||0)!==version)return;
   if(target===slot&&(busy||!ready||pending.length||viewerImage))return;
   rememberGallery(target,next);
   if(summary)updateCount(target,[...next].map(([index,image])=>({index,token:image.syncToken,expiresAt:image.expiresAt,storedBytes:image.storedBytes})));
   if(target===slot){const changed=galleryChanged(saved,next);saved=next;lastCheck=Date.now();if(changed){lastCopiedIndex=0;paint();}syncLabel('Cloud checked '+new Date(lastCheck).toLocaleTimeString());}
   else if(summary){for(const b of document.querySelectorAll('[data-slot]'))if(Number(b.dataset.slot)===target)b.querySelector('.slot-count').textContent=next.size+'/10';}
   scheduleExpiry();return next;
  }catch(e){if(epoch===sessionEpoch&&unlocked){if(e.status===401)fail(e);else if(target===slot)syncLabel('Showing last loaded gallery · Load latest to retry');}}
 })();
 galleryReads.set(target,job);job.finally(()=>{if(galleryReads.get(target)===job)galleryReads.delete(target);});return job;
}
async function warmOriginals(){
 if(warmOriginalsRunning||!unlocked)return;
 warmOriginalsRunning=true;const epoch=sessionEpoch;
 // Limit automatic original downloads to 8 MB per warm-up. Reuse the 32 MiB LRU.
 if(originalWarmBudget<=0){warmOriginalsRunning=false;return;}
 try{for(const target of [slot,...[1,2,3,4,5].filter(n=>n!==slot)]){
  for(const image of galleries.get(target)?.images.values()||[]){
   if(epoch!==sessionEpoch||!unlocked||busy)return;
   if(expired(image)||!Number.isSafeInteger(image.bytes)||image.bytes>originalWarmBudget||cacheGet(target,{index:image.index,token:image.syncToken,expiresAt:image.expiresAt}))continue;
   originalWarmBudget-=image.bytes;try{await originalFor(image);}catch(e){if(e.status===401&&epoch===sessionEpoch){fail(e);return;}}
  }
 }}finally{if(epoch===sessionEpoch)warmOriginalsRunning=false;}
}
async function preloadGalleries(){
 const epoch=sessionEpoch,queue=[1,2,3,4,5].filter(n=>n!==slot&&!galleries.has(n));
 await Promise.all([0,1].map(async()=>{while(queue.length&&unlocked&&epoch===sessionEpoch)await refreshGallery(queue.shift());}));
 if(epoch===sessionEpoch&&unlocked)void warmOriginals();
}
function cacheDrop(key){const entry=imageCache.get(key);if(entry){cacheBytes-=entry.cost;imageCache.delete(key);}}
function cacheClear(){imageCache.clear();cacheBytes=0;if(expiryTimer!==null){clearTimeout(expiryTimer);expiryTimer=null;}}
function cachePrune(){for(const [key,{image}] of imageCache)if(expired(image))cacheDrop(key);}
function cachePut(target,index,image){
 const key=cacheKey(target,index),cost=(image.data.length+(image.thumbnail?.length||0))*2+1024;
 cacheDrop(key);cachePrune();if(expired(image)||cost>CACHE_LIMIT)return;
 while(cacheBytes+cost>CACHE_LIMIT&&imageCache.size)cacheDrop(imageCache.keys().next().value);
 imageCache.set(key,{image,cost});cacheBytes+=cost;
}
function cacheGet(target,entry){
 const key=cacheKey(target,entry.index),cached=imageCache.get(key);
 if(!cached)return null;
 if(expired(cached.image)||cached.image.syncToken!==entry.token||cached.image.expiresAt!==entry.expiresAt){cacheDrop(key);return null;}
 imageCache.delete(key);imageCache.set(key,cached);return cached.image;
}
function cacheReconcile(info){
 const current=new Map(info.slots.flatMap(s=>s.entries.map(e=>[cacheKey(s.slot,e.index),e])));
 for(const [key,{image}] of imageCache){const e=current.get(key);if(!e||e.token!==image.syncToken||e.expiresAt!==image.expiresAt||expired(image))cacheDrop(key);}
}
// One local timer for the nearest expiry; no background network requests.
function scheduleExpiry(){
 if(typeof setTimeout!=='function')return;
 if(expiryTimer!==null)clearTimeout(expiryTimer);expiryTimer=null;
 const times=[...imageCache.values()].map(e=>e.image.expiresAt).concat([...saved.values()].map(e=>e.expiresAt),[...galleries.values()].flatMap(g=>[...g.images.values()].map(e=>e.expiresAt)));
 if(sessionDeadline)times.push(sessionDeadline);
 if(!times.length)return;
 expiryTimer=setTimeout(()=>{
   expiryTimer=null;
   if(sessionDeadline&&sessionDeadline<=Date.now()){clearSessionImages();window.OrbitSession.localLock();return;}
   cachePrune();pruneExpired();for(const g of galleries.values())pruneGallery(g.images);scheduleExpiry();
 },Math.max(1,Math.min(...times)-Date.now()));
}
function clearSessionImages(){revokeBulkDownloads();sessionEpoch++;sessionDeadline=0;unlocked=false;ready=false;saved.clear();selectedImages.clear();lastCopiedIndex=0;fileUsage=null;fileUsageTime=0;usageBusy=false;if(usageTimer!==null){clearTimeout(usageTimer);usageTimer=null;}inFlightOriginals.clear();galleries.clear();galleryReads.clear();galleryVersions.clear();healthRead=null;warmOriginalsRunning=false;originalWarmBudget=8000000;cacheClear();summary=null;closeViewer();}
const validRevision=r=>typeof r==='string'&&(r==='empty'||/^[a-f0-9]{64}$/.test(r));
function status(message,type='') {
  $('status').textContent=message; $('status').className=type;
  if($('viewer').open){$('viewerStatus').textContent=message;$('viewerStatus').className=type;}
}
function paint(){
  $('auth').hidden=unlocked;$('workspace').hidden=!unlocked;
  reconcileSelection();const gallery=$('gallery');gallery.replaceChildren();
  if(unlocked){
    for(const [index,image] of [...saved].sort((a,b)=>a[0]-b[0]))tile(image,index,false);
    pending.forEach((image,i)=>tile(image,i,true));
  }
  $('empty').hidden=gallery.childElementCount>0;
  $('meta').textContent=unlocked?`Slot ${slot} · ${saved.size} saved · ${pending.length} pending · ${MAX} maximum`:'';
  for(const b of document.querySelectorAll('[data-slot]')){const n=Number(b.dataset.slot),info=summary?.slots[n-1];b.disabled=busy||!unlocked;b.setAttribute('aria-pressed',String(n===slot));b.querySelector('.slot-count').textContent=info?String(info.entries.filter(e=>e.expiresAt>Date.now()).length)+'/10':'—/10';}
  paintUsage();
  $('choose').disabled=busy||!unlocked||!ready||saved.size+pending.length>=MAX;
  $('upload').disabled=busy||!unlocked||!ready||!pending.length;
  $('reload').disabled=busy||!unlocked;$('discard').disabled=busy||!pending.length;
  const downloadAllButton=$('downloadAll');
  if(downloadAllButton){
    downloadAllButton.disabled=busy||!unlocked||!ready||!saved.size;
    if(!busy){feedback()?.clear?.(downloadAllButton);downloadAllButton.textContent='Download all'+(saved.size?' ('+saved.size+')':'');}
  }
  paintSelection();paintNext();paintViewerNav();
  $('deleteAll').disabled=busy||!unlocked||!ready||!saved.size;
  $('deleteAll').textContent=`Delete all screenshots${saved.size?' ('+saved.size+')':''}`;
  $('lock').disabled=busy||!unlocked;$('unlock').disabled=busy;$('password').disabled=busy;
  if(!unlocked)closeViewer();
}
function working(v){if(v)invalidateGallery(slot);busy=v;paint();}
const validToken=t=>typeof t==='string'&&/^[a-f0-9-]{36,64}$/.test(t);
const expired=image=>Number.isSafeInteger(image?.expiresAt)&&image.expiresAt<=Date.now();
function pruneExpired(){
  cachePrune();let changed=false;
  for(const [i,image] of saved)if(expired(image)){if(viewerImage?.image.syncToken===image.syncToken)closeViewer();saved.delete(i);changed=true;}
  if(changed&&unlocked){updateCount(slot,localEntries());paint();}
  return changed;
}
function usable(image){if(sessionDeadline&&sessionDeadline<=Date.now()){clearSessionImages();window.OrbitSession.localLock();return false;}if(!image||!unlocked||busy)return false;if(expired(image)){pruneExpired();status('This screenshot expired after 24 hours.','bad');return false;}return true;}
function syncLabel(text){$('syncState').textContent=text;}
function paintUsage(){
  const info=unlocked?summary:null;
  const entries=info?info.slots.flatMap(s=>s.entries).filter(e=>e.expiresAt>Date.now()):[];
  $('usageCount').textContent=info?entries.length+' / 50':'—';
  $('usageBytes').textContent=info?(entries.reduce((n,e)=>n+e.storedBytes,0)/1000000).toFixed(2)+' MB':'—';
  $('usageLatency').textContent=info?info.roundTripMs+' ms':'—';
  $('usageText').textContent=info?info.textCount+'/5 · '+(info.textBytes/1000000).toFixed(2)+' MB':'—';
  $('usageGemini').textContent=info?(info.geminiConfigured?'Configured':'Not configured'):'—';
  $('usageRedisLatency').textContent=info?info.redisRoundTripMs+' ms':'—';
  $('usageRedis').textContent=info?(info.stale?'Last check only':'Online'):'Not checked';
  if($('usageFiles')){const files=(fileUsage||[]).filter(f=>f.expiresAt>Date.now());$('usageFiles').textContent=fileUsage?files.length+'/5 · '+(files.reduce((n,f)=>n+f.bytes,0)/1000000).toFixed(2)+' MB (at '+new Date(fileUsageTime).toLocaleTimeString()+')':'Not checked';}
  localUsage();
  $('usageChecked').textContent=info?'Last checked: '+new Date(info.checkedAt).toLocaleString()+(info.stale?' · refresh for current usage':''):'Load the Vault to check usage.';
}
function setSummaryDirty(){if(summary)summary.stale=true;syncLabel('Changes saved · Load latest to refresh usage');}
function updateCount(target,entries){
 if(!summary)return;
 const old=summary.slots[target-1];old.entries=entries.map(e=>({...e,storedBytes:e.storedBytes??old.entries.find(o=>o.index===e.index&&o.token===e.token)?.storedBytes??0}));
}
async function fetchSummary(){
 const started=performance.now();
 const r=await fetch('/api/vault?kind=summary',{headers:{...window.OrbitSession.headers()},cache:'no-store',credentials:'same-origin',signal:typeof AbortSignal.timeout==='function'?AbortSignal.timeout(40000):undefined});
 const d=await r.json().catch(()=>null);
 if(!r.ok||!d){const e=Error(d?.error||'Usage request failed');e.status=r.status;throw e;}
 if(!Array.isArray(d.slots)||d.slots.length!==5||d.slots.some((s,i)=>s.slot!==i+1||!Array.isArray(s.entries)||s.entries.length>MAX||new Set(s.entries.map(e=>e.index)).size!==s.entries.length||s.entries.some(e=>!Number.isInteger(e.index)||e.index<1||e.index>MAX||!validToken(e.token)||!Number.isSafeInteger(e.expiresAt)||!Number.isSafeInteger(e.storedBytes)||e.storedBytes<1))||!Number.isSafeInteger(d.checkedAt)||!Number.isSafeInteger(d.textCount)||d.textCount<0||d.textCount>5||!Number.isSafeInteger(d.textBytes)||d.textBytes<0||!Number.isSafeInteger(d.redisRoundTripMs)||d.redisRoundTripMs<0)throw Error('Unexpected usage response');
 const roundTripMs=Math.round(performance.now()-started);
 // Use the server-relative remaining duration, allowing for response latency.
 const deadline=Number.isSafeInteger(d.sessionExpiresAt)?Date.now()+Math.max(0,d.sessionExpiresAt-d.checkedAt-roundTripMs):0;
 return {...d,roundTripMs,deadline,stale:false};
}
function localEntries(){return [...saved].map(([index,image])=>({index,token:image.syncToken,expiresAt:image.expiresAt,storedBytes:image.storedBytes||summary?.slots[slot-1]?.entries.find(e=>e.index===index)?.storedBytes||0}));}

function tile(image,index,isPending){
  const el=document.createElement('article');el.className='tile'+(isPending?' pending':'');
  const title=isPending?`Pending ${index+1}`:`Screenshot ${index}`;
  const img=document.createElement(image.thumbnail||image.data?'img':'button');if(image.thumbnail||image.data){img.src=image.thumbnail||image.data;img.alt=title;img.loading='lazy';}else{img.textContent='Open original screenshot';img.className='preview-placeholder';}img.onclick=()=>openImage(image,title);
  const heading=document.createElement('h3');heading.textContent=title;
  const meta=document.createElement('p');meta.textContent=(image.name||'Saved screenshot')+(image.bytes?' · '+Math.ceil(image.bytes/1000)+' KB':'')+(isPending?' · Not uploaded':image.expiresAt?' · Expires '+new Date(image.expiresAt).toLocaleString():'');
  const button=(label,fn,cls='')=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.className=cls;b.disabled=busy;b.onclick=fn;return b;};
  const copy=button(isPending?'Copy pending '+(index+1):'Copy screenshot '+index,()=>copyImage(image,title,copy),'action-copy copy');
  const actions=document.createElement('div');actions.className='actions';
  actions.append(button('Open',()=>openImage(image,title),'action-open'),button('Share',(event)=>shareImage(image,title,event.currentTarget),'action-share'),button('Download',(event)=>download(image,event.currentTarget),'action-download'),button(isPending?'Discard':'Delete',()=>isPending?discardOne(image):remove(index,image),isPending?'action-discard':'action-delete'));
  if(!isPending){const label=document.createElement('label');label.className='tile-select';const check=document.createElement('input');check.type='checkbox';check.checked=selectedImages.get(index)===image.syncToken;check.disabled=busy||!ready;check.setAttribute('aria-label','Select '+title);el.dataset.selected=String(check.checked);check.onchange=()=>{if(busy||!unlocked||!ready)return;if(check.checked)selectedImages.set(index,image.syncToken);else selectedImages.delete(index);el.dataset.selected=String(check.checked);paintSelection();};label.append(check,document.createTextNode('Select '+title));el.append(label);}
  el.append(img,heading,meta,copy,actions);$('gallery').append(el);
}
async function request(method,body=null,target=slot,index=1){
  let r;try{r=await fetch('/api/vault?kind=image&slot='+target+'&index='+index,{method,headers:{...window.OrbitSession.headers(),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',credentials:'same-origin',signal:typeof AbortSignal.timeout==='function'?AbortSignal.timeout(40000):undefined});}catch{throw Error('Network or timeout error. Pending images retained; load latest before retrying.');}
  const d=await r.json().catch(()=>null);if(!r.ok||!d){const e=Error(d?.error||'Request failed ('+r.status+').');e.status=r.status;throw e;}return d;
}
function fail(e){if(e.status===401){clearSessionImages();window.OrbitSession.localLock();}else status(e.message||'Request failed. Pending images retained.','bad');}
async function fetchSlot(target,previous=new Map()){
  const epoch=sessionEpoch,list=await request('GET',null,target,'list');
  if(list.slot!==target||!Array.isArray(list.entries)||list.entries.length>MAX||new Set(list.entries.map(e=>e.index)).size!==list.entries.length||list.entries.some(e=>!Number.isInteger(e.index)||e.index<1||e.index>MAX||!validToken(e.token)||!Number.isSafeInteger(e.expiresAt)))throw Error('Unexpected image list. Previous slot retained.');
  if(epoch!==sessionEpoch)throw Error('Vault locked while loading.');
  const next=new Map();
  for(const e of list.entries){
    if(e.expiresAt<=Date.now())continue;
    const cached=cacheGet(target,e),old=previous.get(e.index);
    if(old&&old.syncToken===e.token&&old.expiresAt===e.expiresAt&&!expired(old)){next.set(e.index,old);continue;}
    const thumbnail=typeof e.thumbnail==='string'&&e.thumbnail.length<=48000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(e.thumbnail)?e.thumbnail:null;
    next.set(e.index,{name:e.name,bytes:e.bytes,storedBytes:e.storedBytes,revision:e.revision,uploadId:e.uploadId,expiresAt:e.expiresAt,syncToken:e.token,thumbnail,index:e.index,target});
    // Keep any original in the bounded LRU only, not in every gallery tile.
    if(cached)cachePut(target,e.index,cached);
  }
  return next;
}
async function originalFor(image){
  if(image.data)return image;
  // One request per screenshot revision, even when the next tap overlaps prefetch.
  const key=cacheKey(image.target,image.index)+':'+image.syncToken;
  if(inFlightOriginals.has(key))return inFlightOriginals.get(key);
  const job=fetchOriginal(image);inFlightOriginals.set(key,job);
  try{return await job;}finally{if(inFlightOriginals.get(key)===job)inFlightOriginals.delete(key);}
}
async function fetchOriginal(image){
  const target=image.target,index=image.index,epoch=sessionEpoch;
  const cached=cacheGet(target,{index,token:image.syncToken,expiresAt:image.expiresAt});if(cached)return cached;
  const d=await request('GET',null,target,index);
  if(epoch!==sessionEpoch||!unlocked||expired(image)||!d.image||d.slot!==target||d.index!==index||!validRevision(d.revision)||d.image.syncToken!==image.syncToken||d.image.expiresAt!==image.expiresAt||typeof d.image.data!=='string'||!/^data:image\/(png|jpeg|webp);base64,/.test(d.image.data))throw Error('Screenshot changed or expired. Load latest.');
  const latest=galleries.get(target)?.images; if(latest&&latest.get(index)?.syncToken!==image.syncToken)throw Error('Screenshot changed or expired. Load latest.');
  const full={...d.image,revision:d.revision};cachePut(target,index,full);scheduleExpiry();return full;
}
function makeThumbnail(img){
 try{const scale=Math.min(1,320/Math.max(img.naturalWidth,img.naturalHeight));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);for(const q of [.72,.5,.3]){const data=c.toDataURL('image/jpeg',q);if(data.startsWith('data:image/jpeg;base64,')&&data.length<=48000)return data;}}catch{}return null;
}
// Event-driven refresh only. No setInterval, background polling, or retry timer.
function resumeRefresh(){
 // Switching apps is not a request to refresh the vault. Keep the existing
 // gallery and buttons usable; expiry and lock still apply on every resume.
 if(document.visibilityState!=='visible')return;
 if(sessionDeadline&&sessionDeadline<=Date.now()){clearSessionImages();window.OrbitSession.localLock();return;}
 if(unlocked){pruneExpired();scheduleExpiry();}
}
function refreshOnWorkspaceOpen(){
 resumeRefresh();
 if(document.visibilityState!=='visible'||!unlocked||!ready||busy||pending.length||viewerImage)return;
 void refreshGallery(slot);void preloadGalleries();
}
// Prefetch only the next saved screenshot after a successful copy. No polling,
// no disk storage; the existing bounded LRU owns it.
function prepareNext(image){
 if(!unlocked||busy||expired(image)||image.target!==slot||document.visibilityState!=='visible')return;
 if(sessionDeadline&&sessionDeadline<=Date.now())return;
 const next=[...saved].sort((a,b)=>a[0]-b[0]).find(([index,item])=>index>image.index&&!expired(item));
 if(!next)return;
 const candidate=next[1];
 if(cacheGet(slot,{index:next[0],token:candidate.syncToken,expiresAt:candidate.expiresAt}))return;
 // Failure here should not block the current copy; an unauthorized response
 // must still lock the workspace immediately.
 originalFor(candidate).catch(e=>{if(e.status===401&&unlocked)fail(e);});
}

async function load(target=slot,manual=false){
  if(busy||!unlocked)return;
  const switching=target!==slot;
  if(switching&&pending.length&&!confirm('Discard pending screenshots if the other slot loads successfully?'))return;
  const cached=galleries.get(target);
  if(switching&&!manual&&cached){
    closeViewer();pending=[];selectedImages.clear();lastCopiedIndex=0;
    slot=target;saved=pruneGallery(cached.images);ready=true;lastCheck=cached.at;scheduleExpiry();paint();
    status('Slot '+slot+' ready. '+saved.size+' saved screenshot(s).','good');void refreshGallery(target);return;
  }
  invalidateGallery(target);const epoch=sessionEpoch;working(true);status('Loading slot '+target+'…');if(manual){feedback()?.label($('reload'),'Loading…','pending',0);window.OrbitPreferences?.refreshSlotLabels().catch(()=>{});}
  try{
    const nextSummary=await fetchSummary();
    if(epoch!==sessionEpoch)throw Error('Vault locked while loading.');
    cacheReconcile(nextSummary);
    const next=await fetchSlot(target,switching?new Map():saved,nextSummary.slots[target-1].entries);
    if(epoch!==sessionEpoch)throw Error('Vault locked while loading.');
    if(switching||(viewerImage&&viewerImage.image.syncToken&&![...next.values()].some(e=>e.syncToken===viewerImage.image.syncToken)))closeViewer();
    summary=nextSummary;sessionDeadline=nextSummary.deadline;
    if(switching){pending=[];selectedImages.clear();lastCopiedIndex=0;}
    else {
      // Resolve an upload whose response was lost without creating a duplicate.
      for(const p of pending){const candidate=p.attempted&&next.get(p.attempted);if(candidate&&!candidate.uploadId){const full=await originalFor(candidate);candidate.uploadId=full.uploadId;}}
      pending=pending.filter(p=>!(p.attempted&&next.get(p.attempted)?.uploadId===p.uploadId));
      for(const p of pending)p.attempted=null;
    }
    slot=target;saved=next;rememberGallery(slot,saved);scheduleExpiry();updateCount(slot,localEntries());ready=true;lastCheck=Date.now();syncLabel('Loaded '+new Date(lastCheck).toLocaleTimeString()+' · no background polling');status('Slot '+slot+' loaded. '+saved.size+' saved screenshot(s).','good');if(manual)feedback()?.done($('reload'),'✓ Updated','Screenshot list refreshed.');
  }catch(e){if(summary)summary.stale=true;fail(e);if(manual&&e.status!==401)feedback()?.done($('reload'),'Retry',e.message,'error');}finally{working(false);}
}
async function login(password){
  if(!password||busy)return;working(true);
  try{await window.OrbitSession.login(password);attachLabels();sessionStorage.removeItem(lockKey);unlocked=true;$('password').value='';ready=false;}
  catch(e){unlocked=false;status(e.message,'bad');}finally{$('password').value='';working(false);}
  if(unlocked){await load();void preloadGalleries();if(usageVisible())usageOpened();}
}
async function start(){
  if(sessionStorage.getItem(lockKey)==='1'){status('Unlock to access screenshots.');paint();return;}
  const epoch=sessionEpoch;working(true);let unauthorized=false;
  try{await window.OrbitSession.check();attachLabels();const nextSummary=await fetchSummary();if(epoch!==sessionEpoch)throw Error('Vault locked while loading.');cacheReconcile(nextSummary);const next=await fetchSlot(slot,new Map(),nextSummary.slots[slot-1].entries);if(epoch!==sessionEpoch)throw Error('Vault locked while loading.');saved=next;rememberGallery(slot,saved);summary=nextSummary;sessionDeadline=nextSummary.deadline;scheduleExpiry();updateCount(slot,localEntries());ready=true;unlocked=true;lastCheck=Date.now();if(usageVisible())usageOpened();syncLabel('Loaded '+new Date(lastCheck).toLocaleTimeString()+' · no background polling');status('Slot '+slot+' loaded.','good');}
  catch(e){unauthorized=e.status===401;status(unauthorized?'Unlock to access screenshots.':e.message,unauthorized?'':'bad');}finally{working(false);if(unlocked)void preloadGalleries();}

}
async function select(files){
  if(!unlocked||busy||!ready)return;pruneExpired();
  working(true);let added=0,skipped=0;
  try{for(const file of files){
    if(saved.size+pending.length>=MAX||!['image/png','image/jpeg','image/webp'].includes(file.type)||!file.size||file.size>maxBytes){skipped++;continue;}
    try{const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('Read failed'));r.readAsDataURL(file);});const img=new Image();img.src=data;await img.decode();pending.push({name:file.name||'screenshot.png',data,thumbnail:makeThumbnail(img),bytes:file.size,attempted:null,uploadId:crypto.randomUUID()});added++;}catch{skipped++;}
  }status(added+' added. '+(skipped?skipped+' skipped (format, size or slot limit). ':'')+'Press Upload all when ready.',skipped?'bad':'good');if(added||skipped)feedback()?.notify(added+' added'+(skipped?' · '+skipped+' skipped':'')+'.',skipped?'error':'success');}finally{working(false);}
}
async function upload(){
  if(busy||!unlocked||!ready||!pending.length)return;pruneExpired();
  const epoch=sessionEpoch;working(true);let count=0;feedback()?.label($('upload'),'Uploading…','pending',0);
  try{while(pending.length){
    const p=pending[0];const index=Array.from({length:MAX},(_,i)=>i+1).find(i=>!saved.has(i));
    if(!index)throw Error('Slot is full. Pending images retained.');
    p.attempted=index;status('Uploading screenshot '+index+'…');
    const d=await request('PUT',{revision:'empty',name:p.name.slice(0,120),data:p.data,thumbnail:p.thumbnail,uploadId:p.uploadId},slot,index);
    if(d.slot!==slot||d.index!==index||d.saved!==true||!validRevision(d.revision)||d.revision==='empty'||typeof d.name!=='string'||d.bytes!==p.bytes||!Number.isSafeInteger(d.storedBytes)||d.storedBytes<1||!validToken(d.syncToken)||!Number.isSafeInteger(d.expiresAt))throw Error('Upload outcome unknown. Load latest before retrying.');
    if(epoch!==sessionEpoch)throw Error('Vault locked while uploading. Load latest after unlocking.');
    const full={...p,name:d.name,bytes:d.bytes,revision:d.revision,updatedAt:d.updatedAt,expiresAt:d.expiresAt,syncToken:d.syncToken,storedBytes:d.storedBytes};cachePut(slot,index,full);const {data,...preview}=full;saved.set(index,{...preview,index,target:slot});scheduleExpiry();pending.shift();count++;updateCount(slot,localEntries());setSummaryDirty();
  }status(count+' uploaded. Open the same slot on your phone.','good');feedback()?.done($('upload'),'✓ Uploaded',count+' screenshot'+(count===1?'':'s')+' uploaded.');}
  catch(e){ready=false;galleries.delete(slot);fail(e);if(e.status!==401){status(count+' uploaded. '+e.message+' Load latest to reconcile before retrying.','bad');feedback()?.done($('upload'),'Retry upload',count+' uploaded. Load latest before retrying.','error');}}finally{working(false);}
}
function discardOne(image){if(busy)return;pending=pending.filter(p=>p!==image);paint();status('Pending screenshot discarded.');}
async function remove(index,image){
  if(busy||!unlocked||!ready||!confirm('Permanently delete Screenshot '+index+'?'))return;
  working(true);try{const full=image.revision?image:await originalFor(image);const d=await request('DELETE',{revision:full.revision},slot,index);if(d.slot!==slot||d.index!==index||d.deleted!==true||d.revision!=='empty')throw Error('Delete outcome unknown. Reload first.');saved.delete(index);cacheDrop(cacheKey(slot,index));scheduleExpiry();updateCount(slot,localEntries());setSummaryDirty();closeViewer();status('Screenshot '+index+' deleted.','good');feedback()?.notify('Screenshot deleted.');}catch(e){ready=false;galleries.delete(slot);fail(e);if(e.status!==401)feedback()?.notify(e.message,'error');}finally{working(false);}
}
async function removeAll(){
  if(busy||!unlocked||!ready)return;
  pruneExpired();
  if(!saved.size)return;
  const target=slot, entries=[...saved].map(([index,image])=>({index,token:image.syncToken}));
  const count=entries.length;
  if(!confirm(`Permanently delete all ${count} saved screenshot(s) in Slot ${target}? Other slots, code/text and pending uploads will be kept.`))return;
  working(true);status(`Deleting ${count} screenshot(s) from Slot ${target}…`);
  try{
    const d=await request('DELETE',{entries},target,'all');
    if(d.slot!==target||d.deleted!==true||d.count!==count)throw Error('Bulk deletion outcome unknown. Load latest before retrying.');
    saved.clear();for(const key of imageCache.keys())if(key.startsWith(slot+':'))cacheDrop(key);scheduleExpiry();updateCount(slot,[]);setSummaryDirty();closeViewer();
    status(`Slot ${target}: deleted ${count} screenshot(s).`,'good');feedback()?.notify(count+' screenshots deleted.');
  }catch(e){ready=false;galleries.delete(slot);fail(e);if(e.status!==401){status(e.message+' Load latest before retrying.','bad');feedback()?.notify('Delete failed. Load latest before retrying.','error');}}
  finally{working(false);}
}
async function deleteSelectedImages(){
  if(busy||!unlocked||!ready)return;pruneExpired();reconcileSelection();
  const target=slot,epoch=sessionEpoch,chosen=[...saved].filter(([i,img])=>selectedImages.get(i)===img.syncToken);
  if(!chosen.length||!confirm('Permanently delete '+chosen.length+' selected screenshot(s) from Slot '+target+'?'))return;
  let count=0;working(true);
  try{
    // Each deletion uses the original revision, so a remote replacement cannot be removed.
    for(const [index,image] of chosen){
      if(epoch!==sessionEpoch||!unlocked||target!==slot)throw Error('Vault locked or slot changed.');
      if(sessionDeadline&&sessionDeadline<=Date.now()){clearSessionImages();window.OrbitSession.localLock();return;}
      if(expired(image))throw Error('A selected screenshot expired. Load latest.');
      const full=image.revision?image:await originalFor(image);
      if(epoch!==sessionEpoch||!unlocked)throw Error('Vault locked.');
      status('Deleting '+(count+1)+'/'+chosen.length+'…');
      const d=await request('DELETE',{revision:full.revision},target,index);
      if(epoch!==sessionEpoch||!unlocked)throw Error('Vault locked.');
      if(d.slot!==target||d.index!==index||d.deleted!==true||d.revision!=='empty')throw Error('Delete outcome unknown. Load latest.');
      saved.delete(index);selectedImages.delete(index);cacheDrop(cacheKey(target,index));count++;
      if(viewerImage?.image.syncToken===image.syncToken)closeViewer();scheduleExpiry();updateCount(slot,localEntries());setSummaryDirty();
    }
    status(count+' selected screenshot(s) deleted.','good');feedback()?.notify(count+' screenshots deleted.');
  }catch(e){if(epoch===sessionEpoch){ready=false;galleries.delete(slot);fail(e);if(e.status!==401)status(count+' deleted. '+e.message+' Load latest.','bad');}}
  finally{if(epoch===sessionEpoch)working(false);}
}
function imageFile(image) {
  const [head,encoded]=image.data.split(',');
  const type=head.slice(5,-7), raw=atob(encoded), bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
  return new File([bytes],image.name,{type});
}
// Keep original filenames where possible, with a unique suffix for collisions.
function bulkDownloadName(file,used){
  const extensions={'image/png':['png'],'image/jpeg':['jpg','jpeg'],'image/webp':['webp']}[file.type];
  if(!extensions)throw Error('Unsupported screenshot format.');
  let name=file.name.replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g,'_').replace(/^[. ]+|[. ]+$/g,'')||'screenshot';
  const lastDot=name.lastIndexOf('.');
  let stem=lastDot>0?name.slice(0,lastDot):name;
  let ext=lastDot>0?name.slice(lastDot+1):'';
  if(!extensions.includes(ext.toLowerCase()))ext=extensions[0];
  stem=stem.replace(/[. ]+$/g,'')||'screenshot';
  if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(stem.split('.')[0]))stem='_'+stem;
  name=stem+'.'+ext;
  for(let suffix=2;used.has(name.toLowerCase());suffix++)name=stem+' ('+suffix+').'+ext;
  used.add(name.toLowerCase());
  return name;
}
function revokeBulkDownload(url){if(bulkDownloadUrls.delete(url))URL.revokeObjectURL(url);}
function revokeBulkDownloads(){for(const url of bulkDownloadUrls)revokeBulkDownload(url);}
async function downloadAll(selectedOnly=false){
  if(busy||!unlocked||!ready)return;
  pruneExpired();
  if(!saved.size||!usable(saved.values().next().value))return;
  const target=slot,epoch=sessionEpoch,images=[...saved].filter(([i,img])=>!selectedOnly||selectedImages.get(i)===img.syncToken).sort((a,b)=>a[0]-b[0]);
  if(!images.length)return;
  const button=$(selectedOnly?'downloadSelectedImages':'downloadAll'),entries=[],used=new Set();
  function ensureActive(){
    if(sessionDeadline&&sessionDeadline<=Date.now()){clearSessionImages();window.OrbitSession.localLock();}
    if(epoch!==sessionEpoch||!unlocked||slot!==target)throw Error('Vault locked or slot changed.');
    if(images.some(([,image])=>expired(image)))throw Error('A screenshot expired. Load latest and try again.');
  }
  feedback()?.clear?.(button);working(true);
  let error=null,requested=0;
  try{
    // Prepare originals before starting downloads so a failed fetch never starts a partial batch.
    for(const [,image] of images){
      ensureActive();
      const progress='Preparing '+(entries.length+1)+'/'+images.length+'…';
      button.textContent=progress;button.setAttribute('aria-busy','true');status(progress);
      const full=await originalFor(image);ensureActive();
      const file=imageFile(full);
      if(!file.size||file.size>maxBytes)throw Error('Unexpected screenshot size. Load latest and try again.');
      entries.push({name:bulkDownloadName(file,used),file});
    }
    ensureActive();
    // One native download per original File, with no archive or re-encoding.
    // Browser download permissions still apply; clicking a link is a request, not proof of a saved file.
    for(const {name,file} of entries){
      ensureActive();
      const url=URL.createObjectURL(file);bulkDownloadUrls.add(url);
      try{
        const a=document.createElement('a');a.href=url;a.download=name;
        document.body.append(a);try{a.click();requested++;}finally{a.remove();}
        setTimeout(()=>revokeBulkDownload(url),30000);
      }catch(e){revokeBulkDownload(url);throw e;}
    }
  }catch(e){error=e;if(epoch===sessionEpoch&&unlocked)fail(e);}
  finally{button.removeAttribute('aria-busy');working(false);}
  if(epoch!==sessionEpoch||!unlocked)return;
  if(error){
    const message=(requested?requested+' of '+images.length+' downloads requested. ':'')+(error.message||'Download failed.');
    status(message,'bad');feedback()?.done(button,'Try again',message,'error');return;
  }
  const message=requested+' download'+(requested===1?'':'s')+' requested. Allow multiple downloads if prompted.';
  status(message,'good');feedback()?.done(button,'✓ Requested '+requested,message);
}
function pngBlob(file) {
  // Clipboard image support is most consistent with PNG; original storage is unchanged.
  if(file.type==='image/png')return Promise.resolve(file);
  return new Promise((resolve,reject)=>{
    const url=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{
      try {
        const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
        if(!canvas.width||!canvas.height||canvas.width*canvas.height>24000000)throw Error('Image too large to copy');
        const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas unavailable');ctx.drawImage(img,0,0);
        canvas.toBlob(blob=>blob?resolve(blob):reject(Error('PNG conversion failed')),'image/png');
      } catch(e){reject(e);} finally{URL.revokeObjectURL(url);}
    };
    img.onerror=()=>{URL.revokeObjectURL(url);reject(Error('Image decode failed'));};img.src=url;
  });
}
function closeViewer(){const d=$('viewer');if(d.open)d.close();$('viewerImage').removeAttribute('src');$('viewerStatus').textContent='';viewerImage=null;}
function displayOriginal(image,title){viewerImage={image,title};$('viewerTitle').textContent=title;$('viewerImage').src=image.data;$('viewerStatus').textContent='';if(!$('viewer').open)$('viewer').showModal();paintViewerNav();}
async function openImage(image,title){if(!usable(image))return;const epoch=sessionEpoch;working(true);try{status('Loading original…');const full=await originalFor(image);if(epoch!==sessionEpoch||!unlocked||expired(full))return;displayOriginal(full,title);status('Original ready.');}catch(e){fail(e);}finally{working(false);}}
async function copyImage(image,title,button){
  if(!usable(image)||copying.has(image))return;const epoch=sessionEpoch;copying.add(image);
  if(button)button.disabled=true;feedback()?.label(button,'Copying…','pending',0);
  try{if(!navigator.clipboard?.write||typeof ClipboardItem==='undefined')throw Error('Clipboard unsupported');const blob=originalFor(image).then(async full=>{if(epoch!==sessionEpoch||!unlocked||expired(full)||(sessionDeadline&&sessionDeadline<=Date.now()))throw Error('Vault locked or screenshot expired');const png=await pngBlob(imageFile(full));if(epoch!==sessionEpoch||!unlocked||expired(full)||(sessionDeadline&&sessionDeadline<=Date.now()))throw Error('Vault locked or screenshot expired');return png;});await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);if(epoch===sessionEpoch&&unlocked){status(title+' copied. Switch apps and paste.','good');feedback()?.done(button,'✓ Copied','Screenshot copied.');const entry=savedSequence().find(([,img])=>img.syncToken&&img.syncToken===image.syncToken);if(entry){lastCopiedIndex=entry[0];prepareNext(entry[1]);}paintNext();return true;}}
  catch(e){if(e.status===401){fail(e);return;}if(epoch===sessionEpoch&&unlocked&&!busy&&!expired(image)){await openImage(image,title);if(epoch===sessionEpoch&&unlocked){status('Direct copy unavailable. Try Copy or Share in the viewer.','bad');feedback()?.done(button,'Copy again','Direct copy unavailable. Try Copy or Share in the viewer.','error');}}}
  finally{copying.delete(image);if(button&&epoch===sessionEpoch&&unlocked)button.disabled=busy;paintNext();}
}
async function shareImage(image,title,button){
  if(!usable(image))return;
  // Safari requires a fresh gesture for the native share sheet after an async fetch.
  const cached=image.data?image:cacheGet(image.target,{index:image.index,token:image.syncToken,expiresAt:image.expiresAt});
  if(!cached){await openImage(image,title);if(viewerImage){status('Original ready. Tap Share again.');feedback()?.notify('Original ready. Tap Share in the viewer.');}return;}
  try{const data={files:[imageFile(cached)]};if(typeof navigator.share==='function'&&navigator.canShare?.(data)){await navigator.share(data);status('Share sheet completed.','good');feedback()?.done(button,'✓ Shared','Share sheet completed.');}else{displayOriginal(cached,title);status('Sharing unavailable here. Touch and hold or use Copy.');feedback()?.notify('Sharing unavailable. Try Copy.','error');}}
  catch(e){if(e.name!=='AbortError'){displayOriginal(cached,title);status('Could not share. Try Copy image.','bad');feedback()?.notify('Could not share. Try Copy image.','error');}}
}
async function download(image,button){if(!usable(image))return;const cached=image.data?image:cacheGet(image.target,{index:image.index,token:image.syncToken,expiresAt:image.expiresAt});if(!cached){await openImage(image,'Screenshot');if(viewerImage){status('Original ready. Tap Download again.');feedback()?.notify('Original ready. Tap Download in the viewer.');}return;}try{const url=URL.createObjectURL(imageFile(cached)),a=document.createElement('a');a.href=url;a.download=cached.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);status('Download requested.','good');feedback()?.done(button,'✓ Requested','Download requested.');}catch{status('Download failed.','bad');feedback()?.done(button,'Try again','Download failed.','error');}}
function lock(){return window.OrbitSession.lock();}
if(typeof window!=='undefined'){window.OrbitHasPending=()=>pending.length>0||busy;window.OrbitClearLocal=()=>{clearSessionImages();pending=[];feedback()?.reset();paint();};}
$('login').onsubmit=e=>{e.preventDefault();login($('password').value);};
for(const b of document.querySelectorAll('[data-slot]'))b.onclick=()=>{if(Number(b.dataset.slot)!==slot||!ready)load(Number(b.dataset.slot));};
$('choose').onclick=()=>$('file').click();$('file').onchange=e=>{const files=[...e.target.files];e.target.value='';select(files);};$('upload').onclick=upload;$('deleteAll').onclick=removeAll;$('downloadAll').onclick=()=>downloadAll();$('selectAllImages').onchange=toggleAllImages;$('downloadSelectedImages').onclick=()=>downloadAll(true);$('deleteSelectedImages').onclick=deleteSelectedImages;$('reload').onclick=()=>load(slot,true);$('lock').onclick=lock;$('discard').onclick=()=>{if(!busy&&confirm('Discard all pending screenshots?')){pending=[];paint();status('Pending screenshots discarded.');}};
$('galleryCompact').onclick=()=>{const next=$('galleryCompact').getAttribute('aria-pressed')!=='true';$('galleryCompact').setAttribute('aria-pressed',String(next));$('gallery').classList.toggle('compact',next);try{localStorage.setItem('orbit-gallery-compact:'+window.OrbitSession.workspaceId(),String(next));}catch{}};
$('copyNextImage').onclick=async()=>{if(copyNextBusy||busy||!unlocked||!ready)return;if(!nextCopy())lastCopiedIndex=0;const item=nextCopy();if(!item)return;copyNextBusy=true;paintNext();try{await copyImage(item[1],'Screenshot '+item[0],$('copyNextImage'));}finally{copyNextBusy=false;paintNext();}};
$('viewerPrevious').onclick=()=>moveViewer(-1);$('viewerNext').onclick=()=>moveViewer(1);
$('usageReload').onclick=()=>{if(!busy&&unlocked){void load(slot,true);void refreshFileUsage();}};
document.addEventListener('orbit:usage-open',usageOpened);
$('closeViewer').onclick=closeViewer;$('viewer').addEventListener('close',()=>{if(!$('viewer').open){$('viewerImage').removeAttribute('src');viewerImage=null;}});
$('viewerCopy').onclick=()=>{if(viewerImage)copyImage(viewerImage.image,viewerImage.title,$('viewerCopy'));};$('viewerShare').onclick=()=>{if(viewerImage)shareImage(viewerImage.image,viewerImage.title,$('viewerShare'));};$('viewerDownload').onclick=()=>{if(viewerImage)download(viewerImage.image,$('viewerDownload'));};
document.addEventListener('paste',e=>{if(!unlocked||busy||!ready)return;const files=[...(e.clipboardData?.items||[])].filter(i=>i.kind==='file'&&i.type.startsWith('image/')).map(i=>i.getAsFile()).filter(Boolean);if(files.length){e.preventDefault();select(files);}});
$('preview').ondragover=e=>{e.preventDefault();if(unlocked&&!busy)$('preview').classList.add('drag');};$('preview').ondragleave=()=>$('preview').classList.remove('drag');$('preview').ondrop=e=>{e.preventDefault();$('preview').classList.remove('drag');select([...(e.dataTransfer?.files||[])]);};
document.addEventListener('visibilitychange',()=>{resumeRefresh();if(document.visibilityState==='visible'&&unlocked&&ready&&!busy&&!pending.length&&!viewerImage)void refreshGallery(slot);});
document.addEventListener('orbit:workspace-open',refreshOnWorkspaceOpen);
window.addEventListener('pageshow',e=>{if(e.persisted)resumeRefresh();});
window.addEventListener('storage',e=>{if(e.key===lockKey&&e.newValue==='1'){clearSessionImages();paint();status('Vault locked. Pending screenshots retained in this tab.');}});
window.addEventListener('pagehide',e=>{if(!e.persisted){revokeBulkDownloads();sessionEpoch++;inFlightOriginals.clear();cacheClear();}});
window.addEventListener('beforeunload',e=>{if(pending.length||busy){e.preventDefault();e.returnValue='';}});paint();start();
})();
