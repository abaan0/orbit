import { handlePreferences } from '../lib/preferences.js';
import { handleFileVault } from '../lib/file-vault.js';
import { createHash, randomUUID } from 'node:crypto';
import { workspaceUsers, authenticatePassword, workspaceSession, matchesWorkspace, issueSession, clearSession, geminiAvailable } from '../lib/session.js';
import { workspaceKey } from '../lib/workspace-keys.js';

// V1.1: unchanged Redis slot keys, atomic compare-and-swap, short-lived vault session.
const MAX_CHARS = 800_000;
const MAX_BYTES = 3_500_000;
const MAX_JSON_BYTES = 4_000_000;
const KEY_PREFIX = 'orbit:shared-code-vault:v1:';
const MAX_SLOT = 5;
const IMAGE_PREFIX = 'orbit:shared-screenshot-vault:v1:';
const MAX_IMAGE_BYTES = 2_500_000;
const MAX_IMAGES = 10;
const IMAGE_TTL_MS = 24 * 60 * 60 * 1000;
const imageMetaKey = (workspaceId,slot) => workspaceKey(workspaceId,IMAGE_PREFIX + 'meta:' + slot);
const thumbKey = (workspaceId,slot,index) => workspaceKey(workspaceId,IMAGE_PREFIX+'thumb:'+slot+':'+index);
// Position 1 keeps the original V1.2/V1.3 key.
const imageKey = (workspaceId,slot,index) => workspaceKey(workspaceId,IMAGE_PREFIX + slot + (index === 1 ? '' : ':' + index));
const LOGIN_WINDOW = 300;
const LOGIN_LIMIT = 15;
const LOGIN_KEY = 'orbit:vault:login-limit:v1';
const MISSING_REVISION = 'empty';

// Compare a compact content revision inside Redis, with no full old-record round trip.
// Existing JSON records remain readable without migration.
const CAS_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if ARGV[1] == 'empty' then
  if current then return 0 end
else
  if not current or redis.sha1hex(current) ~= ARGV[2] then return 0 end
  local ok, draft = pcall(cjson.decode, current)
  if not ok or type(draft) ~= 'table' or type(draft.code) ~= 'string' then return -1 end
end
if ARGV[3] == 'delete' then
  redis.call('DEL', KEYS[1])
else
  redis.call('SET', KEYS[1], ARGV[4])
end
return 1`;
// Metadata contains only random revision tokens and expiration times (no images).
// Migrate legacy screenshots once per slot; the original key and bytes stay unchanged.
// A list request thereafter reads only this small hash, not the image records.
const IMAGE_READ_SCRIPT = `
local now = tonumber(ARGV[1])
local lifetime = tonumber(ARGV[2])
local meta = KEYS[1]
if redis.call('HGET', meta, 'initialized') ~= '1' then
  for i = 2, 11 do
    local raw = redis.call('GET', KEYS[i])
    if raw then
      local header = raw
      if string.sub(raw, 1, 7) == 'ORBIT2:' then
        local boundary = string.find(raw, '\\n', 8, true)
        header = boundary and string.sub(raw, 8, boundary-1) or ''
      end
      local ok, obj = pcall(cjson.decode, header)
      local created = now
      if ok and type(obj) == 'table' then
        local t = tonumber(obj.updatedAt)
        if t and t > 0 and t <= now then created = t end
      end
      local expires = math.floor(created + lifetime)
      if expires <= now then
        redis.call('DEL', KEYS[i])
        redis.call('HDEL', meta, tostring(i-1))
      else
        redis.call('PEXPIREAT', KEYS[i], expires)
        redis.call('HSET', meta, tostring(i-1), cjson.encode({token=redis.sha1hex(raw),expiresAt=expires}))
      end
    end
  end
  redis.call('HSET', meta, 'initialized', '1')
end
if ARGV[3] == 'list' then
  local previews = {}
  for i = 12, 21 do previews[i-11] = redis.call('GET', KEYS[i]) or false end
  return {redis.call('HGETALL', meta), previews}
