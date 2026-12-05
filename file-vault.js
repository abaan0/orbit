(() => {
'use strict';
const $=id=>document.getElementById(id), root=$('orbitFileVault');
if(!root)return;
const lockKey='orbit-vault-manually-locked-v1',MAX=5,LIMIT=3000000;
let files=[],selected=null,unlocked=false,visible=false,busy=false,deadline=0,epoch=0,timer=null,prepared=null;
function status(message,error=false){$('fvStatus').textContent=message;$('fvStatus').dataset.error=String(error);}
function closePrepared(){if(prepared)URL.revokeObjectURL(prepared.url);prepared=null;$('fvDownload').hidden=true;$('fvSave').removeAttribute('href');}
function localLock(){epoch++;unlocked=false;busy=false;deadline=0;files=[];selected=null;$('fvInput').value='';$('fvPassword').value='';closePrepared();if(timer!==null)clearTimeout(timer);timer=null;paint();status('Vault locked. Unlock to access files.');}
function expire(){if(deadline&&deadline<=Date.now()){localLock();status('Session expired. Unlock again.',true);return;}const now=Date.now();files=files.filter(f=>f.expiresAt>now);if(prepared&&prepared.entry.expiresAt<=now)closePrepared();paint();schedule();}
function schedule(){if(timer!==null)clearTimeout(timer);timer=null;const times=files.map(f=>f.expiresAt);if(deadline)times.push(deadline);if(times.length)timer=setTimeout(expire,Math.max(1,Math.min(...times)-Date.now()));}
function fmt(n){return n<1000000?(n/1000).toFixed(1)+' KB':(n/1000000).toFixed(2)+' MB';}
function button(label,fn,extra=''){const b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=busy;b.className=extra;b.addEventListener('click',fn);return b;}
function paint(){
 $('fvLogin').hidden=unlocked;$('fvWorkspace').hidden=!unlocked;$('fvCount').textContent=unlocked?`${files.length} / ${MAX} · ${fmt(files.reduce((n,f)=>n+f.bytes,0))}`:'Locked';
 $('fvChoose').disabled=busy||files.length>=MAX;$('fvUpload').disabled=busy||!selected||files.length>=MAX;$('fvReload').disabled=busy;$('fvLock').disabled=busy;
 $('fvSelected').textContent=selected?`${selected.name} · ${fmt(selected.size)}`:'No file selected.';
 const list=$('fvList');list.replaceChildren();if(!unlocked)return;
 if(!files.length){const el=document.createElement('p');el.className='fv-empty';el.textContent='No saved files. Choose a file to get started.';list.append(el);}
 for(const f of files){const row=document.createElement('article');row.className='fv-row';const info=document.createElement('div');info.className='fv-row-info';const name=document.createElement('strong');name.textContent=f.name;const meta=document.createElement('small');meta.textContent=`${fmt(f.bytes)} · Expires ${new Date(f.expiresAt).toLocaleString()}`;info.append(name,meta);const actions=document.createElement('div');actions.className='fv-actions';actions.append(button('Download / Share',()=>prepare(f)),button('Delete',()=>remove(f),'fv-delete'));row.append(info,actions);list.append(row);}
}
async function request(method,query='',body,blob=false){
 const url='/api/vault'+(query?'?kind=file&'+query:'');
 const r=await fetch(url,{method,headers:{'X-Vault-Request':'1',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),credentials:'same-origin',cache:'no-store',signal:typeof AbortSignal.timeout==='function'?AbortSignal.timeout(40000):undefined});
 if(r.ok&&blob)return r.blob();
 const d=await r.json().catch(()=>({}));if(!r.ok){const e=Error(d.error||'Vault request failed.');e.status=r.status;throw e;}return d;
}
function checkEpoch(e){if(e!==epoch)throw Error('Vault locked during request.');}
function applyList(d){
 if(!Array.isArray(d.files)||d.files.length>MAX||d.maxFiles!==MAX||d.maxFileBytes!==LIMIT||!Number.isSafeInteger(d.sessionExpiresAt)||d.sessionExpiresAt<=Date.now())throw Error('Unexpected file list.');
 if(d.files.some(f=>!Number.isInteger(f.slot)||f.slot<1||f.slot>MAX||typeof f.id!=='string'||typeof f.name!=='string'||!Number.isInteger(f.bytes)||f.bytes<1||f.bytes>LIMIT||!Number.isSafeInteger(f.expiresAt)))throw Error('Invalid file metadata.');
 files=d.files.filter(f=>f.expiresAt>Date.now());deadline=d.sessionExpiresAt;unlocked=true;
 if(prepared&&!files.some(f=>f.id===prepared.entry.id))closePrepared();schedule();
}
function failure(e){if(e.status===401){localLock();status('Vault session expired. Unlock again.',true);}else status(e.message||'Request failed. Load latest before retrying.',true);}
async function load(autoLogin=false){if(busy||!visible)return;const e=epoch;busy=true;paint();status('Loading files…');try{let d;try{d=await request('GET','slot=list');}catch(err){if(err.status!==401||!autoLogin||sessionStorage.getItem(lockKey)==='1'||!sessionStorage.getItem('orbit-code-password-v1'))throw err;await request('POST','',{action:'login',password:sessionStorage.getItem('orbit-code-password-v1')});checkEpoch(e);d=await request('GET','slot=list');}checkEpoch(e);applyList(d);status('Files loaded. No background polling.');}catch(err){if(e===epoch)failure(err);}finally{if(e===epoch){busy=false;paint();}}}
async function login(password){if(busy)return;const e=epoch;busy=true;paint();status('Unlocking…');try{await request('POST','',{action:'login',password});checkEpoch(e);sessionStorage.removeItem(lockKey);$('fvPassword').value='';const d=await request('GET','slot=list');checkEpoch(e);applyList(d);status('Vault unlocked.');}catch(err){if(e===epoch)failure(err);}finally{if(e===epoch){busy=false;paint();}}}
function select(file){if(!unlocked||busy||files.length>=MAX||!file)return;if(!file.size||file.size>LIMIT){status('Choose a non-empty file up to 3 MB.',true);return;}selected=file;paint();status('File selected. Upload when ready.');}
function encode(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(Error('Could not read file.'));reader.onload=()=>{const text=String(reader.result);resolve(text.slice(text.indexOf(',')+1));};reader.readAsDataURL(file);});}
async function upload(){if(!unlocked||busy||!selected)return;const e=epoch,file=selected;busy=true;paint();status('Uploading '+file.name+'…');try{
 // Always recheck the list, so an ambiguous previous upload is never silently overwritten.
 const d=await request('GET','slot=list');checkEpoch(e);applyList(d);const slot=Array.from({length:MAX},(_,i)=>i+1).find(n=>!files.some(f=>f.slot===n));if(!slot)throw Error('All five slots are occupied.');const data=await encode(file);checkEpoch(e);await request('PUT','slot='+slot,{name:file.name,data});checkEpoch(e);selected=null;const next=await request('GET','slot=list');checkEpoch(e);applyList(next);status('Upload complete. File expires after 24 hours.');
 }catch(err){if(e===epoch){failure(err);if(err.status!==401)status((err.message||'Upload failed.')+' Load latest to verify before retrying.',true);}}finally{if(e===epoch){busy=false;paint();}}}
