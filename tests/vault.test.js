import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import handler from '../api/vault.js';

// Mock Upstash's REST interface. No real database, secrets or workplace code needed.
const db = new Map();
const expiry = new Map();
const hashes = new Map();
const actualNow = Date.now;
let clockOffset = 0;
let imageBodyReads = 0;
const get = key => {
  if (expiry.has(key) && expiry.get(key)<=Date.now()) {db.delete(key);expiry.delete(key);}
  return db.get(key) ?? null;
};
const imageKey = (slot,index=1) => 'orbit:shared-screenshot-vault:v1:'+slot+(index===1?'':':'+index);
const thumbKey=(slot,index)=>'orbit:shared-screenshot-vault:v1:thumb:'+slot+':'+index;
const metaKey = slot=>'orbit:shared-screenshot-vault:v1:meta:'+slot;
const originalFetch = globalThis.fetch;
const originalEnv = {...process.env};
let beforeCAS = null;
let failGET = false;
let failStage=false, corruptStage=false;
const sha1=raw=>createHash('sha1').update(raw).digest('hex');
const readHeader=raw=>{if(Buffer.isBuffer(raw)&&raw.subarray(0,7).toString()==='ORBIT2:')return JSON.parse(raw.subarray(7,raw.indexOf(10,7)));return JSON.parse(raw);};
const slotKey = n => 'orbit:shared-code-vault:v1:' + n;
const limiter = 'orbit:vault:login-limit:v1';
const password = 'test-only-a-long-random-password';
before(() => {
  Date.now = () => actualNow()+clockOffset;
  process.env.ORBIT_OWNER_PASSWORD = password;
  process.env.ORBIT_COLLEAGUE_PASSWORD = 'test-only-colleague-pass';
  process.env.ORBIT_SESSION_SECRET = 'test-only-session-secret-'.repeat(3);
  delete process.env.VAULT_PASSWORD;
  delete process.env.VAULT_SESSION_SECRET;
  process.env.KV_REST_API_URL = 'https://mock-redis.invalid';
  process.env.KV_REST_API_TOKEN = 'test-token';
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  globalThis.fetch = async (_url, options) => {
    const url=new URL(_url);
    if(url.pathname.startsWith('/set/')){
      assert.equal(options.headers['Content-Type'],'application/octet-stream');
      assert.equal(url.searchParams.get('EX'),'120');assert.ok(Buffer.isBuffer(options.body));
      if(failStage){failStage=false;throw Error('simulated staging failure');}
      const key=decodeURIComponent(url.pathname.slice(5));
      const bytes=Buffer.from(options.body);
      if(corruptStage){corruptStage=false;bytes[bytes.length-1]^=1;}
      db.set(key,bytes);expiry.set(key,Date.now()+120000);
      return new Response(JSON.stringify({result:'OK'}),{status:200});
    }
    const [op, ...args] = JSON.parse(options.body);
    let result;
    if (op === 'GET') {
      if (failGET) { failGET = false; throw new Error('simulated network failure'); }
      result = get(args[0]);
    } else if (op === 'DEL') {result=db.delete(args[0])?1:0;expiry.delete(args[0]);
    } else if (op === 'EXISTS') {
      result = db.has(args[0]) ? 1 : 0;
    } else if (op === 'EVAL') {
      const [script, count, ...rest] = args;
      const keys=rest.slice(0,Number(count)),argv=rest.slice(Number(count)),key=keys[0];
      if(script.includes('for i,key in ipairs(KEYS) do')){
        result=keys.map(k=>{const raw=get(k);if(raw===null)return ['',0,0];const d=JSON.parse(raw);return [d.title||'',d.updatedAt||0,1];});
      } else if (script.includes('local function scanSlot(KEYS)')) {
        assert.equal(keys.length,60);
        assert.match(script,/redis.call\('STRLEN', KEYS\[idx\+1\]\)/);
        if(failGET){failGET=false;throw new Error('simulated network failure');}
        const now=Number(argv[0]),ttl=Number(argv[1]),rows=[];
        for(let slot=0;slot<5;slot++){
          const group=keys.slice(slot*11,slot*11+11),meta=group[0];
          const hash=hashes.get(meta)||new Map();hashes.set(meta,hash);
          if(hash.get('initialized')!=='1'){
            for(let i=1;i<group.length;i++){
              const raw=get(group[i]);if(raw===null)continue;imageBodyReads++;
              let created=now;try{const t=Number(readHeader(raw).updatedAt);if(t>0&&t<=now)created=t;}catch{}
              const expiresAt=created+ttl;
              if(expiresAt<=now){db.delete(group[i]);expiry.delete(group[i]);hash.delete(String(i));}
              else{expiry.set(group[i],expiresAt);hash.set(String(i),JSON.stringify({token:createHash('sha1').update(raw).digest('hex'),expiresAt}));}
            }
            hash.set('initialized','1');
          }
          const entries=[];let bytes=0;
          for(let i=1;i<group.length;i++){
            const entry=hash.get(String(i));if(!entry||JSON.parse(entry).expiresAt<=now)continue;
            const raw=get(group[i]);if(!raw)continue;
            const length=Buffer.byteLength(raw);entries.push([i,entry,length]);bytes+=length;
          }
          rows.push([entries,bytes]);
        }
        const texts=keys.slice(55).map(k=>get(k)).filter(Boolean);
        result=[rows,texts.length,texts.reduce((n,raw)=>n+Buffer.byteLength(raw),0)];
      } else if (script.includes('local expected = cjson.decode(ARGV[1])')) {
        assert.equal(keys.length,21);
        assert.match(script,/redis.call\('EXISTS', KEYS\[i\]\)/);
        if(failGET){failGET=false;throw new Error('simulated network failure');}
        if(beforeCAS){const fn=beforeCAS;beforeCAS=null;fn(key);}
        const expected=JSON.parse(argv[0]),hash=hashes.get(key);
        let count=0,match=hash?.get('initialized')==='1';
        for(let i=1;i<=10;i++) {
          const raw=get(keys[i]);
          if(raw!==null){
            const metadata=hash?.get(String(i));
            if(!metadata || JSON.parse(metadata).token!==expected[String(i)])match=false;
            count++;
          }else if(Object.hasOwn(expected,String(i)))match=false;
        }
        if(!match)result=-1;
        else {
          for(let i=1;i<=10;i++){db.delete(keys[i]);expiry.delete(keys[i]);hash.delete(String(i));db.delete(keys[i+10]);expiry.delete(keys[i+10]);}
          result=count;
        }
      } else if (script.includes("redis.call('HGETALL', meta)")) {
        assert.ok(keys.length===11||keys.length===21);
        if(failGET){failGET=false;throw new Error('simulated network failure');}
        const [nowRaw,ttlRaw,mode]=argv,now=Number(nowRaw),ttl=Number(ttlRaw);
        const hash=hashes.get(key)||new Map();hashes.set(key,hash);
        if(hash.get('initialized')!=='1'){
          for(let i=1;i<=10;i++){
            const raw=get(keys[i]);if(raw===null)continue;
            imageBodyReads++;
            let created=now;try{const t=Number(readHeader(raw).updatedAt);if(t>0&&t<=now)created=t;}catch{}
            const expiresAt=created+ttl;
            if(expiresAt<=now){db.delete(keys[i]);expiry.delete(keys[i]);hash.delete(String(i));}
            else{expiry.set(keys[i],expiresAt);hash.set(String(i),JSON.stringify({token:createHash('sha1').update(raw).digest('hex'),expiresAt}));}
          }
          hash.set('initialized','1');
        }
        if(mode==='list')result=[[...hash].flat(),keys.slice(11).map(get)];
        else{imageBodyReads++;result=[get(keys[Number(mode)]),hash.get(mode)??null];}
      } else if (script.includes("redis.call('HSET', KEYS[2]")) {
        assert.equal(keys.length,4);assert.match(script,/'PEXPIREAT'/);assert.match(script,/redis.sha1hex\(current\)/);
        if(beforeCAS){const fn=beforeCAS;beforeCAS=null;fn(key);}
        const old=get(key),[kind,expected,action,raw,index,expiresAt,metadata,thumbnail]=argv;
        const matches=kind==='empty'?old===null:old!==null&&sha1(old)===expected;
        if(!matches)result=0;
        else {
          const hash=hashes.get(keys[1]);assert.ok(hash);
          if(action==='delete'){db.delete(key);expiry.delete(key);hash.delete(index);db.delete(keys[3]);expiry.delete(keys[3]);}
          else{const staged=get(keys[2]);if(!staged||sha1(staged)!==raw)return new Response(JSON.stringify({result:-1}),{status:200});db.set(key,staged);db.delete(keys[2]);expiry.delete(keys[2]);expiry.set(key,Number(expiresAt));hash.set(index,metadata);if(thumbnail){db.set(keys[3],thumbnail);expiry.set(keys[3],Number(expiresAt));}else{db.delete(keys[3]);expiry.delete(keys[3]);}}
          result=1;
        }
      } else if (script.includes("redis.call('INCR'")) {
        assert.equal(count,'1');
        const n = Number(db.get(key) || 0);
        if (n >= Number(argv[0])) result = 0;
        else { db.set(key, String(n + 1)); result = 1; }
      } else {
        assert.match(script, /redis.sha1hex\(current\) ~= ARGV\[2\]/);
        if(failGET){failGET=false;throw Error('simulated network failure');}
        if (beforeCAS) { const fn = beforeCAS; beforeCAS = null; fn(key); }
        const old = db.get(key);
        const [kind, expected, action, raw] = argv;
        const matches = kind === 'empty' ? old === undefined : old!==undefined&&sha1(old) === expected;
        if(matches&&old!==undefined){try{if(typeof JSON.parse(old).code!=='string')return new Response(JSON.stringify({result:-1}),{status:200});}catch{return new Response(JSON.stringify({result:-1}),{status:200});}}
        if (!matches) result = 0;
        else { if (action === 'delete') db.delete(key); else db.set(key, raw); result = 1; }
      }
    } else throw new Error('Unexpected command: ' + op);
    if(options.headers['Upstash-Encoding']==='base64'){
      const encode=v=>Array.isArray(v)?v.map(encode):Buffer.isBuffer(v)||typeof v==='string'?Buffer.from(v).toString('base64'):v;
      result=encode(result);
    }
    return new Response(JSON.stringify({result}), {status:200});
  };
});
after(() => {
  Date.now = actualNow;
  globalThis.fetch = originalFetch;
  for (const key of Object.keys(process.env)) if (!Object.hasOwn(originalEnv,key)) delete process.env[key];
  Object.assign(process.env,originalEnv);
});
async function call(method, {slot=1, cookie='', body, header=true, kind, index, workspaceId='owner', queryExtras={}}={}) {
  const headers = {}; const output = {};
  const res = {setHeader(k,v){headers[k.toLowerCase()] = v;},status(code){output.status=code;return this;},json(data){output.data=data;return this;}};
  await handler({method,headers:{...(header?{'x-vault-request':'1'}:{}),...(workspaceId===null?{}:{'x-orbit-workspace':workspaceId}),cookie},query:{slot,kind,index,...queryExtras},body},res);
  return {...output,headers};
}
async function login(p=password) {
  const result = await call('POST',{body:{action:'login',password:p}});
  return {...result,cookie:result.headers['set-cookie']?.split(';')[0]};
}

