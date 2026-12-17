import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../screenshot-vault.js',import.meta.url),'utf8');
const boundary=source.indexOf("$('login').onsubmit");

function setup({failure,gate,empty=false}={}){
  const elements=new Map(),requests=[],downloads=[],blobs=[],revoked=[],feedback=[];
  let now=1000,locks=0;
  const expiresAt=50000, token='a'.repeat(40);
  const image=(index,type,raw,name)=>({name,data:'data:'+type+';base64,'+Buffer.from(raw).toString('base64'),syncToken:token,expiresAt,index,target:3});
  const originals=new Map([[2,image(2,'image/png','123456789','same.png')],[5,image(5,'image/jpeg','jpeg bytes','same.jpg')],[8,image(8,'image/webp','webp bytes','../bad\\name.webp')]]);
  const get=id=>{if(!elements.has(id))elements.set(id,{textContent:'',open:false,disabled:false,hidden:false,replaceChildren(){},append(){},setAttribute(){},removeAttribute(){}});return elements.get(id);};
  const context={Date:{now:()=>now},Map,Set,WeakSet,File,Blob,TextEncoder,Uint8Array,Uint32Array,DataView,atob,AbortSignal,
    document:{getElementById:get,querySelectorAll:()=>[],body:{append(){}},createElement:()=>({click(){downloads.push(this.download);},remove(){}})},
    window:{OrbitSession:{headers:()=>({'X-Orbit-Workspace':'owner'}),localLock(){locks++;}},OrbitFeedback:{clear(){},done(_b,label,message,type){feedback.push({label,message,type});}}},
    URL:{createObjectURL(blob){blobs.push(blob);return 'blob:'+blobs.length;},revokeObjectURL(url){revoked.push(url);}},
    setTimeout:()=>1,clearTimeout(){},
    fetch:async(url,options)=>{requests.push({url,options});const index=Number(new URL(url,'https://example.test').searchParams.get('index'));
      if(gate)await gate;
      if(failure===index)return {ok:false,status:500,json:async()=>({error:'Original unavailable'})};
      if(failure==='401')return {ok:false,status:401,json:async()=>({error:'Unauthorized'})};
      const full=originals.get(index);return {ok:true,json:async()=>({slot:3,index,revision:'b'.repeat(64),image:full})};}
  };
  context.initial=empty?[]:[...originals].map(([i,{data,...image}])=>[i,image]);
  runInNewContext(source.slice(0,boundary)+`
    slot=3;unlocked=true;ready=true;sessionDeadline=50000;saved=new Map(initial);
    pending=[{name:'pending.png',data:'data:image/png;base64,YQ=='}];
    tile=()=>{};paintUsage=()=>{};
    globalThis.control={downloadAll,storedZip,archiveName,clearSessionImages,paint,state:()=>({saved:saved.size,pending:pending.length,busy,unlocked})};
  })();`,context);
  context.control.paint();
  return {c:context.control,requests,downloads,blobs,revoked,feedback,get,locks:()=>locks,now:n=>{now=n;}};
}

