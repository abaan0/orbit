import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const draft=(slot,code='',revision='empty')=>({slot,title:code?'Saved':'',code,revision,updatedAt:code?123:null});
function codeSetup(){
 const html=read('vault.html'),source=html.slice(html.indexOf('<script>\n(() => {')+8,html.lastIndexOf('</script>'));
 const boundary=source.indexOf("  $('authForm').addEventListener");
 const nodes=new Map();
 const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',dataset:{}});return nodes.get(id);};
 let requests=[],now=10000;
 const context={Blob,Map,Date:class extends Date{static now(){return now;}},AbortSignal,confirm:()=>true,sessionStorage:{getItem:()=>null},localStorage:{setItem(){}},document:{getElementById:node,querySelectorAll:()=>[]},window:{OrbitSession:{headers:()=>({}),workspaceId:()=> 'owner'}},fetch:(url,opts)=>{const d=deferred();requests.push({url,opts,d});return d.promise;}};
 runInNewContext(source.slice(0,boundary)+`
 unlocked=true;ready=true;revision='empty';globalThis.h={cacheSnapshot,changeSlot,backgroundRead,preload,save,remove,markDirty,clear:window.OrbitClearLocal,state:()=>({slot,revision,busy,dirty,cache:snapshots.size})};
 })();`,context);
 return {h:context.h,node,requests,advance:()=>now+=3000,reply:(i,data)=>requests[i].d.resolve({ok:true,json:async()=>data})};
}
test('Code Vault switches loaded slots synchronously while refresh is still pending',async()=>{
 const a=codeSetup();a.h.cacheSnapshot(draft(2,'OLD','a'.repeat(40)),2);a.advance();
 const switching=a.h.changeSlot(2);
 assert.equal(a.h.state().slot,2);assert.equal(a.h.state().busy,false);assert.equal(a.node('draftCode').value,'OLD');
 assert.equal(a.requests.length,1);
 a.node('draftCode').value='UNSAVED';a.h.markDirty();
 a.reply(0,draft(2,'NEW','b'.repeat(40)));await switching;await a.h.backgroundRead(2);
 assert.equal(a.node('draftCode').value,'UNSAVED');assert.equal(a.h.state().dirty,true);assert.equal(a.h.state().revision,'a'.repeat(40));
});
test('late code refresh cannot replace completed save or repopulate a locked session',async()=>{
 const a=codeSetup();a.h.cacheSnapshot(draft(1),1);a.advance();
 const refreshing=a.h.backgroundRead(1);a.node('draftCode').value='saved';a.h.markDirty();
 const saving=a.h.save();a.reply(1,{slot:1,saved:true,title:'Saved',revision:'b'.repeat(40),updatedAt:123});await saving;
 a.reply(0,draft(1,'OLD','a'.repeat(40)));await refreshing;
 assert.equal(a.node('draftCode').value,'saved');assert.equal(a.h.state().revision,'b'.repeat(40));
 a.advance();const pending=a.h.backgroundRead(1);a.h.clear();a.reply(2,draft(1,'PRIVATE','c'.repeat(40)));await pending;
 assert.equal(a.h.state().cache,0);assert.equal(a.node('draftCode').value,'');
});
test('Code Vault preloads all other slots with two requests at a time',async()=>{
 const a=codeSetup(),job=a.h.preload();assert.equal(a.requests.length,2);
 a.reply(0,draft(2));a.reply(1,draft(3));await new Promise(r=>setImmediate(r));
 assert.equal(a.requests.length,4);a.reply(2,draft(4));a.reply(3,draft(5));await job;
 assert.equal(a.h.state().cache,4);
});
test('Screenshot Vault switches preloaded galleries without waiting for server',async()=>{
 const source=read('screenshot-vault.js'),boundary=source.indexOf("$('login').onsubmit");
 const d=deferred();let requests=0;
 const context={Map,Set,Date,AbortSignal,confirm:()=>true,document:{getElementById:()=>({open:false,removeAttribute(){},textContent:''}),querySelectorAll:()=>[]},window:{OrbitSession:{headers:()=>({})}},fetch:async()=>{requests++;return d.promise;}};
 runInNewContext(source.slice(0,boundary)+`
 paint=()=>{};status=()=>{};syncLabel=()=>{};closeViewer=()=>{};
 unlocked=true;ready=true;rememberGallery(2,new Map());galleries.get(2).at=0;
 globalThis.h={load,refreshGallery,state:()=>({slot,busy,ready,size:saved.size})};
 })();`,context);
 const job=context.h.load(2);assert.equal(context.h.state().slot,2);assert.equal(context.h.state().busy,false);assert.equal(context.h.state().ready,true);assert.equal(requests,1);
 d.resolve({ok:true,json:async()=>({slot:2,entries:[]})});await job;await context.h.refreshGallery(2);assert.equal(context.h.state().size,0);
});