test('reject unauthenticated calls, invalid requests, incorrect password; cookie is HttpOnly/Secure', async()=>{
  assert.equal((await call('GET')).status,401);
  assert.equal((await call('GET',{header:false})).status,403);
  assert.equal((await login('wrong')).status,401);
  const auth = await login(); assert.equal(auth.status,200);
  assert.match(auth.headers['set-cookie'],/HttpOnly; Secure; SameSite=Strict/);
  assert.equal((await call('GET',{cookie:auth.cookie+'bad'})).status,401);
  assert.equal((await call('GET',{cookie:auth.cookie,slot:6})).status,400);
  const logout = await call('POST',{cookie:auth.cookie,body:{action:'logout'}});
  assert.match(logout.headers['set-cookie'],/Max-Age=0/);
});
test('legacy records, exact 6,000 lines, independent slots and deletion', async()=>{
  const cookie = (await login()).cookie;
  db.set(slotKey(1),JSON.stringify({title:'Legacy',code:'hello\n',updatedAt:123456789}));
  const old = (await call('GET',{cookie})).data;
  assert.equal(old.code,'hello\n'); assert.match(old.revision,/^[0-9a-f]{40}$/);
  const code = Array.from({length:6000},(_,i)=>`* Sample ${i+1}\t\"नमस्ते\"`).join('\n')+'\n';
  const saved = await call('PUT',{cookie,body:{title:'  Synthetic  ',code,revision:old.revision}});
  assert.equal(saved.status,200);
  const loaded = (await call('GET',{cookie})).data;
  assert.equal(loaded.code,code); assert.equal(loaded.title,'Synthetic'); assert.equal(loaded.revision,saved.data.revision);
  assert.equal((await call('GET',{cookie,slot:2})).data.revision,'empty');
  assert.equal((await call('DELETE',{cookie,body:{revision:loaded.revision}})).status,200);
  assert.equal((await call('GET',{cookie})).data.revision,'empty');
});
test('stale saves and deletes are rejected; check-then-write race also rejected', async()=>{
  const a=(await login()).cookie, b=(await login()).cookie;
  const first = await call('PUT',{cookie:a,slot:2,body:{title:'one',code:'old',revision:'empty'}});
  const base=first.data.revision;
  const newer=await call('PUT',{cookie:b,slot:2,body:{title:'two',code:'new',revision:base}});
  assert.equal(newer.status,200);
  assert.equal((await call('PUT',{cookie:a,slot:2,body:{title:'stale',code:'old',revision:base}})).status,409);
  assert.equal((await call('DELETE',{cookie:a,slot:2,body:{revision:base}})).status,409);
  assert.equal((await call('GET',{cookie:a,slot:2})).data.code,'new');
  beforeCAS=key=>db.set(key,JSON.stringify({title:'raced',code:'third',updatedAt:Date.now()}));
  assert.equal((await call('PUT',{cookie:a,slot:2,body:{title:'stale',code:'fourth',revision:newer.data.revision}})).status,409);
  assert.equal((await call('GET',{cookie:a,slot:2})).data.code,'third');
});
test('invalid, oversized and failed storage requests never overwrite saved content', async()=>{
  const cookie=(await login()).cookie;
  const old=(await call('GET',{cookie,slot:2})).data;
  assert.equal((await call('PUT',{cookie,slot:2,body:{title:'no revision',code:'x'}})).status,428);
  assert.equal((await call('PUT',{cookie,slot:2,body:{title:'oversize',code:'x'.repeat(800001),revision:old.revision}})).status,413);
  failGET=true;
  assert.equal((await call('PUT',{cookie,slot:2,body:{title:'fail',code:'x',revision:old.revision}})).status,502);
  assert.equal((await call('GET',{cookie,slot:2})).data.code,'third');
});

