import {workspaceKey} from './workspace-keys.js';
import { createHash, randomUUID } from 'node:crypto';

export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 3_000_000;
const TTL = 24 * 60 * 60 * 1000;
const PREFIX = 'orbit:shared-file-vault:v1:';
const metaKey = (workspaceId,slot) => workspaceKey(workspaceId,PREFIX + 'meta:' + slot);
const dataKey = (workspaceId,slot) => workspaceKey(workspaceId,PREFIX + 'data:' + slot);
const hash = (bytes, algorithm='sha256') => createHash(algorithm).update(bytes).digest('hex');
const validId = id => typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);
// Both metadata and original bytes expire at the same time. Never overwrite
// an occupied position. Stage using a short TTL before atomic promotion.
const SAVE = `
local incoming = cjson.decode(ARGV[3])
for i=4,#KEYS do
  local existing = redis.call('GET',KEYS[i])
  if existing and cjson.decode(existing).id == incoming.id then return i-2 end
end
if redis.call('EXISTS', KEYS[1], KEYS[2]) ~= 0 then return 0 end
local bytes = redis.call('GET', KEYS[3])
if not bytes or redis.sha1hex(bytes) ~= ARGV[1] then return -1 end
redis.call('RENAME', KEYS[3], KEYS[2])
redis.call('PEXPIREAT', KEYS[2], ARGV[2])
redis.call('SET', KEYS[1], ARGV[3], 'PXAT', ARGV[2])
return 1`;
const READ = `
local meta = redis.call('GET', KEYS[1])
if not meta or cjson.decode(meta).id ~= ARGV[1] then return {false, false} end
local bytes = redis.call('GET', KEYS[2])
if not bytes then return {false, false} end
return {meta, bytes}`;
const DELETE = `
local meta = redis.call('GET', KEYS[1])
if not meta or cjson.decode(meta).id ~= ARGV[1] then return 0 end
redis.call('DEL', KEYS[1], KEYS[2])
return 1`;
function cleanName(name) {
  if (typeof name !== 'string') return null;
  // Retain Unicode filenames, but never path separators, control or bidi characters.
  const clean = Array.from(name.toWellFormed().normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069/\\]/gu, '_').trim()).slice(0,120).join('');
  return clean && clean !== '.' && clean !== '..' ? clean : null;
}
function parseMeta(raw,slot){
  if(raw==null)return null;
  const m=JSON.parse(raw);
  if(!validId(m?.id)||typeof m.name!=='string'||cleanName(m.name)!==m.name||!Number.isInteger(m.bytes)||m.bytes<1||m.bytes>MAX_FILE_BYTES||!Number.isSafeInteger(m.expiresAt)||!Number.isSafeInteger(m.updatedAt)||!/^[a-f0-9]{64}$/.test(m.digest))throw Error('Invalid stored file metadata');
  return m.expiresAt>Date.now()?{...m,slot}:null;
}
function publicMeta(m){const {digest,...visible}=m;return visible;}
function parseUpload(body){
  const name=cleanName(body?.name), encoded=body?.data;
  if(!name||typeof encoded!=='string'||encoded.length>4*Math.ceil(MAX_FILE_BYTES/3)||encoded.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))return null;
  const bytes=Buffer.from(encoded,'base64');
  if(!bytes.length||bytes.length>MAX_FILE_BYTES||bytes.toString('base64')!==encoded)return null;
  return {name,bytes};
}
export async function handleFileVault(workspaceId,req,res,body,sessionExpiresAt,{redisCommand,stageImage,reply}){
  if(req.method==='GET'&&req.query?.slot==='list'){
    const rows=await redisCommand(['MGET',...Array.from({length:MAX_FILES},(_,i)=>metaKey(workspaceId,i+1))]);
    if(!Array.isArray(rows)||rows.length!==MAX_FILES)throw Error('Invalid file list');
    const files=rows.map((r,i)=>parseMeta(r,i+1)).filter(Boolean).map(publicMeta);
    return reply(res,200,{files,maxFiles:MAX_FILES,maxFileBytes:MAX_FILE_BYTES,sessionExpiresAt});
  }
  const slot=Number(req.query?.slot);
  if(Array.isArray(req.query?.slot)||!Number.isInteger(slot)||slot<1||slot>MAX_FILES)return reply(res,400,{error:'Choose a file slot from 1 to 5.'});
  const keys=[metaKey(workspaceId,slot),dataKey(workspaceId,slot)];
  if(req.method==='PUT'){
    const upload=parseUpload(body);
    if(!upload)return reply(res,400,{error:'Choose a non-empty file up to 3 MB with a valid filename.'});
    const updatedAt=Date.now(),expiresAt=updatedAt+TTL;
    if(body.uploadId!==undefined&&!validId(body.uploadId))return reply(res,400,{error:'Invalid upload ID.'});
    const meta={id:body.uploadId||randomUUID(),name:upload.name,bytes:upload.bytes.length,updatedAt,expiresAt,digest:hash(upload.bytes)};
    const stage=workspaceKey(workspaceId,PREFIX+'stage:'+randomUUID());
    let saved;
    try {
      await stageImage(stage,upload.bytes);
      saved=await redisCommand(['EVAL',SAVE,'8',...keys,stage,...Array.from({length:MAX_FILES},(_,i)=>metaKey(workspaceId,i+1)),hash(upload.bytes,'sha1'),String(expiresAt),JSON.stringify(meta)]);
    } finally {
      if(Number(saved)!==1)try{await redisCommand(['DEL',stage]);}catch{/* staging expires after two minutes */}
    }
    if(Number(saved)>=2&&Number(saved)<=MAX_FILES+1){
      const existingSlot=Number(saved)-1;
      const rows=await redisCommand(['MGET',metaKey(workspaceId,existingSlot)]);
      const existing=parseMeta(rows[0],existingSlot);
      if(!existing||existing.id!==meta.id||existing.digest!==meta.digest||existing.name!==meta.name)return reply(res,409,{error:'Upload ID conflicts with an existing file. Refresh before retrying.'});
      return reply(res,200,{file:publicMeta(existing),sessionExpiresAt});
    }
    if(Number(saved)===0)return reply(res,409,{error:'This slot is occupied. Refresh before uploading again.'});
    if(Number(saved)!==1)throw Error('File staging failed');
    return reply(res,201,{file:publicMeta({...meta,slot}),sessionExpiresAt});
  }
  const id=req.method==='GET'?req.query?.id:body?.id;
  if(!validId(id))return reply(res,400,{error:'Refresh the file list first.'});
  if(req.method==='DELETE'){
    const result=await redisCommand(['EVAL',DELETE,'2',...keys,id]);
    return Number(result)===1?reply(res,200,{deleted:true,sessionExpiresAt}):reply(res,409,{error:'This file changed or expired. Refresh the file list.'});
  }
  if(req.method!=='GET')return reply(res,405,{error:'Unsupported file operation.'});
  const result=await redisCommand(['EVAL',READ,'2',...keys,id],true);
  if(!Array.isArray(result)||result.length!==2)throw Error('Invalid file response');
  if(!result[0]||!result[1])return reply(res,404,{error:'File no longer available. Refresh the list.'});
  const meta=parseMeta(Buffer.from(result[0],'base64').toString('utf8'),slot);
  const bytes=result[1]==='OK'&&meta?.bytes===2&&hash(Buffer.from('OK'))===meta.digest?Buffer.from('OK'):Buffer.from(result[1],'base64');
  if(!meta||meta.id!==id)return reply(res,404,{error:'File expired. Refresh the list.'});
  if(bytes.length!==meta.bytes||hash(bytes)!==meta.digest)throw Error('File integrity check failed');
  // Never render uploaded HTML/SVG/PDF/etc inline or trust its claimed MIME type.
  res.setHeader('Cache-Control','no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma','no-cache');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Type','application/octet-stream');
  res.setHeader('Content-Disposition',"attachment; filename=\"download\"; filename*=UTF-8''"+encodeURIComponent(meta.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase()));
  res.setHeader('Content-Length',String(bytes.length));
  return res.status(200).send(bytes);
}