end
local idx = tonumber(ARGV[3])
local raw = redis.call('GET', KEYS[idx+1])
local entry = redis.call('HGET', meta, tostring(idx))
return {raw or false, entry or false}`;
// One request for all five slots. Never return image bodies, only metadata and encoded record lengths.
const IMAGE_SUMMARY_SCRIPT = `
local now = tonumber(ARGV[1])
local lifetime = tonumber(ARGV[2])
local function scanSlot(KEYS)
local meta = KEYS[1]
if redis.call('HGET', meta, 'initialized') ~= '1' then
  for i = 2, #KEYS do
    local raw = redis.call('GET', KEYS[i])
    if raw then
      local header = raw
      if string.sub(raw, 1, 7) == 'ORBIT2:' then
        local boundary = string.find(raw, '\\n', 8, true)
        header = boundary and string.sub(raw, 8, boundary-1) or ''
      end
      local ok, obj = pcall(cjson.decode, header)
      local created = now
      if ok and type(obj) == 'table' then
        local t = tonumber(obj.updatedAt)
        if t and t > 0 and t <= now then created = t end
      end
      local expires = math.floor(created + lifetime)
      if expires <= now then
        redis.call('DEL', KEYS[i])
        redis.call('HDEL', meta, tostring(i-1))
      else
        redis.call('PEXPIREAT', KEYS[i], expires)
        redis.call('HSET', meta, tostring(i-1), cjson.encode({token=redis.sha1hex(raw),expiresAt=expires}))
      end
    end
  end
  redis.call('HSET', meta, 'initialized', '1')
end
  local result = {}
  local bytes = 0
  local fields = redis.call('HGETALL', meta)
  for i = 1, #fields, 2 do
    local idx = tonumber(fields[i])
    if idx and idx >= 1 and idx <= 10 and idx == math.floor(idx) then
      local entry = fields[i+1]
      local ok, info = pcall(cjson.decode, entry)
      if ok and type(info) == 'table' and tonumber(info.expiresAt) and tonumber(info.expiresAt) > now then
        local length = redis.call('STRLEN', KEYS[idx+1])
        if length > 0 then
          table.insert(result, {idx, entry, length})
          bytes = bytes + length
        end
      end
    end
  end
  return {result, bytes}
end
local out = {}
for slot = 1, 5 do
  local group = {}
  for i = 1, 11 do group[i] = KEYS[(slot-1)*11+i] end
  out[slot] = scanSlot(group)
end
local textCount = 0
local textBytes = 0
for i = 56, 60 do
  local length = redis.call('STRLEN', KEYS[i])
  if length > 0 then textCount = textCount + 1; textBytes = textBytes + length end
