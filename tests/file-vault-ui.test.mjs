import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../file-vault.js',import.meta.url),'utf8');
class Element{
 constructor(tag='div'){this.tag=tag;this.children=[];this.dataset={};this.listeners={};this.classList={add(){},remove(){}};this.textContent='';this.hidden=false;this.disabled=false;}
 append(...e){this.children.push(...e);}
 replaceChildren(...e){this.children=e;}
 setAttribute(){}
 addEventListener(k,fn){this.listeners[k]=fn;}
 focus(){}
 scrollIntoView(){}
 querySelectorAll(){return this.children.flatMap(c=>[...(c.dataset.focusKey?[c]:[]),...c.querySelectorAll()]);}
}
function setup(){
 const ids=new Map(),get=id=>{if(!ids.has(id))ids.set(id,new Element());return ids.get(id);};
 const now=Date.now(),events=[],calls=[];
 let files=[],pending=null,number=0;
 const window={addEventListener(){},OrbitSession:{headers:()=>({'X-Orbit-Workspace':'owner'}),localLock(){events.push('lock');},lock(){}},OrbitFeedback:{label(_b,t){events.push(t);},done(_b,t,m){events.push(t,m);},notify(m,t){events.push([m,t]);},clear(){},reset(){}}};
 const document={getElementById:get,createElement:t=>new Element(t),addEventListener(){},activeElement:null};
 const response=d=>({ok:true,json:async()=>d});
 const expiry=now+86400000,sessionExpiresAt=now+28800000;
 const context={window,document,navigator:{},sessionStorage:{getItem:()=>null},Date,URL:{createObjectURL:()=> 'blob:synthetic',revokeObjectURL(){events.push('revoked');}},File,FileReader:class{readAsDataURL(){this.result='data:text/plain;base64,YQ==';this.onload();}},setTimeout:()=>1,clearTimeout(){},AbortSignal,confirm:()=>true,fetch:async(url,opts)=>{
 calls.push([opts.method,url]);if(pending){const p=pending;pending=null;await p;}
 if(opts.method==='GET'&&url.includes('slot=list'))return response({files,maxFiles:5,maxFileBytes:3000000,sessionExpiresAt});
 if(opts.method==='PUT'){const slot=Number(url.match(/slot=(\d+)/)[1]);const file={slot,id:'synthetic-'+(++number),name:JSON.parse(opts.body).name,bytes:1,expiresAt:expiry};files=[...files,file];return response({file,sessionExpiresAt});}
 if(opts.method==='GET')return {ok:true,blob:async()=>new Blob(['a'])};
 if(opts.method==='DELETE'){const id=JSON.parse(opts.body).id;files=files.filter(f=>f.id!==id);return response({deleted:true,sessionExpiresAt});}
 throw Error('unexpected');
 }};
 // Export local UI actions only in the test VM, not in the app.
 vm.runInNewContext(source.replace('paint();\n})();','paint();globalThis.testHooks={select,upload,prepare,remove,load,paint,files:()=>files,show:()=>{visible=true;return load();}};\n})();'),context);
 return {get,events,calls,h:context.testHooks,window,setPending:p=>pending=p};
}
test('File Vault renders selected name, uploads once after checking capacity, and displays verified success',async()=>{
 const a=setup();await a.h.show();assert.equal(a.get('fvCount').textContent,'0 of 5 files');
 const file=new File(['a'],'notes.txt');a.h.select(file);
 assert.equal(a.get('fvSelection').hidden,false);assert.match(a.get('fvSelected').textContent,/notes\.txt/);
 await a.h.upload();assert.equal(a.get('fvCount').textContent,'1 of 5 files');
 assert.equal(a.get('fvSelection').hidden,true);assert.ok(a.events.includes('✓ Uploaded'));
 assert.deepEqual(a.calls.map(c=>c[0]),['GET','GET','PUT']);
});
test('prepared file actions are inline, and dismissing/locking revokes the object URL',async()=>{
 const a=setup();await a.h.show();a.h.select(new File(['a'],'notes.txt'));await a.h.upload();
 const f=a.h.files()[0];await a.h.prepare(f);
 const row=a.get('fvList').children[0];assert.equal(row.dataset.ready,'true');
 const save=a.get('fvList').querySelectorAll().find(x=>x.dataset.focusKey==='save-'+f.id);
 assert.equal(save.download,'notes.txt');assert.equal(save.href,'blob:synthetic');
 a.window.OrbitFileVault.lockLocal();assert.ok(a.events.includes('revoked'));assert.equal(a.get('fvWorkspace').hidden,true);
});
test('deleting one confirmed file updates count without clearing other data',async()=>{
 const a=setup();await a.h.show();a.h.select(new File(['a'],'first.txt'));await a.h.upload();a.h.select(new File(['a'],'second.txt'));await a.h.upload();
 const first=a.h.files()[0];await a.h.remove(first);
 assert.equal(a.get('fvCount').textContent,'1 of 5 files');assert.equal(a.h.files()[0].name,'second.txt');
});
