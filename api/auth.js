import vault from './vault.js';
import {workspacePassword,sessionExpiration} from '../lib/session.js';
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store, private');
 if(req.method==='POST')return vault(req,res);
 if(req.method!=='GET')return res.status(405).json({error:'Unsupported method.'});
 if(!workspacePassword())return res.status(503).json({error:'Configure APP_PASSWORD or VAULT_PASSWORD.'});
 const sessionExpiresAt=sessionExpiration(req);
 if(!sessionExpiresAt)return res.status(401).json({error:'Sign in to Orbit.'});
 return res.status(200).json({success:true,sessionExpiresAt,geminiConfigured:!!process.env.GEMINI_API_KEY});
}