end
return {out, textCount, textBytes}`;
// The staging key holds binary bytes for at most two minutes. Compare the exact
// current value by digest, then atomically promote the verified staged record.
const IMAGE_CAS_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if ARGV[1] == 'empty' then
  if current then return 0 end
else
  if not current or redis.sha1hex(current) ~= ARGV[2] then return 0 end
end
if ARGV[3] == 'delete' then
  redis.call('DEL', KEYS[1])
  redis.call('HDEL', KEYS[2], ARGV[5])
  redis.call('DEL', KEYS[4])
else
  local staged = redis.call('GET', KEYS[3])
  if not staged or redis.sha1hex(staged) ~= ARGV[4] then return -1 end
  redis.call('RENAME', KEYS[3], KEYS[1])
  redis.call('PEXPIREAT', KEYS[1], ARGV[6])
  redis.call('HSET', KEYS[2], ARGV[5], ARGV[7])
  if ARGV[8] ~= '' then
    redis.call('SET', KEYS[4], ARGV[8])
    redis.call('PEXPIREAT', KEYS[4], ARGV[6])
  else redis.call('DEL', KEYS[4]) end
end
return 1`;
// Delete an entire screenshot slot atomically, only if its visible contents match.
// Compare metadata tokens without loading any image bodies into the API response.
const IMAGE_CLEAR_SCRIPT = `
local meta = KEYS[1]
if redis.call('HGET', meta, 'initialized') ~= '1' then return -1 end
local expected = cjson.decode(ARGV[1])
local count = 0
for i = 2, 11 do
  local idx = tostring(i-1)
  local exists = redis.call('EXISTS', KEYS[i]) == 1
  if exists then
    local raw = redis.call('HGET', meta, idx)
    if not raw then return -1 end
    local ok, entry = pcall(cjson.decode, raw)
    if not ok or type(entry) ~= 'table' or type(entry.token) ~= 'string' or expected[idx] ~= entry.token then return -1 end
    count = count + 1
  elseif expected[idx] ~= nil then
    return -1
  end
end
for i = 2, 11 do
  redis.call('DEL', KEYS[i])
  redis.call('HDEL', meta, tostring(i-1))
  redis.call('DEL', KEYS[i+10])
end
return count`;
const CODE_LIST_SCRIPT = `
local out = {}
for i,key in ipairs(KEYS) do
  local raw = redis.call('GET',key)
  if not raw then table.insert(out,{'',0,0})
  else
    local ok,record = pcall(cjson.decode,raw)
    if not ok or type(record) ~= 'table' or type(record.code) ~= 'string' then return redis.error_reply('Invalid code record') end
    table.insert(out,{type(record.title)=='string' and record.title or '',math.floor(tonumber(record.updatedAt) or 0),1})
  end
end
return out`;
const LOGIN_SCRIPT = `
local count = tonumber(redis.call('GET', KEYS[1]) or '0')
if count >= tonumber(ARGV[1]) then return 0 end
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2])) end
return 1`;