// Read the ZIP's local headers and central directory independently.
async function unzipStored(blob){
  const bytes=Buffer.from(await blob.arrayBuffer()),entries=[];
  const end=bytes.length-22;
  assert.equal(bytes.readUInt32LE(end),0x06054b50);
  const count=bytes.readUInt16LE(end+10),central=bytes.readUInt32LE(end+16);
  assert.equal(bytes.readUInt32LE(end+12),end-central);
  let p=0,d=central;
  for(let i=0;i<count;i++){
    assert.equal(bytes.readUInt32LE(p),0x04034b50);
    assert.equal(bytes.readUInt16LE(p+8),0);
    const size=bytes.readUInt32LE(p+18),n=bytes.readUInt16LE(p+26);
    const name=bytes.subarray(p+30,p+30+n).toString(),data=bytes.subarray(p+30+n,p+30+n+size);
    assert.equal(bytes.readUInt32LE(d),0x02014b50);
    assert.equal(bytes.readUInt32LE(d+42),p);
    assert.equal(bytes.readUInt32LE(d+16),bytes.readUInt32LE(p+14));
    assert.equal(bytes.readUInt32LE(d+24),size);
    assert.equal(bytes.subarray(d+46,d+46+n).toString(),name);
    entries.push({name,data:data.toString(),crc:bytes.readUInt32LE(p+14)});
    p+=30+n+size;d+=46+n;
  }
  assert.equal(p,central);assert.equal(d,end);
  return entries;
}
test('current-slot ZIP contains original bytes, correct formats, safe names and no pending screenshots',async()=>{
  const a=setup();assert.equal(a.get('downloadAll').textContent,'Download all (3)');assert.equal(a.get('downloadAll').disabled,false);
  const job=a.c.downloadAll();assert.equal(a.get('downloadAll').disabled,true);assert.equal(a.get('downloadAll').textContent,'Preparing 1/3…');await job;
  assert.deepEqual(a.downloads,['Orbit-slot-3-screenshots.zip']);
  assert.equal(a.blobs[0].type,'application/zip');
  const entries=await unzipStored(a.blobs[0]);
  assert.deepEqual(entries.map(({name,data})=>({name,data})),[{name:'02-same.png',data:'123456789'},{name:'05-same.jpg',data:'jpeg bytes'},{name:'08-_bad_name.webp',data:'webp bytes'}]);
  assert.equal(entries[0].crc,0xcbf43926);
  assert.equal(a.requests.length,3);
  for(const {url,options} of a.requests){assert.match(url,/slot=3&index=(2|5|8)$/);assert.equal(options.method,'GET');assert.equal(options.headers['X-Orbit-Workspace'],'owner');assert.equal(options.cache,'no-store');}
  assert.equal(a.c.state().saved,3);assert.equal(a.c.state().pending,1);assert.equal(a.get('downloadAll').disabled,false);
  a.c.clearSessionImages();assert.deepEqual(a.revoked,['blob:1']);
});
test('empty saved slot disables bulk download even with pending images',async()=>{
  const a=setup({empty:true});assert.equal(a.get('downloadAll').disabled,true);await a.c.downloadAll();assert.equal(a.requests.length,0);assert.equal(a.downloads.length,0);
});
test('failed original aborts entire ZIP without modifying saved or pending images',async()=>{
  const a=setup({failure:5});await a.c.downloadAll();assert.equal(a.downloads.length,0);assert.equal(a.blobs.length,0);assert.equal(a.c.state().saved,3);assert.equal(a.c.state().pending,1);assert.equal(a.feedback.at(-1).type,'error');assert.equal(a.get('downloadAll').disabled,false);
});
test('expired image during preparation prevents ZIP creation',async()=>{
  let release;const gate=new Promise(r=>release=r);
  const a=setup({gate});const job=a.c.downloadAll();a.now(50001);release();await job;assert.equal(a.downloads.length,0);assert.equal(a.blobs.length,0);
});
test('external lock during original fetch prevents ZIP and clears data',async()=>{
  let release;const gate=new Promise(r=>release=r);
  const a=setup({gate});const job=a.c.downloadAll();a.c.clearSessionImages();release();await job;assert.equal(a.downloads.length,0);assert.equal(a.blobs.length,0);assert.equal(a.c.state().unlocked,false);assert.equal(a.get('downloadAll').disabled,true);
});
test('unauthorized original locks the workspace rather than downloading',async()=>{
  const a=setup({failure:'401'});await a.c.downloadAll();assert.equal(a.locks(),1);assert.equal(a.downloads.length,0);assert.equal(a.c.state().unlocked,false);
});
test('screenshot page has bulk control and a new script URL without service worker storage',()=>{
  const html=readFileSync(new URL('../screenshots.html',import.meta.url),'utf8'),sw=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
  assert.match(html,/id="downloadAll"[^>]*disabled/);assert.match(html,/screenshot-vault\.js\?v=2\.8\.1/);assert.doesNotMatch(sw,/caches\./);
});