test('screenshots use independent keys, preserve original bytes and require auth',async()=>{
  const kind='image',slot=2;
  const data='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  assert.equal((await call('GET',{kind,slot})).status,401);
  const {cookie}=await login();
  const oldText=(await call('GET',{cookie,slot})).data;
  assert.equal((await call('GET',{cookie,kind,slot})).data.image,null);
  const s=await call('PUT',{cookie,kind,slot,body:{name:'sample.png',data,revision:'empty'}});
  assert.equal(s.status,200);
  const loaded=await call('GET',{cookie,kind,slot});
  assert.equal(loaded.data.image.data,data);assert.equal(loaded.data.image.name,'sample.png');
  assert.equal(loaded.data.image.bytes,Buffer.from(data.split(',')[1],'base64').length);
  assert.equal((await call('GET',{cookie,kind,slot:1})).data.image,null);
  assert.deepEqual((await call('GET',{cookie,slot})).data,oldText);
  assert.equal((await call('PUT',{cookie,kind,slot,body:{name:'stale.png',data,revision:'empty'}})).status,409);
  assert.equal((await call('DELETE',{cookie,kind,slot,body:{revision:'empty'}})).status,409);
  beforeCAS=key=>db.set(key,JSON.stringify({...loaded.data.image,writeId:'raced'}));
  assert.equal((await call('DELETE',{cookie,kind,slot,body:{revision:s.data.revision}})).status,409);
  const latest=await call('GET',{cookie,kind,slot});
  assert.equal((await call('DELETE',{cookie,kind,slot,body:{revision:latest.data.revision}})).status,200);
  assert.equal((await call('GET',{cookie,kind,slot})).data.image,null);
  assert.deepEqual((await call('GET',{cookie,slot})).data,oldText);
});
test('image validation and failed storage calls cannot erase screenshots',async()=>{
  const {cookie}=await login(),kind='image',slot=3;
  const data='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  const s=await call('PUT',{cookie,kind,slot,body:{name:'sample.png',data,revision:'empty'}});
  assert.equal(s.status,200);
  const revision=s.data.revision;
  for(const bad of ['data:image/svg+xml;base64,AAAA','data:image/png;base64,AAAA','data:image/png;base64,'+'A'.repeat(3333404)]){
    assert.equal((await call('PUT',{cookie,kind,slot,body:{name:'bad.png',data:bad,revision}})).status,400);
  }
  assert.equal((await call('PUT',{cookie,kind,slot,body:{name:'sample.png',data}})).status,428);
  failGET=true;
  assert.equal((await call('DELETE',{cookie,kind,slot,body:{revision}})).status,502);
  assert.equal((await call('GET',{cookie,kind,slot})).data.image.data,data);
});
test('ten independently stored screenshots, legacy key compatibility and slot isolation',async()=>{
  const {cookie}=await login(),kind='image',slot=4;
  const data='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  const list=()=>call('GET',{cookie,kind,slot,index:'list'});
  assert.deepEqual((await list()).data.indices,[]);
  assert.equal((await call('GET',{kind,slot,index:'list'})).status,401);
  assert.equal((await call('PUT',{cookie,kind,slot,index:'list',body:{revision:'empty',name:'a.png',data}})).status,405);
  const legacy=await call('PUT',{cookie,kind,slot,body:{revision:'empty',name:'legacy.png',data}});
  assert.equal(legacy.status,200);
  assert.equal((await call('GET',{cookie,kind,slot,index:1})).data.image.name,'legacy.png');
  const beforeText=(await call('GET',{cookie,slot})).data;
  for(let index=2;index<=10;index++){
    const s=await call('PUT',{cookie,kind,slot,index,body:{revision:'empty',name:`image-${index}.png`,data}});
    assert.equal(s.status,200);assert.equal(s.data.index,index);
  }
  assert.deepEqual((await list()).data.indices,[1,2,3,4,5,6,7,8,9,10]);
  for(const index of [0,11,'foo',1.5,[1]])assert.equal((await call('GET',{cookie,kind,slot,index})).status,400);
  assert.equal((await call('GET',{cookie,kind,slot:5,index:10})).data.image,null);
  const image5=(await call('GET',{cookie,kind,slot,index:5})).data;
  assert.equal(image5.image.data,data);assert.equal(image5.image.name,'image-5.png');
  assert.equal((await call('PUT',{cookie,kind,slot,index:5,body:{revision:'empty',name:'overwrite.png',data}})).status,409);
  assert.equal((await call('DELETE',{cookie,kind,slot,index:5,body:{revision:image5.revision}})).status,200);
  assert.deepEqual((await list()).data.indices,[1,2,3,4,6,7,8,9,10]);
  assert.equal((await call('GET',{cookie,kind,slot,index:6})).data.image.name,'image-6.png');
  assert.equal((await call('PUT',{cookie,kind,slot,index:5,body:{revision:'empty',name:'replacement.png',data}})).status,200);
  assert.equal((await call('GET',{cookie,kind,slot})).data.image.name,'legacy.png');
  assert.deepEqual((await call('GET',{cookie,slot})).data,beforeText);
});
test('new images expire after exactly 24 hours; list polls return metadata only, text stays permanent',async()=>{
  db.delete(limiter);
  const kind='image',slot=5,index=1,ttl=86400000;
  const data='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  const {cookie}=await login();
  const beforeText=(await call('GET',{cookie,slot})).data;
  const t=await call('PUT',{cookie,slot,body:{title:'permanent',code:'keep',revision:beforeText.revision}});
  assert.equal(t.status,200);
  const s=await call('PUT',{cookie,kind,slot,index,body:{name:'temp.png',data,revision:'empty'}});
  assert.equal(s.status,200);assert.equal(s.data.expiresAt-s.data.updatedAt,ttl);
  assert.equal(expiry.get(imageKey(slot,index)),s.data.expiresAt);
  assert.equal(expiry.has(slotKey(slot)),false);
  const reads=imageBodyReads;
  const list=await call('GET',{cookie,kind,slot,index:'list'});
  assert.equal(list.data.entries.length,1);assert.equal(list.data.entries[0].token,s.data.syncToken);assert.equal(list.data.entries[0].expiresAt,s.data.expiresAt);assert.equal(list.data.entries[0].thumbnail,null);assert.equal(list.data.entries[0].revision,s.data.revision);
  assert.equal(JSON.stringify(list.data).includes(data),false);
  assert.equal(imageBodyReads,reads);
  const loaded=await call('GET',{cookie,kind,slot,index});
  assert.equal(loaded.data.image.expiresAt,s.data.expiresAt);assert.equal(loaded.data.image.syncToken,s.data.syncToken);
  const replacement=await call('PUT',{cookie,kind,slot,index,body:{name:'replacement.png',data,revision:s.data.revision}});
  assert.notEqual(replacement.data.syncToken,s.data.syncToken);
  try {
    clockOffset=replacement.data.expiresAt-actualNow()+1;
    const fresh=(await login()).cookie;
    assert.deepEqual((await call('GET',{cookie:fresh,kind,slot,index:'list'})).data.indices,[]);
    assert.equal((await call('GET',{cookie:fresh,kind,slot,index})).data.image,null);
    assert.equal(get(imageKey(slot,index)),null);
    assert.equal((await call('GET',{cookie:fresh,slot})).data.code,'keep');
    assert.equal((await call('PUT',{cookie:fresh,kind,slot,index,body:{name:'again.png',data,revision:'empty'}})).status,200);
  } finally {clockOffset=0;}
});
test('legacy screenshots acquire remaining lifetime on first slot access; expired ones are removed',async()=>{
  const kind='image',slot=1,ttl=86400000;
  const data='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  // Simulate a slot that has never been opened since the upgrade.
  hashes.delete(metaKey(slot));
  const recent=Date.now()-3600000;
  db.set(imageKey(slot,1),JSON.stringify({name:'recent.png',data,updatedAt:recent}));expiry.delete(imageKey(slot,1));
  db.set(imageKey(slot,2),JSON.stringify({name:'old.png',data,updatedAt:Date.now()-ttl-1000}));expiry.delete(imageKey(slot,2));
  const {cookie}=await login();
  const list=await call('GET',{cookie,kind,slot,index:'list'});
  assert.deepEqual(list.data.indices,[1]);assert.equal(list.data.entries[0].expiresAt,recent+ttl);
  assert.equal(expiry.get(imageKey(slot,1)),recent+ttl);assert.equal(db.has(imageKey(slot,2)),false);
  const read=await call('GET',{cookie,kind,slot,index:1});
  assert.equal(read.data.image.data,data);assert.equal(read.data.image.syncToken,list.data.entries[0].token);
  assert.equal(expiry.get(imageKey(slot,1)),recent+ttl);
});
test('bulk clear is authenticated, atomic, conflict-safe and isolated to the selected image slot',async()=>{
  db.delete(limiter);
  const kind='image',slot=3,other=4;
  const data='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  const {cookie}=await login();
  for(const n of [slot,other]) {
    hashes.delete(metaKey(n));
    for(let i=1;i<=10;i++){db.delete(imageKey(n,i));expiry.delete(imageKey(n,i));}
  }
  const add=(index,n=slot)=>call('PUT',{cookie,kind,slot:n,index,body:{revision:'empty',name:'sample.png',data}});
  const list=async(n=slot)=>(await call('GET',{cookie,kind,slot:n,index:'list'})).data.entries;
  const clear=(entries,overrides={})=>call('DELETE',{cookie,kind,slot,index:'all',body:{entries},...overrides});
  const beforeText=(await call('GET',{cookie,slot})).data;
  assert.equal((await call('PUT',{cookie,slot,body:{title:'Keep',code:'permanent text',revision:beforeText.revision}})).status,200);
  const originalText=(await call('GET',{cookie,slot})).data;
  assert.equal((await add(1,other)).status,200);
  assert.equal((await add(1)).status,200);assert.equal((await add(3)).status,200);
  const first=await list();
  assert.equal((await clear(first,{cookie:''})).status,401);
  assert.equal((await clear(first,{header:false})).status,403);
  assert.equal((await clear([])).status,400);
  assert.equal((await clear([first[0],first[0]])).status,400);
  assert.equal((await clear([{index:11,token:first[0].token}])).status,400);
  assert.equal((await call('GET',{cookie,kind,slot,index:'all'})).status,405);
  assert.equal((await add(2)).status,200);
  assert.equal((await clear(first)).status,409);
  assert.deepEqual((await list()).map(e=>e.index),[1,2,3]);
  const updated=await list();
  const old=(await call('GET',{cookie,kind,slot,index:3})).data;
  const replaced=await call('PUT',{cookie,kind,slot,index:3,body:{name:'new.png',data,revision:old.revision}});
  assert.equal(replaced.status,200);
  assert.equal((await clear(updated)).status,409);
  for(let i=4;i<=10;i++)assert.equal((await add(i)).status,200);
  const full=await list();assert.equal(full.length,10);
  failGET=true;assert.equal((await clear(full)).status,502);assert.equal((await list()).length,10);
  const reads=imageBodyReads;
  const result=await clear(full);assert.equal(result.status,200);assert.deepEqual(result.data,{slot,deleted:true,count:10});
  assert.deepEqual(await list(),[]);assert.equal(imageBodyReads,reads);
  for(let i=1;i<=10;i++){assert.equal(get(imageKey(slot,i)),null);assert.equal(expiry.has(imageKey(slot,i)),false);}
  assert.deepEqual((await call('GET',{cookie,slot})).data,originalText);
  assert.equal((await list(other)).length,1);
  assert.equal((await add(1)).status,200);
  assert.equal((await clear(full)).status,409);
  assert.equal((await list()).length,1);
});
test('session changes when password changes; login attempts capped',async()=>{
  const cookie=(await login()).cookie;
  process.env.ORBIT_OWNER_PASSWORD='a-different-test-password';
  assert.equal((await call('GET',{cookie})).status,401);
  process.env.ORBIT_OWNER_PASSWORD=password;
  db.set(limiter,'15');
  assert.equal((await login()).status,429);
});

