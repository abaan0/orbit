import {createHash,createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
export const SESSION_SECONDS=8*60*60;
const COOKIE='__Secure-orbit_session';
const digest=s=>createHash('sha256').update(s).digest('hex');
export const workspacePassword=()=>process.env.VAULT_PASSWORD||process.env.APP_PASSWORD;
export function sameSecret(a,b){return typeof a==='string'&&typeof b==='string'&&!!b&&timingSafeEqual(Buffer.from(digest(a),'hex'),Buffer.from(digest(b),'hex'));}
function sign(value,password){return createHmac('sha256',process.env.VAULT_SESSION_SECRET||password).update('orbit-session-v2:'+digest(password)+':'+value).digest('hex');}
function setCookie(res,value,age){res.setHeader('Set-Cookie',`${COOKIE}=${value}; Path=/api; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`);}
export function issueSession(res,password){const expiry=Math.floor(Date.now()/1000)+SESSION_SECONDS;const value=`${expiry}.${randomUUID()}`;setCookie(res,`${value}.${sign(value,password)}`,SESSION_SECONDS);return expiry*1000;}
export function clearSession(res){setCookie(res,'',0);}
export function sessionExpiration(req,password=workspacePassword()){
 if(!password)return 0;
 const value=String(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
 if(!value)return 0;const parts=value.split('.');
 if(parts.length!==3||!/^\d{1,12}$/.test(parts[0])||!(/^[a-f0-9-]{36}$/).test(parts[1])||!(/^[a-f0-9]{64}$/).test(parts[2]))return 0;
 const expiry=Number(parts[0]);return expiry>Math.floor(Date.now()/1000)&&sameSecret(parts[2],sign(parts[0]+'.'+parts[1],password))?expiry*1000:0;
}