function reply(res, status, body) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(status).json(body);
}
const digest = text => createHash('sha256').update(text).digest('hex');
const revisionOf = raw => raw == null ? MISSING_REVISION : digest(raw);
const validRevision = r => typeof r === 'string' && (r === MISSING_REVISION || /^[a-f0-9]{64}$/.test(r));
function credentials() {
  return { url: process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN };
}
async function redisCommand(command, binaryResponse = false) {
  const { url, token } = credentials();
  const body = JSON.stringify(command);
  if (Buffer.byteLength(body, 'utf8') > 9_500_000) {
    const error = new Error('Redis request is too large.'); error.httpStatus = 413; throw error;
  }
  const response = await fetch(url, { method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(binaryResponse ? {'Upstash-Encoding':'base64'} : {}) },
    body, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('Redis request failed');
  const result = await response.json();
  if (result.error || !Object.hasOwn(result, 'result')) throw new Error('Redis command failed');
  return result.result;
}
// Upstash REST accepts raw binary request bodies in URL-command form.
// SET with EX ensures an interrupted write never leaves a permanent staging key.
async function stageImage(key, bytes) {
  const {url,token}=credentials();
  const response=await fetch(`${url.replace(/\/+$/, '')}/set/${encodeURIComponent(key)}?EX=120`, {
    method:'POST', headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/octet-stream'},
    body:bytes, signal:AbortSignal.timeout(15000)
  });
  if(!response.ok)throw Error('Binary staging request failed');
  const result=await response.json();
  if(result.error||result.result!=='OK')throw Error('Binary staging rejected');
}
const sha1 = bytes => createHash('sha1').update(bytes).digest('hex');
// Small UTF-8 header followed by the exact original image bytes. No Base64 at rest.
function packImage(record) {
  const {data,...header}=record;
  const [prefix,encoded]=data.split(',');
  const metadata=JSON.stringify({...header,mime:prefix.slice(5,-7)});
  return Buffer.concat([Buffer.from('ORBIT2:'+metadata+'\n','utf8'),Buffer.from(encoded,'base64')]);
}
function unpackImage(raw) {
  if(raw.subarray(0,7).toString('ascii')!=='ORBIT2:')return JSON.parse(raw.toString('utf8'));
  const boundary=raw.indexOf(10,7);
  if(boundary<7||boundary>2048)throw Error('Invalid binary image header');
  const header=JSON.parse(raw.subarray(7,boundary).toString('utf8'));
  const bytes=raw.subarray(boundary+1);
  if(!['image/png','image/jpeg','image/webp'].includes(header.mime)||header.bytes!==bytes.length)throw Error('Invalid binary image record');
  return {...header,data:`data:${header.mime};base64,${bytes.toString('base64')}`};
}
function parseBody(req) {
  if (typeof req.body !== 'string') return req.body;
  try { return JSON.parse(req.body); } catch { return null; }
}
function parseDraft(raw) {
  if (raw == null) return { title: '', code: '', updatedAt: null };
  if (typeof raw !== 'string') throw new Error('Invalid saved record');
  const value = JSON.parse(raw);
  if (typeof value?.code !== 'string') throw new Error('Invalid saved record');
  return { title: typeof value.title === 'string' ? value.title : '', code: value.code,
    updatedAt: Number(value.updatedAt) || null };
}

// Image slots use different Redis keys and share the existing authenticated session.
function parseImage(value) {
  if (typeof value?.data !== 'string' || typeof value?.name !== 'string' || !value.name.trim() || value.name.length > 120 || value.data.length > 3_333_400) return null;
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value.data);
  if (!match || match[2].length % 4 !== 0) return null;
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES || bytes.toString('base64') !== match[2]) return null;
  const png = bytes.length >= 24 && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && bytes.toString('ascii',12,16) === 'IHDR';
  const jpeg = bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 && bytes[bytes.length-2] === 255 && bytes[bytes.length-1] === 217;
  const webp = bytes.length >= 16 && bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP';
  if (!(match[1] === 'png' ? png : match[1] === 'jpeg' ? jpeg : webp)) return null;
  const stem = value.name.replace(/[^a-zA-Z0-9._ -]/g,'_').replace(/\.[^.]*$/,'').slice(0,100).trim() || 'screenshot';
  return {name:stem+'.'+(match[1]==='jpeg'?'jpg':match[1]), data:value.data, bytes:bytes.length};
}
function validThumbnail(value){
  if(typeof value!=='string'||value.length>48000||!value.startsWith('data:image/jpeg;base64,'))return false;
  return !!parseImage({name:'preview.jpg',data:value});
}
function imageMetadata(value) {
  if (typeof value !== 'string') return null;
  const m = JSON.parse(value);
  if (typeof m?.token !== 'string' || !/^[a-f0-9-]{36,64}$/.test(m.token) || !Number.isSafeInteger(m.expiresAt)) throw Error('Invalid image metadata');
  return m;
}
async function imageRead(workspaceId, slot, index) {
  const keys = [imageMetaKey(workspaceId,slot), ...Array.from({length:MAX_IMAGES}, (_,i)=>imageKey(workspaceId,slot,i+1)), ...(index==='list'?Array.from({length:MAX_IMAGES},(_,i)=>thumbKey(workspaceId,slot,i+1)):[])];
  const values=await redisCommand(['EVAL',IMAGE_READ_SCRIPT,String(keys.length),...keys,String(Date.now()),String(IMAGE_TTL_MS),String(index)],index!=='list');
  if(index==='list')return values;
  if(!Array.isArray(values)||values.length!==2)throw Error('Invalid image read');
  const decode=value=>value==null||value===false?null:Buffer.from(value,'base64');
  return [decode(values[0]),decode(values[1])?.toString('utf8')??null];
}
async function imageSummary(workspaceId,res, sessionExpiresAt) {
  const started = Date.now();
  const keys = Array.from({length:MAX_SLOT},(_,i)=>[imageMetaKey(workspaceId,i+1),...Array.from({length:MAX_IMAGES},(_,j)=>imageKey(workspaceId,i+1,j+1))]).flat();
  keys.push(...Array.from({length:MAX_SLOT},(_,i)=>workspaceKey(workspaceId,KEY_PREFIX+(i+1))));
  const result = await redisCommand(['EVAL',IMAGE_SUMMARY_SCRIPT,String(keys.length),...keys,String(Date.now()),String(IMAGE_TTL_MS)]);
  if (!Array.isArray(result) || result.length!==3 || !Number.isSafeInteger(result[1]) || result[1]<0 || result[1]>MAX_SLOT || !Number.isSafeInteger(result[2]) || result[2]<0) throw Error('Invalid usage summary');
  const [rows,textCount,textBytes] = result;
  if (!Array.isArray(rows) || rows.length !== MAX_SLOT) throw Error('Invalid image summary');
  const slots = rows.map((row,i)=>{
    if (!Array.isArray(row) || !Array.isArray(row[0]) || !Number.isSafeInteger(row[1]) || row[1]<0 || row[0].length>MAX_IMAGES) throw Error('Invalid summary row');
    const entries = row[0].map(item=>{
      if (!Array.isArray(item) || !Number.isInteger(item[0]) || item[0]<1 || item[0]>MAX_IMAGES || !Number.isSafeInteger(item[2]) || item[2]<1) throw Error('Invalid summary entry');
      const meta = imageMetadata(item[1]);
      if (!meta) throw Error('Missing image metadata');
      return {index:item[0],...meta,storedBytes:item[2]};
    }).filter(e=>e.expiresAt>Date.now());
    if (new Set(entries.map(e=>e.index)).size !== entries.length) throw Error('Duplicate summary entry');
    return {slot:i+1,count:entries.length,storedBytes:entries.reduce((n,e)=>n+e.storedBytes,0),entries};
  });
  for (const s of slots) s.entries.sort((a,b)=>a.index-b.index);
  return reply(res,200,{slots,totalCount:slots.reduce((n,s)=>n+s.count,0),storedBytes:slots.reduce((n,s)=>n+s.storedBytes,0),textCount,textBytes,redis:'online',geminiConfigured:geminiAvailable(workspaceId),redisRoundTripMs:Date.now()-started,checkedAt:Date.now(),sessionExpiresAt});
}
async function imageSlot(workspaceId,req, res, slot, body) {
  if (req.query?.index === 'all') {
    if (req.method !== 'DELETE') return reply(res,405,{error:'Bulk clear only supports DELETE.'});
    const entries = body?.entries;
    if (!Array.isArray(entries) || entries.length < 1 || entries.length > MAX_IMAGES || entries.some(e=>!Number.isInteger(e?.index) || e.index<1 || e.index>MAX_IMAGES || typeof e.token!=='string' || !/^[a-f0-9-]{36,64}$/.test(e.token)) || new Set(entries.map(e=>e.index)).size!==entries.length) {
      return reply(res,400,{error:'Load the slot before deleting all screenshots.'});
    }
    const expected=Object.fromEntries(entries.map(e=>[String(e.index),e.token]));
    const keys=[imageMetaKey(workspaceId,slot),...Array.from({length:MAX_IMAGES},(_,i)=>imageKey(workspaceId,slot,i+1)),...Array.from({length:MAX_IMAGES},(_,i)=>thumbKey(workspaceId,slot,i+1))];
    const count=await redisCommand(['EVAL',IMAGE_CLEAR_SCRIPT,String(keys.length),...keys,JSON.stringify(expected)]);
    if (count === -1) return reply(res,409,{error:'This slot changed on another device or an image expired. Load latest and confirm again.'});
    if (count !== entries.length) throw Error('Unexpected bulk delete result');
    return reply(res,200,{slot,deleted:true,count});
  }
  if (req.query?.index === 'list') {
    if (req.method !== 'GET') return reply(res,405,{error:'List is read-only.'});
    const [fields,previews] = await imageRead(workspaceId,slot,'list');
    if (!Array.isArray(previews)||previews.length!==MAX_IMAGES||!Array.isArray(fields) || fields.length % 2) throw Error('Invalid image list');
    const entries = [];
    const now = Date.now();
    for (let i=0;i<fields.length;i+=2) {
      const index = Number(fields[i]);
      if (!Number.isInteger(index) || index<1 || index>MAX_IMAGES) continue;
      const m = imageMetadata(fields[i+1]);
      if (m && m.expiresAt>now) {
        let thumbnail=null,details={};
        try {
          const preview=JSON.parse(previews[index-1]);
          if(preview?.token===m.token){
            if(validThumbnail(preview.data))thumbnail=preview.data;
            if(typeof preview.name==='string'&&Number.isSafeInteger(preview.bytes)&&preview.bytes>0&&Number.isSafeInteger(preview.storedBytes)&&validRevision(preview.revision))details={name:preview.name,bytes:preview.bytes,storedBytes:preview.storedBytes,revision:preview.revision,uploadId:preview.uploadId};
          }
        }catch{}
        entries.push({index,...m,...details,thumbnail});
      }
    }
    entries.sort((a,b)=>a.index-b.index);
    return reply(res,200,{slot,indices:entries.map(e=>e.index),entries});
  }
  const index = req.query?.index === undefined ? 1 : Number(req.query.index);
  if (!Number.isInteger(index) || index < 1 || index > MAX_IMAGES || Array.isArray(req.query?.index)) return reply(res,400,{error:'Choose an image from 1 to 10.'});
  const key = imageKey(workspaceId,slot,index);
  let image = null;
  if (req.method === 'PUT') {
    image = parseImage(body);
    if (!image) return reply(res,400,{error:'Choose a valid PNG, JPEG or WebP screenshot up to 2.5 MB.'});
  }
  if (req.method !== 'GET' && !validRevision(body?.revision)) return reply(res,428,{error:'Load the screenshot slot before changing it.'});
  const values = await imageRead(workspaceId,slot,index);
  if (!Array.isArray(values) || values.length!==2) throw Error('Invalid image read');
  const raw = values[0] || null;
  const meta = imageMetadata(values[1]);
  const revision = revisionOf(raw);
  let current = null;
  if (raw != null) {
    const record = unpackImage(raw), validated = parseImage(record);
    if (!validated || !meta) throw Error('Invalid saved image');
    if (meta.expiresAt > Date.now()) current = {...validated,updatedAt:Number(record.updatedAt)||null,uploadId:typeof record.uploadId==='string'?record.uploadId:null,expiresAt:meta.expiresAt,syncToken:meta.token,storedBytes:raw.length};
  }
  if (req.method === 'GET') return reply(res,200,{slot,index,image:current,revision:current?revision:MISSING_REVISION});
  if (revision !== body.revision) return reply(res,409,{error:'Screenshot changed on another device. Download your local selection before loading the latest version.'});
  const uploadId = typeof body?.uploadId === 'string' && /^[a-f0-9-]{36}$/.test(body.uploadId) ? body.uploadId : null;
  const updatedAt=Date.now(), expiresAt=updatedAt+IMAGE_TTL_MS;
  const record = image ? {...image,updatedAt,expiresAt,writeId:randomUUID(),uploadId} : null;
  const nextRaw = record ? packImage(record) : null;
  const nextMeta = record ? JSON.stringify({token:record.writeId,expiresAt}) : '';
  // Details and previews expire with the original; the persistent slot hash holds no filenames or images.
  const thumbnail=record?JSON.stringify({token:record.writeId,data:validThumbnail(body?.thumbnail)?body.thumbnail:null,name:record.name,bytes:record.bytes,storedBytes:nextRaw.length,revision:revisionOf(nextRaw),uploadId}):'';
  const stagingKey = workspaceKey(workspaceId,IMAGE_PREFIX+'stage:'+randomUUID());
  if(record)await stageImage(stagingKey,nextRaw);
  let changed;
  try {
    const keys=[key,imageMetaKey(workspaceId,slot),stagingKey,thumbKey(workspaceId,slot,index)];
    changed=await redisCommand(['EVAL',IMAGE_CAS_SCRIPT,String(keys.length),...keys,raw==null?'empty':'present',raw?sha1(raw):'',req.method==='DELETE'?'delete':'save',nextRaw?sha1(nextRaw):'',String(index),String(expiresAt),nextMeta,thumbnail]);
  } finally {
    // On a failed/ambiguous commit, the unique staging key is safe to delete.
    // If cleanup itself fails, the staging key has a two-minute TTL.
    if(record&&Number(changed)!==1)try{await redisCommand(['DEL',stagingKey]);}catch{}
  }
  if(Number(changed)===-1)throw Error('Binary staging verification failed');
  if (Number(changed) !== 1) return reply(res,409,{error:'Another device changed this screenshot. Your local selection was not cleared.'});
  if (!record) return reply(res,200,{slot,index,deleted:true,revision:MISSING_REVISION});
  return reply(res,200,{slot,index,saved:true,revision:revisionOf(nextRaw),name:record.name,bytes:record.bytes,updatedAt,expiresAt,syncToken:record.writeId,storedBytes:nextRaw.length});
}