// Exercise the actual browser fetch/cache logic in an isolated JS context, without a real iPhone.
test('event-driven refresh reuses unchanged images, fetches replacements, removes deleted entries and skips expired images',async()=>{
  const {readFile}=await import('node:fs/promises');
  const {runInNewContext}=await import('node:vm');
  const source=await readFile(new URL('../screenshot-vault.js',import.meta.url),'utf8');
  const boundary=source.indexOf("$('login').onsubmit");
  assert.ok(boundary>0);
  const calls=[];
  const token1='11111111-1111-4111-8111-111111111111', token2='22222222-2222-4222-8222-222222222222';
  const deadline=Date.now()+86400000;
  let entries=[{index:1,token:token1,expiresAt:deadline}];
  const context={Date,Map,Set,AbortSignal,window:{OrbitSession:{headers:()=>({'X-Vault-Request':'1','X-Orbit-Workspace':'owner'})}},fetch:async(url)=>{
    const index=url.split('index=')[1];calls.push(index);
    const entry=entries.find(e=>String(e.index)===index);
    const d=index==='list'?{slot:1,entries}:{slot:1,index:Number(index),revision:'a'.repeat(64),image:entry?{name:'sample.png',data:'data:image/png;base64,AAAA',bytes:3,storedBytes:123,syncToken:entry.token,expiresAt:entry.expiresAt}:null};
    return {ok:true,json:async()=>d};
  }};
  runInNewContext(source.slice(0,boundary)+'\nglobalThis.check={fetchSlot,resumeRefresh,expired};\n})();',context);
  const first=await context.check.fetchSlot(1);
  assert.deepEqual(calls,['list']);assert.equal(first.size,1);assert.equal(first.get(1).data,undefined);
  calls.length=0;
  const unchanged=await context.check.fetchSlot(1,first);
  assert.deepEqual(calls,['list']);assert.equal(unchanged.get(1),first.get(1));
  calls.length=0;entries=[{index:1,token:token2,expiresAt:deadline}];
  const replacement=await context.check.fetchSlot(1,unchanged);
  assert.deepEqual(calls,['list']);assert.equal(replacement.get(1).syncToken,token2);
  calls.length=0;entries=[{index:2,token:token1,expiresAt:Date.now()-1}];
  const removed=await context.check.fetchSlot(1,replacement);
  assert.equal(removed.size,0);assert.deepEqual(calls,['list']);
  // Hidden pages do not even request metadata.
  context.document={visibilityState:'hidden'};calls.length=0;
  context.check.resumeRefresh();assert.deepEqual(calls,[]);
});


