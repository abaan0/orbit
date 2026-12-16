import {openChatStore,chatStorageKeys,parseLegacy,DEFAULT_MODEL} from './chat-store.js?v=2.6.0';
import {createCodeBlock} from './code-viewer.js';
const $ = id => document.getElementById(id);
const $list=$('threadList'),$messages=$('messages'),$empty=$('emptyState'),$input=$('promptInput'),$send=$('sendBtn'),$toast=$('toast'),$overlay=$('authOverlay'),$error=$('errorBox');
let chatAbort=null;
let workspaceId=null,authenticated=false,geminiConfigured=false,threads=[],activeId=null,busy=false,initializing=true,toastTimer,store=null,renderedId=null,renderedMessages=[];
const active=()=>threads.find(t=>t.id===activeId)||null;
const id=()=>globalThis.crypto?.randomUUID?.()||`chat-${Date.now()}-${Math.random().toString(36).slice(2)}`;
function toast(msg){clearTimeout(toastTimer);$toast.textContent=msg;$toast.hidden=false;toastTimer=setTimeout(()=>{$toast.hidden=true;},2800);}
function setError(msg){$error.hidden=!msg;$error.textContent=msg||'';}
function storageError(e){$('localStorageState').textContent='Storage write failed. Keep this tab open and copy important text.';setError('Could not save this conversation locally. Your open chat is still available. '+(e?.message||''));}
function persist(kind='save',thread=active()){
  try{
    if(store){const op=kind==='delete'?store.deleteThread(thread.id,activeId):kind==='active'?store.setActive(activeId):store.saveThread(thread,activeId);op.catch(storageError);}
    else if(storageUnavailable)toast('Storage unavailable. Changes are only in this tab.');
  }catch(e){storageError(e);}
}
function createThread(){
  if(busy||initializing)return null;
  const t={id:id(),title:'New conversation',messages:[],model:$('modelSelect').value||DEFAULT_MODEL,interactionId:null,keySlot:'primary',created:Date.now()};
  threads.unshift(t);activeId=t.id;$input.value='';setError('');persist('save',t);render();$('sidebar').classList.remove('open');$input.focus();return t;
}
function removeThread(tid){if(busy||initializing||!confirm('Delete this conversation from this browser?'))return;const removed=threads.find(t=>t.id===tid);if(!removed)return;threads=threads.filter(t=>t.id!==tid);if(activeId===tid)activeId=threads[0]?.id||null;persist('delete',removed);render();}
function groupForThread(time){const now=new Date(),today=new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime(),created=typeof time==='number'?time:0;if(created>=today)return 'Today';if(created>=today-86400000)return 'Yesterday';if(created>=today-604800000)return 'Previous 7 days';return 'Earlier';}
function renderThreads(){
  $list.replaceChildren();const filter=($('searchChats')?.value||'').trim().toLowerCase();let lastGroup='';
  for(const t of threads.filter(item=>!filter||item.title.toLowerCase().includes(filter))){
    const group=groupForThread(t.created);if(group!==lastGroup){const heading=document.createElement('span');heading.className='thread-group-title';heading.textContent=group;$list.append(heading);lastGroup=group;}
    const btn=document.createElement('button');btn.className='thread-item'+(t.id===activeId?' active':'');
    const icon=document.createElement('span');icon.className='thread-icon';icon.textContent='▤';const title=document.createElement('span');title.className='thread-title';title.textContent=t.title;
    btn.append(icon,title);btn.onclick=()=>{if(busy||initializing)return;activeId=t.id;persist('active');render();$('sidebar').classList.remove('open');};
    const del=document.createElement('button');del.className='thread-delete';del.title='Delete conversation';del.textContent='×';del.onclick=e=>{e.stopPropagation();removeThread(t.id);};
    const row=document.createElement('div');row.className='thread-row';row.style.display='flex';row.style.alignItems='center';btn.style.flex='1';btn.style.minWidth='0';row.append(btn,del);$list.append(row);
  }
}
function escapeHTML(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function inline(text){return escapeHTML(text).replace(/`([^`\n]+)`/g,'<code class="inline-code">$1</code>').replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/\*([^*\n]+)\*/g,'<em>$1</em>');}
function plainMarkdown(text){
  const paragraphs=[];let bullets=[],current=[];
  function closeList(){if(bullets.length){paragraphs.push(`<ul>${bullets.join('')}</ul>`);bullets=[];}}
  function closeParagraph(){if(current.length){paragraphs.push(`<p>${current.map(inline).join('<br>')}</p>`);current=[];}}
  for(const line of text.split('\n')){if(!line.trim()){closeParagraph();closeList();continue;}if(/^#{1,4}\s+/.test(line)){closeParagraph();closeList();paragraphs.push(`<h3>${inline(line.replace(/^#{1,4}\s+/,''))}</h3>`);}else if(/^[-*]\s+/.test(line)){closeParagraph();bullets.push(`<li>${inline(line.replace(/^[-*]\s+/,''))}</li>`);}else{closeList();current.push(line);}}
  closeParagraph();closeList();return paragraphs.join('');
}
function renderMarkdown(container,text){
  for(const part of String(text).split(/(```[\s\S]*?```)/g)){
    if(!part)continue;
    if(part.startsWith('```')&&part.endsWith('```')){
      const match=part.match(/^```([^\n]*)\n?([\s\S]*?)```$/);if(!match){const p=document.createElement('p');p.textContent=part;container.append(p);continue;}
      container.append(createCodeBlock(match[1].trim().slice(0,30)||'code',match[2].replace(/\n$/,''),copyText));
    }else{const body=document.createElement('div');body.innerHTML=plainMarkdown(part);container.append(body);}
  }
}
async function copyText(text,button){try{await navigator.clipboard.writeText(text);if(button){const old=button.textContent;button.textContent='Copied!';setTimeout(()=>{button.textContent=old;},1500);}else toast('Copied to clipboard');}catch{toast('Clipboard unavailable. Select and copy the text manually.');}}
function appendMessage(msg){
  const outer=document.createElement('article');outer.className=`message ${msg.role}`;const avatar=document.createElement('div');avatar.className='avatar';avatar.textContent=msg.role==='user'?'U':'✳';
  const body=document.createElement('div');body.className='message-body';const name=document.createElement('div');name.className='message-name';name.textContent=msg.role==='user'?'You':`Copilot · ${msg.model||'Gemini'}${msg.fallbackUsed?' (automatic fallback)':''}`;
  const content=document.createElement('div');content.className='message-text';if(msg.role==='user'){const p=document.createElement('p');p.textContent=msg.content;content.append(p);}else renderMarkdown(content,msg.content);
  const tools=document.createElement('div');tools.className='message-tools';const copy=document.createElement('button');copy.textContent='⧉ Copy message';copy.onclick=()=>copyText(msg.content);tools.append(copy);body.append(name,content,tools);outer.append(avatar,body);$messages.append(outer);
}
function render(){
  renderThreads();const t=active(),messages=t?.messages||[];$empty.hidden=!!messages.length;
  if(t)$('modelSelect').value=t.model||DEFAULT_MODEL;
  // Append only new messages when the active thread is unchanged. Rebuild on switch/clear/rollback.
  if(renderedId!==(t?.id||null)||renderedMessages.length>messages.length||renderedMessages.some((m,i)=>m!==messages[i])){$messages.replaceChildren();renderedMessages=[];renderedId=t?.id||null;}
  for(let i=renderedMessages.length;i<messages.length;i++){appendMessage(messages[i]);renderedMessages.push(messages[i]);}
  $('chatScroll').scrollTop=$('chatScroll').scrollHeight;
}
function setBusy(next){busy=next;for(const id of ['sendBtn','modelSelect','clearBtn','newChatBtn','attachBtn'])$(id).disabled=next||initializing;}
async function sendMessage(message=$input.value){
  if(busy||initializing||!authenticated||!String(message).trim()){if(!authenticated)showAuth();return;}
  if(!geminiConfigured){setError(workspaceId==='colleague'?'Copilot is available only to the owner. All vaults remain available.':'Gemini is not configured. All vaults remain available.');return;}
  const prompt=String(message).trim();if(prompt.length>500000){setError('Message is too long (maximum 500,000 characters).');return;}
  const t=active()||createThread();if(!t)return;
  const userMessage={role:'user',content:prompt};t.messages.push(userMessage);if(t.title==='New conversation')t.title=prompt.replace(/\s+/g,' ').slice(0,43);
  $input.value='';resize();setError('');persist('save',t);render();setBusy(true);
  const typing=document.createElement('div');typing.className='typing';typing.textContent='Thinking • • •';$messages.append(typing);$('chatScroll').scrollTop=$('chatScroll').scrollHeight;
  try{
    // The existing backend uses previousInteractionId. It never reads full history or previousKeySlot.
    chatAbort=new AbortController();
    const r=await fetch('/api/chat',{signal:chatAbort.signal,method:'POST',headers:{'Content-Type':'application/json',...window.OrbitSession.headers()},body:JSON.stringify({prompt,model:t.model,previousInteractionId:t.interactionId||null})});
    const data=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error([data.error,data.detail].filter(Boolean).join(' ')||`HTTP ${r.status}`),{status:r.status,websiteAuth:r.status===401&&data.error==='Orbit session expired.'});
    if(!authenticated)return;
    if(typeof data.reply!=='string'||!data.reply.trim())throw Error('No text was returned. Please retry.');
    t.interactionId=data.interactionId||null;t.keySlot=data.keySlot||'primary';t.messages.push({role:'assistant',content:data.reply,model:data.model,fallbackUsed:Boolean(data.fallbackUsed)});
    if(data.fallbackUsed)toast(`Automatic fallback: ${data.model}`);if(data.incomplete||data.status==='incomplete')setError('This answer may be incomplete. Ask the model to continue before using the code.');if(data.contextDropped)setError('Some older chat context could not be sent. Reattach important source files if needed.');persist('save',t);
  }catch(err){if(!authenticated)return;if(err.websiteAuth){window.OrbitSession.localLock();return;}if(t.messages.at(-1)===userMessage)t.messages.pop();$input.value=prompt;resize();setError(err.message||'Request failed. Check your internet connection.');persist('save',t);}
  finally{chatAbort=null;typing.remove();if(authenticated){setBusy(false);render();$('chatScroll').scrollTop=$('chatScroll').scrollHeight;}}
}
function resize(){$input.style.height='auto';$input.style.height=Math.min($input.scrollHeight,180)+'px';}
let workspaceInitialized=false;
function showAuth(error=''){
  document.body.setAttribute('data-locked','');
  $('workspaceShell').hidden=true;$('workspaceShell').inert=true;
  $overlay.hidden=false;$('authError').hidden=!error;$('authError').textContent=error;
  $('passwordInput').focus();
}
async function unlockWorkspace(session){
  workspaceId=session.workspaceId;
  $('workspaceAccount').textContent=workspaceId==='owner'?'Abdurrahman':'Colleague';
  $('workspaceAccountRole').textContent=workspaceId==='owner'?'(owner)':'(private workspace)';
  authenticated=true;geminiConfigured=session.geminiConfigured===true;$('passwordInput').value='';
  let prefsUnavailable=false;
  try{await window.OrbitPreferences?.refresh(true);}catch{prefsUnavailable=true;}
  if(window.OrbitSession.locked())return;
  $overlay.hidden=true;$('workspaceShell').hidden=false;$('workspaceShell').inert=false;
  document.body.removeAttribute('data-locked');
  if(!workspaceInitialized){workspaceInitialized=true;initialize();}
  window.OrbitNavigation?.start();
  if(prefsUnavailable)window.OrbitFeedback?.notify('Saved preferences unavailable. Using Code Vault by default.','error');
  checkHealth();
}
window.OrbitHasPending=()=>busy||!!$input.value.trim();
window.OrbitClearLocal=()=>{authenticated=false;chatAbort?.abort();threads=[];activeId=null;renderedMessages=[];renderedId=null;$input.value='';$messages.replaceChildren();$list.replaceChildren();store?.close();store=null;};
$('globalLock').addEventListener('click',()=>window.OrbitSession.lock());
async function checkHealth(){const el=$('statusBadge');try{const r=await fetch('/api/health',{cache:'no-store'});const data=await r.json();el.textContent=data.server==='ready'?'':'Setup required';el.className='status '+(data.server==='ready'?'ok':'bad');const dot=document.createElement('i');el.prepend(dot);}catch{el.textContent='Server unavailable';el.className='status bad';const dot=document.createElement('i');el.prepend(dot);}}
function resetAccessCode(){const field=$('passwordInput'),toggle=$('toggleAccessCode');field.type='password';toggle.textContent='Show';toggle.setAttribute('aria-pressed','false');toggle.setAttribute('aria-label','Show access code');}
$('toggleAccessCode').onclick=()=>{const field=$('passwordInput'),toggle=$('toggleAccessCode'),show=field.type==='password';field.type=show?'text':'password';toggle.textContent=show?'Hide':'Show';toggle.setAttribute('aria-pressed',String(show));toggle.setAttribute('aria-label',show?'Hide access code':'Show access code');field.focus();};
$('authForm').addEventListener('submit',async event=>{
  event.preventDefault();const val=$('passwordInput').value,btn=$('authForm').querySelector('button[type=submit]');
  if(btn.disabled)return;
  btn.disabled=true;btn.textContent='Checking…';
  try{const session=await window.OrbitSession.login(val);await unlockWorkspace(session);}
  catch(err){authenticated=false;showAuth(err.status===401?'Orbit is in private preview. Please check your access code.':err.message);}
  finally{$('passwordInput').value='';resetAccessCode();btn.disabled=false;btn.textContent='Continue';}
});
$('sendBtn').addEventListener('click',()=>sendMessage());$input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendMessage();}});$input.addEventListener('input',resize);$('searchChats').addEventListener('input',renderThreads);
$('attachBtn').addEventListener('click',()=>$('fileInput').click());$('fileInput').addEventListener('change',async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;if(file.size>400000){setError('This text file is too large for one prompt.');return;}try{const source=await file.text(),kind=/\.abap$/i.test(file.name)?'abap':'text';const addition=`File: ${file.name}\n\n\`\`\`${kind}\n${source}\n\`\`\``;const full=[$input.value.trim(),addition].filter(Boolean).join('\n\n');if(full.length>500000){setError('Message is too long (maximum 500,000 characters).');return;}$input.value=full;setError('');resize();$input.focus();}catch{setError('Could not read this text file.');}});
$('newChatBtn').addEventListener('click',createThread);$('clearBtn').addEventListener('click',()=>{if(busy||initializing)return;const t=active();if(!t||!confirm('Clear all messages in this conversation?'))return;t.messages=[];t.interactionId=null;t.keySlot='primary';t.title='New conversation';persist('save',t);render();});
$('modelSelect').addEventListener('change',event=>{const t=active();if(t&&t.model!==event.target.value){t.model=event.target.value;persist('save',t);if(t.messages.length)toast('Model changed. Previous conversation is retained where supported.');}});
$('menuBtn').addEventListener('click',()=>$('sidebar').classList.toggle('open'));for(const btn of document.querySelectorAll('[data-prompt]'))btn.addEventListener('click',()=>sendMessage(btn.dataset.prompt));
async function initialize(){
  setBusy(false);$('localStorageState').textContent='Opening local chat storage…';
  try{store=await openChatStore({workspaceId});if(!authenticated){store.close();store=null;return;}const state=await store.load();if(!authenticated)return;threads=state.threads;activeId=state.activeId;$('localStorageState').textContent='Chats stored on this device · IndexedDB';}
  catch(e){
    if(!authenticated)return;
    // A corrupt legacy record or blocked DB must not be overwritten. Allow viewing valid legacy chats,
    // but disable persistent writes until a reload succeeds if migration/read failed.
    store?.close();store=null;
    try{const state=parseLegacy(localStorage.getItem(chatStorageKeys(workspaceId).legacyKey));threads=state.threads;activeId=state.activeId;$('localStorageState').textContent='IndexedDB unavailable · legacy local storage';}
    catch{ $('localStorageState').textContent='Chat storage unavailable · old data preserved';initializing=false;setBusy(false);setError(e.message||'Could not open chat history.');storageUnavailable=true;render();return; }
    // Do not overwrite an existing IDB database with a fallback history if database initialization failed.
    storageUnavailable=true;$('localStorageState').textContent='Local storage unavailable · session only';setError('Existing saved chats were kept. New changes will not persist until IndexedDB is available. Reload after closing other Orbit tabs.');
  }
  if(!active())activeId=threads[0]?.id||null;
  initializing=false;setBusy(false);render();resize();
}
let storageUnavailable=false;
// If IndexedDB is blocked or fails, retain the old storage rather than overwriting it.
// In-memory changes remain usable; user can copy them before reloading.
async function startWorkspace(){
  setBusy(false);
  const btn=$('authForm').querySelector('button[type=submit]');btn.disabled=true;btn.textContent='Checking…';
  try{const session=await window.OrbitSession.check();await unlockWorkspace(session);}
  catch(err){authenticated=false;showAuth(err.status===401?'':err.message);}
  finally{btn.disabled=false;btn.textContent='Continue';}
}
startWorkspace();
