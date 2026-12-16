import {compareLines} from './code-compare.js';
import {tokenizeABAP} from './code-viewer.js';
const $=id=>document.getElementById(id),panel=$('orbitCodeCompare');
if(panel){
  const original=$('compareOriginal'),modified=$('compareModified'),result=$('compareResults'),status=$('compareStatus'),more=$('compareMore');
  let diff=null,shown=0,visible=[];
  const authorized=()=>!document.body.hasAttribute('data-locked')&&!$('workspaceShell').hidden&&!$('workspaceShell').inert;
  function clearResult(){diff=null;shown=0;visible=[];result.replaceChildren();more.hidden=true;status.textContent='Paste two versions, then select Compare.';}
  function clear(){original.value='';modified.value='';clearResult();}
  function addRows(){
    const part=document.createDocumentFragment(),end=Math.min(shown+200,visible.length);
    for(;shown<end;shown++){
      const row=visible[shown],el=document.createElement('div');el.className='compare-line '+row.kind;
      for(const number of [row.oldLine,row.newLine]){const n=document.createElement('span');n.className='compare-number';n.textContent=number??'';el.append(n);}
      const sign=document.createElement('span');sign.className='compare-sign';sign.textContent=row.kind==='add'?'+':row.kind==='remove'?'-':' ';el.append(sign);
      const code=document.createElement('code');
      const line=row.kind==='remove'?row.oldText:row.newText;
      for(const token of tokenizeABAP(line)){const span=document.createElement('span');span.className='orbit-token-'+token.kind;span.textContent=token.text;code.append(span);}
      el.append(code);part.append(el);
    }
    result.append(part);more.hidden=shown>=visible.length;more.textContent=`Show more (${visible.length-shown} remaining)`;
  }
  function display(){if(!diff)return;visible=diff.rows.filter(row=>!$('compareChangesOnly').checked||row.kind!=='same');shown=0;result.replaceChildren();if(!visible.length){const p=document.createElement('p');p.textContent='No differences with the selected options.';result.append(p);}addRows();}
  $('compareRun').onclick=()=>{if(!authorized())return;clearResult();try{diff=compareLines(original.value,modified.value,{ignoreWhitespace:$('compareIgnoreWhitespace').checked});status.textContent=`${diff.added} added · ${diff.removed} removed · ${diff.unchanged} unchanged${diff.coarse?' · Large changed block shown without minimal line matching':''}`;display();}catch(e){status.textContent=e.message;}};
  $('compareChangesOnly').onchange=display;more.onclick=addRows;
  for(const input of [original,modified])input.addEventListener('input',()=>{if(diff)clearResult();});
  $('compareIgnoreWhitespace').onchange=clearResult;
  $('compareSwap').onclick=()=>{[original.value,modified.value]=[modified.value,original.value];clearResult();};
  $('compareClear').onclick=()=>{if((!original.value&&!modified.value)||confirm('Clear both local versions?'))clear();};
  for(const [id,input] of [['compareCopyOriginal',original],['compareCopyModified',modified]])$(id).onclick=async()=>{if(!authorized())return;try{await navigator.clipboard.writeText(input.value);if(authorized()){status.textContent='Code copied.';window.OrbitFeedback?.done($(id),'✓ Copied','Code copied.');}}catch{if(authorized()){input.focus();input.select();status.textContent='Clipboard unavailable. Copy the selected text manually.';window.OrbitFeedback?.done($(id),'Copy manually','Clipboard unavailable. Copy manually.','error');}}};
  window.OrbitCodeCompare={clear,hasPending:()=>Boolean(original.value||modified.value)};
  new MutationObserver(()=>{if(document.body.hasAttribute('data-locked'))clear();}).observe(document.body,{attributes:true,attributeFilter:['data-locked']});
  window.addEventListener('pagehide',e=>{if(!e.persisted)clear();});
}
