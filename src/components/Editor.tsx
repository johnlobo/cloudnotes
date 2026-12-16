'use client';
import { forwardRef, useImperativeHandle, useEffect, useRef, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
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
import { Bold, Italic, Underline, List, ListOrdered, ListTodo, Link2, Heading2, Quote, Undo2, Redo2, Copy, Scissors, ClipboardPaste, Trash2 } from 'lucide-react';
export type EditorHandle={insertAttachment:(id:string,name:string,mime:string)=>void};
const Editor=forwardRef<EditorHandle,{content:string;disabled:boolean;onChange:(html:string)=>void;onPasteImages:(files:File[])=>Promise<UploadedImage[]>;onError:(message:string)=>void}>(function Editor({content,disabled,onChange,onPasteImages,onError},ref){
 const [imageSelected,setImageSelected]=useState(false),[clipboardBusy,setClipboardBusy]=useState(false);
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
 const editor=useEditor({extensions:[StarterKit.configure({link:{openOnClick:false}}),Image,TaskList,TaskItem.configure({nested:true}),TableKit],content,immediatelyRender:false,editable:!disabled,onUpdate:({editor})=>onChange(editor.getHTML()),onSelectionUpdate:({editor})=>setImageSelected(!!imageSelection(editor.view)),editorProps:{
  attributes:{'aria-label':'Contenido de la nota','class':'note-content'},
  handleClickOn(view,_pos,node,nodePos,_event,direct){
   if(!direct||node.type.name!=='image'||paste.current.disabled||locked.current)return false;
   view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc,nodePos)));view.focus();return true;
  },
  handleKeyDown(view,event){if((event.key==='Delete'||event.key==='Backspace')&&imageSelection(view)){event.preventDefault();removeImage(view);return true;}return false;},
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
 if(!editor)return <div className="editor-loading">Preparando editor…</div>;
 const tools=[{label:'Negrita',icon:Bold,active:editor.isActive('bold'),run:()=>editor.chain().focus().toggleBold().run()},{label:'Cursiva',icon:Italic,active:editor.isActive('italic'),run:()=>editor.chain().focus().toggleItalic().run()},{label:'Subrayado',icon:Underline,active:editor.isActive('underline'),run:()=>editor.chain().focus().toggleUnderline().run()},{label:'Título',icon:Heading2,active:editor.isActive('heading'),run:()=>editor.chain().focus().toggleHeading({level:2}).run()},{label:'Lista',icon:List,active:editor.isActive('bulletList'),run:()=>editor.chain().focus().toggleBulletList().run()},{label:'Lista numerada',icon:ListOrdered,active:editor.isActive('orderedList'),run:()=>editor.chain().focus().toggleOrderedList().run()},{label:'Lista de tareas',icon:ListTodo,active:editor.isActive('taskList'),run:()=>editor.chain().focus().toggleTaskList().run()},{label:'Cita',icon:Quote,active:editor.isActive('blockquote'),run:()=>editor.chain().focus().toggleBlockquote().run()},{label:'Enlace',icon:Link2,active:editor.isActive('link'),run:()=>{const href=prompt('Dirección del enlace (https://…)');if(href&&/^https?:\/\//i.test(href))editor.chain().focus().setLink({href}).run();}},{label:'Deshacer',icon:Undo2,active:false,run:()=>editor.chain().focus().undo().run()},{label:'Rehacer',icon:Redo2,active:false,run:()=>editor.chain().focus().redo().run()},{label:'Pegar imagen',icon:ClipboardPaste,active:false,run:()=>void pasteImageFiles(editor.view,readImageClipboard)}];
 return <><div className="format-toolbar" role="toolbar" aria-label="Formato de texto">{tools.map(({label,icon:Icon,active,run})=><button key={label} title={label} aria-label={label} aria-pressed={active} disabled={disabled||clipboardBusy} onMouseDown={event=>event.preventDefault()} onClick={run}><Icon size={17}/></button>)}</div>{imageSelected&&<div className="image-toolbar" role="toolbar" aria-label="Acciones de imagen"><span>Imagen seleccionada</span><button aria-label="Copiar imagen" disabled={disabled||clipboardBusy} onMouseDown={e=>e.preventDefault()} onClick={()=>void copyImage(editor.view)}><Copy size={15}/>Copiar</button><button aria-label="Cortar imagen" disabled={disabled||clipboardBusy} onMouseDown={e=>e.preventDefault()} onClick={()=>void copyImage(editor.view,true)}><Scissors size={15}/>Cortar</button><button aria-label="Borrar imagen" disabled={disabled||clipboardBusy} onMouseDown={e=>e.preventDefault()} onClick={()=>removeImage(editor.view)}><Trash2 size={15}/>Borrar</button></div>}<EditorContent editor={editor}/></>;
});export default Editor;
