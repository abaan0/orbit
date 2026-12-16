import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../screenshot-vault.js',import.meta.url),'utf8');
const boundary=source.indexOf("$('login').onsubmit");
function setup(){
  let now=1000,requests=0,locks=0;let release;
  const gate=new Promise(r=>{release=r;});
  const token='1'.repeat(40),expiresAt=50000;
  const context={Date:{now:()=>now},Map,Set,AbortSignal,document:{visibilityState:'visible',getElementById:()=>({open:false,removeAttribute(){},textContent:''})},window:{OrbitSession:{headers:()=>({'X-Vault-Request':'1','X-Orbit-Workspace':'owner'}),localLock(){locks++;}}},fetch:async()=>{requests++;await gate;return {ok:true,json:async()=>({slot:1,index:1,revision:'a'.repeat(64),image:{name:'test.png',data:'data:image/png;base64,AAAA',syncToken:token,expiresAt}})};}};
  runInNewContext(source.slice(0,boundary)+`\nunlocked=true;ready=true;sessionDeadline=50000;globalThis.check={resumeRefresh,originalFor,clearSessionImages,state:()=>({ready,unlocked,busy,cacheBytes}),image:{target:1,index:1,syncToken:'${token}',expiresAt:${expiresAt}}};\n})();`,context);
  return {c:context.check,release,requests:()=>requests,locks:()=>locks,now:n=>{now=n;}};
}
test('foregrounding with a valid session keeps copy controls usable and makes no API calls',()=>{const a=setup();a.c.resumeRefresh();assert.equal(a.requests(),0);assert.equal(a.c.state().ready,true);assert.equal(a.c.state().busy,false);});
test('foregrounding an expired session locks without fetching',()=>{const a=setup();a.now(50001);a.c.resumeRefresh();assert.equal(a.locks(),1);assert.equal(a.c.state().unlocked,false);assert.equal(a.requests(),0);});
test('concurrent original requests share one fetch and reuse the original',async()=>{const a=setup();const x=a.c.originalFor(a.c.image),y=a.c.originalFor(a.c.image);assert.equal(a.requests(),1);a.release();const [first,second]=await Promise.all([x,y]);assert.equal(first,second);assert.equal(await a.c.originalFor(a.c.image),first);assert.equal(a.requests(),1);});
test('late in-flight data cannot populate a locked session cache',async()=>{const a=setup();const p=a.c.originalFor(a.c.image);a.c.clearSessionImages();a.release();await assert.rejects(p,/changed or expired/);assert.equal(a.c.state().cacheBytes,0);});
