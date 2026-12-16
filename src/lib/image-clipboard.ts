import { INLINE_IMAGE_TYPES } from './clipboard';

export type ImageReference={src:string;name:string};
export function privateImageReference(html:string):ImageReference|null{
 if(!html)return null;
 const doc=new DOMParser().parseFromString(html,'text/html'),images=doc.querySelectorAll('img');
 if(images.length!==1)return null;
 const image=images[0];
 if(!image.hasAttribute('data-cloudnotes-image')&&doc.body.textContent?.trim())return null;
 try{
  const url=new URL(image.getAttribute('src')||'',location.origin);
  if(url.origin!==location.origin||!/^\/api\/attachments\/[a-z0-9-]+$/.test(url.pathname)||url.search||url.hash)return null;
  return {src:url.pathname,name:image.getAttribute('alt')||'Imagen copiada.png'};
 }catch{return null;}
}
export async function attachmentImage(reference:ImageReference):Promise<File>{
 const url=new URL(reference.src,location.origin);
 if(url.origin!==location.origin||!/^\/api\/attachments\/[a-z0-9-]+$/.test(url.pathname)||url.search||url.hash)throw new Error('La imagen no pertenece a los adjuntos de CloudNotes.');
 const response=await fetch(url.pathname,{credentials:'same-origin',cache:'no-store',redirect:'error'});
 if(!response.ok)throw new Error('No se pudo leer la imagen privada. Comprueba tu sesión y vuelve a intentarlo.');
 const blob=await response.blob();
 if(!INLINE_IMAGE_TYPES.includes(blob.type))throw new Error('Este archivo no se puede copiar como imagen.');
 return new File([blob],reference.name,{type:blob.type});
}
async function clipboardPng(file:Blob):Promise<Blob>{
 if(file.type==='image/png')return file;
 const bitmap=await createImageBitmap(file);
 try{
  const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
  const context=canvas.getContext('2d');if(!context)throw new Error('No se pudo preparar la imagen para copiarla.');
  context.drawImage(bitmap,0,0);
  return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('No se pudo copiar la imagen.')),'image/png'));
 }finally{bitmap.close();}
}
export function writeImageClipboard(reference:ImageReference):Promise<void>{
 if(!navigator.clipboard?.write||typeof ClipboardItem==='undefined')return Promise.reject(new Error('Tu navegador no permite copiar imágenes al portapapeles.'));
 const image=document.createElement('img');image.setAttribute('data-cloudnotes-image','true');image.src=new URL(reference.src,location.origin).href;image.alt=reference.name;
 // Call write synchronously in the user gesture; Safari can then await the image data safely.
 return navigator.clipboard.write([new ClipboardItem({
  'image/png':attachmentImage(reference).then(clipboardPng),
  'text/html':new Blob([image.outerHTML],{type:'text/html'}),
  'text/plain':new Blob([reference.name],{type:'text/plain'}),
 })]);
}
export async function readImageClipboard():Promise<File[]>{
 if(!navigator.clipboard?.read)throw new Error('Tu navegador no permite leer imágenes. Prueba con Ctrl+V o Cmd+V.');
 const items=await navigator.clipboard.read();
 for(const item of items){
  if(item.types.includes('text/html')){
   const reference=privateImageReference(await(await item.getType('text/html')).text());
   if(reference)return [await attachmentImage(reference)];
  }
 }
 const files:File[]=[];
 for(const item of items)for(const type of item.types){
  if(INLINE_IMAGE_TYPES.includes(type)){const blob=await item.getType(type);files.push(new File([blob],'Imagen pegada.png',{type}));break;}
 }
 if(!files.length)throw new Error('El portapapeles no contiene una imagen.');
 return files;
}
export function imageClipboardError(error:unknown):string{
 return error instanceof DOMException&&error.name==='NotAllowedError'?'Permite el acceso al portapapeles del navegador y vuelve a intentarlo.':error instanceof Error?error.message:'No se pudo completar la acción con la imagen.';
}