test('usage summary is authenticated, read-only, counts all slots, excludes expired values and avoids image body reads after migration',async()=>{
  assert.equal((await call('GET',{kind:'summary'})).status,401);
  // A fresh cookie without consuming another login in the existing mock rate limiter.
  db.delete(limiter);const cookie=(await login()).cookie;
  const first=await call('GET',{kind:'summary',cookie});assert.equal(first.status,200);
  assert.equal(first.data.slots.length,5);assert.equal(first.data.redis,'online');assert.ok(first.data.sessionExpiresAt>first.data.checkedAt);assert.ok(first.data.sessionExpiresAt-first.data.checkedAt<=8*3600000);
  assert.equal(first.data.totalCount,first.data.slots.reduce((n,s)=>n+s.count,0));
  assert.equal(first.data.storedBytes,first.data.slots.reduce((n,s)=>n+s.storedBytes,0));
  assert.equal(first.data.textCount,[1,2,3,4,5].filter(i=>get(slotKey(i))!==null).length);
  assert.equal(first.data.textBytes,[1,2,3,4,5].map(i=>get(slotKey(i))).filter(Boolean).reduce((n,r)=>n+Buffer.byteLength(r),0));
  const count=imageBodyReads;
  const second=await call('GET',{kind:'summary',cookie});assert.equal(second.status,200);assert.equal(imageBodyReads,count);
  assert.equal(JSON.stringify(second.data).includes('data:image/'),false);
  assert.equal((await call('DELETE',{kind:'summary',cookie})).status,405);
  // Seed an isolated slot image with metadata and an expired TTL to check exclusion.
  const k=imageKey(5,10),h=hashes.get(metaKey(5));
  db.set(k,'legacy expired');expiry.set(k,Date.now()-1);h.set('10',JSON.stringify({token:'a'.repeat(40),expiresAt:Date.now()-1}));
  const third=await call('GET',{kind:'summary',cookie});assert.equal(third.data.slots[4].entries.some(e=>e.index===10),false);
  assert.equal(imageBodyReads,count);
});


