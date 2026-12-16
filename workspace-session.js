// One browser session for all workspace sections. No stored plaintext passwords.
(() => {
'use strict';
const lockKey='orbit-vault-manually-locked-v1', broadcast='orbit-global-lock-v2', accountBroadcast='orbit-workspace-account-v3';
for(const key of ['orbit-code-password-v1','orbit-vault-password-v1'])sessionStorage.removeItem(key);
let deadline=0,timer=null,locking=false,workspaceId=null;
const locked=()=>sessionStorage.getItem(lockKey)==='1';
const headers=()=>({'X-Vault-Request':'1','X-Orbit-Workspace':workspaceId||''});
function hide(){document.body?.setAttribute('data-locked','');if(document.body)document.body.style.visibility='hidden';window.OrbitPreferences?.clear();window.OrbitClearLocal?.();}
function localLock(){if(window.top!==window){try{if(window.top.OrbitSession)return window.top.OrbitSession.localLock();}catch{}}if(locking)return;locking=true;sessionStorage.setItem(lockKey,'1');clearTimeout(timer);hide();location.reload();}
function arm(expires){if(!Number.isSafeInteger(expires))return;deadline=expires;clearTimeout(timer);if(deadline<=Date.now()){localLock();return;}timer=setTimeout(localLock,Math.max(1,deadline-Date.now()));}
function bindSession(d){
 if(!['owner','colleague'].includes(d.workspaceId)||!Number.isSafeInteger(d.sessionExpiresAt))throw Error('Unexpected workspace session. Reload Orbit.');
 let parentId=null;
 if(window.top!==window){try{parentId=window.top.OrbitSession?.workspaceId();}catch{}}
 if((workspaceId&&workspaceId!==d.workspaceId)||(parentId&&parentId!==d.workspaceId)){
  localLock();throw Object.assign(Error('Workspace changed. Sign in again.'),{status:401});
 }
 workspaceId=d.workspaceId;arm(d.sessionExpiresAt);return d;
}
async function request(method='GET',body){const r=await fetch('/api/auth',{method,headers:{...headers(),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),credentials:'same-origin',cache:'no-store',signal:typeof AbortSignal.timeout==='function'?AbortSignal.timeout(20000):undefined});const d=await r.json().catch(()=>({}));if(!r.ok){const e=Error(d.error||'Workspace request failed.');e.status=r.status;throw e;}return d;}
async function check(){if(locked())throw Object.assign(Error('Sign in to Orbit.'),{status:401});const d=await request();if(d.success!==true)throw Error('Unexpected session response.');return bindSession(d);}
async function login(password){
 const d=await request('POST',{action:'login',password});
 if(d.success!==true)throw Error('Unexpected login response.');
 // Notify other tabs even when the login changes the account in this tab.
 if(['owner','colleague'].includes(d.workspaceId))try{localStorage.setItem(accountBroadcast,JSON.stringify({workspaceId:d.workspaceId,t:Date.now(),nonce:Math.random()}));}catch{}
 bindSession(d);sessionStorage.removeItem(lockKey);return d;
}
function pending(){try{return Boolean(window.OrbitHasPending?.()||window.OrbitWorkspaceHasPending?.());}catch{return true;}}
async function lock(){
 if(window.top!==window){try{if(window.top.OrbitSession)return window.top.OrbitSession.lock();}catch{}}
 if(locking)return;
 if(!confirm(pending()?'Lock the entire workspace? Unsaved code, selected files, pending screenshots and in-progress requests will be discarded. Saved vault data will be kept.':'Lock Orbit in this browser? Other open Orbit tabs will also lock. Save any unsaved work first.'))return;
 locking=true;sessionStorage.setItem(lockKey,'1');clearTimeout(timer);hide();
 try{localStorage.setItem(broadcast,`${Date.now()}:${Math.random()}`);}catch{}
 try{await request('POST',{action:'logout'});}catch{alert('Orbit is locked locally, but server logout could not be confirmed. Sign in again when connected.');}
 location.reload();
}
window.addEventListener('storage',e=>{
 if(e.key===broadcast){localLock();return;}
 if(e.key===accountBroadcast&&workspaceId){try{const next=JSON.parse(e.newValue)?.workspaceId;if(['owner','colleague'].includes(next)&&next!==workspaceId)localLock();}catch{}}
});
function checkDeadline(){if(deadline&&Date.now()>=deadline)localLock();}
document.addEventListener('visibilitychange',checkDeadline);window.addEventListener('pageshow',checkDeadline);
window.OrbitSession={check,login,arm,locked,lock,localLock,headers,workspaceId:()=>workspaceId};
})();
