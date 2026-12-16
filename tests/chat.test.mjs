import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/chat.js';
import {issueSession} from '../lib/session.js';
process.env.GEMINI_API_KEY='primary-test-key';
process.env.ORBIT_OWNER_PASSWORD='test-owner-password';
process.env.ORBIT_COLLEAGUE_PASSWORD='test-colleague-password';
process.env.ORBIT_SESSION_SECRET='test-only-session-secret-'.repeat(3);
const reply=(status,data)=>({status,ok:status>=200&&status<300,text:async()=>JSON.stringify(data)});
const completed={status:'completed',id:'interaction-1',steps:[{type:'model_output',content:[{type:'text',text:'Sample response'}]}]};
async function run({body={},password='test-owner-password',workspaceId='owner',headerWorkspace=workspaceId,upstream=reply(200,completed)}={}){
  const seen=[];let code,result,cookie;if(password==='wrong')cookie='invalid';else issueSession({setHeader(_k,v){cookie=v.split(';')[0];}},workspaceId);const old=globalThis.fetch;
  globalThis.fetch=async(_url,opts)=>{seen.push({headers:opts.headers,body:JSON.parse(opts.body)});return upstream;};
  try{await handler({method:'POST',headers:{'x-vault-request':'1','x-orbit-workspace':headerWorkspace,cookie},body:{model:'gemini-3.8-flash',prompt:'Dummy ABAP question',...body}},{setHeader(){},status(n){code=n;return this;},json(d){result=d;return this;}});return {code,result,seen};}finally{globalThis.fetch=old;}
}
test('explicit model and primary credential, output preserved',async()=>{const r=await run();assert.equal(r.code,200);assert.equal(r.result.reply,'Sample response');assert.equal(r.result.model,'gemini-3.8-flash');assert.equal(r.seen.length,1);assert.equal(r.seen[0].headers['x-goog-api-key'],'primary-test-key');});
test('wrong password never contacts Gemini',async()=>{const r=await run({password:'wrong'});assert.equal(r.code,401);assert.equal(r.seen.length,0);});
test('unsupported model never contacts Gemini',async()=>{const r=await run({body:{model:'auto'}});assert.equal(r.code,400);assert.equal(r.seen.length,0);});
test('quota error does not retry or switch keys',async()=>{const r=await run({upstream:reply(429,{error:{message:'quota'}})});assert.equal(r.code,429);assert.equal(r.seen.length,1);});
test('provider auth error does not retry or switch keys',async()=>{const r=await run({upstream:reply(401,{error:{message:'invalid'}})});assert.equal(r.code,401);assert.equal(r.seen.length,1);});
test('selected Lite model and interaction ID forwarded, not history',async()=>{const r=await run({body:{model:'gemini-3.5-flash-lite',previousInteractionId:'old-id',history:[{role:'user',content:'old message'}]}});assert.equal(r.code,200);assert.equal(r.seen[0].body.model,'gemini-3.5-flash-lite');assert.equal(r.seen[0].body.previous_interaction_id,'old-id');assert.equal(r.seen[0].body.history,undefined);});
test('partial output retains incomplete status',async()=>{const r=await run({upstream:reply(200,{...completed,status:'incomplete'})});assert.equal(r.code,200);assert.equal(r.result.status,'incomplete');assert.equal(r.result.reply,'Sample response');});

test('missing Gemini key does not prevent a valid session, chat returns optional service error',async()=>{const old=process.env.GEMINI_API_KEY;delete process.env.GEMINI_API_KEY;try{const r=await run();assert.equal(r.code,503);assert.match(r.result.error,/Vaults are still available/);assert.equal(r.seen.length,0);}finally{process.env.GEMINI_API_KEY=old;}});
test('v2.6: colleague cannot use owner Gemini credential or replay owner interaction IDs',async()=>{
  const r=await run({workspaceId:'colleague',body:{previousInteractionId:'owner-interaction'}});
  assert.equal(r.code,403);assert.equal(r.seen.length,0);
  const stale=await run({workspaceId:'colleague',headerWorkspace:'owner'});
  assert.equal(stale.code,401);assert.equal(stale.seen.length,0);
});
