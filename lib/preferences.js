// Only small, non-content workspace preferences are stored here.
// Separate fields let changes to different slots merge across devices.
import { workspaceKey } from './workspace-keys.js';
const pages = new Set(['vault','screenshots','files','chat','compare','usage','last']);
const fields = ['openingPage', ...['code','screenshots'].flatMap(kind=>Array.from({length:5},(_,i)=>kind+(i+1)))];
const defaults = Object.fromEntries(fields.map(field=>[field,field==='openingPage'?'vault':'']));
function normalize(field,value){
  if(typeof value!=='string')return null;
  if(field==='openingPage')return pages.has(value)?value:null;
  if(value.length>32||/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value))return null;
  return value.trim();
}
export async function handlePreferences(workspaceId,req,res,body,{redisCommand,reply}){
  const key=workspaceKey(workspaceId,'orbit:workspace-preferences:v1');
  if(req.method!=='GET'&&req.method!=='PUT')return reply(res,405,{error:'Unsupported preferences method.'});
  if(req.method==='PUT'){
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==1||!body.changes||typeof body.changes!=='object'||Array.isArray(body.changes))return reply(res,400,{error:'Invalid preferences update.'});
    const entries=Object.entries(body.changes);
    if(!entries.length||entries.length>fields.length||entries.some(([field,value])=>!fields.includes(field)||normalize(field,value)===null))return reply(res,400,{error:'Invalid opening page or slot name (maximum 32 characters).'});
    // Atomic partial write; never rename or delete any vault record.
    const changed=await redisCommand(['HSET',key,...entries.flatMap(([field,value])=>[field,normalize(field,value)])]);
    if(!Number.isInteger(changed)||changed<0)throw Error('Invalid preferences write result');
  }
  const values=await redisCommand(['HMGET',key,...fields]);
  if(!Array.isArray(values)||values.length!==fields.length)throw Error('Invalid preferences read result');
  const preferences={...defaults};
  fields.forEach((field,index)=>{const value=normalize(field,values[index]);if(value!==null)preferences[field]=value;});
  return reply(res,200,{preferences});
}
