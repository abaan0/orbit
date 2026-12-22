import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../screenshot-vault.js',import.meta.url),'utf8');
const boundary=source.indexOf("$('login').onsubmit");

function setup({failure,gate,empty=false,ten=false,clickFailure=0}={}){
  const elements=new Map(),requests=[],downloads=[],blobs=[],revoked=[],feedback=[];
  let now=1000,locks=0;
  const expiresAt=50000, token='a'.repeat(40);
  const image=(index,type,raw,name)=>({name,data:'data:'+type+';base64,'+Buffer.from(raw).toString('base64'),syncToken:token,expiresAt,index,target:3});
  const originals=new Map([[2,image(2,'image/png','123456789','same.png')],[5,image(5,'image/jpeg','jpeg bytes','same.jpg')],[8,image(8,'image/webp','webp bytes','../bad\\name.webp')]]);
  if(ten){originals.clear();for(let i=1;i<=10;i++)originals.set(i,image(i,'image/png','original '+i,i===3?'SAME.PNG':'same.png'));}
  const get=id=>{if(!elements.has(id))elements.set(id,{textContent:'',open:false,disabled:false,hidden:false,replaceChildren(){},append(){},setAttribute(){},removeAttribute(){}});return elements.get(id);};
  const context={Date:{now:()=>now},Map,Set,WeakSet,File,Blob,TextEncoder,Uint8Array,Uint32Array,DataView,atob,AbortSignal,
    document:{getElementById:get,querySelectorAll:()=>[],body:{append(){}},createElement:()=>({click(){if(clickFailure===downloads.length+1)throw Error('Browser refused download');downloads.push({name:this.download,url:this.href});},remove(){}})},
    window:{OrbitSession:{headers:()=>({'X-Orbit-Workspace':'owner'}),localLock(){locks++;}},OrbitFeedback:{clear(){},done(_b,label,message,type){feedback.push({label,message,type});}}},
    URL:{createObjectURL(blob){blobs.push(blob);return 'blob:'+blobs.length;},revokeObjectURL(url){revoked.push(url);}},
    setTimeout:()=>1,clearTimeout(){},confirm:()=>true,
    fetch:async(url,options)=>{requests.push({url,options});const index=Number(new URL(url,'https://example.test').searchParams.get('index'));
      if(gate)await gate;
      if(failure===index)return {ok:false,status:500,json:async()=>({error:'Original unavailable'})};
      if(options.method==='DELETE')return {ok:true,json:async()=>({slot:3,index,deleted:true,revision:'empty'})};
      if(failure==='401')return {ok:false,status:401,json:async()=>({error:'Unauthorized'})};
      const full=originals.get(index);return {ok:true,json:async()=>({slot:3,index,revision:'b'.repeat(64),image:full})};}
  };
  context.initial=empty?[]:[...originals].map(([i,{data,...image}])=>[i,image]);
  runInNewContext(source.slice(0,boundary)+`
    slot=3;unlocked=true;ready=true;sessionDeadline=50000;saved=new Map(initial);
    pending=[{name:'pending.png',data:'data:image/png;base64,YQ=='}];
    tile=()=>{};paintUsage=()=>{};
    globalThis.control={nextCopy,viewerSequence,viewerPosition,markCopied:i=>{lastCopiedIndex=i;paintNext();},setViewer:image=>{viewerImage={image};},downloadAll,bulkDownloadName,clearSessionImages,paint,selectedImages,deleteSelectedImages,reconcileSelection,toggleAllImages,replace:(i,img)=>saved.set(i,img),state:()=>({saved:saved.size,pending:pending.length,busy,unlocked})};
  })();`,context);
  context.control.paint();
  return {c:context.control,requests,downloads,blobs,revoked,feedback,get,locks:()=>locks,now:n=>{now=n;}};
}

