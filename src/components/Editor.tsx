'use client';
import { forwardRef, useImperativeHandle, useEffect } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { TableKit } from '@tiptap/extension-table';
import { Bold, Italic, Underline, List, ListOrdered, ListTodo, Link2, Heading2, Quote, Undo2, Redo2 } from 'lucide-react';
export type EditorHandle={insertAttachment:(id:string,name:string,mime:string)=>void};
const Editor=forwardRef<EditorHandle,{content:string;disabled:boolean;onChange:(html:string)=>void}>(function Editor({content,disabled,onChange},ref){
 const editor=useEditor({extensions:[StarterKit.configure({link:{openOnClick:false}}),Image,TaskList,TaskItem.configure({nested:true}),TableKit],content,immediatelyRender:false,editable:!disabled,onUpdate:({editor})=>onChange(editor.getHTML()),editorProps:{attributes:{'aria-label':'Contenido de la nota','class':'note-content'}}});
 useEffect(()=>{editor?.setEditable(!disabled,false);},[editor,disabled]);
 useImperativeHandle(ref,()=>({insertAttachment:(id,name,mime)=>{if(!editor)return;if(['image/png','image/jpeg','image/gif','image/webp','image/avif'].includes(mime))editor.chain().focus().setImage({src:`/api/attachments/${id}`,alt:name}).run();else editor.chain().focus().insertContent([{type:'text',text:name,marks:[{type:'link',attrs:{href:`/api/attachments/${id}`}}]},{type:'paragraph'}]).run();}}),[editor]);
 if(!editor)return <div className="editor-loading">Preparando editor…</div>;
 const tools=[{label:'Negrita',icon:Bold,active:editor.isActive('bold'),run:()=>editor.chain().focus().toggleBold().run()},{label:'Cursiva',icon:Italic,active:editor.isActive('italic'),run:()=>editor.chain().focus().toggleItalic().run()},{label:'Subrayado',icon:Underline,active:editor.isActive('underline'),run:()=>editor.chain().focus().toggleUnderline().run()},{label:'Título',icon:Heading2,active:editor.isActive('heading'),run:()=>editor.chain().focus().toggleHeading({level:2}).run()},{label:'Lista',icon:List,active:editor.isActive('bulletList'),run:()=>editor.chain().focus().toggleBulletList().run()},{label:'Lista numerada',icon:ListOrdered,active:editor.isActive('orderedList'),run:()=>editor.chain().focus().toggleOrderedList().run()},{label:'Lista de tareas',icon:ListTodo,active:editor.isActive('taskList'),run:()=>editor.chain().focus().toggleTaskList().run()},{label:'Cita',icon:Quote,active:editor.isActive('blockquote'),run:()=>editor.chain().focus().toggleBlockquote().run()},{label:'Enlace',icon:Link2,active:editor.isActive('link'),run:()=>{const href=prompt('Dirección del enlace (https://…)');if(href&&/^https?:\/\//i.test(href))editor.chain().focus().setLink({href}).run();}},{label:'Deshacer',icon:Undo2,active:false,run:()=>editor.chain().focus().undo().run()},{label:'Rehacer',icon:Redo2,active:false,run:()=>editor.chain().focus().redo().run()}];
 return <><div className="format-toolbar" role="toolbar" aria-label="Formato de texto">{tools.map(({label,icon:Icon,active,run})=><button key={label} title={label} aria-label={label} aria-pressed={active} disabled={disabled} onClick={run}><Icon size={17}/></button>)}</div><EditorContent editor={editor}/></>;
});export default Editor;
