import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import handler from '../api/vault.js';
const env={...process.env},originalFetch=globalThis.fetch,now=Date.now;
const db=new Map(),expires=new Map(),calls=[];let offset=0,corrupt=false,stageFail=false,commitFail=false;
const prefix='orbit:shared-file-vault:v1:';
const get=key=>{if(expires.has(key)&&expires.get(key)<=Date.now()){db.delete(key);expires.delete(key);}return db.get(key)??null;};
const drop=key=>{db.delete(key);expires.delete(key);};
const put=(key,value,ttl)=>{db.set(key,value);expires.set(key,ttl);};
const sha1=b=>createHash('sha1').update(b).digest('hex');
function response(result){return new Response(JSON.stringify({result}),{status:200});}
before(()=>{
 process.env.ORBIT_OWNER_PASSWORD='test-owner-password';process.env.ORBIT_COLLEAGUE_PASSWORD='test-colleague-password';process.env.ORBIT_SESSION_SECRET='test-only-session-secret-'.repeat(3);process.env.UPSTASH_REDIS_REST_URL='https://mock.invalid';process.env.UPSTASH_REDIS_REST_TOKEN='test-only';delete process.env.VAULT_SESSION_SECRET;
 Date.now=()=>now()+offset;
 globalThis.fetch=async (url,options)=>{
  const u=new URL(url);if(u.pathname.startsWith('/set/')){const key=decodeURIComponent(u.pathname.slice(5));assert.equal(u.searchParams.get('EX'),'120');assert.ok(Buffer.isBuffer(options.body));calls.push(['stage',key]);if(stageFail){stageFail=false;throw Error('stage unavailable');}const b=Buffer.from(options.body);if(corrupt){corrupt=false;b[0]^=1;}put(key,b,Date.now()+120000);return response('OK');}
  const [op,...args]=JSON.parse(options.body);calls.push([op,...(op==='EVAL'?[]:args)]);
  if(op==='MGET')return response(args.map(get));
  if(op==='DEL'){for(const k of args)drop(k);return response(1);}
  if(op!=='EVAL')throw Error('Unexpected command '+op);
  const [script,n,...rest]=args,keys=rest.slice(0,+n),argv=rest.slice(+n);
  if(script.includes('local count = tonumber'))return response(1);
  if(script.includes("redis.sha1hex(bytes)")){
   if(commitFail){commitFail=false;throw Error('commit unavailable');}
   const metadata=JSON.parse(argv[2]);for(let i=3;i<keys.length;i++){const m=get(keys[i]);if(m&&JSON.parse(m).id===metadata.id)return response(i-1);}
   if(get(keys[0])!==null||get(keys[1])!==null)return response(0);
   const bytes=get(keys[2]);if(!bytes||sha1(bytes)!==argv[0])return response(-1);
   drop(keys[2]);put(keys[1],bytes,+argv[1]);put(keys[0],argv[2],+argv[1]);return response(1);
  }
  if(script.includes('return {meta, bytes}')){
   assert.equal(options.headers['Upstash-Encoding'],'base64');const m=get(keys[0]),b=get(keys[1]);if(!m||JSON.parse(m).id!==argv[0]||!b)return response([null,null]);return response([Buffer.from(m).toString('base64'),b.toString('base64')]);
  }
  if(script.includes("redis.call('DEL', KEYS[1], KEYS[2])")){const m=get(keys[0]);if(!m||JSON.parse(m).id!==argv[0])return response(0);drop(keys[0]);drop(keys[1]);return response(1);}
  throw Error('Unknown script');
 };
});
after(()=>{globalThis.fetch=originalFetch;process.env=env;Date.now=now;});
async function call(method,slot='list',body=null,cookie='',id,header=true,workspaceId='owner'){const result={headers:{},statusCode:0,body:null};const res={setHeader(k,v){result.headers[k.toLowerCase()]=v;},status(n){result.statusCode=n;return this;},json(data){result.body=data;return this;},send(data){result.body=data;return this;}};await handler({method,query:{kind:'file',slot,...(id?{id}:{})},body,headers:{...(header?{'x-vault-request':'1'}:{}),'x-orbit-workspace':workspaceId,cookie}},res);return result;}
async function login(password='test-owner-password'){const r=await call('POST','list',{action:'login',password});assert.equal(r.statusCode,200);return r.headers['set-cookie'].split(';')[0];}
const payload=(data,name='example.xlsx')=>({name,data:Buffer.from(data).toString('base64')});
let cookie,entry;
test('file operations require existing Vault session and request header',async()=>{assert.equal((await call('GET')).statusCode,401);assert.equal((await call('PUT','1',payload('secret'))).statusCode,401);assert.equal((await call('DELETE','1',{id:randomUUID()})).statusCode,401);cookie=await login();assert.equal((await call('GET','list',null,cookie,undefined,false)).statusCode,403);assert.equal((await call('GET','list',null,cookie)).statusCode,200);});
test('binary file upload preserves exact bytes, metadata listing is lightweight, download is an attachment',async()=>{const bytes=Buffer.from([0,255,128,13,10,0,23,242]);const saved=await call('PUT','1',payload(bytes,'invoice.xlsx'),cookie);assert.equal(saved.statusCode,201);entry=saved.body.file;assert.equal(entry.name,'invoice.xlsx');assert.equal(entry.expiresAt-entry.updatedAt,86400000);assert.deepEqual(get(prefix+'data:1'),bytes);assert.equal(expires.get(prefix+'data:1'),expires.get(prefix+'meta:1'));const list=await call('GET','list',null,cookie);assert.equal(list.body.files.length,1);assert.deepEqual(list.body.files[0],entry);assert.equal(calls.at(-1)[0],'MGET');assert.ok(!JSON.stringify(list.body).includes('digest'));const got=await call('GET','1',null,cookie,entry.id);assert.equal(got.statusCode,200);assert.deepEqual(got.body,bytes);assert.equal(got.headers['content-type'],'application/octet-stream');assert.match(got.headers['content-disposition'],/^attachment/);assert.match(got.headers['cache-control'],/no-store/);assert.equal(got.headers['x-content-type-options'],'nosniff');});
test('stale revision or occupied position cannot overwrite or delete file',async()=>{assert.equal((await call('PUT','1',payload('replacement'),cookie)).statusCode,409);assert.equal((await call('DELETE','1',{id:randomUUID()},cookie)).statusCode,409);assert.equal((await call('GET','1',null,cookie,randomUUID())).statusCode,404);assert.equal((await call('GET','1',null,cookie,entry.id)).statusCode,200);assert.equal([...db.keys()].filter(k=>k.includes(':stage:')).length,0);});
test('invalid filename, empty, noncanonical Base64, oversized files and invalid slots are rejected',async()=>{for(const body of [{name:'',data:'YQ=='},{name:'x',data:''},{name:'x',data:'Yf=='},{name:'x',data:'bad!'},payload(Buffer.alloc(3000001))])assert.equal((await call('PUT','2',body,cookie)).statusCode,400);assert.equal((await call('PUT','6',payload('x'),cookie)).statusCode,400);});
test('maximum 3 MB binary file and sanitized filename are supported without storage expansion',async()=>{const bytes=Buffer.alloc(3000000,0xaa);const r=await call('PUT','2',payload(bytes,'../résumé\n.pdf'),cookie);assert.equal(r.statusCode,201);assert.equal(r.body.file.name,'.._résumé_.pdf');assert.equal(get(prefix+'data:2').length,3000000);const got=await call('GET','2',null,cookie,r.body.file.id);assert.deepEqual(got.body,bytes);assert.equal((await call('DELETE','2',{id:r.body.file.id},cookie)).statusCode,200);assert.equal(get(prefix+'data:2'),null);assert.equal(get(prefix+'meta:2'),null);});
test('stage failure, corruption or ambiguous commit does not leave committed partial file',async()=>{for(const fail of [()=>{stageFail=true;},()=>{corrupt=true;},()=>{commitFail=true;}]){fail();assert.equal((await call('PUT','3',payload('test'),cookie)).statusCode,502);assert.equal(get(prefix+'data:3'),null);assert.equal(get(prefix+'meta:3'),null);assert.equal([...db.keys()].filter(k=>k.includes(':stage:')).length,0);}});
test('download integrity check refuses tampered data',async()=>{const original=get(prefix+'data:1');put(prefix+'data:1',Buffer.from('corrupt'),expires.get(prefix+'data:1'));assert.equal((await call('GET','1',null,cookie,entry.id)).statusCode,502);put(prefix+'data:1',original,entry.expiresAt);});
test('session expiry and file expiry are independent; expired files are not listed or downloadable',async()=>{offset=8*3600000+1000;assert.equal((await call('GET','list',null,cookie)).statusCode,401);cookie=await login();assert.equal((await call('GET','1',null,cookie,entry.id)).statusCode,200);offset=24*3600000+1000;cookie=await login();const r=await call('GET','list',null,cookie);assert.deepEqual(r.body.files,[]);assert.equal((await call('GET','1',null,cookie,entry.id)).statusCode,404);assert.equal(get(prefix+'data:1'),null);assert.equal(get(prefix+'meta:1'),null);offset=0;});

