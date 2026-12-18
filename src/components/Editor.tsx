'use client';
import { forwardRef, useImperativeHandle, useEffect, useRef, useState } from 'react';
import { useEditor, useEditorState, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { TableKit } from '@tiptap/extension-table';
import { Fragment, Slice } from '@tiptap/pm/model';
import { NodeSelection } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import type { EditorView } from '@tiptap/pm/view';
import { privateImageReference, attachmentImage, readImageClipboard, writeImageClipboard, imageClipboardError } from '@/lib/image-clipboard';
import { clipboardImages, INLINE_IMAGE_TYPES, type UploadedImage } from '@/lib/clipboard';
import { Bold, Italic, Underline, List, ListOrdered, ListTodo, Link2, Heading2, Quote, Undo2, Redo2, Copy, Scissors, ClipboardPaste, Trash2, Strikethrough, Table2, Plus } from 'lucide-react';
const shortcuts:Record<string,{name:string;key:string}>={Negrita:{name:'Bold',key:'b'},Cursiva:{name:'Italic',key:'i'},Subrayado:{name:'Underline',key:'u'},Tachado:{name:'Strikethrough',key:'s'},Título:{name:'Heading',key:'h'},Lista:{name:'Bullet list',key:'l'},'Lista numerada':{name:'Ordered list',key:'o'},'Lista de tareas':{name:'Checklist',key:'c'},Cita:{name:'Quote',key:'q'},Enlace:{name:'Link',key:'k'},'Insertar tabla':{name:'Table',key:'t'},Deshacer:{name:'Undo',key:'z'},Rehacer:{name:'Redo',key:'y'}};
export type EditorHandle={insertAttachment:(id:string,name:string,mime:string)=>void};
const Editor=forwardRef<EditorHandle,{content:string;disabled:boolean;onChange:(html:string)=>void;onPasteImages:(files:File[])=>Promise<UploadedImage[]>;onError:(message:string)=>void}>(function Editor({content,disabled,onChange,onPasteImages,onError},ref){
 const [imageSelected,setImageSelected]=useState(false),[clipboardBusy,setClipboardBusy]=useState(false);
 const [tableMenu,setTableMenu]=useState(false),[tableRows,setTableRows]=useState('3'),[tableCols,setTableCols]=useState('3'),[headerRow,setHeaderRow]=useState(true);
 const shortcutActions=useRef<Record<string,()=>void>>({});
 const restoreFocus=useRef(false),locked=useRef(false),paste=useRef({disabled,onPasteImages,onError});paste.current={disabled:disabled||clipboardBusy,onPasteImages,onError};
 function imageSelection(view:EditorView){const selection=view.state.selection;return selection instanceof NodeSelection&&selection.node.type.name==='image'?selection:null;}
 function removeImage(view:EditorView){if(paste.current.disabled||locked.current||!imageSelection(view))return;view.dispatch(closeHistory(view.state.tr.deleteSelection()).scrollIntoView());view.focus();}
 async function copyImage(view:EditorView,cut=false){
  const selection=imageSelection(view);if(!selection||paste.current.disabled||locked.current)return;
  const original=selection.node,bookmark=selection.getBookmark();locked.current=true;setClipboardBusy(true);
  try{
   await writeImageClipboard({src:original.attrs.src,name:original.attrs.alt||'Imagen copiada.png'});
   if(cut&&!view.isDestroyed){
    const selected=bookmark.resolve(view.state.doc);
    if(!(selected instanceof NodeSelection)||!selected.node.eq(original))throw new Error('Imagen copiada. Vuelve a seleccionarla para cortarla.');
    view.dispatch(closeHistory(view.state.tr.setSelection(selected).deleteSelection()).scrollIntoView());view.focus();
   }
  }catch(error){if(!view.isDestroyed)paste.current.onError(imageClipboardError(error));}
  finally{locked.current=false;restoreFocus.current=!view.isDestroyed;setClipboardBusy(false);}
 }
 async function pasteImageFiles(view:EditorView,files:()=>Promise<File[]>){
  if(paste.current.disabled||locked.current)return;
  const bookmark=view.state.selection.getBookmark();locked.current=true;setClipboardBusy(true);
  try{
   const selectedFiles=await files();if(view.isDestroyed)return;
   const images=await paste.current.onPasteImages(selectedFiles);
   if(view.isDestroyed||!images.length)return;
   const nodes=images.map(image=>view.state.schema.nodes.image.create({src:`/api/attachments/${image.id}`,alt:image.name}));
   view.dispatch(closeHistory(view.state.tr.setSelection(bookmark.resolve(view.state.doc)).replaceSelection(new Slice(Fragment.fromArray(nodes),0,0))).scrollIntoView());view.focus();
  }catch(error){if(!view.isDestroyed)paste.current.onError(imageClipboardError(error));}
  finally{locked.current=false;restoreFocus.current=!view.isDestroyed;setClipboardBusy(false);}
 }
 const editor=useEditor({extensions:[StarterKit.configure({link:{openOnClick:false}}),Image,TaskList,TaskItem.configure({nested:true}),TableKit.configure({table:{resizable:true,renderWrapper:true,cellMinWidth:40}})],content,immediatelyRender:false,editable:!disabled,onUpdate:({editor})=>onChange(editor.getHTML()),onSelectionUpdate:({editor})=>setImageSelected(!!imageSelection(editor.view)),editorProps:{
  attributes:{'aria-label':'Contenido de la nota','class':'note-content'},
  handleClickOn(view,_pos,node,nodePos,_event,direct){
   if(!direct||node.type.name!=='image'||paste.current.disabled||locked.current)return false;
   view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc,nodePos)));view.focus();return true;
  },
  handleKeyDown(view,event){if(event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.isComposing&&!event.getModifierState('AltGraph')){const key=/^[a-z]$/i.test(event.key)?event.key.toLowerCase():event.code.replace(/^Key/,'').toLowerCase(),action=shortcutActions.current[key];if(action){event.preventDefault();if(!event.repeat&&!paste.current.disabled&&!locked.current)action();return true;}}if((event.key==='Delete'||event.key==='Backspace')&&imageSelection(view)){event.preventDefault();removeImage(view);return true;}return false;},
  handleDOMEvents:{
   copy(view,event){if(!imageSelection(view))return false;event.preventDefault();void copyImage(view);return true;},
   cut(view,event){if(!imageSelection(view))return false;event.preventDefault();void copyImage(view,true);return true;},
  },
  handlePaste(view,event){
   const reference=privateImageReference(event.clipboardData?.getData('text/html')||'');
   const files=reference?null:clipboardImages(event.clipboardData);if(!reference&&!files?.length)return false;
   event.preventDefault();if(!paste.current.disabled&&!locked.current)void pasteImageFiles(view,()=>reference?attachmentImage(reference).then(file=>[file]):Promise.resolve(files!));
   return true;
  },
 }});
 useEffect(()=>{editor?.setEditable(!disabled&&!clipboardBusy,false);if(editor&&!disabled&&!clipboardBusy&&restoreFocus.current){restoreFocus.current=false;editor.view.focus();}},[editor,disabled,clipboardBusy]);
 useImperativeHandle(ref,()=>({insertAttachment:(id,name,mime)=>{if(!editor)return;if(INLINE_IMAGE_TYPES.includes(mime))editor.chain().focus().setImage({src:`/api/attachments/${id}`,alt:name}).run();else editor.chain().focus().insertContent([{type:'text',text:name,marks:[{type:'link',attrs:{href:`/api/attachments/${id}`}}]},{type:'paragraph'}]).run();}}),[editor]);
 const tableState=useEditorState({editor,selector:({editor})=>{
  if(!editor)return null;
  let header=false;const {$from}=editor.state.selection;
  for(let depth=$from.depth;depth>0;depth--){const node=$from.node(depth);if(node.type.name==='table'){const row=node.firstChild;header=!!row?.childCount;row?.forEach(cell=>{if(cell.type.name!=='tableHeader')header=false;});break;}}
  return {inside:editor.isActive('table'),header,merge:editor.can().mergeCells(),split:editor.can().splitCell(),marks:['bold','italic','underline','strike','heading','bulletList','orderedList','taskList','blockquote','link'].map(mark=>editor.isActive(mark))};
 }});
 if(!editor)return <div className="editor-loading">Preparando editor…</div>;
 const tools=[{label:'Negrita',icon:Bold,active:editor.isActive('bold'),run:()=>editor.chain().focus().toggleBold().run()},{label:'Cursiva',icon:Italic,active:editor.isActive('italic'),run:()=>editor.chain().focus().toggleItalic().run()},{label:'Subrayado',icon:Underline,active:editor.isActive('underline'),run:()=>editor.chain().focus().toggleUnderline().run()},{label:'Tachado',icon:Strikethrough,active:editor.isActive('strike'),run:()=>editor.chain().focus().toggleStrike().run()},{label:'Insertar tabla',icon:Table2,active:tableMenu,run:()=>setTableMenu(open=>!open)},{label:'Título',icon:Heading2,active:editor.isActive('heading'),run:()=>editor.chain().focus().toggleHeading({level:2}).run()},{label:'Lista',icon:List,active:editor.isActive('bulletList'),run:()=>editor.chain().focus().toggleBulletList().run()},{label:'Lista numerada',icon:ListOrdered,active:editor.isActive('orderedList'),run:()=>editor.chain().focus().toggleOrderedList().run()},{label:'Lista de tareas',icon:ListTodo,active:editor.isActive('taskList'),run:()=>editor.chain().focus().toggleTaskList().run()},{label:'Cita',icon:Quote,active:editor.isActive('blockquote'),run:()=>editor.chain().focus().toggleBlockquote().run()},{label:'Enlace',icon:Link2,active:editor.isActive('link'),run:()=>{const href=prompt('Dirección del enlace (https://…)');if(href&&/^https?:\/\//i.test(href))editor.chain().focus().setLink({href}).run();}},{label:'Deshacer',icon:Undo2,active:false,run:()=>editor.chain().focus().undo().run()},{label:'Rehacer',icon:Redo2,active:false,run:()=>editor.chain().focus().redo().run()},{label:'Pegar imagen',icon:ClipboardPaste,active:false,run:()=>void pasteImageFiles(editor.view,readImageClipboard)}];
 shortcutActions.current=Object.fromEntries(tools.filter(tool=>shortcuts[tool.label]&&!(tool.label==='Insertar tabla'&&tableState?.inside)).map(tool=>[shortcuts[tool.label].key,tool.run]));
 const structural=()=>editor.chain().focus().command(({tr})=>{closeHistory(tr);return true;});
 const tableActions=[
  {label:'Añadir fila antes',text:'Fila arriba',run:()=>structural().addRowBefore().run()},
  {label:'Añadir fila después',text:'Fila abajo',run:()=>structural().addRowAfter().run()},
  {label:'Eliminar fila',text:'Eliminar fila',run:()=>structural().deleteRow().run()},
  {label:'Añadir columna antes',text:'Columna antes',run:()=>structural().addColumnBefore().run()},
  {label:'Añadir columna después',text:'Columna después',run:()=>structural().addColumnAfter().run()},
  {label:'Eliminar columna',text:'Eliminar columna',run:()=>structural().deleteColumn().run()},
  {label:'Fila de encabezado',text:'Encabezado',run:()=>structural().toggleHeaderRow().run(),pressed:tableState?.header},
  {label:'Combinar celdas',text:'Combinar celdas',run:()=>structural().mergeCells().run(),blocked:!tableState?.merge},
  {label:'Dividir celda',text:'Dividir celda',run:()=>structural().splitCell().run(),blocked:!tableState?.split},
  {label:'Eliminar tabla',text:'Eliminar tabla',run:()=>structural().deleteTable().run()},
 ];
 const rows=Number(tableRows),cols=Number(tableCols),validSize=Number.isInteger(rows)&&Number.isInteger(cols)&&rows>=1&&rows<=20&&cols>=1&&cols<=20;
 return <><div className="format-toolbar" role="toolbar" aria-label="Formato de texto">{tools.map(({label,icon:Icon,active,run})=><button key={label} title={shortcuts[label]?`${shortcuts[label].name} · ${label} (Alt+${shortcuts[label].key.toUpperCase()})`:label} aria-label={label} aria-keyshortcuts={shortcuts[label]?`Alt+${shortcuts[label].key.toUpperCase()}`:undefined} aria-pressed={active} disabled={disabled||clipboardBusy||(label==='Insertar tabla'&&tableState?.inside)} onMouseDown={event=>event.preventDefault()} onClick={run}><Icon size={17}/></button>)}</div>{tableMenu&&<form className="table-insert-panel" aria-label="Insertar tabla" onSubmit={event=>{event.preventDefault();if(!validSize||disabled||clipboardBusy||tableState?.inside)return;if(structural().insertTable({rows,cols,withHeaderRow:headerRow}).run())setTableMenu(false);}}><label>Filas<input type="number" min="1" max="20" required value={tableRows} disabled={disabled||clipboardBusy} onChange={event=>setTableRows(event.target.value)}/></label><label>Columnas<input type="number" min="1" max="20" required value={tableCols} disabled={disabled||clipboardBusy} onChange={event=>setTableCols(event.target.value)}/></label><label className="table-header-choice"><input type="checkbox" checked={headerRow} disabled={disabled||clipboardBusy} onChange={event=>setHeaderRow(event.target.checked)}/>Primera fila como encabezado</label><button className="primary-button" type="submit" disabled={!validSize||disabled||clipboardBusy||tableState?.inside}><Plus size={14}/>Insertar</button><button type="button" onClick={()=>setTableMenu(false)}>Cancelar</button></form>}{tableState?.inside&&<div className="table-toolbar" role="toolbar" aria-label="Editar tabla"><span>Tabla</span>{tableActions.map(action=><button type="button" key={action.label} title={action.label} aria-label={action.label} aria-pressed={action.pressed} disabled={disabled||clipboardBusy||action.blocked} onMouseDown={event=>event.preventDefault()} onClick={action.run}>{action.label==='Eliminar tabla'&&<Trash2 size={13}/>} {action.text}</button>)}</div>}{imageSelected&&<div className="image-toolbar" role="toolbar" aria-label="Acciones de imagen"><span>Imagen seleccionada</span><button aria-label="Copiar imagen" disabled={disabled||clipboardBusy} onMouseDown={e=>e.preventDefault()} onClick={()=>void copyImage(editor.view)}><Copy size={15}/>Copiar</button><button aria-label="Cortar imagen" disabled={disabled||clipboardBusy} onMouseDown={e=>e.preventDefault()} onClick={()=>void copyImage(editor.view,true)}><Scissors size={15}/>Cortar</button><button aria-label="Borrar imagen" disabled={disabled||clipboardBusy} onMouseDown={e=>e.preventDefault()} onClick={()=>removeImage(editor.view)}><Trash2 size={15}/>Borrar</button></div>}<EditorContent editor={editor}/></>;
});export default Editor;
