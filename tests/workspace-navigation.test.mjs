import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source = readFileSync(new URL('../workspace-nav.js',import.meta.url),'utf8');
class Element {
  constructor(tag){this.tag=tag;this.children=[];this.attributes=new Map();this.listeners={};this.dataset={};this.hidden=false;this.inert=false;}
  append(el){this.children.push(el);el.parent=this;}
  after(el){this.parent.append(el);}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);}
  setAttribute(k,v){this.attributes.set(k,String(v));}
  hasAttribute(k){return this.attributes.has(k);}
  getAttribute(k){return this.attributes.get(k)??null;}
  removeAttribute(k){this.attributes.delete(k);}
  addEventListener(k,v){this.listeners[k]=v;}
  focus(){}
  closest(){return this;}
}
function setup(){
  const body=new Element('body'),shell=new Element('div');body.append(shell);body.setAttribute('data-locked','');shell.hidden=true;shell.inert=true;
  const root='https://example.test/';let observer;const filePanel=new Element('section'),fileButton=new Element('button');filePanel.hidden=true;body.append(filePanel);shell.append(fileButton);const fileEvents=[];
  const document={body,title:'Orbit',baseURI:root,getElementById:id=>id==='workspaceShell'?shell:id==='orbitFileVault'?filePanel:id==='openFileVault'?fileButton:body.children.find(x=>x.id===id),createElement:tag=>new Element(tag),listeners:{},addEventListener(k,v){this.listeners[k]=v;}};
  const window={listeners:{},addEventListener(k,v){this.listeners[k]=v;}};window.top=window;window.OrbitFileVault={show(){fileEvents.push('show');},hide(){fileEvents.push('hide');},lockLocal(){fileEvents.push('lock');}};
  const location=new URL(root);vm.runInNewContext(source,{window,document,location,URL,Event,MutationObserver:class{constructor(cb){observer=cb;}observe(){}}});
  const panel=document.getElementById('orbitViewPanel');
  function click(href,opts={}){const anchor=new Element('a');anchor.setAttribute('href',href);const e={target:anchor,button:0,preventDefault(){this.defaultPrevented=true;},...opts};document.listeners.click(e);return e.defaultPrevented===true;}
  function unlock(){body.removeAttribute('data-locked');shell.hidden=false;shell.inert=false;observer();}
  return {document,body,shell,panel,location,click,unlock,observer,window,filePanel,fileButton,fileEvents,frames:()=>panel.children.filter(x=>x.tag==='iframe')};
}
test('locked workspace does not load child views',()=>{const a=setup();assert.equal(a.click('./vault.html'),false);assert.equal(a.frames().length,0);assert.equal(a.panel.hidden,true);});
test('workspace switches views without changing top-level URL and reuses frames',()=>{const a=setup();a.unlock();assert.equal(a.click('./vault.html'),true);const first=a.frames()[0];assert.equal(first.src,'/vault.html');assert.equal(a.location.href,'https://example.test/');assert.equal(a.click('./screenshots.html#usage'),true);assert.equal(a.frames().length,2);assert.equal(first.hidden,true);assert.equal(a.document.title,'Orbit');assert.equal(a.click('./vault.html'),true);assert.equal(a.frames()[0],first);assert.equal(first.hidden,false);assert.equal(a.click('/'),true);assert.equal(a.panel.hidden,true);assert.equal(a.location.href,'https://example.test/');});
test('external links and modified clicks are not intercepted; lock removes frames',()=>{const a=setup();a.unlock();assert.equal(a.click('https://elsewhere.test/vault.html'),false);assert.equal(a.click('./vault.html',{ctrlKey:true}),false);assert.equal(a.click('./vault.html'),true);a.body.setAttribute('data-locked','');a.observer();assert.equal(a.frames().length,0);assert.equal(a.panel.hidden,true);});
test('real entry point loads navigation and all existing links target supported views',()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.equal((html.match(/src="\.\/workspace-nav\.js\?v=2\.11\.0"/g)||[]).length,1);
  assert.equal((html.match(/href="\.\/workspace-nav\.css\?v=2\.8\.0"/g)||[]).length,1);
  assert.match(html,/href="\.\/vault\.html"/);
  assert.match(html,/href="\.\/screenshots\.html"/);
  assert.match(html,/href="\.\/screenshots\.html#usage"/);
  const manifest=JSON.parse(readFileSync(new URL('../manifest.webmanifest',import.meta.url),'utf8'));
  assert.equal(manifest.start_url,'/');assert.equal(manifest.shortcuts,undefined);
});