test('binary storage saves original bytes, reduces encoded size, preserves expiry, rejects failed/corrupt staging',async()=>{
  db.delete(limiter);const {cookie}=await login(),kind='image',slot=5,index=9;
  const key=imageKey(slot,index);db.delete(key);expiry.delete(key);hashes.get(metaKey(slot))?.delete(String(index));
  // Large synthetic PNG-shaped fixture with non-UTF8 bytes; signature checks match production.
  const payload=Buffer.alloc(100000,0xff);Buffer.from([137,80,78,71,13,10,26,10]).copy(payload);payload.write('IHDR',12);
  const data='data:image/png;base64,'+payload.toString('base64');
  const body={name:'binary.png',data,revision:'empty'};
  const first=await call('PUT',{cookie,kind,slot,index,body});assert.equal(first.status,200);
  const raw=get(key);assert.ok(Buffer.isBuffer(raw));assert.equal(raw.subarray(0,7).toString(),'ORBIT2:');
  assert.deepEqual(raw.subarray(raw.indexOf(10,7)+1),payload);
  assert.ok(first.data.storedBytes<data.length*0.76);assert.equal(first.data.storedBytes,raw.length);
  assert.equal(expiry.get(key),first.data.expiresAt);
  const latest=await call('GET',{cookie,kind,slot,index});assert.equal(latest.data.image.data,data);assert.equal(latest.data.revision,first.data.revision);
  for(const mode of ['fail','corrupt']){
    if(mode==='fail')failStage=true;else corruptStage=true;
    const response=await call('PUT',{cookie,kind,slot,index,body:{...body,name:'replacement.png',revision:first.data.revision}});
    assert.equal(response.status,502);assert.deepEqual(get(key),raw);
  }
  assert.equal([...db.keys()].filter(k=>k.includes(':stage:')).length,0);
  const savedSummary=await call('GET',{cookie,kind:'summary'});assert.equal(savedSummary.data.slots[slot-1].entries.find(e=>e.index===index).storedBytes,raw.length);
  // Metadata reconstruction can also read a binary header and preserve original expiry.
  hashes.delete(metaKey(slot));const reloaded=await call('GET',{cookie,kind,slot,index});assert.equal(reloaded.data.image.data,data);assert.equal(reloaded.data.image.expiresAt,first.data.expiresAt);
  assert.equal((await call('DELETE',{cookie,kind,slot,index,body:{revision:reloaded.data.revision}})).status,200);
});

