import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../action-feedback.js',import.meta.url),'utf8');
function setup(){
 class Element{
  constructor(text=''){this.textContent=text;this.dataset={};this.attributes=new Map();this.hidden=false;}
  setAttribute(k,v){this.attributes.set(k,v);}
  removeAttribute(k){this.attributes.delete(k);}
  append(el){el.parentNode=this;this.last=el;}
 }
 const body=new Element(),modal=new Element(),button=new Element('Copy text');
 let modalOpen=false,seq=0;const timers=new Map(),window={addEventListener(){}};
 vm.runInNewContext(source,{window,document:{body,querySelector:()=>modalOpen?modal:null,createElement:()=>new Element()},WeakMap,setTimeout(fn){timers.set(++seq,fn);return seq;},clearTimeout(id){timers.delete(id);}});
 return {button,body,modal,window,modalOpen:v=>{modalOpen=v;},flush(){for(const [id,fn] of [...timers]){timers.delete(id);fn();}}};
}
test('pending to success shows verified feedback and restores original label',()=>{
 const a=setup(),f=a.window.OrbitFeedback,b=a.button;
 f.label(b,'Copying…','pending',0);assert.equal(b.attributes.get('aria-busy'),'true');assert.equal(b.textContent,'Copying…');
 f.done(b,'✓ Copied','Text copied.');assert.equal(b.dataset.feedback,'success');assert.equal(b.attributes.has('aria-busy'),false);
 assert.equal(a.body.last.textContent,'Text copied.');assert.equal(a.body.last.hidden,false);
 a.flush();assert.equal(b.textContent,'Copy text');assert.equal(a.body.last.hidden,true);
});
test('repeat action clears older timeout; error is distinct from success',()=>{
 const a=setup(),f=a.window.OrbitFeedback,b=a.button;
 f.done(b,'✓ Copied','Text copied.');f.label(b,'Copying…','pending',0);a.flush();assert.equal(b.textContent,'Copying…');
 f.done(b,'Copy manually','Clipboard unavailable.','error');assert.equal(b.dataset.feedback,'error');assert.equal(a.body.last.dataset.feedback,'error');
 a.flush();assert.equal(b.textContent,'Copy text');
});
test('feedback appears in the open dialog top layer and clears on lock',()=>{
 const a=setup(),f=a.window.OrbitFeedback;a.modalOpen(true);f.notify('Screenshot copied.');
 assert.equal(a.modal.last.textContent,'Screenshot copied.');assert.equal(a.body.last,undefined);
 f.reset();assert.equal(a.modal.last.hidden,true);assert.equal(a.modal.last.textContent,'');
});
test('all browser page titles remain Orbit and feedback assets are loaded',()=>{
 for(const name of ['index.html','vault.html','screenshots.html']){
  const html=readFileSync(new URL('../'+name,import.meta.url),'utf8');
  assert.match(html,/<title>Orbit<\/title>/);assert.match(html,/action-feedback\.js\?v=2\.8\.0/);
 }
});

test('Screenshot Copy button stays pending until clipboard confirms, and then reports copied',async()=>{
 const s=readFileSync(new URL('../screenshot-vault.js',import.meta.url),'utf8');
 const boundary=s.indexOf("$('login').onsubmit");
 const events=[],button={disabled:false},elements=new Map();
 const get=id=>{if(!elements.has(id))elements.set(id,{textContent:'',open:false,removeAttribute(){}});return elements.get(id);};
 let release;const gate=new Promise(r=>{release=r;});
 const window={OrbitFeedback:{label(_b,t){events.push(t);},done(_b,t){events.push(t);}},OrbitSession:{}};
 const context={window,Date,Map,Set,WeakSet,File,Uint8Array,atob,AbortSignal,document:{visibilityState:'visible',getElementById:get},
  navigator:{clipboard:{write:async(items)=>{await items[0].data['image/png'];await gate;}}},
  ClipboardItem:class{constructor(data){this.data=data;}}};
 vm.runInNewContext(s.slice(0,boundary)+"\nunlocked=true;ready=true;globalThis.copy=copyImage;\n})();",context);
 const img={target:1,index:1,data:'data:image/png;base64,YQ==',name:'sample.png',expiresAt:Date.now()+100000};
 const result=context.copy(img,'Screenshot 1',button);
 assert.deepEqual(events,['Copying…']);assert.equal(button.disabled,true);
 release();await result;assert.deepEqual(events,['Copying…','✓ Copied']);assert.equal(button.disabled,false);
});
test('Code Vault copy gives button-level feedback; rejects clipboard failure without a false success',async()=>{
 const html=readFileSync(new URL('../vault.html',import.meta.url),'utf8');
 const s=html.match(/<script>\s*\(\(\) => \{[\s\S]*?<\/script>/)[0].replace(/^<script>\s*/,'').replace(/<\/script>$/,'');
 const boundary=s.indexOf("$('authForm').addEventListener");
 const elements=new Map(),events=[];let fail=false,selected=false,release;
 const get=id=>{if(!elements.has(id))elements.set(id,{value:'',textContent:'',dataset:{},classList:{toggle(){}},setAttribute(){},focus(){},select(){selected=true;}});return elements.get(id);};
 const window={OrbitFeedback:{label(_b,t){events.push(t);},done(_b,t,_m,type){events.push([t,type]);},reset(){}},OrbitSession:{}};
 const context={window,document:{getElementById:get,querySelectorAll:()=>[]},sessionStorage:{getItem:()=>null},navigator:{clipboard:{writeText:async()=>{if(fail)throw Error('blocked');await new Promise(r=>{release=r;});}}},Date,Blob};
 vm.runInNewContext(s.slice(0,boundary)+"\nunlocked=true;ready=true;globalThis.copy=copy;\n})();",context);
 get('draftCode').value='synthetic code';
 const p=context.copy();assert.equal(get('copyBtn').disabled,true);assert.deepEqual(events,['Copying…']);release();await p;assert.deepEqual(events,['Copying…',['✓ Copied',undefined]]);
 fail=true;events.length=0;await context.copy();assert.deepEqual(events,['Copying…',['Copy manually','error']]);assert.equal(selected,true);
});
