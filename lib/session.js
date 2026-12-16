import {createHash,createHmac,randomUUID,timingSafeEqual} from 'node:crypto';

export const SESSION_SECONDS=8*60*60;
// A different cookie and signing domain intentionally invalidate every v2.5 session.
const COOKIE='__Secure-orbit_session_v3';
const digest=s=>createHash('sha256').update(s).digest('hex');

export function sameSecret(a,b){
  return typeof a==='string'&&typeof b==='string'&&!!b&&
    timingSafeEqual(Buffer.from(digest(a),'hex'),Buffer.from(digest(b),'hex'));
}

// Never fall back to the former shared password. Missing/duplicate settings fail closed.
// The colleague may be omitted to run in owner-only mode while validating deployment.
export function workspaceUsers(){
  const owner=process.env.ORBIT_OWNER_PASSWORD;
  const colleague=process.env.ORBIT_COLLEAGUE_PASSWORD;
  const secret=process.env.ORBIT_SESSION_SECRET;
  if(typeof owner!=='string'||owner.length<16||owner.length>1024||
     typeof secret!=='string'||secret.length<32||sameSecret(owner,secret))return null;
  if(colleague!==undefined&&(!colleague||colleague.length<8||colleague.length>1024||
     sameSecret(owner,colleague)||sameSecret(secret,colleague)))return null;
  return {owner, ...(colleague!==undefined?{colleague}:{}), secret};
}
export function authenticatePassword(password,users=workspaceUsers()){
  if(!users||typeof password!=='string'||password.length>1024)return null;
  // Evaluate both comparisons before returning. Usernames are not accepted from clients.
  const owner=sameSecret(password,users.owner);
  const colleague=sameSecret(password,users.colleague);
  return owner?'owner':colleague?'colleague':null;
}
function sign(value,userId,users){
  return createHmac('sha256',users.secret)
    .update('orbit-session-v3:'+digest(users[userId])+':'+value).digest('hex');
}
function setCookie(res,value,age){
  res.setHeader('Set-Cookie',`${COOKIE}=${value}; Path=/api; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`);
}
export function issueSession(res,userId,users=workspaceUsers()){
  if(!users||!['owner','colleague'].includes(userId)||!users[userId])throw Error('Invalid workspace');
  const expiry=Math.floor(Date.now()/1000)+SESSION_SECONDS;
  const value=`${userId}.${expiry}.${randomUUID()}`;
  setCookie(res,`${value}.${sign(value,userId,users)}`,SESSION_SECONDS);
  return expiry*1000;
}
export function clearSession(res){setCookie(res,'',0);}
export function workspaceSession(req,users=workspaceUsers()){
  if(!users)return null;
  const value=String(req.headers.cookie||'').split(';').map(s=>s.trim())
    .find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
  if(!value)return null;
  const parts=value.split('.');
  if(parts.length!==4||!['owner','colleague'].includes(parts[0])||
     !users[parts[0]]||!/^\d{1,12}$/.test(parts[1])||
     !/^[a-f0-9-]{36}$/.test(parts[2])||!(/^[a-f0-9]{64}$/).test(parts[3]))return null;
  const [userId,expiry]=parts;
  if(Number(expiry)<=Math.floor(Date.now()/1000)||
     !sameSecret(parts[3],sign(parts.slice(0,3).join('.'),userId,users)))return null;
  return {workspaceId:userId,sessionExpiresAt:Number(expiry)*1000};
}
export function sessionExpiration(req){return workspaceSession(req)?.sessionExpiresAt||0;}
// The cookie is authoritative; this header only prevents a stale tab from
// accidentally operating under a different account after a browser login.
export function matchesWorkspace(req,session){
  return !!session&&req.headers['x-orbit-workspace']===session.workspaceId;
}
// Existing Copilot remains available to the owner; guests cannot submit an
// arbitrary previous interaction ID using the owner's Gemini credential.
export const geminiAvailable=workspaceId=>workspaceId==='owner'&&!!process.env.GEMINI_API_KEY;
