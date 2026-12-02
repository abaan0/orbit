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
  const root='https://example.test/';let observer;
  const document={body,title:'Orbit | Project in development',baseURI:root,getElementById:id=>id==='workspaceShell'?shell:body.children.find(x=>x.id===id),createElement:tag=>new Element(tag),listeners:{},addEventListener(k,v){this.listeners[k]=v;}};
  const window={listeners:{},addEventListener(k,v){this.listeners[k]=v;}};window.top=window;
  const location=new URL(root);vm.runInNewContext(source,{window,document,location,URL,Event,MutationObserver:class{constructor(cb){observer=cb;}observe(){}}});
  const panel=document.getElementById('orbitViewPanel');
  function click(href,opts={}){const anchor=new Element('a');anchor.setAttribute('href',href);const e={target:anchor,button:0,preventDefault(){this.defaultPrevented=true;},...opts};document.listeners.click(e);return e.defaultPrevented===true;}
  function unlock(){body.removeAttribute('data-locked');shell.hidden=false;shell.inert=false;observer();}
  return {document,body,shell,panel,location,click,unlock,observer,window,frames:()=>panel.children.filter(x=>x.tag==='iframe')};
}
test('locked workspace does not load child views',()=>{const a=setup();assert.equal(a.click('./vault.html'),false);assert.equal(a.frames().length,0);assert.equal(a.panel.hidden,true);});
test('workspace switches views without changing top-level URL and reuses frames',()=>{const a=setup();a.unlock();assert.equal(a.click('./vault.html'),true);const first=a.frames()[0];assert.equal(first.src,'/vault.html');assert.equal(a.location.href,'https://example.test/');assert.equal(a.click('./screenshots.html#usage'),true);assert.equal(a.frames().length,2);assert.equal(first.hidden,true);assert.equal(a.document.title,'Health & usage | Orbit');assert.equal(a.click('./vault.html'),true);assert.equal(a.frames()[0],first);assert.equal(first.hidden,false);assert.equal(a.click('/'),true);assert.equal(a.panel.hidden,true);assert.equal(a.location.href,'https://example.test/');});
test('external links and modified clicks are not intercepted; lock removes frames',()=>{const a=setup();a.unlock();assert.equal(a.click('https://elsewhere.test/vault.html'),false);assert.equal(a.click('./vault.html',{ctrlKey:true}),false);assert.equal(a.click('./vault.html'),true);a.body.setAttribute('data-locked','');a.observer();assert.equal(a.frames().length,0);assert.equal(a.panel.hidden,true);});
test('real entry point loads navigation and all existing links target supported views',()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.equal((html.match(/src="\.\/workspace-nav\.js"/g)||[]).length,1);
  assert.equal((html.match(/href="\.\/workspace-nav\.css"/g)||[]).length,1);
  assert.match(html,/href="\.\/vault\.html"/);
  assert.match(html,/href="\.\/screenshots\.html"/);
  assert.match(html,/href="\.\/screenshots\.html#usage"/);
  const manifest=JSON.parse(readFileSync(new URL('../manifest.webmanifest',import.meta.url),'utf8'));
  assert.equal(manifest.start_url,'/');assert.equal(manifest.shortcuts,undefined);
});