// The existing test filename is retained so manual patch installs can replace it.
test('current-slot download sends one original file per saved image, with no archive',async()=>{
  const a=setup();assert.equal(a.get('downloadAll').textContent,'Download all (3)');assert.equal(a.get('downloadAll').disabled,false);
  const job=a.c.downloadAll();assert.equal(a.get('downloadAll').disabled,true);assert.equal(a.get('downloadAll').textContent,'Preparing 1/3…');await job;
  assert.deepEqual(a.downloads.map(d=>d.name),['same.png','same.jpg','_bad_name.webp']);
  assert.deepEqual(a.downloads.map(d=>d.url),['blob:1','blob:2','blob:3']);
  assert.deepEqual(a.blobs.map(b=>b.type),['image/png','image/jpeg','image/webp']);
  assert.deepEqual(await Promise.all(a.blobs.map(b=>b.text())),['123456789','jpeg bytes','webp bytes']);
  assert.equal(a.requests.length,3);
  for(const {url,options} of a.requests){assert.match(url,/slot=3&index=(2|5|8)$/);assert.equal(options.method,'GET');assert.equal(options.headers['X-Orbit-Workspace'],'owner');assert.equal(options.cache,'no-store');}
  assert.equal(a.c.state().saved,3);assert.equal(a.c.state().pending,1);assert.equal(a.get('downloadAll').disabled,false);
  assert.match(a.feedback.at(-1).message,/3 downloads requested/);
  a.c.clearSessionImages();assert.deepEqual(a.revoked,['blob:1','blob:2','blob:3']);
});
test('all ten originals download separately with unique case-insensitive filenames',async()=>{
  const a=setup({ten:true});await a.c.downloadAll();
  assert.equal(a.downloads.length,10);assert.equal(a.blobs.length,10);
  assert.equal(new Set(a.downloads.map(d=>d.name.toLowerCase())).size,10);
  assert.equal(a.downloads[0].name,'same.png');assert.equal(a.downloads[1].name,'same (2).png');
  assert.deepEqual(await Promise.all(a.blobs.map(b=>b.text())),Array.from({length:10},(_,i)=>'original '+(i+1)));
});
test('a browser-side failure after some requests is reported without claiming full success',async()=>{
  const a=setup({clickFailure:2});await a.c.downloadAll();
  assert.equal(a.downloads.length,1);assert.equal(a.feedback.at(-1).type,'error');assert.match(a.feedback.at(-1).message,/1 of 3 downloads requested/);assert.equal(a.c.state().saved,3);assert.deepEqual(a.revoked,['blob:2']);
});
test('empty saved slot disables bulk download even with pending images',async()=>{
  const a=setup({empty:true});assert.equal(a.get('downloadAll').disabled,true);await a.c.downloadAll();assert.equal(a.requests.length,0);assert.equal(a.downloads.length,0);
});
test('failed original aborts entire download batch without modifying saved or pending images',async()=>{
  const a=setup({failure:5});await a.c.downloadAll();assert.equal(a.downloads.length,0);assert.equal(a.blobs.length,0);assert.equal(a.c.state().saved,3);assert.equal(a.c.state().pending,1);assert.equal(a.feedback.at(-1).type,'error');assert.equal(a.get('downloadAll').disabled,false);
});
test('expired image during preparation prevents any download',async()=>{
  let release;const gate=new Promise(r=>release=r);
  const a=setup({gate});const job=a.c.downloadAll();a.now(50001);release();await job;assert.equal(a.downloads.length,0);assert.equal(a.blobs.length,0);
});
test('external lock during original fetch prevents downloads and clears data',async()=>{
  let release;const gate=new Promise(r=>release=r);
  const a=setup({gate});const job=a.c.downloadAll();a.c.clearSessionImages();release();await job;assert.equal(a.downloads.length,0);assert.equal(a.blobs.length,0);assert.equal(a.c.state().unlocked,false);assert.equal(a.get('downloadAll').disabled,true);
});
test('unauthorized original locks the workspace rather than downloading',async()=>{
  const a=setup({failure:'401'});await a.c.downloadAll();assert.equal(a.locks(),1);assert.equal(a.downloads.length,0);assert.equal(a.c.state().unlocked,false);
});
test('screenshot page has bulk control and a new script URL without service worker storage',()=>{
  const html=readFileSync(new URL('../screenshots.html',import.meta.url),'utf8'),sw=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
  assert.match(html,/id="downloadAll"[^>]*disabled/);assert.match(html,/screenshot-vault\.js\?v=2\.10\.0/);assert.doesNotMatch(sw,/caches\./);assert.doesNotMatch(html,/\bZIP\b/);assert.doesNotMatch(source,/application\/zip|storedZip/);
});

test('selected screenshot download excludes all unselected and pending images',async()=>{
 const a=setup();a.c.selectedImages.set(5,'a'.repeat(40));await a.c.downloadAll(true);
 assert.deepEqual(a.downloads.map(x=>x.name),['same.jpg']);assert.equal(a.requests.length,1);assert.match(a.requests[0].url,/index=5$/);assert.equal(a.c.state().saved,3);
});
test('select all and clear use saved images only; changed revisions are deselected',()=>{
 const a=setup();a.get('selectAllImages').checked=true;a.c.toggleAllImages();assert.equal(a.c.selectedImages.size,3);
 a.c.replace(2,{syncToken:'b'.repeat(40),expiresAt:50000});a.c.reconcileSelection();assert.equal(a.c.selectedImages.has(2),false);
 a.get('selectAllImages').checked=false;a.c.toggleAllImages();assert.equal(a.c.selectedImages.size,0);
});
test('selected delete uses only chosen current revision and preserves pending screenshots',async()=>{
 const a=setup();a.c.selectedImages.set(5,'a'.repeat(40));await a.c.deleteSelectedImages();
 assert.equal(a.c.state().saved,2);assert.equal(a.c.state().pending,1);assert.equal(a.c.selectedImages.size,0);
 const deleted=a.requests.filter(x=>x.options.method==='DELETE');assert.equal(deleted.length,1);assert.match(deleted[0].url,/index=5$/);assert.equal(JSON.parse(deleted[0].options.body).revision,'b'.repeat(64));
});
test('lock clears screenshot selection and prevents selected requests',async()=>{
 const a=setup();a.c.selectedImages.set(5,'a'.repeat(40));a.c.clearSessionImages();await a.c.downloadAll(true);assert.equal(a.c.selectedImages.size,0);assert.equal(a.requests.length,0);
});

test('copy-next order skips missing screenshots and viewer navigation includes only current slot',()=>{
 const a=setup();assert.equal(a.c.nextCopy()[0],2);a.c.markCopied(2);assert.equal(a.c.nextCopy()[0],5);a.c.markCopied(5);assert.equal(a.c.nextCopy()[0],8);a.c.markCopied(8);assert.equal(a.c.nextCopy(),undefined);
 assert.equal(a.get('copyNextImage').textContent,'Restart copying');
 const list=a.c.viewerSequence();assert.equal(list.length,4);assert.equal(list[0].title,'Screenshot 2');assert.equal(list[3].title,'Pending 1');
});
