import { randomUUID } from 'node:crypto';
import type PocketBase from 'pocketbase';
import { ClientResponseError } from 'pocketbase';
import { parseEnex, convertEnml, plainText, type ImportedNote } from './enex';
import { HttpError, assert } from './errors';
import { unpack, ownNotebook } from './store';
const previews=new Map<string,{owner:string;expires:number;notes:ImportedNote[];size:number;running:boolean}>();
function prune(){for(const [id,p]of previews)if(p.expires<Date.now()&&!p.running)previews.delete(id);}
async function existing(pb:PocketBase,hash:string){try{return await pb.collection('notes').getFirstListItem(pb.filter('source_hash = {:hash}',{hash}));}catch(e){if(e instanceof ClientResponseError&&e.status===404)return null;throw e;}}
export async function previewImport(pb:PocketBase,bytes:Buffer){
 prune();const owner=pb.authStore.record!.id;
 if([...previews.values()].filter(p=>p.owner===owner).length>=3)throw new HttpError(429,'Hay 3 importaciones pendientes. Confírmalas o espera una hora.');
 if([...previews.values()].reduce((s,p)=>s+p.size,0)+bytes.length>100*1024*1024)throw new HttpError(429,'El importador está ocupado. Inténtalo más tarde.');
 let notes;try{notes=parseEnex(bytes.toString('utf8'));}catch(e){throw new HttpError(400,(e as Error).message);}
 assert(notes.length,'No hay notas en el archivo');const seen=new Set<string>();const summary=[];
 for(const n of notes){const duplicate=seen.has(n.hash)||!!await existing(pb,n.hash);seen.add(n.hash);summary.push({title:n.title,created:n.created,resources:n.resources.length,warnings:n.warnings,duplicate});}
 const id=randomUUID();previews.set(id,{owner,expires:Date.now()+3600_000,notes,size:bytes.length,running:false});setTimeout(()=>{if(!previews.get(id)?.running)previews.delete(id);},3600_000).unref();return {id,notes:summary};
}
export async function confirmImport(pb:PocketBase,id:string,notebook:string){
 prune();const staged=previews.get(id);if(!staged||staged.owner!==pb.authStore.record!.id)throw new HttpError(404,'La vista previa ha caducado. Vuelve a seleccionar el archivo.');
 if(staged.running)throw new HttpError(409,'Esta importación ya está en curso');await ownNotebook(pb,notebook);staged.running=true;
 let imported=0,skipped=0;const warnings:string[]=[];
 try{
  for(const n of staged.notes){warnings.push(...n.warnings.map(w=>`${n.title}: ${w}`));if(await existing(pb,n.hash)){skipped++;continue;}
   let record;
   try{
    record=await pb.collection('notes').create({owner:pb.authStore.record!.id,notebook,title:n.title.trim()||'Sin título',content:'',text:'',tags:n.tags,version:1,source_hash:n.hash,source_created:n.created,source_updated:n.updated});
    const map=new Map<string,{id:string;mime:string;name:string}>();
    for(const r of n.resources){const file=await pb.collection('attachments').create({owner:pb.authStore.record!.id,note:record.id,filename:r.name.trim()||'Adjunto',mime:r.mime,source_hash:r.hash,file:new File([new Uint8Array(r.bytes)],r.name,{type:r.mime})});map.set(r.hash,{id:file.id,mime:r.mime,name:r.name});}
    const content=convertEnml(n.content,map);assert(content.length<=2_000_000,'El contenido convertido supera el tamaño permitido');
    await pb.collection('notes').update(record.id,{content,text:plainText(content),version:2},{headers:{'X-Expected-Version':'1'}});imported++;
   }catch(e){
    if(record){try{const current=await pb.collection('notes').getOne(record.id);await pb.collection('notes').update(record.id,{deleted:true,version:current.version+1},{headers:{'X-Expected-Version':String(current.version)}});await pb.collection('notes').delete(record.id);}catch{warnings.push(`${n.title}: quedó una importación incompleta. Revisa esta nota antes de repetir la importación.`);}}
    else if(await existing(pb,n.hash)){skipped++;continue;}
    warnings.push(`${n.title}: no se pudo importar. Las notas ya completadas se conservan; puedes volver a importar el archivo.`);
    if(e instanceof ClientResponseError&&e.status===401)throw new HttpError(401,'La sesión caducó durante la importación. Las notas completadas se conservan.');
   }
  }
  previews.delete(id);return {imported,skipped,warnings};
 }finally{staged.running=false;}
}
export {unpack};
