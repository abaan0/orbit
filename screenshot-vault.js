(() => {
'use strict';
const $ = id => document.getElementById(id);
const lockKey = 'orbit-vault-manually-locked-v1';
const maxBytes = 2500000;
let slot=1, revision=null, saved=null, pending=null, busy=false, unlocked=false;
const validRevision = r => typeof r==='string' && (r==='empty' || /^[a-f0-9]{64}$/.test(r));
function status(message,type='') {
  $('status').textContent=message; $('status').className=type;
  if($('viewer').open) { $('viewerStatus').textContent=message; $('viewerStatus').className=type; }
}
function paint() {
  $('auth').hidden=unlocked; $('workspace').hidden=!unlocked;
  const image=unlocked ? (pending || saved) : null;
  $('image').hidden=!image; $('empty').hidden=!!image;
  if(image) { if($('image').getAttribute('src')!==image.data) $('image').src=image.data; }
  else $('image').removeAttribute('src');
  $('meta').textContent=image ? (pending?'Selected, not uploaded: ':'Saved: ')+image.name+' · '+Math.ceil(image.bytes/1000)+' KB'+(!pending&&image.updatedAt?' · '+new Date(image.updatedAt).toLocaleString():'') : '';
  for(const b of document.querySelectorAll('[data-slot]')) { b.disabled=busy||!unlocked; b.setAttribute('aria-pressed',String(Number(b.dataset.slot)===slot)); }
  $('choose').disabled=busy||!unlocked||!validRevision(revision);
  $('upload').disabled=busy||!unlocked||!pending||!validRevision(revision);
  $('download').disabled=busy||!image; $('reload').disabled=busy||!unlocked;
  for(const id of ['openImage','shareImage','copyImage','viewerShare','viewerCopy','viewerDownload']) $(id).disabled=busy||!image;
  if(!image) closeViewer();
  $('discard').disabled=busy||!pending; $('delete').disabled=busy||!unlocked||!saved||!!pending||!validRevision(revision);
  $('lock').disabled=busy||!unlocked; $('unlock').disabled=busy; $('password').disabled=busy;
}
function working(value) { busy=value; paint(); }
async function request(method,body=null,target=slot) {
  let r;
  try { r=await fetch('/api/vault?kind=image&slot='+target,{method,headers:{'X-Vault-Request':'1',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',credentials:'same-origin',signal:typeof AbortSignal.timeout==='function'?AbortSignal.timeout(40000):undefined}); }
  catch { throw Error('Network or timeout error. Your selected image is retained. Verify the cloud copy before retrying.'); }
  const d=await r.json().catch(()=>null);
  if(!r.ok||!d) { const e=Error(d?.error||'Request failed ('+r.status+').');e.status=r.status;throw e; }
  return d;
}
function fail(e) {
  if(e.status===401) { unlocked=false; status('Session expired. Unlock again; any selected image is retained in this tab.','bad'); }
  else status(e.message||'Request failed. Your local selection is retained.','bad');
}
function apply(data,target) {
  if(data.slot!==target||!validRevision(data.revision)||!(data.image===null||(data.image&&typeof data.image.data==='string'&&/^data:image\/(png|jpeg|webp);base64,/.test(data.image.data)&&typeof data.image.name==='string'&&Number.isInteger(data.image.bytes)))) throw Error('Unexpected response. Previous image kept.');
  slot=target; revision=data.revision; saved=data.image; pending=null;
  status(saved?'Slot '+slot+' loaded.':'Slot '+slot+' is empty.','good');
}
async function load(target=slot) {
  if(busy||!unlocked||(pending&&!confirm('Discard the selected image if the cloud slot loads successfully?'))) return;
  working(true); status('Loading slot '+target+'…');
  try { apply(await request('GET',null,target),target); } catch(e) { fail(e); } finally { working(false); }
}
async function login(password) {
  if(!password||busy) return;
  working(true);
  try {
    const result=await request('POST',{action:'login',password});
    if(result.authenticated!==true) throw Error('Unexpected login response.');
    sessionStorage.removeItem(lockKey); unlocked=true; $('password').value='';
    if(!pending) { try { apply(await request('GET'),slot); } catch(e) { fail(e); } }
    else status('Session restored. Selected image retained.','good');
  } catch(e) { unlocked=false; status(e.message,'bad'); } finally { working(false); }
}
async function start() {
  if(sessionStorage.getItem(lockKey)==='1') { status('Unlock to access screenshots.');paint();return; }
  working(true); let unauthorized=false;
  try { apply(await request('GET'),slot);unlocked=true; }
  catch(e) { unauthorized=e.status===401;status(unauthorized?'Unlock to access screenshots.':e.message,unauthorized?'':'bad'); }
  finally { working(false); }
  if(unauthorized&&sessionStorage.getItem('orbit-code-password-v1')) await login(sessionStorage.getItem('orbit-code-password-v1'));
}
async function select(file) {
  if(!unlocked||busy||!validRevision(revision)||!file)return;
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||!file.size||file.size>maxBytes) { status('Choose a PNG, JPG or WebP image up to 2.5 MB.','bad');return; }
  if(pending&&!confirm('Replace your selected, unsaved image?'))return;
  working(true);
  try {
    const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Read failed'));reader.readAsDataURL(file);});
    const img=new Image();img.src=data;await img.decode();
    pending={name:file.name||'screenshot.png',data,bytes:file.size};
    status('Image ready. Press Upload to cloud.','good');
  } catch(e) { status('Could not open the image. Choose a valid screenshot.','bad'); } finally { working(false); }
}
async function upload() {
  if(busy||!unlocked||!pending||!validRevision(revision))return;
  if(saved&&!confirm('Replace the saved screenshot in slot '+slot+'?'))return;
  working(true);status('Uploading screenshot…');
  try {
    const d=await request('PUT',{revision,name:pending.name.slice(0,120),data:pending.data});
    if(d.slot!==slot||d.saved!==true||!validRevision(d.revision)||d.revision==='empty'||typeof d.name!=='string'||d.bytes!==pending.bytes)throw Error('Upload outcome unknown. Download the local selection before reloading.');
    saved={...pending,name:d.name,bytes:d.bytes,updatedAt:d.updatedAt}; revision=d.revision;pending=null;
    status('Screenshot uploaded. Open the same slot on your other device.','good');
  } catch(e) { fail(e); } finally { working(false); }
}
// Image actions operate only on the authenticated, already-loaded local image.
function activeImage() { return unlocked&&!busy ? (pending||saved) : null; }
function imageFile(image) {
  const [head,encoded]=image.data.split(',');
  const type=head.slice(5,-7), raw=atob(encoded), bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
  return new File([bytes],image.name,{type});
}
function closeViewer() {
  const dialog=$('viewer');
  if(dialog.open) dialog.close();
  $('viewerImage').removeAttribute('src');
  $('viewerStatus').textContent='';
}
function openImage() {
  const image=activeImage();if(!image)return;
  $('viewerTitle').textContent=image.name;
  $('viewerImage').src=image.data;
  $('viewerStatus').textContent='';
  if(!$('viewer').open) $('viewer').showModal();
}
async function shareImage() {
  const image=activeImage();if(!image)return;
  try {
    const file=imageFile(image), data={files:[file]};
    // No await before share(): Safari requires a fresh user gesture.
    if(typeof navigator.share==='function'&&typeof navigator.canShare==='function'&&navigator.canShare(data)) {
      await navigator.share(data);
      status('Share sheet completed.','good');
    } else {
      openImage();status('File sharing is unavailable here. Touch and hold the image, or use Copy image.');
    }
  } catch(e) {
    if(e?.name==='AbortError')return;
    if(activeImage())openImage();
    status('Could not open the share sheet. Try Copy image or touch and hold the preview.','bad');
  }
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
async function copyImage() {
  const image=activeImage();if(!image)return;
  try {
    if(!navigator.clipboard?.write||typeof ClipboardItem==='undefined')throw Error('Clipboard unsupported');
    const file=imageFile(image);
    // Pass the promise to ClipboardItem immediately; awaiting conversion first can lose iOS activation.
    await navigator.clipboard.write([new ClipboardItem({'image/png':pngBlob(file)})]);
    status('Image copied. Switch apps and paste.','good');
  } catch {
    if(activeImage())openImage();
    status('Direct copy unavailable. Use Share image or touch and hold the image to copy.','bad');
  }
}
function download() {
  const image=activeImage();if(!image)return;
  try {
    const url=URL.createObjectURL(imageFile(image)),a=document.createElement('a');
    a.href=url;a.download=image.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    status('Download requested. Check Downloads or Files.','good');
  } catch { status('Download failed. You can also touch and hold the image to save it.','bad'); }
}
async function remove() {
  if(busy||!unlocked||!saved||pending||!validRevision(revision)||!confirm('Permanently delete the screenshot in slot '+slot+'?'))return;
  working(true);status('Deleting screenshot…');
  try { const d=await request('DELETE',{revision});if(d.slot!==slot||d.deleted!==true||d.revision!=='empty')throw Error('Delete outcome unknown. Reload first.');saved=null;revision='empty';status('Screenshot deleted.','good'); }
  catch(e) { fail(e); } finally { working(false); }
}
async function lock() {
  if(busy||!unlocked||(pending&&!confirm('Lock and discard the selected image?')))return;
  unlocked=false;saved=null;pending=null;revision=null;$('password').value='';sessionStorage.setItem(lockKey,'1');working(true);
  try { await request('POST',{action:'logout'});status('Vault locked.'); } catch { status('Local image cleared, but server logout could not be confirmed.','bad'); } finally { working(false); }
}
$('login').addEventListener('submit',e=>{e.preventDefault();login($('password').value);});
for(const b of document.querySelectorAll('[data-slot]'))b.addEventListener('click',()=>{const n=Number(b.dataset.slot);if(n!==slot||!validRevision(revision))load(n);});
$('choose').onclick=()=>$('file').click();$('file').onchange=e=>{const file=e.target.files?.[0];e.target.value='';select(file);};
$('upload').onclick=upload;$('download').onclick=download;$('reload').onclick=()=>load();$('delete').onclick=remove;$('lock').onclick=lock;
$('openImage').onclick=openImage;$('image').onclick=openImage;
$('shareImage').onclick=shareImage;$('viewerShare').onclick=shareImage;
$('copyImage').onclick=copyImage;$('viewerCopy').onclick=copyImage;
$('viewerDownload').onclick=download;$('closeViewer').onclick=closeViewer;
$('viewer').addEventListener('close',()=>{if(!$('viewer').open){$('viewerImage').removeAttribute('src');$('viewerStatus').textContent='';}});
$('discard').onclick=()=>{if(!busy){pending=null;paint();status('Selection discarded.');}};
document.addEventListener('paste',e=>{if(!unlocked||busy)return;const file=[...(e.clipboardData?.items||[])].find(i=>i.kind==='file'&&i.type.startsWith('image/'))?.getAsFile();if(file){e.preventDefault();select(file);}});
$('preview').addEventListener('dragover',e=>{e.preventDefault();if(unlocked&&!busy)$('preview').classList.add('drag');});
$('preview').addEventListener('dragleave',()=>$('preview').classList.remove('drag'));
$('preview').addEventListener('drop',e=>{e.preventDefault();$('preview').classList.remove('drag');select(e.dataTransfer?.files?.[0]);});
window.addEventListener('beforeunload',e=>{if(pending||busy){e.preventDefault();e.returnValue='';}});
paint();start();
})();