export default async function handler(req, res) {
  if (!['GET', 'POST', 'PUT', 'DELETE'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST, PUT, DELETE');
    return reply(res, 405, { error: 'Unsupported method.' });
  }
  // Non-simple header prevents cross-origin browser requests from silently changing data.
  if (req.headers['x-vault-request'] !== '1') return reply(res, 403, { error: 'Refresh the Vault to use the latest version.' });
  const users = workspaceUsers();
  if (!users) return reply(res, 503, { error: 'Orbit workspace credentials are not configured correctly.' });
  const body = parseBody(req);
  if (req.method === 'POST' && body?.action === 'logout') {
    const session=workspaceSession(req,users);
    if(session&&!matchesWorkspace(req,session))return reply(res,401,{error:'Workspace changed. Sign in again.'});
    clearSession(res);
    return reply(res, 200, { locked: true });
  }
  const { url, token } = credentials();
  if (!url || !token || !/^https:\/\//i.test(url)) return reply(res, 503, { error: 'Vault storage not connected.' });
  try {
    if (req.method === 'POST') {
      if (body?.action !== 'login' || typeof body.password !== 'string' || body.password.length > 1024) {
        return reply(res, 400, { error: 'Invalid login request.' });
      }
      const allowed = await redisCommand(['EVAL', LOGIN_SCRIPT, '1', LOGIN_KEY, String(LOGIN_LIMIT), String(LOGIN_WINDOW)]);
      if (Number(allowed) !== 1) {
        res.setHeader('Retry-After', String(LOGIN_WINDOW));
        return reply(res, 429, { error: 'Too many Vault login attempts. Try again in a few minutes.' });
      }
      const workspaceId=authenticatePassword(body.password,users);
      if (!workspaceId) return reply(res, 401, { error: 'Incorrect Vault password.' });
      const sessionExpiresAt=issueSession(res,workspaceId,users);
      return reply(res, 200, { authenticated: true, success:true, workspaceId, sessionExpiresAt, geminiConfigured:geminiAvailable(workspaceId) });
    }
    const session=workspaceSession(req,users);
    if (!matchesWorkspace(req,session)) return reply(res, 401, { error: 'Vault session expired or workspace changed. Unlock again.' });
    const {workspaceId,sessionExpiresAt}=session;
    if (req.query?.kind === 'preferences') return await handlePreferences(workspaceId,req,res,body,{redisCommand,reply});
    if (req.query?.kind === 'file') return await handleFileVault(workspaceId,req,res,body,sessionExpiresAt,{redisCommand,stageImage,reply});
    if (req.query?.kind === 'code-list') {
      if(req.method!=='GET')return reply(res,405,{error:'Code slot list is read-only.'});
      const keys=Array.from({length:MAX_SLOT},(_,i)=>workspaceKey(workspaceId,KEY_PREFIX+(i+1)));
      const rows=await redisCommand(['EVAL',CODE_LIST_SCRIPT,String(keys.length),...keys]);
      if(!Array.isArray(rows)||rows.length!==MAX_SLOT)throw Error('Invalid code slot list');
      const slots=rows.map((row,i)=>{
        if(!Array.isArray(row)||row.length!==3||typeof row[0]!=='string'||!Number.isSafeInteger(row[1])||![0,1].includes(row[2]))throw Error('Invalid slot metadata');
        return {slot:i+1,title:row[0],updatedAt:row[1]||null,occupied:row[2]===1};
      });
      return reply(res,200,{slots,sessionExpiresAt});
    }
    if (req.query?.kind === 'summary') {
      if (req.method !== 'GET') return reply(res,405,{error:'Summary is read-only.'});
      return await imageSummary(workspaceId,res,sessionExpiresAt);
    }
    const slot = Number(req.query?.slot);
    if (!Number.isInteger(slot) || slot < 1 || slot > MAX_SLOT) return reply(res, 400, { error: `Select a slot from 1 to ${MAX_SLOT}.` });
    if (req.query?.kind === 'image') return await imageSlot(workspaceId,req,res,slot,body);
    if (req.query?.kind != null && req.query.kind !== 'text') return reply(res,400,{error:'Invalid slot type.'});
    const key = workspaceKey(workspaceId,KEY_PREFIX + slot);
    if (req.method === 'GET') {
      const raw = await redisCommand(['GET', key]);
      const draft = parseDraft(raw);
      return reply(res, 200, { slot, ...draft, revision: raw == null ? MISSING_REVISION : sha1(raw) });
    }
    if (typeof body?.revision !== 'string' || !/^(empty|[a-f0-9]{40})$/.test(body.revision)) return reply(res, 428, { error: 'Load the slot before changing it.' });
    let draft = null;
    let nextRaw = '';
    if (req.method === 'PUT') {
      if (typeof body.title !== 'string' || typeof body.code !== 'string') return reply(res, 400, { error: 'Title and code must be text.' });
      if (body.title.length > 100 || body.code.length > MAX_CHARS || Buffer.byteLength(body.code, 'utf8') > MAX_BYTES || (!body.title.trim() && !body.code.trim())) {
        return reply(res, 413, { error: 'Invalid or oversized draft. Limit: 800,000 characters and 3.5 MB of UTF-8 text.' });
      }
      draft = { title: body.title.trim() || `Draft ${slot}`, code: body.code, updatedAt: Date.now(), writeId: randomUUID() };
      nextRaw = JSON.stringify(draft);
      if (Buffer.byteLength(nextRaw, 'utf8') > MAX_JSON_BYTES) return reply(res, 413, { error: 'Encoded draft is too large. Split it into two slots.' });
    }
    const changed = await redisCommand(['EVAL', CAS_SCRIPT, '1', key, body.revision === MISSING_REVISION ? 'empty' : 'present', body.revision === MISSING_REVISION ? '' : body.revision, req.method === 'DELETE' ? 'delete' : 'save', nextRaw]);
    if (Number(changed) === -1) throw Error('Invalid saved draft');
    if (Number(changed) !== 1) return reply(res, 409, { error: 'Another device changed this slot. Your draft is still in the editor; load the latest version after saving a separate copy.' });
    if (req.method === 'DELETE') return reply(res, 200, { slot, deleted: true, revision: MISSING_REVISION });
    return reply(res, 200, { slot, saved: true, title: draft.title, updatedAt: draft.updatedAt, revision: sha1(nextRaw) });
  } catch (error) {
    // Never log code, credentials, Redis replies, or request headers.
    console.error('Vault operation failed', { method: req.method, type: error?.name || 'Error' });
    return reply(res, error.httpStatus === 413 ? 413 : 502, { error: error.httpStatus === 413 ? 'Encoded Redis request is too large. Split the draft into smaller slots.' : 'Vault storage request failed. Your local draft was not cleared. Check the connection and retry; if a save may have completed, verify the latest copy first.' });
  }
}
