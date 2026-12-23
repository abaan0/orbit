// Orbit workspace shell: authenticated, same-origin views with stable top-level URL.
(() => {
  'use strict';
  if (window !== window.top || document.getElementById('orbitViewPanel')) return;
  const shell = document.getElementById('workspaceShell');
  if (!shell) return;
  const titles = {chat:'Copilot',vault:'Code Vault',screenshots:'Screenshot Vault',files:'File Vault',compare:'Code Compare',usage:'Health & usage',settings:'Settings'};
  const paths = {vault:'/vault.html',screenshots:'/screenshots.html'};
  const lockedTitle = 'Orbit';
  const frames = new Map();
  let current = 'chat';
  let started = false;
  const isLocked = () => document.body.hasAttribute('data-locked') || shell.hidden || shell.inert;
  const panel = document.createElement('section');
  panel.id = 'orbitViewPanel'; panel.hidden = true;
  panel.setAttribute('aria-label','Orbit workspace');
  const nav = document.createElement('nav'); nav.className = 'orbit-view-nav';
  nav.setAttribute('aria-label','Workspace views');
  const buttons = new Map();
  for (const [key,label] of Object.entries(titles)) {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
    button.title='Shortcut: G then '+({vault:1,screenshots:2,files:3,compare:4,usage:5,chat:6,settings:7})[key];
    button.addEventListener('click', () => show(key)); nav.append(button); buttons.set(key,button);
  }
  const lockButton=document.createElement('button');lockButton.type='button';lockButton.textContent='Lock';lockButton.addEventListener('click',()=>window.OrbitSession.lock());nav.append(lockButton);
  panel.append(nav); shell.after(panel);
  const filePanel = document.getElementById('orbitFileVault');
  if (filePanel) panel.append(filePanel);
  const settingsPanel = document.getElementById('orbitWorkspaceSettings');
  if (settingsPanel) panel.append(settingsPanel);
  document.getElementById('openWorkspaceSettings')?.addEventListener('click',()=>show('settings'));
  const mobileNav=document.createElement('nav');mobileNav.id='orbitMobileNav';mobileNav.hidden=true;
  mobileNav.setAttribute('aria-label','Mobile workspace navigation');
  const mobileButtons=new Map();
  for(const [key,label,icon] of [['vault','Code','⌘'],['screenshots','Screenshots','▧'],['files','Files','▱'],['more','More','•••']]){
    const button=document.createElement('button');button.type='button';
    const mark=document.createElement('span');mark.className='mobile-nav-icon';mark.textContent=icon;mark.setAttribute('aria-hidden','true');
    const glyphs={vault:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m9 9-3 3 3 3m6-6 3 3-3 3"/>',screenshots:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m21 16-5-5-10 10"/>',files:'<path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'};
    mark.innerHTML='<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+glyphs[key]+'</svg>';
    const caption=document.createElement('span');caption.textContent=label;button.append(mark);button.append(caption);
    if(key==='more'){button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls','orbitMobileMore');button.addEventListener('click',()=>toggleMore());}
    else button.addEventListener('click',()=>show(key));
    mobileNav.append(button);mobileButtons.set(key,button);
  }
  const moreBackdrop=document.createElement('button');moreBackdrop.type='button';moreBackdrop.id='orbitMoreBackdrop';moreBackdrop.hidden=true;moreBackdrop.setAttribute('aria-label','Close more navigation');moreBackdrop.addEventListener('click',()=>toggleMore(false,true));
  const more=document.createElement('section');more.id='orbitMobileMore';more.hidden=true;more.setAttribute('aria-label','More workspace tools');
  const moreTitle=document.createElement('strong');moreTitle.textContent='More tools';more.append(moreTitle);
  const moreButtons=new Map();
  for(const key of ['compare','usage','chat','settings']){
    const button=document.createElement('button');button.type='button';button.textContent=titles[key];button.addEventListener('click',()=>{show(key);mobileButtons.get('more').focus();});more.append(button);moreButtons.set(key,button);
  }
  const mobileLock=document.createElement('button');mobileLock.type='button';mobileLock.textContent='Lock workspace';mobileLock.addEventListener('click',()=>{toggleMore(false,true);window.OrbitSession.lock();});more.append(mobileLock);
  document.body.append(moreBackdrop);document.body.append(more);document.body.append(mobileNav);
  function toggleMore(open=more.hidden,restore=false){
    if(isLocked())open=false;
    more.hidden=!open;moreBackdrop.hidden=!open;mobileButtons.get('more').setAttribute('aria-expanded',String(open));
    if(open)moreButtons.get('compare').focus();
    else if(restore)mobileButtons.get('more').focus();
  }
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!more.hidden)toggleMore(false,true);});
  const comparePanel = document.getElementById('orbitCodeCompare');
  if (comparePanel) panel.append(comparePanel);
  document.getElementById('openCodeCompare')?.addEventListener('click', () => show('compare'));
  document.getElementById('openFileVault')?.addEventListener('click', () => show('files'));
  function route(anchor, base) {
    if (!anchor || anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self')) return null;
    let url; try { url = new URL(anchor.getAttribute('href'),base); } catch { return null; }
    if (url.origin !== location.origin || url.search) return null;
    if (url.pathname === '/' || url.pathname === '/index.html') return url.hash==='#settings'?'settings':url.hash==='#chat'||!url.hash?'chat':null;
    if (url.pathname === paths.vault && !url.hash) return 'vault';
    if (url.pathname === paths.screenshots) return url.hash === '#usage' ? 'usage' : url.hash ? null : 'screenshots';
    return null;
  }
  function intercept(event,base) {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || isLocked()) return;
    const view = route(event.target?.closest?.('a[href]'),base);
    if (!view) return;
    event.preventDefault(); show(view);
  }
  function refresh(frame, view, resumed) {
    if (!frame || frame.hidden) return;
    try {
      const doc = frame.contentDocument;
      if (!doc || doc.readyState !== 'complete') return;
      if (view === 'usage') {doc.documentElement.setAttribute('data-orbit-usage','');doc.getElementById('usage')?.scrollIntoView({block:'start'});doc.dispatchEvent(new Event('orbit:usage-open'));}
      else if(view==='screenshots')doc.documentElement.removeAttribute('data-orbit-usage');
      if (view === 'screenshots' && frame.dataset.lastView === 'usage') frame.contentWindow.scrollTo(0,0);
      frame.dataset.lastView = view;
      // Preserve existing dirty-draft/pending-image checks in each page's refresh handler.
      if (resumed) doc.dispatchEvent(new Event('orbit:workspace-open'));
    } catch { /* Existing page remains accessible via its ordinary URL if embedding fails. */ }
  }
  let shortcutUntil=0;
  function shortcuts(event){
    if(isLocked()||event.defaultPrevented||event.repeat||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||event.isComposing)return;
    const target=event.target;
    if(target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])')||target?.ownerDocument?.querySelector('dialog[open]')){shortcutUntil=0;return;}
    const key=event.key.toLowerCase();
    if(key==='g'){shortcutUntil=Date.now()+1600;event.preventDefault();return;}
    if(Date.now()>shortcutUntil)return;
    shortcutUntil=0;
    const view=({1:'vault',2:'screenshots',3:'files',4:'compare',5:'usage',6:'chat',7:'settings'})[key];
    if(view){event.preventDefault();show(view);return;}
    if(current==='vault'){
      const doc=frames.get('vault')?.contentDocument;
      const button=doc?.getElementById(({s:'saveBtn',c:'copyBtn',r:'reloadBtn',d:'downloadBtn'})[key]);
      if(button&&!button.disabled){event.preventDefault();button.click();}
    }
  }
  document.addEventListener('keydown',shortcuts);
  function makeFrame(key) {
    const frame = document.createElement('iframe');
    frame.className = 'orbit-view-frame'; frame.title = titles[key];
    frame.setAttribute('allow','clipboard-read; clipboard-write; web-share');
    frame.hidden = true;
    frame.addEventListener('load', () => {
      try {
        const doc = frame.contentDocument;
        if (!doc || frame.contentWindow.location.origin !== location.origin) return;
        doc.addEventListener('click', e => intercept(e,doc.baseURI));
        doc.addEventListener('keydown',shortcuts);
        refresh(frame,current,false);
        const workspace = doc.getElementById('workspace');
        if (key === 'screenshots' && workspace) {
          new MutationObserver(() => {
            if (!workspace.hidden && current === 'usage') refresh(frame,current,false);
          }).observe(workspace,{attributes:true,attributeFilter:['hidden']});
        }
      } catch { /* No interception of cross-origin documents. */ }
    });
    frame.src = paths[key]; panel.append(frame); frames.set(key,frame); return frame;
  }
  function reset() {
    for (const frame of frames.values()) frame.remove(); frames.clear();
    window.OrbitFileVault?.lockLocal();
    if (filePanel) filePanel.hidden = true;
    if (comparePanel) comparePanel.hidden = true;
    window.OrbitCodeCompare?.clear();
    window.OrbitWorkspaceSettings?.clear();if(settingsPanel)settingsPanel.hidden=true;
    started=false;toggleMore(false);mobileNav.hidden=true;current = 'chat'; panel.hidden = true; document.body.removeAttribute('data-orbit-view'); document.title = lockedTitle;
  }
  function show(view) {
    if (isLocked() || !Object.hasOwn(titles,view)) return;
    current = view;
    if(view!=='usage'){try{frames.get('screenshots')?.contentDocument?.documentElement?.removeAttribute('data-orbit-usage');}catch{}}
    toggleMore(false);
    mobileNav.hidden=false;
    document.getElementById('sidebar')?.classList.remove('open');
    if(view!=='settings')window.OrbitPreferences?.remember(view);
    const primary=['vault','screenshots','files'].includes(view);
    for(const [key,button] of mobileButtons)button.setAttribute('aria-pressed',String(key===view||key==='more'&&!primary));
    for(const [key,button] of moreButtons)button.setAttribute('aria-pressed',String(key===view));
    if(settingsPanel)settingsPanel.hidden=view!=='settings';
    if (filePanel) filePanel.hidden = view !== 'files';
    if (comparePanel) comparePanel.hidden = view !== 'compare';
    if (view !== 'files') window.OrbitFileVault?.hide();
    for (const [key,button] of buttons) button.setAttribute('aria-pressed',String(key===view));
    document.title = 'Orbit';
    if (view === 'chat') {
      panel.hidden = true; document.body.removeAttribute('data-orbit-view');
      for (const frame of frames.values()) frame.hidden = true;
      return;
    }
    document.body.setAttribute('data-orbit-view',view); panel.hidden = false;
    if (view === 'files') {
      for (const frame of frames.values()) frame.hidden = true;
      window.OrbitFileVault?.show();
      return;
    }
    if (view === 'settings') {
      for(const frame of frames.values())frame.hidden=true;
      window.OrbitWorkspaceSettings?.show();return;
    }
    if (view === 'compare') {
      for (const frame of frames.values()) frame.hidden = true;
      return;
    }
    window.OrbitPreferences?.refresh().catch(()=>{});
    const key = view === 'usage' ? 'screenshots' : view;
    const existing = frames.has(key); const frame = frames.get(key) || makeFrame(key);
    for (const [id,element] of frames) element.hidden = id !== key;
    refresh(frame,view,existing);
    if (existing) frame.focus();
  }
  document.addEventListener('click', e => intercept(e,document.baseURI));
  new MutationObserver(() => { if (isLocked()) reset(); else if (current === 'chat') document.title = 'Orbit'; })
    .observe(document.body,{attributes:true,attributeFilter:['data-locked']});
  function start(){
    if(isLocked()||started)return;started=true;
    const explicitView=location.hash==='#settings'?'settings':location.hash==='#chat'?'chat':null;
    if(explicitView)try{history.replaceState(null,'',location.pathname+location.search);}catch{}
    show(explicitView||window.OrbitPreferences?.openingView()||'vault');
    // Start both same-origin authenticated vaults once, even if hidden.
    for(const key of ['vault','screenshots'])if(!frames.has(key))makeFrame(key);
    window.OrbitFileVault?.preload?.();
  }
  window.OrbitNavigation={start,show};
  document.addEventListener('visibilitychange',()=>{if(!isLocked()&&document.visibilityState==='visible')window.OrbitPreferences?.refresh().catch(()=>{});});
  window.addEventListener?.('pageshow',()=>{if(!isLocked())window.OrbitPreferences?.refresh().catch(()=>{});});
  window.OrbitWorkspaceHasPending=()=>Boolean(window.OrbitWorkspaceSettings?.hasPending?.()||window.OrbitCodeCompare?.hasPending?.()||window.OrbitFileVault?.hasPending?.()||[...frames.values()].some(f=>{try{return f.contentWindow?.OrbitHasPending?.();}catch{return true;}}));
  if (!isLocked()) start();
})();
