import {useEffect,useRef,useState} from 'react';

/**
 * Direct on-canvas text editing shared by title bars, lower thirds, tickers,
 * and synoptic objects. This component does not manage persistence: its caller
 * owns the value and saves edits through the existing scene-document store.
 */
export function EditableText({value,edit,label,className='',as:Tag='span',scrolling=false,multiline=false,onEditingChange}:{as?:'div'|'span';scrolling?:boolean;multiline?:boolean;onEditingChange?:(editing:boolean)=>void;value:string;edit?:(value:string)=>void;label:string;className?:string}){
 const ref=useRef<HTMLDivElement & HTMLSpanElement>(null);
 const [editing,setEditing]=useState(false);
 const cancel=useRef(false);

 const beginEdit=()=>{
  if(!edit||editing)return;
  cancel.current=false;
  setEditing(true);
 };

 useEffect(()=>{
  if(!editing||!ref.current)return;
  const element=ref.current;
  element.textContent=value;
  element.focus();
  // Replacing a default headline is one action: click and type.
  const selection=window.getSelection();
  if(selection){
   const range=document.createRange();
   range.selectNodeContents(element);
   selection.removeAllRanges();
   selection.addRange(range);
  }
 },[editing]);
 useEffect(()=>{onEditingChange?.(editing);},[editing]);

 return <Tag
  ref={ref}
  className={className||'synoptic-text'}
  data-inline-text="true"
  aria-label={label}
  role={editing?'textbox':undefined}
  contentEditable={editing}
  suppressContentEditableWarning
  spellCheck={false}
  tabIndex={edit?0:undefined}
  title={edit?`Click text to edit; ${multiline?'Ctrl+Enter':'Enter'} saves; Escape cancels`:undefined}
  onPointerDown={e=>{
   // Editing text is not a request to drag or resize its surrounding bar.
   // Preserve right-click propagation to the existing bar properties menu.
   if(edit&&e.button===0)e.stopPropagation();
  }}
  onClick={e=>{
   if(!edit)return;
   e.stopPropagation();
   beginEdit();
  }}
  onDoubleClick={e=>{if(!edit)return;e.stopPropagation();beginEdit();}}
  onKeyDown={e=>{
   e.stopPropagation();
   if(!editing&&(e.key==='Enter'||e.key==='F2')&&edit){
    e.preventDefault();beginEdit();
   }else if(editing&&e.key==='Escape'){
    cancel.current=true;
    e.currentTarget.textContent=value;
    e.currentTarget.blur();
   }else if(editing&&e.key==='Enter'&&(!multiline||e.ctrlKey)){
    e.preventDefault();e.currentTarget.blur();
   }
  }}
  onBlur={e=>{
   if(editing&&!cancel.current){
    const input=multiline?(e.currentTarget.innerText??e.currentTarget.textContent??'')
     :(e.currentTarget.textContent??'').replace(/[\r\n]+/g,' ');
    edit?.(input);
   }
   setEditing(false);
  }}
  onPaste={e=>{
   e.preventDefault();
   const input=multiline?e.clipboardData.getData('text/plain')
    :e.clipboardData.getData('text/plain').replace(/[\r\n]+/g,' ');
   const selection=window.getSelection();
   if(!selection?.rangeCount)return;
   const range=selection.getRangeAt(0);
   range.deleteContents();
   const node=document.createTextNode(input);
   range.insertNode(node);
   range.setStartAfter(node);
   range.collapse(true);
   selection.removeAllRanges();
   selection.addRange(range);
  }}
  style={edit?{cursor:'text'}:undefined}
 >{editing?undefined:scrolling?<span className="wxg-crawl">{value}</span>:value}</Tag>;
}
