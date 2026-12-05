import test from 'node:test';
import assert from 'node:assert/strict';
import {issueSession,sessionExpiration,clearSession} from '../lib/session.js';
import auth from '../api/auth.js';
import health from '../api/health.js';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function response(){return {headers:{},code:0,body:null,setHeader(k,v){this.headers[k]=v;},status(n){this.code=n;return this;},json(d){this.body=d;return this;}};}
test('optional Gemini: one session cookie covers /api and auth status works with no Gemini key',async()=>{
 const backup={...process.env};try{process.env.APP_PASSWORD='test-secret';delete process.env.VAULT_PASSWORD;delete process.env.GEMINI_API_KEY;delete process.env.VAULT_SESSION_SECRET;
 const r=response(),expires=issueSession(r,'test-secret'),cookie=r.headers['Set-Cookie'].split(';')[0];assert.match(r.headers['Set-Cookie'],/Path=\/api; Max-Age=28800; HttpOnly; Secure; SameSite=Strict/);assert.equal(sessionExpiration({headers:{cookie}}),expires);assert.equal(sessionExpiration({headers:{cookie:cookie+'0'}}),0);
 const status=response();await auth({method:'GET',headers:{cookie}},status);assert.equal(status.code,200);assert.equal(status.body.geminiConfigured,false);assert.equal(status.body.sessionExpiresAt,expires);
 const h=response();health({method:'GET'},h);assert.equal(h.code,200);assert.equal(h.body.geminiKeyConfigured,false);
 const unauth=response();await auth({method:'GET',headers:{}},unauth);assert.equal(unauth.code,401);
 const cleared=response();clearSession(cleared);assert.match(cleared.headers['Set-Cookie'],/Max-Age=0/);
 }finally{for(const key of Object.keys(process.env))if(!(key in backup))delete process.env[key];Object.assign(process.env,backup);}
});
function harness(approve=true){const data=new Map([['orbit-code-password-v1','old'],['orbit-vault-password-v1','old']]);const sessionStorage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};let reloads=0,clears=0,hidden=false;const requests=[],events={},local=new Map();const window={addEventListener:(k,f)=>events[k]=f,OrbitHasPending:()=>true,OrbitClearLocal:()=>clears++};window.top=window;const document={body:{style:{},setAttribute(){hidden=true;}},addEventListener(){}};
 const context={window,document,sessionStorage,localStorage:{setItem:(k,v)=>local.set(k,v)},location:{reload(){reloads++;}},confirm:()=>approve,alert(){},setTimeout:()=>1,clearTimeout(){},AbortSignal,Date,Number,Math,Error,fetch:async(url,opts)=>{requests.push({url,body:opts.body&&JSON.parse(opts.body)});return {ok:true,json:async()=>opts.method==='POST'&&JSON.parse(opts.body).action==='logout'?{locked:true}:{success:true,sessionExpiresAt:Date.now()+100000,geminiConfigured:false}}}};
 vm.runInNewContext(readFileSync(new URL('../workspace-session.js',import.meta.url),'utf8'),context);return {session:window.OrbitSession,data,requests,events,local,counts:()=>({reloads,clears,hidden})};}
test('browser session removes old plaintext passwords and login stores only session state',async()=>{const a=harness();assert.equal(a.data.size,0);await a.session.login('test-secret');assert.equal(a.data.size,0);assert.equal(a.requests[0].body.action,'login');});
test('global lock clears local state, notifies other tabs and logs out before reload',async()=>{const a=harness();await a.session.lock();assert.deepEqual(a.counts(),{reloads:1,clears:1,hidden:true});assert.equal(a.data.get('orbit-vault-manually-locked-v1'),'1');assert.ok(a.local.has('orbit-global-lock-v2'));assert.equal(a.requests[0].body.action,'logout');});
test('cancelled lock leaves pending work alone; another tab lock clears it locally',async()=>{const a=harness(false);await a.session.lock();assert.deepEqual(a.counts(),{reloads:0,clears:0,hidden:false});assert.equal(a.requests.length,0);a.events.storage({key:'orbit-global-lock-v2'});assert.deepEqual(a.counts(),{reloads:1,clears:1,hidden:true});});
