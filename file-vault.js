(() => {
'use strict';
const $=id=>document.getElementById(id),root=$('orbitFileVault');
if(!root)return;
const lockKey='orbit-vault-manually-locked-v1',MAX=5,LIMIT=3000000;
let files=[],selected=[],unlocked=false,visible=false,busy=false,deadline=0,epoch=0,timer=null,prepared=null,operation=null;
const feedback=()=>window.OrbitFeedback;
const marked=new Set(),batchUrls=new Set(),mobileUrls=new Set(),uploadIds=new WeakMap();
let mobileBatch=[];
let listRead=null,listVersion=0,listChecked=0;
const fileCache=new Map(),fileReads=new Map();
let cachedBytes=0;
const FILE_CACHE_LIMIT=6000000;
function dropCached(id){const b=fileCache.get(id);if(b){cachedBytes-=b.size;fileCache.delete(id);}}
function reconcileCache(){for(const id of fileCache.keys())if(!files.some(f=>f.id===id&&f.expiresAt>Date.now()))dropCached(id);}
async function getFile(f){
 const cached=fileCache.get(f.id);
 if(cached&&f.expiresAt>Date.now()&&deadline>Date.now()){fileCache.delete(f.id);fileCache.set(f.id,cached);return cached;}
 if(fileReads.has(f.id))return fileReads.get(f.id);
 const e=epoch;
 const job=(async()=>{
  const blob=await request('GET',`slot=${f.slot}&id=${encodeURIComponent(f.id)}`,null,true);checkEpoch(e);
  if(!unlocked||blob.size!==f.bytes||f.expiresAt<=Date.now()||deadline<=Date.now()||!files.some(x=>x.id===f.id))throw Error('File changed or expired. Load latest.');
  while(cachedBytes+blob.size>FILE_CACHE_LIMIT&&fileCache.size)dropCached(fileCache.keys().next().value);
  fileCache.set(f.id,blob);cachedBytes+=blob.size;return blob;
 })();fileReads.set(f.id,job);
 try{return await job;}finally{if(fileReads.get(f.id)===job)fileReads.delete(f.id);}
}
async function refreshList(){
 if(busy)return;
 if(listRead)return listRead;
 const e=epoch,v=listVersion;
 const job=(async()=>{
  try{
   const d=await request('GET','slot=list');checkEpoch(e);
   if(v!==listVersion)return;
   applyList(d);listChecked=Date.now();paint();status('Files are up to date.');
  }catch(err){if(e===epoch){if(err.status===401)failure(err);else if(v===listVersion)status(unlocked?'Showing last loaded files. Load latest to retry.':err.message,true);}}
 })();listRead=job;
 try{await job;}finally{if(listRead===job)listRead=null;}
}
async function preload(){
 if(sessionStorage.getItem(lockKey)==='1'||busy)return;
 if(!unlocked||Date.now()-listChecked>=2000)await refreshList();
 const e=epoch;let budget=FILE_CACHE_LIMIT;
 for(const f of files){
  if(e!==epoch||!unlocked||busy||f.bytes>budget)break;
  if(fileCache.has(f.id))continue;
  budget-=f.bytes;try{await getFile(f);}catch(err){if(e===epoch&&err.status===401){failure(err);return;}}
 }
}
function clearMobileBatch(){for(const url of mobileUrls)URL.revokeObjectURL(url);mobileUrls.clear();mobileBatch=[];const panel=$('fvBatch');if(panel){panel.hidden=true;panel.replaceChildren();}}
function revokeBatch(){for(const url of batchUrls)URL.revokeObjectURL(url);batchUrls.clear();clearMobileBatch();}
function reconcileMarks(){const ids=new Set(files.map(f=>f.id));if(mobileBatch.some(x=>!ids.has(x.id)||x.expiresAt<=Date.now()))clearMobileBatch();for(const id of marked)if(!ids.has(id))marked.delete(id);}
function selectionControls(){reconcileMarks();const count=marked.size,all=$('fvSelectAll');all.checked=!!files.length&&count===files.length;all.indeterminate=count>0&&count<files.length;all.disabled=busy||!unlocked||!files.length;$('fvSelectionCount').textContent=count+' selected';for(const id of ['fvDownloadSelected','fvDeleteSelected'])$(id).disabled=busy||!unlocked||!count;}
function typeIcon(name){const icon=document.createElement('span');icon.className='fv-type';icon.textContent=typeLabel(name);icon.dataset.type=typeLabel(name);icon.setAttribute('aria-hidden','true');return icon;}
function status(message,error=false){$('fvStatus').textContent=message;$('fvStatus').dataset.error=String(error);}
function tell(message,type='success'){status(message,type==='error');feedback()?.notify(message,type);}
function closePrepared(){if(prepared)URL.revokeObjectURL(prepared.url);prepared=null;}
function localLock(){epoch++;listVersion++;listRead=null;listChecked=0;fileCache.clear();fileReads.clear();cachedBytes=0;unlocked=false;busy=false;operation=null;deadline=0;files=[];selected=[];marked.clear();revokeBatch();$('fvInput').value='';$('fvPassword').value='';closePrepared();if(timer!==null)clearTimeout(timer);timer=null;feedback()?.reset();paint();status('Vault locked. Unlock to access files.');}
function expire(){if(deadline&&deadline<=Date.now()){localLock();window.OrbitSession.localLock();return;}const now=Date.now(),count=files.length;files=files.filter(f=>f.expiresAt>now);reconcileCache();if(prepared&&prepared.entry.expiresAt<=now)closePrepared();if(count!==files.length)paint();schedule();}
function schedule(){if(timer!==null)clearTimeout(timer);timer=null;const times=files.map(f=>f.expiresAt);if(deadline)times.push(deadline);if(times.length)timer=setTimeout(expire,Math.max(1,Math.min(...times)-Date.now()));}
function fmt(n){return n===0?'0 KB':n<1000000?(n/1000).toFixed(1)+' KB':(n/1000000).toFixed(2)+' MB';}
function expiresLabel(f){const mins=Math.max(1,Math.ceil((f.expiresAt-Date.now())/60000));return mins>=60?'Expires in '+Math.ceil(mins/60)+'h':'Expires in '+mins+'m';}
function typeLabel(name){const m=/\.([a-z0-9]{1,5})$/i.exec(name);return m?m[1].toUpperCase():'FILE';}
function button(label,fn,extra='',key=''){const b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=busy;b.className=extra;if(key)b.dataset.focusKey=key;b.addEventListener('click',fn);return b;}
function canShareFile(file){try{return typeof navigator.share==='function'&&navigator.canShare?.({files:[file]})===true;}catch{return false;}}
function isPrepared(f){return prepared?.entry.id===f.id;}
function usablePrepared(f){return !!prepared&&isPrepared(f)&&unlocked&&deadline>Date.now()&&f.expiresAt>Date.now();}
function renderRow(f){
 const row=document.createElement('article');row.className='fv-row';row.dataset.ready=String(isPrepared(f));
 const info=document.createElement('div');info.className='fv-name';
 const check=document.createElement('input');check.type='checkbox';check.checked=marked.has(f.id);check.disabled=busy;check.setAttribute('aria-label','Select '+f.name);check.dataset.focusKey='select-'+f.id;row.dataset.selected=String(check.checked);
 check.addEventListener('change',()=>{if(busy||!unlocked)return;clearMobileBatch();if(check.checked)marked.add(f.id);else marked.delete(f.id);row.dataset.selected=String(check.checked);selectionControls();});
 const name=document.createElement('strong');name.textContent=f.name;info.append(check,typeIcon(f.name),name);
 const size=document.createElement('span');size.className='fv-detail';size.textContent=fmt(f.bytes);
 const meta=document.createElement('span');meta.className='fv-detail';meta.textContent=expiresLabel(f);meta.title='Expires '+new Date(f.expiresAt).toLocaleString();row.append(info,size,meta);
 const actions=document.createElement('div');actions.className='fv-actions';
 if(isPrepared(f)){
  const note=document.createElement('p');note.className='fv-ready-label';note.textContent='✓ Ready to save or share';row.append(note);
  const save=document.createElement('a');save.className='fv-button fv-primary';save.textContent='Save file';save.href=prepared.url;save.download=f.name;save.dataset.focusKey='save-'+f.id;
  save.addEventListener('click',e=>{if(!usablePrepared(f)||busy){e.preventDefault();expire();return;}feedback()?.done(save,'Download requested','Download requested.');});
  actions.append(save);
  if(canShareFile(prepared.file))actions.append(button('Share',()=>share(f),'','share-'+f.id));
  actions.append(button('Close',()=>{closePrepared();paint();},'','close-'+f.id));
 }else{
  actions.append(button(operation?.kind==='prepare'&&operation.id===f.id?'Retrieving…':'Get file',()=>prepare(f),'fv-primary','get-'+f.id));
 }
 actions.append(button(operation?.kind==='delete'&&operation.id===f.id?'Deleting…':'Delete',()=>remove(f),'fv-delete','delete-'+f.id));
 row.append(actions);return row;
}
function paint(){
 $('fvLogin').hidden=unlocked;$('fvWorkspace').hidden=!unlocked;
 $('fvCount').textContent=files.length+' of '+MAX+' files';$('fvBytes').textContent=fmt(files.reduce((n,f)=>n+f.bytes,0))+' stored';$('fvMeter').value=files.length;
 const remaining=MAX-files.length;$('fvAvailable').textContent=remaining+' available '+(remaining===1?'slot':'slots');
 $('fvChoose').disabled=busy||!unlocked||remaining<=selected.length;$('fvUpload').disabled=busy||!unlocked||!selected.length;$('fvCancel').disabled=busy;
 $('fvReload').disabled=busy;$('fvLock').disabled=busy;
 $('fvSelection').hidden=!selected.length;$('fvSelected').textContent=selected.length===1?'Pending upload: '+selected[0].name:'Pending uploads ('+selected.length+')';
 $('fvUpload').textContent=operation?.kind==='upload'?'Uploading…':selected.length?'Upload '+selected.length+' file'+(selected.length===1?'':'s'):'Upload files';
 const queue=$('fvQueue');queue.replaceChildren();
 selected.forEach((file,i)=>{const row=document.createElement('div');row.className='fv-queued';const info=document.createElement('div'),name=document.createElement('strong'),meta=document.createElement('small');name.textContent=file.name;meta.textContent=fmt(file.size);info.append(name,meta);const cancel=button('×',()=>{if(!busy){selected.splice(i,1);paint();status('Pending file removed.');}},'fv-cancel');cancel.setAttribute('aria-label','Remove '+file.name+' from queue');row.append(typeIcon(file.name),info,cancel);queue.append(row);});
 selectionControls();
 const list=$('fvList'),focus=document.activeElement?.dataset?.focusKey;
 list.replaceChildren();if(!unlocked)return;
 if(!files.length){const el=document.createElement('p');el.className='fv-empty';el.textContent='No saved files yet. Add a file to access it from another device.';list.append(el);}
 for(const f of [...files].sort((a,b)=>a.slot-b.slot))list.append(renderRow(f));
 if(focus){const next=[...list.querySelectorAll('[data-focus-key]')].find(b=>b.dataset.focusKey===focus);if(next&&!next.disabled)next.focus({preventScroll:true});}
}
async function request(method,query='',body,blob=false){
 const url='/api/vault'+(query?'?kind=file&'+query:'');
 const r=await fetch(url,{method,headers:{...window.OrbitSession.headers(),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),credentials:'same-origin',cache:'no-store',signal:typeof AbortSignal.timeout==='function'?AbortSignal.timeout(40000):undefined});
 if(r.ok&&blob)return r.blob();
 const d=await r.json().catch(()=>({}));if(!r.ok){const e=Error(d.error||'Vault request failed.');e.status=r.status;throw e;}return d;
}
function checkEpoch(e){if(e!==epoch)throw Error('Vault locked during request.');}
function validFile(f){return f&&Number.isInteger(f.slot)&&f.slot>=1&&f.slot<=MAX&&typeof f.id==='string'&&typeof f.name==='string'&&Number.isInteger(f.bytes)&&f.bytes>=1&&f.bytes<=LIMIT&&Number.isSafeInteger(f.expiresAt);}
function updateDeadline(d){if(!Number.isSafeInteger(d.sessionExpiresAt)||d.sessionExpiresAt<=Date.now())throw Error('Unexpected session response.');deadline=d.sessionExpiresAt;}
function applyList(d){
 if(!Array.isArray(d.files)||d.files.length>MAX||d.maxFiles!==MAX||d.maxFileBytes!==LIMIT||d.files.some(f=>!validFile(f))||new Set(d.files.map(f=>f.slot)).size!==d.files.length)throw Error('Unexpected file list.');
 updateDeadline(d);files=d.files.filter(f=>f.expiresAt>Date.now());reconcileCache();unlocked=true;listChecked=Date.now();
 selected=selected.filter(file=>!files.some(f=>f.id===uploadIds.get(file)&&f.bytes===file.size));
 if(prepared&&!files.some(f=>f.id===prepared.entry.id))closePrepared();schedule();
}
function failure(e){if(e.status===401){localLock();window.OrbitSession.localLock();}else tell(e.message||'Request failed. Load latest before retrying.','error');}
function begin(kind,id){listVersion++;listRead=null;busy=true;operation={kind,id};paint();}
function end(e){if(e===epoch){busy=false;operation=null;paint();}}
async function load(manual=false){if(busy||!visible)return;const e=epoch;begin('load');status('Loading files…');if(manual)feedback()?.label($('fvReload'),'Loading…','pending',0);try{const d=await request('GET','slot=list');checkEpoch(e);applyList(d);status('Files are up to date.');if(manual)feedback()?.done($('fvReload'),'✓ Updated','File list refreshed.');}catch(err){if(e===epoch){failure(err);if(manual)feedback()?.label($('fvReload'),'Retry','error');}}finally{end(e);}}
async function login(password){if(busy)return;const e=epoch;begin('login');status('Unlocking…');try{await window.OrbitSession.login(password);checkEpoch(e);const d=await request('GET','slot=list');checkEpoch(e);applyList(d);status('Vault unlocked.');}catch(err){if(e===epoch)failure(err);}finally{$('fvPassword').value='';end(e);}}
function select(input){if(!unlocked||busy||!input)return;const incoming=Array.isArray(input)?input:[input];let added=0,skipped=0;
 for(const file of incoming){if(!file?.size||file.size>LIMIT||files.length+selected.length>=MAX){skipped++;continue;}if(!uploadIds.has(file))uploadIds.set(file,crypto.randomUUID());selected.push(file);added++;}
 feedback()?.clear($('fvUpload'));paint();status(added+' file'+(added===1?'':'s')+' added to queue. '+(skipped?skipped+' skipped (empty, over 3 MB, or no free slots). ':'')+'Press Upload when ready.',!!skipped);}
function encode(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(Error('Could not read file.'));reader.onload=()=>{const text=String(reader.result);resolve(text.slice(text.indexOf(',')+1));};reader.readAsDataURL(file);});}
async function upload(){if(!unlocked||busy||!selected.length)return;const e=epoch,total=selected.length;let count=0;begin('upload');status('Checking available slots…');try{
 const d=await request('GET','slot=list');checkEpoch(e);applyList(d);count=total-selected.length;paint();
 while(selected.length){
   if(deadline<=Date.now()){expire();return;}checkEpoch(e);
   const slot=Array.from({length:MAX},(_,i)=>i+1).find(n=>!files.some(f=>f.slot===n));if(!slot)throw Error('No free slots. Remaining files kept in queue.');
   const file=selected[0];status('Uploading '+(count+1)+'/'+total+': '+file.name);$('fvUpload').textContent='Uploading '+(count+1)+'/'+total+'…';
   const data=await encode(file);checkEpoch(e);if(deadline<=Date.now()){expire();return;}
   const response=await request('PUT','slot='+slot,{name:file.name,data,uploadId:uploadIds.get(file)});checkEpoch(e);
   if(!validFile(response.file)||response.file.id!==uploadIds.get(file)||response.file.bytes!==file.size||response.file.expiresAt<=Date.now())throw Error('Upload could not be verified. Load latest.');
   updateDeadline(response);files=[...files.filter(f=>f.slot!==response.file.slot),response.file];selected.shift();count++;schedule();paint();
 }
 status(count+' file'+(count===1?'':'s')+' uploaded. Files expire after 24 hours.');feedback()?.done($('fvUpload'),'✓ Uploaded',count+' file(s) uploaded. Available on your other device.');
 }catch(err){if(e===epoch){failure(err);if(err.status!==401){status(count+' uploaded. '+(err.message||'Upload failed.')+' Check Load latest before retrying; remaining files kept.',true);feedback()?.label($('fvUpload'),'Retry upload','error');}}}finally{end(e);}}
