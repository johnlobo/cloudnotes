import type PocketBase from 'pocketbase';
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { cleanHtml, plainText } from './html';
import { assert, HttpError, text } from './errors';
import type { Note } from './types';
export type {Note} from './types';
export {HttpError, assert, text} from './errors';
export function unpack(row:RecordModel):Note{return {id:row.id,notebook:row.notebook,title:row.title,content:cleanHtml(row.content||''),tags:Array.isArray(row.tags)?row.tags.filter((t:unknown)=>typeof t==='string'):[],favorite:!!row.favorite,deleted:!!row.deleted,created:String(row.source_created||row.created).replace(' ','T'),updated:String(row.updated).replace(' ','T'),version:row.version};}
export async function note(pb:PocketBase,id:string):Promise<Note>{return unpack(await pb.collection('notes').getOne(id));}
export async function notebooks(pb:PocketBase){
 let rows=await pb.collection('notebooks').getFullList({sort:'name'});
 if(!rows.length){try{await pb.collection('notebooks').create({owner:pb.authStore.record!.id,name:'Mis notas'});}catch(e){if(!(e instanceof ClientResponseError)||e.status!==400)throw e;}rows=await pb.collection('notebooks').getFullList({sort:'name'});}
 return rows.map(({id,name})=>({id,name}));
}
export async function ownNotebook(pb:PocketBase,id:string){await pb.collection('notebooks').getOne(id);}
export async function createNote(pb:PocketBase,notebook:string){await ownNotebook(pb,notebook);return unpack(await pb.collection('notes').create({owner:pb.authStore.record!.id,notebook,title:'Sin título',content:'<p></p>',text:'',tags:[],version:1}));}
export async function updateNote(pb:PocketBase,id:string,input:Record<string,unknown>){
 assert(Number.isInteger(input.version)&&Number(input.version)>0,'Versión obligatoria');const title=text(input.title,500);
 assert(typeof input.content==='string'&&input.content.length<=2_000_000,'Contenido demasiado grande');const notebook=text(input.notebook);await ownNotebook(pb,notebook);
 assert(Array.isArray(input.tags)&&input.tags.length<=50&&input.tags.every(t=>typeof t==='string'&&t.trim()&&t.length<=100),'Etiquetas no válidas');
 assert(typeof input.favorite==='boolean'&&typeof input.deleted==='boolean','Estado no válido');
 const content=cleanHtml(input.content);
 for(const [,attachment]of content.matchAll(/\/api\/attachments\/([a-z0-9-]+)/g)){const file=await pb.collection('attachments').getOne(attachment);assert(file.note===id,'Adjunto no válido');}
 try{return unpack(await pb.collection('notes').update(id,{notebook,title,content,text:plainText(content),tags:[...new Set((input.tags as string[]).map(t=>t.trim()))],favorite:input.favorite,deleted:input.deleted,version:Number(input.version)+1},{headers:{'X-Expected-Version':String(input.version)}}));}
 catch(e){if(e instanceof ClientResponseError&&e.status===404){const latest=await note(pb,id);if(latest.version!==input.version)throw new HttpError(409,'La nota cambió en otra ventana. Tu texto sigue aquí: descárgalo antes de abrir la versión más reciente.');}throw e;}
}
