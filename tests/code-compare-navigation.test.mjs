import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../workspace-nav.js',import.meta.url),'utf8');
class Element {
  constructor(tag){this.tag=tag;this.children=[];this.attributes=new Map();this.listeners={};this.dataset={};this.hidden=false;this.inert=false;}
  append(el){if(el.parent)el.remove();this.children.push(el);el.parent=this;}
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
 const body=new Element('body'),shell=new Element('div'),panel=new Element('section'),button=new Element('button');body.append(shell);body.append(panel);shell.append(button);panel.hidden=true;
 body.setAttribute('data-locked','');shell.hidden=true;shell.inert=true;let observe,cleared=0,pending=true;
 const root='https://example.test/',document={body,title:'Orbit',baseURI:root,getElementById:id=>id==='workspaceShell'?shell:id==='orbitCodeCompare'?panel:id==='openCodeCompare'?button:body.children.find(x=>x.id===id),createElement:tag=>new Element(tag),listeners:{},addEventListener(k,v){this.listeners[k]=v;}};
 const window={OrbitCodeCompare:{clear(){cleared++;pending=false;},hasPending(){return pending;}}};window.top=window;
 vm.runInNewContext(source,{window,document,location:new URL(root),URL,Event,MutationObserver:class{constructor(cb){observe=cb;}observe(){}}});
 const unlock=()=>{body.removeAttribute('data-locked');shell.hidden=false;shell.inert=false;observe();};
 return {body,document,shell,panel,button,window,unlock,cleared:()=>cleared,lock(){body.setAttribute('data-locked','');observe();}};
}
test('code compare is inaccessible when locked, then opens as a native root panel',()=>{const s=setup();s.button.listeners.click();assert.equal(s.panel.hidden,true);s.unlock();s.button.listeners.click();assert.equal(s.panel.hidden,false);assert.equal(s.document.title,'Code Compare | Orbit');assert.equal(s.document.getElementById('orbitViewPanel').children.some(x=>x.tag==='iframe'),false);assert.equal(s.window.OrbitWorkspaceHasPending(),true);});
test('locking hides compare and clears local input',()=>{const s=setup();s.unlock();s.button.listeners.click();s.lock();assert.equal(s.panel.hidden,true);assert.equal(s.cleared(),1);assert.equal(s.window.OrbitWorkspaceHasPending(),false);});
