import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { authenticate, SESSION_COOKIE } from '@/lib/pocketbase';
import { publicBaseUrl } from '@/lib/config';
import { note, notebooks, createNote, updateNote, unpack, HttpError, assert, text } from '@/lib/store';
import { previewImport, confirmImport } from '@/lib/imports';
export const runtime='nodejs';
export const dynamic='force-dynamic';
async function boundedBody(request:Request,max:number):Promise<Buffer>{
 const chunks:Uint8Array[]=[];let size=0;const reader=request.body?.getReader();assert(reader,'Cuerpo obligatorio');
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw new HttpError(413,`Archivo demasiado grande (máximo ${Math.floor(max/1024/1024)} MB)`);}chunks.push(value);}return Buffer.concat(chunks);
}
function attachment(row:RecordModel,size?:number){return {id:row.id,name:row.filename,mime:row.mime||'application/octet-stream',size};}
async function handle(request:Request){
 try{
  const url=new URL(request.url),path=url.pathname.slice(5).split('/'),method=request.method;
  if(method!=='GET'&&request.headers.get('origin')!==new URL(publicBaseUrl()).origin)throw new HttpError(403,'Origen de solicitud no permitido');
  const pb=await authenticate((await cookies()).get(SESSION_COOKIE)?.value),owner=pb.authStore.record!.id;
  const finish=(response:NextResponse)=>{response.headers.set('Cache-Control','private, no-store');response.headers.set('X-Content-Type-Options','nosniff');response.cookies.set(SESSION_COOKIE,pb.authStore.token,{httpOnly:true,secure:publicBaseUrl().startsWith('https:'),sameSite:'lax',path:'/',maxAge:7*86400});return response;};
  const json=(value:unknown,status=200)=>finish(NextResponse.json(value,{status}));
  const body=async()=>{try{const data=JSON.parse((await boundedBody(request,3*1024*1024)).toString());assert(data&&typeof data==='object'&&!Array.isArray(data),'JSON no válido');return data as Record<string,unknown>;}catch(e){if(e instanceof HttpError)throw e;throw new HttpError(400,'JSON no válido');}};
  if(path[0]==='bootstrap'&&method==='GET')return json({notebooks:await notebooks(pb),user:owner});
  if(path[0]==='notebooks'&&method==='POST'){
   const name=text((await body()).name,100);let existing:RecordModel|null=null;try{existing=await pb.collection('notebooks').getFirstListItem(pb.filter('name = {:name}',{name}));}catch(e){if(!(e instanceof ClientResponseError)||e.status!==404)throw e;}
   const book:RecordModel=existing??await pb.collection('notebooks').create<RecordModel>({owner,name});return json({id:book.id,name:book.name},existing?200:201);
  }
  if(path[0]==='notes'){
   const id=path[1];
   if(!id&&method==='GET'){
    const q=(url.searchParams.get('q')||'').slice(0,200),deleted=url.searchParams.get('deleted')==='1';
    const rows=await pb.collection('notes').getFullList({filter:pb.filter('deleted = {:deleted}'+(q?' && (title ~ {:q} || text ~ {:q})':''),{deleted,q}),sort:'-updated',fields:'id,notebook,title,tags,favorite,deleted,created,updated,version,source_created,text:excerpt(160)'});
    return json(rows.map(r=>{const n=unpack(r);const {content,...summary}=n;void content;return {...summary,preview:r['text:excerpt(160)']||r.text||''};}));
   }
   if(!id&&method==='POST')return json(await createNote(pb,text((await body()).notebook)),201);
   if(id&&method==='GET'){
    const n=await note(pb,id);return json({...n,attachments:(await pb.collection('attachments').getFullList({filter:pb.filter('note = {:id}',{id})})).map(row=>attachment(row))});
   }
   if(id&&method==='PUT')return json(await updateNote(pb,id,await body()));
   if(id&&path[2]==='attachments'&&method==='POST'){
    assert(!(await note(pb,id)).deleted,'Restaura la nota antes de adjuntar archivos');const bytes=await boundedBody(request,20*1024*1024);assert(bytes.length,'Archivo vacío');
    const name=text(decodeURIComponent(request.headers.get('x-filename')||'Adjunto'),255),mime=(request.headers.get('content-type')||'application/octet-stream').slice(0,150);
    const row=await pb.collection('attachments').create({owner,note:id,filename:name,mime,file:new File([new Uint8Array(bytes)],name,{type:mime})});return json(attachment(row,bytes.length),201);
   }
  }
  if(path[0]==='attachments'&&path.length===2&&path[1]&&method==='DELETE'){
   const row=await pb.collection('attachments').getOne(path[1]),parent=await note(pb,row.note);
   assert(!parent.deleted,'Restaura la nota antes de eliminar adjuntos');
   if([...parent.content.matchAll(/\/api\/attachments\/([a-z0-9-]+)/g)].some(match=>match[1]===row.id))throw new HttpError(409,'Primero quita la imagen o el enlace del texto de la nota y vuelve a eliminar el adjunto.');
   await pb.collection('attachments').delete(row.id);return json({deleted:true});
  }
  if(path[0]==='attachments'&&path[1]&&method==='GET'){
   const row=await pb.collection('attachments').getOne(path[1]),token=await pb.files.getToken();
   const file=await fetch(pb.files.getURL(row,row.file,{token}),{cache:'no-store',redirect:'error'});if(!file.ok)throw new HttpError(file.status===404?404:502,'No se pudo recuperar el archivo');
   // Trust the stored file's detected Content-Type, never the caller's mime metadata.
   const mime=file.headers.get('content-type')||'application/octet-stream',inline=['image/png','image/jpeg','image/gif','image/webp','image/avif'].includes(mime);
   return finish(new NextResponse(file.body,{headers:{'Content-Type':inline?mime:'application/octet-stream','Content-Disposition':`${inline?'inline':'attachment'}; filename*=UTF-8''${encodeURIComponent(row.filename).replace(/'/g,'%27')}`,'Content-Security-Policy':"default-src 'none'; sandbox"}}));
  }
  if(path[0]==='imports'&&method==='POST'){
   if(!path[1])return json(await previewImport(pb,await boundedBody(request,50*1024*1024)));
   return json(await confirmImport(pb,path[1],text((await body()).notebook)));
  }
  throw new HttpError(404,'Ruta no encontrada');
 }catch(e){
  let status=500,message='No se pudo completar la operación. Tus cambios locales se conservan.';
  if(e instanceof HttpError){status=e.status;message=e.message;}else if(e instanceof ClientResponseError){status=[400,401,403,404,429].includes(e.status)?e.status:503;message=status===404?'Registro no encontrado o sin permiso de acceso':status===401?'Tu sesión ha caducado. Vuelve a iniciar sesión.':status===400?'Los datos no cumplen las reglas de Notes. Revisa el contenido y las colecciones importadas.':status===429?'Demasiadas solicitudes. Espera un momento.':'No se puede conectar con LoboBase.';}
  // SDK exceptions can contain auth bodies; do not dump them into logs.
  return NextResponse.json({error:message},{status,headers:{'Cache-Control':'no-store'}});
 }
}
export const GET=handle;export const POST=handle;export const PUT=handle;export const DELETE=handle;
