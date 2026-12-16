'use client';
import { forwardRef, useImperativeHandle, useEffect, useRef } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { TableKit } from '@tiptap/extension-table';
import { Fragment, Slice } from '@tiptap/pm/model';
import { clipboardImages, INLINE_IMAGE_TYPES, type UploadedImage } from '@/lib/clipboard';
import { Bold, Italic, Underline, List, ListOrdered, ListTodo, Link2, Heading2, Quote, Undo2, Redo2 } from 'lucide-react';
export type EditorHandle={insertAttachment:(id:string,name:string,mime:string)=>void};
const Editor=forwardRef<EditorHandle,{content:string;disabled:boolean;onChange:(html:string)=>void;onPasteImages:(files:File[])=>Promise<UploadedImage[]>;onError:(message:string)=>void}>(function Editor({content,disabled,onChange,onPasteImages,onError},ref){
 const paste=useRef({disabled,onPasteImages,onError});paste.current={disabled,onPasteImages,onError};
 const editor=useEditor({extensions:[StarterKit.configure({link:{openOnClick:false}}),Image,TaskList,TaskItem.configure({nested:true}),TableKit],content,immediatelyRender:false,editable:!disabled,onUpdate:({editor})=>onChange(editor.getHTML()),editorProps:{attributes:{'aria-label':'Contenido de la nota','class':'note-content'},handlePaste(view,event){
  const files=clipboardImages(event.clipboardData);if(!files.length)return false;
  event.preventDefault();if(paste.current.disabled)return true;
  const bookmark=view.state.selection.getBookmark();
  void paste.current.onPasteImages(files).then(images=>{
   if(view.isDestroyed||!images.length)return;
   const nodes=images.map(image=>view.state.schema.nodes.image.create({src:`/api/attachments/${image.id}`,alt:image.name}));
   const selection=bookmark.resolve(view.state.doc);
   view.dispatch(view.state.tr.setSelection(selection).replaceSelection(new Slice(Fragment.fromArray(nodes),0,0)).scrollIntoView());view.focus();
  }).catch(()=>{if(!view.isDestroyed)paste.current.onError('Las imágenes se han adjuntado, pero no se pudieron insertar. Vuelve a abrir la nota.');});
  return true;
 }}});
 useEffect(()=>{editor?.setEditable(!disabled,false);},[editor,disabled]);
 useImperativeHandle(ref,()=>({insertAttachment:(id,name,mime)=>{if(!editor)return;if(INLINE_IMAGE_TYPES.includes(mime))editor.chain().focus().setImage({src:`/api/attachments/${id}`,alt:name}).run();else editor.chain().focus().insertContent([{type:'text',text:name,marks:[{type:'link',attrs:{href:`/api/attachments/${id}`}}]},{type:'paragraph'}]).run();}}),[editor]);
 if(!editor)return <div className="editor-loading">Preparando editor…</div>;
 const tools=[{label:'Negrita',icon:Bold,active:editor.isActive('bold'),run:()=>editor.chain().focus().toggleBold().run()},{label:'Cursiva',icon:Italic,active:editor.isActive('italic'),run:()=>editor.chain().focus().toggleItalic().run()},{label:'Subrayado',icon:Underline,active:editor.isActive('underline'),run:()=>editor.chain().focus().toggleUnderline().run()},{label:'Título',icon:Heading2,active:editor.isActive('heading'),run:()=>editor.chain().focus().toggleHeading({level:2}).run()},{label:'Lista',icon:List,active:editor.isActive('bulletList'),run:()=>editor.chain().focus().toggleBulletList().run()},{label:'Lista numerada',icon:ListOrdered,active:editor.isActive('orderedList'),run:()=>editor.chain().focus().toggleOrderedList().run()},{label:'Lista de tareas',icon:ListTodo,active:editor.isActive('taskList'),run:()=>editor.chain().focus().toggleTaskList().run()},{label:'Cita',icon:Quote,active:editor.isActive('blockquote'),run:()=>editor.chain().focus().toggleBlockquote().run()},{label:'Enlace',icon:Link2,active:editor.isActive('link'),run:()=>{const href=prompt('Dirección del enlace (https://…)');if(href&&/^https?:\/\//i.test(href))editor.chain().focus().setLink({href}).run();}},{label:'Deshacer',icon:Undo2,active:false,run:()=>editor.chain().focus().undo().run()},{label:'Rehacer',icon:Redo2,active:false,run:()=>editor.chain().focus().redo().run()}];
 return <><div className="format-toolbar" role="toolbar" aria-label="Formato de texto">{tools.map(({label,icon:Icon,active,run})=><button key={label} title={label} aria-label={label} aria-pressed={active} disabled={disabled} onClick={run}><Icon size={17}/></button>)}</div><EditorContent editor={editor}/></>;
});export default Editor;
