// Network-first (network-only) by design. Never store sensitive data in Cache Storage.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  if(event.request.mode!=='navigate'||event.request.method!=='GET')return;
  const url=new URL(event.request.url);if(url.origin!==self.location.origin||url.pathname.startsWith('/api/'))return;
  event.respondWith(fetch(event.request).catch(()=>new Response('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Orbit offline</title></head><body style="font-family:system-ui;background:#202020;color:#eee;padding:24px"><h1>Orbit is offline</h1><p>Reconnect to load the latest Vault and chat workspace.</p><button onclick="location.reload()">Retry</button></body></html>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})));
});
