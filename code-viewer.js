// Small ABAP-specific highlighter: always uses textContent, never interprets source as HTML.
const KEYWORDS = new Set(('ABAP REPORT PROGRAM INCLUDE TABLES TYPES TYPE DATA CONSTANTS STATICS FIELD-SYMBOLS PARAMETERS SELECT-OPTIONS BEGIN END OF LIKE STANDARD SORTED HASHED TABLE WITH UNIQUE NON-UNIQUE KEY INITIAL SIZE VALUE REF TO NEW CONV CAST CORRESPONDING EXACT REDUCE FILTER FOR IN LET THEN ELSE WHEN BASE LINE_EXISTS LINE_INDEX READ INSERT APPEND MODIFY DELETE CLEAR FREE REFRESH COLLECT SORT LOOP AT INTO ASSIGNING REFERENCE WHERE GROUP BY ENDLOOP ENDAT IF ELSEIF ENDIF CASE ENDCASE DO ENDDO WHILE ENDWHILE CHECK CONTINUE EXIT RETURN TRY CATCH CLEANUP ENDTRY RAISE EXCEPTION RESUME CLASS DEFINITION IMPLEMENTATION ENDCLASS PUBLIC PROTECTED PRIVATE SECTION INTERFACE ENDINTERFACE METHODS CLASS-METHODS METHOD ENDMETHOD EXPORTING IMPORTING CHANGING RETURNING RECEIVING RAISING OPTIONAL DEFAULT FORM ENDFORM PERFORM USING FUNCTION ENDFUNCTION CALL FUNCTION MODULE ENDMODULE MESSAGE WRITE ULINE SKIP CONCATENATE SPLIT CONDENSE TRANSLATE SHIFT REPLACE FIND MATCH OFFSET LENGTH INCREMENT DECREMENT ADD SUBTRACT MULTIPLY DIVIDE COMPUTE MOVE SELECT SINGLE FROM JOIN INNER LEFT RIGHT OUTER ON AS INTO APPENDING CORRESPONDING FIELDS FOR ALL ENTRIES WHERE AND OR NOT IS INITIAL BOUND ASSIGNED SUPPLIED NULL EXISTS BETWEEN IN LIKE ORDER BY GROUP HAVING UP ROWS ENDSELECT UPDATE SET COMMIT ROLLBACK WORK WAIT ASSERT BREAK-POINT AUTHORITY-CHECK CREATE OBJECT GET REFERENCE DESCRIBE LINES LINE TYPE-POOLS ENHANCEMENT ENDENHANCEMENT BADI TEST-SEAM END-TEST-SEAM TEST-INJECTION END-TEST-INJECTION').split(/\s+/));
export function tokenizeABAP(line){
  if(line.length>20000)return [{kind:'plain',text:line}];
  if(line.startsWith('*'))return [{kind:'comment',text:line}];
  const tokens=[];let i=0;
  while(i<line.length){
    const rest=line.slice(i);const c=rest[0];let match,kind='plain';
    if(c==='"'){tokens.push({kind:'comment',text:rest});break;}
    if(c==="'"||c==='`'){
      let j=i+1;while(j<line.length){if(line[j]===c){if(line[j+1]===c){j+=2;continue;}j++;break;}j++;}
      tokens.push({kind:'string',text:line.slice(i,j)});i=j;continue;
    }
    if(c==='|'){
      let j=i+1;while(j<line.length){if(line[j]==='\\'){j+=2;continue;}if(line[j++]==='|')break;}
      tokens.push({kind:'string',text:line.slice(i,j)});i=j;continue;
    }
    if((match=/^[A-Za-z_][A-Za-z0-9_]*(?:-[A-Za-z_][A-Za-z0-9_]*)*/.exec(rest)))kind=KEYWORDS.has(match[0].toUpperCase())?'keyword':'plain';
    else if((match=/^\d+(?:\.\d+)?\b/.exec(rest)))kind='number';
    else match=/^[ \t]+|^./u.exec(rest)||[c];
    tokens.push({kind,text:match[0]});i+=match[0].length;
  }
  return tokens;
}
export function codeFilename(language){return 'orbit-code.'+({abap:'abap',sql:'sql',javascript:'js',js:'js',json:'json',html:'html',css:'css',xml:'xml',python:'py',java:'java',typescript:'ts',ts:'ts',cds:'ddl',text:'txt'}[language.toLowerCase()]||'txt');}
export function createCodeBlock(language,source,copyText){
  const outer=document.createElement('div');outer.className='code-block orbit-code-block';
  const lines=source.split('\n'),isABAP=/^abap$/i.test(language),long=lines.length>80;
  const header=document.createElement('div');header.className='code-header orbit-code-header';
  const label=document.createElement('span');label.textContent=`${language} · ${lines.length.toLocaleString()} lines`;
  const actions=document.createElement('div');actions.className='orbit-code-actions';
  const button=(text,fn)=>{const b=document.createElement('button');b.type='button';b.className='copy-btn';b.textContent=text;b.addEventListener('click',fn);return b;};
  const copy=button('Copy code',()=>copyText(source,copy));
  const download=button(isABAP?'Download .abap':'Download',()=>{
    const url=URL.createObjectURL(new Blob([source],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=codeFilename(language);document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
  });
  const pre=document.createElement('pre');pre.className='orbit-code-lines';const code=document.createElement('code');pre.append(code);
  let expanded=!long,rendered=0;
  function draw(count){
    const frag=document.createDocumentFragment();
    for(let i=rendered;i<Math.min(count,lines.length);i++){
      const row=document.createElement('span');row.className='orbit-code-line';
      const number=document.createElement('span');number.className='orbit-line-number';number.setAttribute('aria-hidden','true');number.textContent=String(i+1);
      const content=document.createElement('span');content.className='orbit-line-content';
      if(isABAP){for(const t of tokenizeABAP(lines[i])){if(t.kind==='plain')content.append(document.createTextNode(t.text));else{const span=document.createElement('span');span.className='orbit-token-'+t.kind;span.textContent=t.text;content.append(span);}}}
      else content.textContent=lines[i];
      row.append(number,content);frag.append(row);
    }
    rendered=Math.max(rendered,Math.min(count,lines.length));code.append(frag);
  }
  let toggle;
  function paint(){
    if(expanded){draw(lines.length);pre.classList.remove('orbit-code-collapsed');}
    else{if(rendered>80){code.replaceChildren();rendered=0;}draw(80);pre.classList.add('orbit-code-collapsed');}
    if(toggle){toggle.textContent=expanded?'Collapse':'Show all '+lines.length.toLocaleString()+' lines';toggle.setAttribute('aria-expanded',String(expanded));}
  }
  actions.append(copy,download);
  if(long){toggle=button('',()=>{expanded=!expanded;paint();});actions.append(toggle);}
  header.append(label,actions);outer.append(header,pre);paint();return outer;
}
