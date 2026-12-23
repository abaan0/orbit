import test from 'node:test';import assert from 'node:assert/strict';
import {parseLegacy,normalizeThread,DEFAULT_MODEL} from '../chat-store.js';
import {tokenizeABAP,codeFilename} from '../code-viewer.js';
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
test('legacy migration retains all valid threads and messages, including long ABAP history',()=>{
  const threads=Array.from({length:31},(_,i)=>({id:'t'+i,title:'Test',model:i===0?'auto':'gemini-3.5-flash-lite',created:i,messages:Array.from({length:61},(_,j)=>({role:j%2?'assistant':'user',content:'ABAP\n'+j})),interactionId:'old-id'}));
  const state=parseLegacy(JSON.stringify({threads,activeId:'t0'}));assert.equal(state.threads.length,31);assert.equal(state.threads[0].messages.length,61);assert.equal(state.threads[0].interactionId,'old-id');assert.equal(state.threads[0].model,DEFAULT_MODEL);assert.equal(state.activeId,'t0');
  assert.throws(()=>parseLegacy('{bad'));assert.equal(normalizeThread({id:'x'}),null);
});
test('ABAP highlighting preserves original code exactly, distinguishes strings and comments',()=>{
  const lines=["DATA(lv_text) = 'Hello ''ABAP'''. \" comment",'* comment',"SELECT * FROM mara INTO TABLE @DATA(lt_mara).",'  lv_total = 123.','  WRITE |A \\| B|.','  <script>alert(1)</script>',''];
  for(const line of lines)assert.equal(tokenizeABAP(line).map(t=>t.text).join(''),line);
  assert.equal(tokenizeABAP(lines[0]).find(t=>t.kind==='string').text,"'Hello ''ABAP'''");assert.equal(tokenizeABAP(lines[1])[0].kind,'comment');assert.ok(tokenizeABAP(lines[2]).some(t=>t.kind==='keyword'&&t.text==='SELECT'));assert.equal(codeFilename('abap'),'orbit-code.abap');
});
test('no periodic sync or background API requests in Vault or service worker',()=>{
  assert.doesNotMatch(read('screenshot-vault.js'),/\bsetInterval\s*\(/);assert.doesNotMatch(read('vault.html'),/\bsetInterval\s*\(/);
  assert.match(read('screenshot-vault.js'),/visibilitychange/);assert.match(read('vault.html'),/orbit:workspace-open/);assert.doesNotMatch(read('vault.html'),/addEventListener\('visibilitychange',resume\)/);
  assert.doesNotMatch(read('sw.js'),/caches\.(open|match|put)|periodicsync|setInterval\s*\(/);
});
test('chat request no longer serializes unused history and manifest supports standalone mode',()=>{
  assert.doesNotMatch(read('app.js'),/getRecentHistory\(|history:\s*getRecentHistory/);assert.match(read('app.js'),/previousInteractionId:t.interactionId/);
  const manifest=JSON.parse(read('manifest.webmanifest'));assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'/');for(const i of manifest.icons)assert.ok(readFileSync(new URL('..'+i.src,import.meta.url)).length>0);
});

test('workspace is hidden by default and history loads only after verified login',()=>{
  const html=read('index.html'), js=read('app.js'),css=read('orbit-v2.css');
  assert.match(html,/<body data-locked>/);assert.match(html,/id="workspaceShell" inert hidden/);
  assert.match(html,/type="password" autocomplete="current-password"/);
  assert.match(css,/body\[data-locked\] #workspaceShell/);
  assert.match(js,/await window\.OrbitSession\.login\(val\);await unlockWorkspace\(session\)/);
  assert.match(js,/await window\.OrbitSession\.check\(\);await unlockWorkspace\(session\)/);
  assert.match(read('workspace-session.js'),/if\(d.success!==true\)throw/);
  assert.match(js,/if\(!workspaceInitialized\)\{workspaceInitialized=true;initialize\(\);\}/);
  assert.doesNotMatch(js,/setBusy\(false\);initialize\(\);resize\(\)/);
});

test('personal landing has public developer information and retains verified private workspace unlock',()=>{
  const html=read('index.html');
  const landing=html.slice(html.indexOf('<section id="authOverlay"'),html.indexOf('<section id="orbitFileVault"'));
  assert.match(landing,/id="publicTitle">Hi, I'm Abaan\./);
  assert.match(landing,/ABAP developer/);
  assert.match(landing,/href="https:\/\/github\.com\/abaan0"/);
  assert.match(landing,/id="loginTitle">Private access/);
  assert.doesNotMatch(landing,/KPMG|In development|private preview|Early access|freelanc/i);
  assert.match(html,/id="passwordInput" type="password"/);
  assert.match(landing,/id="toggleAccessCode" type="button"/);
  assert.match(landing,/id="authError" role="alert" hidden/);
  assert.match(read('app.js'),/Incorrect access code\. Please try again\./);
  assert.match(read('app.js'),/await window\.OrbitSession\.login\(val\);await unlockWorkspace\(session\)/);
});
test('v2.6: legacy local chat storage stays owner-only; colleague uses independent storage',async()=>{
  const {chatStorageKeys,DB_NAME,LEGACY_KEY}=await import('../chat-store.js');
  assert.deepEqual(chatStorageKeys('owner'),{dbName:DB_NAME,legacyKey:LEGACY_KEY});
  assert.notEqual(chatStorageKeys('colleague').dbName,DB_NAME);
  assert.notEqual(chatStorageKeys('colleague').legacyKey,LEGACY_KEY);
  assert.throws(()=>chatStorageKeys(undefined));
});
