import {workspaceUsers} from '../lib/session.js';
export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Only GET is supported.' });
  const configured = Boolean(workspaceUsers());
  return res.status(configured ? 200 : 503).json({
    server: configured ? 'ready' : 'setup_required',
    geminiKeyConfigured: Boolean(process.env.GEMINI_API_KEY),
    websitePasswordConfigured: Boolean(workspaceUsers()),
    note: 'This checks configuration, not connectivity to Gemini.'
  });
}