test('thumbnail gallery fetches no original until requested; originals cache across slots and invalidates on revisions',async()=>{
  const {readFile}=await import('node:fs/promises');const {runInNewContext}=await import('node:vm');
  const source=await readFile(new URL('../screenshot-vault.js',import.meta.url),'utf8');const boundary=source.indexOf("$('login').onsubmit");
  const calls=[];let now=Date.now();const token='1'.repeat(40),other='2'.repeat(40),deadline=now+10000;
  const preview='data:image/jpeg;base64,/9j/2Q==';
  const entry=(index,tokenValue=token,expiresAt=deadline)=>({index,token:tokenValue,expiresAt,thumbnail:preview});
  const slots=[{slot:1,entries:[entry(1)]},{slot:2,entries:[entry(1,other)]},{slot:3,entries:[]},{slot:4,entries:[]},{slot:5,entries:[]}];
  const context={Date:{now:()=>now},Map,Set,AbortSignal,window:{OrbitSession:{headers:()=>({'X-Vault-Request':'1','X-Orbit-Workspace':'owner'})}},document:{getElementById:()=>({open:false,removeAttribute(){},textContent:''})},fetch:async(url)=>{
    const match=/slot=(\d+)&index=(\w+)/.exec(url),slot=Number(match[1]),index=match[2];calls.push([slot,index]);
    const entries=slots[slot-1].entries,e=entries.find(v=>String(v.index)===index);
    const data=index==='list'?{slot,entries}:{slot,index:Number(index),revision:'a'.repeat(64),image:e?{name:'sample.png',data:'data:image/png;base64,AAAA',bytes:3,storedBytes:123,syncToken:e.token,expiresAt:e.expiresAt}:null};return {ok:true,json:async()=>data};
  }};
  runInNewContext(source.slice(0,boundary)+'\nunlocked=true;globalThis.check={fetchSlot,originalFor,cacheReconcile,cacheGet,cachePrune,clearSessionImages,state:()=>({bytes:cacheBytes,size:imageCache.size,limit:CACHE_LIMIT})};\n})();',context);
  const c=context.check,a=await c.fetchSlot(1);assert.deepEqual(calls,[[1,'list']]);assert.equal(a.get(1).thumbnail,preview);assert.equal(a.get(1).data,undefined);
  const full=await c.originalFor(a.get(1));assert.equal(full.data,'data:image/png;base64,AAAA');assert.deepEqual(calls,[[1,'list'],[1,'1']]);
  await c.fetchSlot(2);calls.length=0;
  const again=await c.fetchSlot(1);assert.equal(await c.originalFor(again.get(1)),full);assert.deepEqual(calls,[[1,'list']]);
  slots[0].entries=[entry(1,other)];c.cacheReconcile({slots});calls.length=0;
  const changed=await c.fetchSlot(1);assert.deepEqual(calls,[[1,'list']]);assert.equal(changed.get(1).syncToken,other);
  await assert.rejects(()=>c.originalFor(a.get(1)),/changed or expired/);
  await c.originalFor(changed.get(1));assert.equal(c.state().size,1);
  now=deadline+1;c.cachePrune();assert.equal(c.state().size,0);
  now=deadline-1;await c.originalFor(changed.get(1));assert.equal(c.state().size,1);c.clearSessionImages();assert.equal(c.state().size,0);assert.equal(c.state().bytes,0);
});

test('cross-slot cache is bounded, evicts least-recently-used entries, and expires without polling',async()=>{
  const {readFile}=await import('node:fs/promises');const {runInNewContext}=await import('node:vm');
  const source=await readFile(new URL('../screenshot-vault.js',import.meta.url),'utf8');const boundary=source.indexOf("$('login').onsubmit");
  let now=1000,timer=null;const context={Date:{now:()=>now},Map,Set,setTimeout:(fn,delay)=>{timer={fn,delay};return 1;},clearTimeout:()=>{timer=null;}};
  runInNewContext(source.slice(0,boundary)+'\nglobalThis.check={cachePut,cacheGet,cacheClear,scheduleExpiry,state:()=>({bytes:cacheBytes,size:imageCache.size,limit:CACHE_LIMIT})};\n})();',context);
  const c=context.check,token='1'.repeat(40),expiresAt=5000,image={data:'A'.repeat(5*1024*1024),syncToken:token,expiresAt};
  c.cachePut(1,1,image);c.cachePut(2,1,image);c.cachePut(3,1,image);
  assert.equal(c.state().size,3);assert.ok(c.cacheGet(1,{index:1,token,expiresAt}));c.cachePut(4,1,image);
  assert.equal(c.cacheGet(2,{index:1,token,expiresAt}),null);assert.ok(c.cacheGet(1,{index:1,token,expiresAt}));assert.ok(c.state().bytes<=c.state().limit);
  c.scheduleExpiry();assert.equal(timer.delay,4000);now=5000;timer.fn();assert.equal(c.state().size,0);assert.equal(c.state().bytes,0);
});

test('thumbnail is stored separately, atomically, expires with original and is removed by deletion',async()=>{
  db.delete(limiter);const {cookie}=await login();const slot=1,index=9,kind='image';
  const data='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  const thumbnail='data:image/jpeg;base64,/9j/2Q==';
  const s=await call('PUT',{cookie,kind,slot,index,body:{name:'thumb.png',data,thumbnail,revision:'empty'}});assert.equal(s.status,200);
  const list=await call('GET',{cookie,kind,slot,index:'list'}),entry=list.data.entries.find(e=>e.index===index);assert.equal(entry.thumbnail,thumbnail);assert.equal(entry.revision,s.data.revision);assert.equal(expiry.get(thumbKey(slot,index)),s.data.expiresAt);assert.ok(!JSON.stringify(list.data).includes(data));
  const full=await call('GET',{cookie,kind,slot,index});assert.equal(full.data.image.data,data);
  assert.equal((await call('DELETE',{cookie,kind,slot,index,body:{revision:s.data.revision}})).status,200);assert.equal(get(thumbKey(slot,index)),null);
});

