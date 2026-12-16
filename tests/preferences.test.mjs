import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import handler from '../api/vault.js';
import {issueSession} from '../lib/session.js';

const env={...process.env},originalFetch=globalThis.fetch;
const hashes=new Map(),commands=[];
let owner,guest,failRead=false;
before(()=>{
  Object.assign(process.env,{ORBIT_OWNER_PASSWORD:'test-owner-password',ORBIT_COLLEAGUE_PASSWORD:'test-colleague-password',ORBIT_SESSION_SECRET:'test-only-session-secret-'.repeat(3),UPSTASH_REDIS_REST_URL:'https://mock.invalid',UPSTASH_REDIS_REST_TOKEN:'test-only'});
  const cookie=id=>{let header;issueSession({setHeader(k,v){if(k==='Set-Cookie')header=v;}},id);return header.split(';')[0];};
  owner=cookie('owner');guest=cookie('colleague');
  globalThis.fetch=async(_,options)=>{
    const command=JSON.parse(options.body);commands.push(command);const [op,key,...args]=command;
    let result;
    if(op==='HMGET'){if(failRead){failRead=false;throw Error('offline');}result=args.map(f=>hashes.get(key)?.get(f)??null);}
    else if(op==='HSET'){const hash=hashes.get(key)||new Map();result=0;for(let i=0;i<args.length;i+=2){if(!hash.has(args[i]))result++;hash.set(args[i],args[i+1]);}hashes.set(key,hash);}
    else throw Error('Unexpected Redis command '+op);
    return new Response(JSON.stringify({result}),{status:200});
  };
});
after(()=>{globalThis.fetch=originalFetch;process.env=env;});
async function call(method,body=null,cookie=owner,workspace='owner',header=true){
  const out={headers:{}};const res={setHeader(k,v){out.headers[k]=v;},status(n){out.status=n;return this;},json(b){out.body=b;return this;}};
  await handler({method,body,headers:{cookie,'x-orbit-workspace':workspace,...(header?{'x-vault-request':'1'}:{})},query:{kind:'preferences'}},res);
  return out;
}
test('new workspaces default to Code Vault and numbered slots; reads never create data',async()=>{
  const r=await call('GET');assert.equal(r.status,200);assert.equal(r.body.preferences.openingPage,'vault');assert.equal(r.body.preferences.code1,'');assert.equal(r.body.preferences.screenshots5,'');assert.equal(hashes.size,0);assert.match(r.headers['Cache-Control'],/no-store/);
});
test('workspace preference endpoint rejects unauthorized and stale-account requests',async()=>{
  const count=commands.length;
  assert.equal((await call('GET',null,'')).status,401);
  assert.equal((await call('PUT',{changes:{code1:'bad'}},guest,'owner')).status,401);
  assert.equal((await call('GET',null,owner,'owner',false)).status,403);
  assert.equal(commands.length,count);
});
test('names and opening page are isolated, independent of content, and merge across devices',async()=>{
  assert.equal((await call('PUT',{changes:{openingPage:'files',code1:'  ABAP  ',screenshots1:'Reference'}})).status,200);
  assert.equal((await call('PUT',{changes:{code2:'XML'}})).status,200);
  assert.equal((await call('PUT',{changes:{code1:'Colleague',openingPage:'screenshots'}},guest,'colleague')).status,200);
  const a=(await call('GET')).body.preferences,b=(await call('GET',null,guest,'colleague')).body.preferences;
  assert.equal(a.code1,'ABAP');assert.equal(a.code2,'XML');assert.equal(a.screenshots1,'Reference');assert.equal(a.openingPage,'files');
  assert.equal(b.code1,'Colleague');assert.equal(b.code2,'');assert.equal(b.screenshots1,'');assert.equal(b.openingPage,'screenshots');
  assert.deepEqual([...hashes.keys()].sort(),['orbit:workspace-preferences:v1','orbit:workspace:colleague:orbit:workspace-preferences:v1']);
  assert.ok(commands.every(c=>['HMGET','HSET'].includes(c[0])));
});
test('invalid fields, oversized names, unsupported pages, control characters and extra keys are rejected atomically',async()=>{
  const count=commands.length;
  for(const body of [{changes:{}},{changes:{openingPage:'https://example.com'}},{changes:{code1:'a'.repeat(33)}},{changes:{code1:'ok',code6:'bad'}},{changes:{code1:'bad\nname'}},{changes:{code1:123}},{changes:{code1:'x'},workspaceId:'colleague'},JSON.parse('{"changes":{"__proto__":"x"}}')])assert.equal((await call('PUT',body)).status,400);
  assert.equal(commands.length,count);assert.equal((await call('DELETE')).status,405);
});
test('blank names restore numbered slots, and remember-last is a valid opening preference',async()=>{
  const r=await call('PUT',{changes:{code1:'',openingPage:'last'}});
  assert.equal(r.body.preferences.code1,'');assert.equal(r.body.preferences.code2,'XML');assert.equal(r.body.preferences.openingPage,'last');
});
test('storage failure does not return false success',async()=>{failRead=true;assert.equal((await call('GET')).status,502);});

