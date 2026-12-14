// Orbit workspace shell: authenticated, same-origin views with stable top-level URL.
(() => {
  'use strict';
  if (window !== window.top || document.getElementById('orbitViewPanel')) return;
  const shell = document.getElementById('workspaceShell');
  if (!shell) return;
  const titles = {chat:'Copilot',vault:'Code Vault',screenshots:'Screenshot Vault',files:'File Vault',compare:'Code Compare',usage:'Health & usage'};
  const paths = {vault:'/vault.html',screenshots:'/screenshots.html'};
  const lockedTitle = document.title;
  const frames = new Map();
  let current = 'chat';
  const isLocked = () => document.body.hasAttribute('data-locked') || shell.hidden || shell.inert;
  const panel = document.createElement('section');
  panel.id = 'orbitViewPanel'; panel.hidden = true;
  panel.setAttribute('aria-label','Orbit workspace');
  const nav = document.createElement('nav'); nav.className = 'orbit-view-nav';
  nav.setAttribute('aria-label','Workspace views');
  const buttons = new Map();
  for (const [key,label] of Object.entries(titles)) {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
    button.addEventListener('click', () => show(key)); nav.append(button); buttons.set(key,button);
  }
  const lockButton=document.createElement('button');lockButton.type='button';lockButton.textContent='Lock';lockButton.addEventListener('click',()=>window.OrbitSession.lock());nav.append(lockButton);
  panel.append(nav); shell.after(panel);
  const filePanel = document.getElementById('orbitFileVault');
  if (filePanel) panel.append(filePanel);
  const comparePanel = document.getElementById('orbitCodeCompare');
  if (comparePanel) panel.append(comparePanel);
  document.getElementById('openCodeCompare')?.addEventListener('click', () => show('compare'));
  document.getElementById('openFileVault')?.addEventListener('click', () => show('files'));
  function route(anchor, base) {
    if (!anchor || anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self')) return null;
    let url; try { url = new URL(anchor.getAttribute('href'),base); } catch { return null; }
    if (url.origin !== location.origin || url.search) return null;
    if (url.pathname === '/' || url.pathname === '/index.html') return url.hash ? null : 'chat';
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
      if (view === 'usage') doc.getElementById('usage')?.scrollIntoView({block:'start'});
      else if (view === 'screenshots' && frame.dataset.lastView === 'usage') frame.contentWindow.scrollTo(0,0);
      frame.dataset.lastView = view;
      // Preserve existing dirty-draft/pending-image checks in each page's refresh handler.
      if (resumed) doc.dispatchEvent(new Event(view==='screenshots'||view==='usage'?'orbit:workspace-open':'visibilitychange'));
    } catch { /* Existing page remains accessible via its ordinary URL if embedding fails. */ }
  }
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
    current = 'chat'; panel.hidden = true; document.body.removeAttribute('data-orbit-view'); document.title = lockedTitle;
  }
  function show(view) {
    if (isLocked() || !Object.hasOwn(titles,view)) return;
    current = view;
    if (filePanel) filePanel.hidden = view !== 'files';
    if (comparePanel) comparePanel.hidden = view !== 'compare';
    if (view !== 'files') window.OrbitFileVault?.hide();
    for (const [key,button] of buttons) button.setAttribute('aria-pressed',String(key===view));
    document.title = titles[view] + ' | Orbit';
    if (view === 'chat') {
      panel.hidden = true; document.body.removeAttribute('data-orbit-view');
      for (const frame of frames.values()) frame.hidden = true;
      document.getElementById('promptInput')?.focus(); return;
    }
    document.body.setAttribute('data-orbit-view',view); panel.hidden = false;
    if (view === 'files') {
      for (const frame of frames.values()) frame.hidden = true;
      window.OrbitFileVault?.show();
      return;
    }
    if (view === 'compare') {
      for (const frame of frames.values()) frame.hidden = true;
      return;
    }
    const key = view === 'usage' ? 'screenshots' : view;
    const existing = frames.has(key); const frame = frames.get(key) || makeFrame(key);
    for (const [id,element] of frames) element.hidden = id !== key;
    refresh(frame,view,existing);
    if (existing) frame.focus();
  }
  document.addEventListener('click', e => intercept(e,document.baseURI));
  new MutationObserver(() => { if (isLocked()) reset(); else if (current === 'chat') document.title = 'Copilot | Orbit'; })
    .observe(document.body,{attributes:true,attributeFilter:['data-locked']});
  window.OrbitWorkspaceHasPending=()=>Boolean(window.OrbitCodeCompare?.hasPending?.()||window.OrbitFileVault?.hasPending?.()||[...frames.values()].some(f=>{try{return f.contentWindow?.OrbitHasPending?.();}catch{return true;}}));
  if (!isLocked()) document.title = 'Copilot | Orbit';
})();