async function prepare(f){if(!unlocked||busy||f.expiresAt<=Date.now())return;const e=epoch;closePrepared();begin('prepare',f.id);status('Retrieving file…');try{const blob=await getFile(f);checkEpoch(e);if(!visible)return;if(blob.size!==f.bytes||f.expiresAt<=Date.now()||deadline<=Date.now())throw Error('File changed or expired. Load latest.');
 const file=new File([blob],f.name,{type:'application/octet-stream'});prepared={entry:f,file,url:URL.createObjectURL(file)};tell('File ready. Tap Save file or Share.');
 }catch(err){if(e===epoch)failure(err);}finally{end(e);if(e===epoch&&isPrepared(f)){const save=[...$('fvList').querySelectorAll('[data-focus-key]')].find(b=>b.dataset.focusKey==='save-'+f.id);save?.focus({preventScroll:true});save?.scrollIntoView({block:'nearest'});}}}
async function share(f){if(!usablePrepared(f)||busy){expire();return;}const e=epoch;try{await navigator.share({files:[prepared.file],title:f.name});if(e===epoch)tell('Share sheet completed.');}catch(err){if(e===epoch&&err.name!=='AbortError')tell('Sharing is unavailable. Use Save file.','error');}}
async function remove(f){if(!unlocked||busy||!confirm('Permanently delete '+f.name+'?'))return;const e=epoch;begin('delete',f.id);status('Deleting file…');try{const d=await request('DELETE','slot='+f.slot,{id:f.id});checkEpoch(e);if(d.deleted!==true)throw Error('Delete could not be verified. Load latest.');updateDeadline(d);if(isPrepared(f))closePrepared();files=files.filter(x=>x.id!==f.id);dropCached(f.id);schedule();tell('File deleted.');}catch(err){if(e===epoch)failure(err);}finally{end(e);}}
async function downloadMarked(){
 if(busy||!unlocked||!marked.size)return;const e=epoch,chosen=files.filter(f=>marked.has(f.id)),readyFiles=[];let requested=0;
 clearMobileBatch();begin('download');try{for(const f of chosen){checkEpoch(e);if(deadline<=Date.now()||f.expiresAt<=Date.now())throw Error('File or session expired. Load latest.');status('Preparing '+(readyFiles.length+1)+'/'+chosen.length+'…');const blob=await getFile(f);checkEpoch(e);if(blob.size!==f.bytes)throw Error('File size changed. Load latest.');readyFiles.push([f,blob]);}
 const mobile=typeof matchMedia==='function'&&matchMedia('(pointer: coarse)').matches&&chosen.length>1;
 if(!visible)throw Error('File Vault closed.');
 if(mobile){
   const panel=$('fvBatch');panel.replaceChildren();panel.hidden=false;
   const title=document.createElement('strong');title.textContent='Files ready. Tap each file to save.';panel.append(title);
   for(const [f,blob] of readyFiles){
     checkEpoch(e);if(deadline<=Date.now()||f.expiresAt<=Date.now())throw Error('File or session expired.');
     const url=URL.createObjectURL(blob);mobileUrls.add(url);mobileBatch.push(f);
     const a=document.createElement('a');a.className='fv-button';a.href=url;a.download=f.name;a.textContent='Save '+f.name;panel.append(a);
     a.addEventListener('click',event=>{if(!unlocked||busy||deadline<=Date.now()||f.expiresAt<=Date.now()||!files.some(x=>x.id===f.id)){event.preventDefault();clearMobileBatch();}});
   }
   const close=button('Close prepared files',()=>clearMobileBatch());close.disabled=false;panel.append(close);tell(readyFiles.length+' files ready for individual downloads.');return;
 }
 const used=new Set();for(const [f,blob] of readyFiles){checkEpoch(e);if(deadline<=Date.now()||chosen.some(x=>x.expiresAt<=Date.now()))throw Error('File or session expired. Load latest.');let name=f.name,n=2;const dot=name.lastIndexOf('.'),stem=dot>0?name.slice(0,dot):name,ext=dot>0?name.slice(dot):'';while(used.has(name.toLowerCase()))name=stem+' ('+(n++)+')'+ext;used.add(name.toLowerCase());const url=URL.createObjectURL(blob);batchUrls.add(url);const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);try{a.click();requested++;}finally{a.remove();setTimeout(()=>{if(batchUrls.delete(url))URL.revokeObjectURL(url);},30000);}}
 tell(requested+' individual downloads requested. Allow multiple downloads if prompted.');
 }catch(err){if(e===epoch){clearMobileBatch();failure(err);if(err.status!==401)status(requested+' of '+chosen.length+' downloads requested. '+err.message,true);}}finally{end(e);}
}
async function deleteMarked(){
 if(busy||!unlocked||!marked.size)return;const chosen=files.filter(f=>marked.has(f.id));if(!confirm('Permanently delete '+chosen.length+' selected file(s)?'))return;
 const e=epoch;let count=0;begin('delete');try{for(const f of chosen){checkEpoch(e);if(deadline<=Date.now()){expire();return;}const d=await request('DELETE','slot='+f.slot,{id:f.id});checkEpoch(e);if(d.deleted!==true)throw Error('Delete outcome unknown. Load latest.');updateDeadline(d);if(isPrepared(f))closePrepared();files=files.filter(x=>x.id!==f.id);dropCached(f.id);marked.delete(f.id);count++;schedule();paint();}tell(count+' selected file(s) deleted.');}
 catch(err){if(e===epoch){failure(err);if(err.status!==401)status(count+' deleted. '+err.message+' Load latest.',true);}}finally{end(e);}
}
$('fvSelectAll').onchange=()=>{if(busy||!unlocked)return;clearMobileBatch();marked.clear();if($('fvSelectAll').checked)for(const f of files)marked.add(f.id);paint();};
$('fvDownloadSelected').onclick=downloadMarked;$('fvDeleteSelected').onclick=deleteMarked;
$('fvLogin').addEventListener('submit',e=>{e.preventDefault();login($('fvPassword').value);});
$('fvChoose').onclick=()=>$('fvInput').click();$('fvInput').onchange=e=>{select([...(e.target.files||[])]);e.target.value='';};
$('fvCancel').onclick=()=>{if(!busy){selected=[];paint();status('Selection cleared.');}};
$('fvUpload').onclick=upload;$('fvReload').onclick=()=>load(true);$('fvLock').onclick=()=>window.OrbitSession.lock();
// Accept desktop file drops anywhere in the visible File Vault, not elsewhere.
root.ondragover=e=>{if(!visible)return;e.preventDefault();if(unlocked&&!busy&&files.length+selected.length<MAX)root.classList.add('drag');};
root.ondragleave=e=>{if(!root.contains(e.relatedTarget))root.classList.remove('drag');};
root.ondrop=e=>{if(!visible)return;e.preventDefault();root.classList.remove('drag');select([...(e.dataTransfer?.files||[])]);};
window.addEventListener('storage',e=>{if(e.key===lockKey&&e.newValue==='1')localLock();});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&visible){expire();if(unlocked&&!busy)void refreshList();}});
window.OrbitFileVault={show(){visible=true;if(sessionStorage.getItem(lockKey)==='1'){localLock();return;}expire();if(unlocked){paint();if(Date.now()-listChecked>=2000)void refreshList();}else if(listRead){paint();}else void load();},preload,hide(){visible=false;closePrepared();clearMobileBatch();paint();},lockLocal:localLock,hasPending:()=>!!selected.length||busy};
paint();
})();
