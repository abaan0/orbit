// Lightweight feedback: no polling, new dependencies, network calls or stored content.
(() => {
'use strict';
const states=new WeakMap();
let toastTimer=null,toast=null;
function clear(button){
 const state=button&&states.get(button);
 if(!state)return;
 clearTimeout(state.timer);button.textContent=state.label;
 button.removeAttribute('data-feedback');button.removeAttribute('aria-busy');states.delete(button);
}
function label(button,text,type='success',duration=2000){
 if(!button)return;
 const previous=states.get(button);
 if(previous)clearTimeout(previous.timer);
 const state={label:previous?.label??button.textContent,timer:null};
 states.set(button,state);button.textContent=text;button.dataset.feedback=type;
 if(type==='pending')button.setAttribute('aria-busy','true');else button.removeAttribute('aria-busy');
 if(duration>0)state.timer=setTimeout(()=>{if(states.get(button)===state)clear(button);},duration);
}
function notify(message,type='success'){
 if(!message)return;
 // Append within a modal when one is open so feedback remains visible in its top layer.
 const parent=document.querySelector('dialog[open]')||document.body;
 if(!toast){toast=document.createElement('div');toast.className='orbit-action-toast';toast.setAttribute('role','status');toast.setAttribute('aria-live','polite');toast.hidden=true;}
 if(toast.parentNode!==parent)parent.append(toast);
 clearTimeout(toastTimer);toast.dataset.feedback=type;toast.textContent=message;toast.hidden=false;
 toastTimer=setTimeout(()=>{toast.hidden=true;toast.textContent='';},3000);
}
function done(button,text,message=text,type='success'){label(button,text,type);notify(message,type);}
function reset(){clearTimeout(toastTimer);if(toast){toast.hidden=true;toast.textContent='';}}
window.OrbitFeedback={label,done,notify,clear,reset};
window.addEventListener('pagehide',reset);
})();