const src=readFileSync(new URL('../workspace-preferences.js',import.meta.url),'utf8');
function client(){
  let id='owner',preferences={openingPage:'vault',...Object.fromEntries(['code','screenshots'].flatMap(k=>Array.from({length:5},(_,i)=>[k+(i+1),''])))};
  const storage=new Map(),requests=[];let locked=0;
  const window={OrbitSession:{workspaceId:()=>id,headers:()=>({'X-Orbit-Workspace':id}),localLock(){locked++;}},addEventListener(){}};window.top=window;
  const context={window,document:{},localStorage:{setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)},fetch:async(_,options)=>{requests.push(options);if(options.body)Object.assign(preferences,JSON.parse(options.body).changes);return {ok:true,status:200,json:async()=>({preferences:{...preferences}})};},AbortSignal,Date};
  vm.runInNewContext(src,context);
  return {api:window.OrbitPreferences,storage,requests,setId:v=>id=v,locked:()=>locked};
}
test('client remembers only safe per-workspace page identifiers and defaults to Code Vault',async()=>{
  const a=client();assert.equal(a.api.openingView(),'vault');await a.api.refresh();await a.api.save({openingPage:'last'});a.api.remember('screenshots');a.api.remember('https://example.com');
  assert.equal(a.api.openingView(),'screenshots');assert.equal(a.storage.size,1);a.api.clear();a.setId('colleague');await a.api.refresh(true);assert.equal(a.api.openingView(),'vault');
});
test('same-session refresh is coalesced; a lock clears all loaded names',async()=>{
  const a=client();await Promise.all([a.api.refresh(),a.api.refresh()]);assert.equal(a.requests.length,1);await a.api.refresh();assert.equal(a.requests.length,1);
  await a.api.save({code1:'Example'});assert.equal(a.api.snapshot().code1,'Example');a.api.clear();assert.equal(a.api.snapshot().code1,'');assert.equal(a.api.loaded(),false);
});

const settingsSource=readFileSync(new URL('../workspace-settings.js',import.meta.url),'utf8');
function settingsUI(){
  const defaults={openingPage:'vault',...Object.fromEntries(['code','screenshots'].flatMap(k=>Array.from({length:5},(_,i)=>[k+(i+1),''])))};
  let current={...defaults},sub,fail=false;const writes=[];
  const elements=Object.fromEntries(['orbitSettingsForm','osSave','osReset','osReload','osStatus',...Object.keys(defaults)].map(id=>[id,{value:'',dataset:{},listeners:{},disabled:false,addEventListener(k,fn){this.listeners[k]=fn;}}]));
  const window={OrbitPreferences:{snapshot:()=>({...current}),subscribe(fn){sub=fn;fn({...current},true);},refresh:async()=>({...current}),async save(changes){writes.push({...changes});if(fail)throw Error('Network unavailable');current={...current,...changes};sub({...current},true);return {...current};}}};
  vm.runInNewContext(settingsSource,{window,document:{getElementById:id=>elements[id]},confirm:()=>true});
  const input=(f,v)=>{elements[f].value=v;elements.orbitSettingsForm.listeners.input();};
  return {elements,input,writes,api:window.OrbitWorkspaceSettings,submit:()=>elements.orbitSettingsForm.listeners.submit({preventDefault(){}}),fail:()=>fail=true};
}
test('settings UI writes only changed fields, preserves failed edits, and reset requires explicit save',async()=>{
  const a=settingsUI();assert.equal(a.elements.osSave.disabled,true);a.input('code2','XML');a.input('openingPage','files');
  assert.equal(a.api.hasPending(),true);await a.submit();assert.deepEqual(a.writes[0],{openingPage:'files',code2:'XML'});assert.equal(a.api.hasPending(),false);
  a.elements.osReset.listeners.click();assert.equal(a.elements.openingPage.value,'vault');assert.equal(a.elements.code2.value,'');assert.equal(a.writes.length,1);await a.submit();assert.deepEqual(a.writes[1],{openingPage:'vault',code2:''});
  a.input('screenshots3','Example');a.fail();await a.submit();assert.equal(a.elements.screenshots3.value,'Example');assert.equal(a.api.hasPending(),true);assert.equal(a.elements.osStatus.dataset.error,'true');
  a.api.clear();assert.equal(a.elements.screenshots3.value,'');assert.equal(a.elements.osSave.disabled,true);assert.equal(a.api.hasPending(),false);
});
test('slot label clients reuse parent settings and update labels without changing slot identities or screenshot counts',()=>{
  let update;const parent={OrbitSession:{workspaceId:()=> 'owner'},OrbitPreferences:{subscribe(fn){update=fn;fn({code1:'ABAP',screenshots1:'Images'});return ()=>{};}}};
  const label={textContent:'Slot 1'},count={textContent:'3/10'},button={dataset:{slot:'1'},querySelector(sel){return sel==='.slot-name'?label:null;},setAttribute(){}};
  const window={top:parent,OrbitSession:{workspaceId:()=> 'owner'},addEventListener(){}};
  vm.runInNewContext(src,{window,document:{documentElement:{setAttribute(){}},querySelectorAll:()=>[button]}});
  window.OrbitPreferences.attachSlotLabels('screenshots');assert.equal(label.textContent,'1 · Images');assert.equal(button.dataset.slot,'1');assert.equal(count.textContent,'3/10');
  update({screenshots1:'<img src=x>'});assert.equal(label.textContent,'1 · <img src=x>');update({screenshots1:''});assert.equal(label.textContent,'Slot 1');
});
