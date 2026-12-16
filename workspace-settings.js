// Native settings view. Persist only changed fields; keep edits on failure.
(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const form=$('orbitSettingsForm');
  if(!form)return;
  const api=window.OrbitPreferences,fields=Object.keys(api.snapshot());
  let baseline=api.snapshot(),ready=false,busy=false,dirty=false,epoch=0;
  const values=()=>Object.fromEntries(fields.map(f=>[f,$(f).value]));
  const changes=()=>Object.fromEntries(Object.entries(values()).filter(([f,v])=>v!==baseline[f]));
  function status(message,error=false){$('osStatus').textContent=message;$('osStatus').dataset.error=String(error);}
  function controls(){
    dirty=Object.keys(changes()).length>0;
    for(const f of fields)$(f).disabled=busy||!ready;
    $('osSave').disabled=busy||!ready||!dirty;
    $('osReload').disabled=busy;
    $('osReset').disabled=busy||!ready;
  }
  function fill(p){baseline={...p};for(const f of fields)$(f).value=p[f];controls();}
  function connect(p,loaded){
    ready=loaded;
    if(!dirty&&!busy)fill(p);
    controls();
  }
  api.subscribe(connect);
  async function show(force=false){
    if(busy||dirty)return;
    busy=true;status('Loading settings…');controls();const generation=epoch;
    try{const p=await api.refresh(force);if(generation!==epoch)return;ready=true;fill(p);status('Settings synced.');}
    catch(e){if(generation!==epoch)return;status(e.message||'Could not load settings.',true);}
    finally{if(generation===epoch){busy=false;controls();}}
  }
  form.addEventListener('input',()=>{controls();if(ready&&!busy)status(dirty?'Unsaved changes.':'Settings synced.');});
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(busy||!ready||!dirty)return;
    const patch=changes(),generation=epoch;
    busy=true;status('Saving settings…');controls();
    try{
      const p=await api.save(patch);if(generation!==epoch)return;fill(p);
      // A subsequent conflicting write may have won before the readback.
      const verified=Object.entries(patch).every(([f,v])=>p[f]===(f==='openingPage'?v:v.trim()));
      status(verified?'Settings saved across your devices.':'Settings updated on another device. Review the latest settings.',!verified);
      window.OrbitFeedback?.done($('osSave'),verified?'✓ Saved':'Review settings',verified?'Workspace settings saved.':'Another device updated settings.',verified?'success':'error');
    }catch(e){if(generation!==epoch)return;status(e.message||'Could not save settings. Your edits are retained.',true);window.OrbitFeedback?.notify('Settings save not confirmed. Review or reload before retrying.','error');}
    finally{if(generation===epoch){busy=false;controls();}}
  });
  $('osReload').addEventListener('click',()=>{
    if(busy||dirty&&!confirm('Discard unsaved settings edits and load the latest settings?'))return;
    fill(baseline);void show(true);
  });
  $('osReset').addEventListener('click',()=>{
    if(busy||!ready)return;
    for(const f of fields)$(f).value=f==='openingPage'?'vault':'';
    controls();status(dirty?'Defaults selected. Save settings to apply.':'Settings already use defaults.');
  });
  window.OrbitWorkspaceSettings={show,hasPending:()=>dirty||busy,clear(){epoch++;busy=false;ready=false;fill(Object.fromEntries(fields.map(f=>[f,f==='openingPage'?'vault':''])));status('Loading settings…');}};
})();