test('v2.6: identical file slots, metadata, IDs, downloads and deletes remain independent',async()=>{
  const owner=await login(),guest=await login('test-colleague-password');
  const [a,b]=await Promise.all([
    call('PUT','1',payload('owner file','owner.txt'),owner),
    call('PUT','1',payload('guest file','guest.txt'),guest,undefined,true,'colleague')
  ]);
  assert.equal(a.statusCode,201);assert.equal(b.statusCode,201);
  const g=(method,slot='list',body=null,id,workspaceId='colleague')=>call(method,slot,body,guest,id,true,workspaceId);
  assert.deepEqual((await call('GET','list',null,owner)).body.files,[a.body.file]);
  assert.deepEqual((await g('GET')).body.files,[b.body.file]);
  assert.equal(get(prefix+'data:1').toString(),'owner file');
  assert.equal(get('orbit:workspace:colleague:'+prefix+'data:1').toString(),'guest file');
  assert.equal((await g('GET','1',null,a.body.file.id)).statusCode,404);
  assert.equal((await g('GET','1',null,a.body.file.id,'owner')).statusCode,401);
  assert.equal((await g('DELETE','1',{id:a.body.file.id})).statusCode,409);
  assert.equal((await g('GET','1',null,b.body.file.id)).body.toString(),'guest file');
  assert.equal((await g('DELETE','1',{id:b.body.file.id})).statusCode,200);
  assert.equal((await call('GET','1',null,owner,a.body.file.id)).body.toString(),'owner file');
  assert.equal(get('orbit:workspace:colleague:'+prefix+'data:1'),null);
});

test('retry of committed upload ID in another slot returns original file without duplication',async()=>{
 const uploadId=randomUUID(),body={...payload('retry contents','retry.txt'),uploadId};
 const first=await call('PUT','2',body,cookie);assert.equal(first.statusCode,201);
 const again=await call('PUT','3',body,cookie);assert.equal(again.statusCode,200);assert.deepEqual(again.body.file,first.body.file);
 assert.equal(get(prefix+'data:3'),null);
 assert.equal((await call('PUT','3',{...payload('different','retry.txt'),uploadId},cookie)).statusCode,409);
 assert.equal((await call('DELETE','2',{id:uploadId},cookie)).statusCode,200);
});