async function prepare(f){if(!unlocked||busy||f.expiresAt<=Date.now())return;const e=epoch;busy=true;closePrepared();paint();status('Retrieving '+f.name+'…');try{const blob=await request('GET',`slot=${f.slot}&id=${encodeURIComponent(f.id)}`,null,true);checkEpoch(e);if(!visible)return;if(blob.size!==f.bytes||f.expiresAt<=Date.now()||deadline<=Date.now())throw Error('File changed or expired. Load latest.');const file=new File([blob],f.name,{type:'application/octet-stream'});prepared={entry:f,file,url:URL.createObjectURL(file)};$('fvDownloadName').textContent=f.name;$('fvSave').href=prepared.url;$('fvSave').download=f.name;$('fvShare').hidden=!(navigator.share&&navigator.canShare?.({files:[file]}));$('fvDownload').hidden=false;status('File ready. Choose Save file or Share.');}catch(err){if(e===epoch)failure(err);}finally{if(e===epoch){busy=false;paint();}}}
async function remove(f){if(!unlocked||busy||!confirm('Permanently delete '+f.name+'?'))return;const e=epoch;busy=true;paint();try{await request('DELETE','slot='+f.slot,{id:f.id});checkEpoch(e);if(prepared?.entry.id===f.id)closePrepared();const d=await request('GET','slot=list');checkEpoch(e);applyList(d);status('File deleted.');}catch(err){if(e===epoch)failure(err);}finally{if(e===epoch){busy=false;paint();}}}
async function lock(){if(busy||!unlocked||(selected&&!confirm('Lock and discard the selected file?')))return;localLock();sessionStorage.setItem(lockKey,'1');try{await request('POST','',{action:'logout'});status('Vault locked.');}catch{status('Local file data cleared; server logout could not be confirmed.',true);}}
$('fvLogin').addEventListener('submit',e=>{e.preventDefault();login($('fvPassword').value);});$('fvChoose').onclick=()=>$('fvInput').click();$('fvInput').onchange=e=>{select(e.target.files?.[0]);e.target.value='';};$('fvUpload').onclick=upload;$('fvReload').onclick=()=>load();$('fvLock').onclick=lock;$('fvClose').onclick=closePrepared;
$('fvSave').addEventListener('click',e=>{if(!prepared||!unlocked||deadline<=Date.now()||prepared.entry.expiresAt<=Date.now()){e.preventDefault();expire();}});
$('fvShare').onclick=async()=>{if(!prepared||!unlocked||deadline<=Date.now()||prepared.entry.expiresAt<=Date.now()){expire();return;}try{await navigator.share({files:[prepared.file],title:prepared.entry.name});}catch(e){if(e.name!=='AbortError')status('Sharing is unavailable. Use Save file.',true);}};
$('fvDrop').ondragover=e=>{e.preventDefault();if(unlocked&&!busy)$('fvDrop').classList.add('drag');};$('fvDrop').ondragleave=()=>$('fvDrop').classList.remove('drag');$('fvDrop').ondrop=e=>{e.preventDefault();$('fvDrop').classList.remove('drag');select(e.dataTransfer?.files?.[0]);};
window.addEventListener('storage',e=>{if(e.key===lockKey&&e.newValue==='1')localLock();});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&visible){expire();if(unlocked&&!busy&&!selected)load();}});
window.OrbitFileVault={show(){visible=true;if(sessionStorage.getItem(lockKey)==='1'){localLock();return;}expire();load(true);},hide(){visible=false;closePrepared();},lockLocal:localLock};
paint();
})();
