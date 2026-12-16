import vault from './vault.js';
import {workspaceUsers,workspaceSession,geminiAvailable} from '../lib/session.js';
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store, private');
 if(req.method==='POST')return vault(req,res);
 if(req.method!=='GET')return res.status(405).json({error:'Unsupported method.'});
 if(!workspaceUsers())return res.status(503).json({error:'Configure Orbit workspace credentials.'});
 const session=workspaceSession(req);
 if(!session)return res.status(401).json({error:'Sign in to Orbit.'});
 return res.status(200).json({success:true,...session,geminiConfigured:geminiAvailable(session.workspaceId)});
}
