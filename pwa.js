// Installable app shell; do not cache API calls or private Vault/chat content.
(() => {
  if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).catch(()=>{});
  const button=document.getElementById('installOrbit');if(!button)return;
  let prompt=null;
  const installed=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
  if(!installed()&&/iPhone|iPad|iPod/.test(navigator.userAgent)){button.hidden=false;button.onclick=()=>alert('Open Orbit in Safari. Tap Share, then Add to Home Screen. Choose Open as Web App if offered.');}
  window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();prompt=event;if(!installed())button.hidden=false;button.onclick=async()=>{if(!prompt)return;try{await prompt.prompt();await prompt.userChoice;}finally{prompt=null;button.hidden=true;}};});
  window.addEventListener('appinstalled',()=>{button.hidden=true;prompt=null;});
})();