test('v2.6: original code remains owner-only; simultaneous saves to identical slot are isolated',async()=>{
  db.delete(limiter);
  const owner=(await login()).cookie, guest=(await login('test-only-colleague-pass')).cookie;
  const slot=5,legacy=JSON.stringify({title:'Original owner data',code:'Owner legacy synthetic code',updatedAt:123456});
  db.set(slotKey(slot),legacy);
  const own=()=>call('GET',{cookie:owner,slot});
  const other=()=>call('GET',{cookie:guest,slot,workspaceId:'colleague'});
  assert.equal((await own()).data.code,'Owner legacy synthetic code');
  assert.equal((await other()).data.revision,'empty');
  assert.equal(db.get(slotKey(slot)),legacy);
  const revision=(await own()).data.revision;
  const [a,b]=await Promise.all([
    call('PUT',{cookie:owner,slot,body:{revision,title:'Owner',code:'Owner new'}}),
    call('PUT',{cookie:guest,workspaceId:'colleague',slot,body:{revision:'empty',title:'Guest',code:'Guest new'}})
  ]);
  assert.equal(a.status,200);assert.equal(b.status,200);
  assert.equal((await own()).data.code,'Owner new');
  assert.equal((await other()).data.code,'Guest new');
  assert.equal(JSON.parse(db.get('orbit:workspace:colleague:'+slotKey(slot))).code,'Guest new');
  // A stale tab or forged workspace selector cannot change the cookie identity.
  for(const workspaceId of ['owner',null,'invalid']){
    assert.equal((await call('GET',{cookie:guest,slot,workspaceId})).status,401);
    assert.equal((await call('PUT',{cookie:guest,slot,workspaceId,body:{revision:a.data.revision,title:'Bad',code:'Bad'}})).status,401);
  }
  assert.equal((await call('GET',{cookie:guest,slot,workspaceId:'colleague',queryExtras:{workspaceId:'owner'}})).data.code,'Guest new');
  assert.equal((await call('DELETE',{cookie:guest,slot,workspaceId:'colleague',body:{revision:a.data.revision,workspaceId:'owner'}})).status,409);
  assert.equal((await call('DELETE',{cookie:guest,slot,workspaceId:'colleague',body:{revision:b.data.revision}})).status,200);
  assert.equal((await own()).data.code,'Owner new');
});
test('v2.6: screenshot originals, thumbnails, metadata, bulk delete and usage are workspace-scoped',async()=>{
  db.delete(limiter);
  const owner=(await login()).cookie, guest=(await login('test-only-colleague-pass')).cookie;
  const slot=5,index=10,kind='image';
  const data='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  const thumbnail='data:image/jpeg;base64,/9j/2Q==';
  const a=await call('PUT',{cookie:owner,kind,slot,index,body:{revision:'empty',name:'owner.png',data,thumbnail}});
  assert.equal(a.status,200);
  const ownerRaw=get(imageKey(slot,index)),ownerExpiry=expiry.get(imageKey(slot,index));
  const guestReq=(method,more={})=>call(method,{cookie:guest,workspaceId:'colleague',kind,slot,index,...more});
  assert.equal((await guestReq('GET')).data.image,null);
  assert.deepEqual((await guestReq('GET',{index:'list'})).data.entries,[]);
  const emptySummary=await call('GET',{cookie:guest,workspaceId:'colleague',kind:'summary'});
  assert.equal(emptySummary.data.totalCount,0);
  assert.equal(emptySummary.data.textCount,0);
  const b=await guestReq('PUT',{body:{revision:'empty',name:'guest.png',data,thumbnail}});
  assert.equal(b.status,200);
  assert.equal((await guestReq('GET')).data.image.name,'guest.png');
  const list=(await guestReq('GET',{index:'list'})).data.entries;
  assert.equal(list.length,1);assert.equal(list[0].name,'guest.png');assert.equal(list[0].thumbnail,thumbnail);
  const summary=await call('GET',{cookie:guest,workspaceId:'colleague',kind:'summary'});
  assert.equal(summary.data.totalCount,1);
  assert.equal(summary.data.slots[4].entries[0].token,b.data.syncToken);
  assert.equal((await guestReq('DELETE',{body:{revision:a.data.revision}})).status,409);
  assert.equal((await guestReq('DELETE',{index:'all',body:{entries:[{index,token:a.data.syncToken}]}})).status,409);
  assert.equal((await guestReq('DELETE',{index:'all',body:{entries:[{index,token:b.data.syncToken}]}})).status,200);
  assert.deepEqual(get(imageKey(slot,index)),ownerRaw);
  assert.equal(expiry.get(imageKey(slot,index)),ownerExpiry);
  assert.equal((await call('GET',{cookie:owner,kind,slot,index})).data.image.name,'owner.png');
  assert.equal((await call('DELETE',{cookie:guest,workspaceId:'owner',kind,slot,index,body:{revision:a.data.revision}})).status,401);
  assert.equal([...db.keys()].filter(k=>k.startsWith('orbit:workspace:colleague:')&&k.includes(':stage:')).length,0);
});

test('code metadata lists titles, occupancy and timestamps without returning code bodies',async()=>{
 const auth=await login();const current=await call('GET',{cookie:auth.cookie,slot:1});
 const saved=await call('PUT',{cookie:auth.cookie,slot:1,body:{title:'Private test',code:'synthetic code body',revision:current.data.revision}});assert.equal(saved.status,200);
 const list=await call('GET',{kind:'code-list',cookie:auth.cookie});assert.equal(list.status,200);assert.equal(list.data.slots.length,5);assert.equal(list.data.slots[0].title,'Private test');assert.equal(list.data.slots[0].occupied,true);assert.equal(list.data.slots[0].updatedAt,saved.data.updatedAt);assert.ok(!JSON.stringify(list.data).includes('synthetic code body'));
 assert.equal((await call('GET',{kind:'code-list'})).status,401);
 assert.equal((await call('DELETE',{kind:'code-list',cookie:auth.cookie})).status,405);
});