test('File Vault uses a native root-page section and never creates an iframe or changes URL',()=>{const a=setup();a.fileButton.listeners.click();assert.equal(a.filePanel.hidden,true);a.unlock();a.fileButton.listeners.click();assert.equal(a.filePanel.hidden,false);assert.equal(a.frames().length,0);assert.equal(a.document.title,'Orbit');assert.equal(a.location.href,'https://example.test/');assert.equal(a.fileEvents.at(-1),'show');a.click('./screenshots.html');assert.equal(a.filePanel.hidden,true);assert.equal(a.frames().length,1);a.fileButton.listeners.click();assert.equal(a.frames()[0].hidden,true);assert.equal(a.filePanel.hidden,false);a.body.setAttribute('data-locked','');a.observer();assert.equal(a.filePanel.hidden,true);assert.equal(a.fileEvents.at(-1),'lock');});

test('v2.8 opens Code Vault rather than Copilot by default after session verification',()=>{
  const a=setup();a.window.OrbitNavigation.start();assert.equal(a.frames().length,0);
  a.unlock();a.window.OrbitNavigation.start();assert.equal(a.frames()[0].src,'/vault.html');
  assert.equal(a.body.getAttribute('data-orbit-view'),'vault');
  assert.equal(a.document.getElementById('orbitMobileNav').hidden,false);
});
test('v2.8 honors configured opening section; switching from mobile More keeps stable URL and lock hides navigation',()=>{
  const a=setup(),remembered=[];a.window.OrbitPreferences={openingView:()=>'files',remember:v=>remembered.push(v),refresh:async()=>{}};
  a.unlock();a.window.OrbitNavigation.start();assert.equal(a.filePanel.hidden,false);
  const nav=a.document.getElementById('orbitMobileNav'),more=a.document.getElementById('orbitMobileMore');
  assert.equal(nav.children[2].getAttribute('aria-pressed'),'true');nav.children[3].listeners.click();
  assert.equal(more.hidden,false);assert.equal(nav.children[3].getAttribute('aria-expanded'),'true');
  more.children[1].listeners.click();assert.equal(more.hidden,true);assert.equal(a.body.getAttribute('data-orbit-view'),'compare');
  nav.children[0].listeners.click();assert.equal(a.body.getAttribute('data-orbit-view'),'vault');
  assert.deepEqual(remembered,['files','compare','vault']);assert.equal(a.location.href,'https://example.test/');
  assert.equal(a.click('/#settings'),true);assert.equal(a.body.getAttribute('data-orbit-view'),'settings');
  assert.deepEqual(remembered,['files','compare','vault']);a.body.setAttribute('data-locked','');a.observer();
  assert.equal(nav.hidden,true);assert.equal(more.hidden,true);
});

test('G followed by digit switches sections without hijacking inputs or modified keys',()=>{
 const a=setup();a.unlock();
 const key=(key,target={closest:()=>null},options={})=>a.document.listeners.keydown({key,target,preventDefault(){this.defaultPrevented=true;},...options});
 key('g');key('2');assert.equal(a.frames()[0].src,'/screenshots.html');
 const input={closest:()=>({})};key('g',input);key('1',input);assert.equal(a.frames().length,1);
 key('g',undefined,{ctrlKey:true});key('1');assert.equal(a.frames().length,1);
 key('g');key('1');assert.equal(a.frames()[1].src,'/vault.html');
});
