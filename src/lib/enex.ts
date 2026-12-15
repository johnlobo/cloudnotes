import { XMLParser, XMLValidator } from 'fast-xml-parser';
import sanitizeHtml from 'sanitize-html';
import { createHash } from 'node:crypto';
import { cleanHtml, plainText } from './html';
export type Resource = {bytes:Buffer;name:string;mime:string;hash:string};
export type ImportedNote = {title:string;content:string;tags:string[];created:string;updated:string;hash:string;resources:Resource[];warnings:string[]};
const list = <T>(v:T|T[]|undefined):T[]=>v===undefined?[]:Array.isArray(v)?v:[v];
const date=(v:unknown)=>{const s=String(v||'');const m=/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(s);if(!m)return null;const d=new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`);return Number.isNaN(d.getTime())?null:d.toISOString();};
export function parseEnex(xml:string):ImportedNote[] {
 if(/<!ENTITY/i.test(xml))throw new Error('No se permiten declaraciones de entidades XML.');
 const valid=XMLValidator.validate(xml);if(valid!==true)throw new Error('El archivo XML no es válido.');
 const data=new XMLParser({ignoreAttributes:false,parseTagValue:false,trimValues:false,processEntities:true}).parse(xml);
 if(!data['en-export'])throw new Error('El archivo no es una exportación ENEX.');
 const notes=list<Record<string,unknown>>(data['en-export'].note);
 if(notes.length>2000)throw new Error('Máximo 2000 notas por importación. Divide la exportación en varios archivos.');
 return notes.map(n=>{
  const warnings:string[]=[];const title=String(n.title||'Sin título').slice(0,500);const content=String(n.content||'');
  const resources:Resource[]=list<Record<string,unknown>>(n.resource as Record<string,unknown>|undefined).map((r,i)=>{
   const d=r.data as Record<string,string>|string;const encoded=typeof d==='string'?d:String(d?.['#text']||'');
   const base64=encoded.replace(/\s/g,'');if(base64&&!/^[A-Za-z0-9+/]*={0,2}$/.test(base64))throw new Error(`Adjunto con base64 inválido en «${title}»`);
   const bytes=Buffer.from(base64,'base64');if(bytes.length>20*1024*1024)throw new Error(`Adjunto mayor de 20 MB en «${title}»`);
   const attrs=r['resource-attributes'] as Record<string,string>|undefined;
   return {bytes,mime:String(r.mime||'application/octet-stream').slice(0,150),name:String(attrs?.['file-name']||`Adjunto ${i+1}`).slice(0,255),hash:createHash('md5').update(bytes).digest('hex')};
  });
  if(/evernote:\/\//i.test(content))warnings.push('Enlaces internos de Evernote: no se pueden reconstruir automáticamente.');
  if(/<en-crypt\b/i.test(content))warnings.push('Contiene texto cifrado: se conserva cifrado, sin descifrar.');
  if(/<img[^>]+src=["']https?:/i.test(content))warnings.push('Imágenes remotas omitidas para evitar rastreo.');
  for(const match of content.matchAll(/<en-media\b[^>]*hash=["']([^"']+)["']/gi))if(!resources.some(r=>r.hash===match[1]))warnings.push(`Falta un adjunto: ${match[1]}`);
  const created=date(n.created),updated=date(n.updated);if(!created||!updated)warnings.push('Fecha ausente o inválida: se usará la fecha de importación.');
  const tags=list(n.tag).map(String).map(t=>t.trim()).filter(Boolean);if(tags.length>50||tags.some(t=>t.length>100))warnings.push('Etiquetas limitadas a 50 y 100 caracteres por etiqueta.');
  const now=new Date().toISOString();
  return {title,content,tags:[...new Set(tags.slice(0,50).map(t=>t.slice(0,100)))],created:created||now,updated:updated||now,hash:createHash('sha256').update(JSON.stringify([String(n.title||''),String(n.created||''),content,resources.map(r=>r.hash)])).digest('hex'),resources,warnings};
 });
}
export function convertEnml(content:string,resources:Map<string,{id:string;mime:string;name:string}>):string {
 const converted=sanitizeHtml(content,{
  allowedTags:false,allowedAttributes:false,allowedSchemes:['http','https','mailto'],
  transformTags:{
   'en-note':'div',
   'en-todo':(_tag,a)=>({tagName:'input',attribs:{type:'checkbox',disabled:'disabled',...(a.checked==='true'?{checked:'checked'}:{})}}),
   'en-media':(_tag,a):sanitizeHtml.Tag=>{const r=resources.get(a.hash);return !r?{tagName:'span',attribs:{},text:'[Adjunto no disponible]'}:r.mime.startsWith('image/')&&r.mime!=='image/svg+xml'?{tagName:'img',attribs:{src:`/api/attachments/${r.id}`,alt:r.name}}:{tagName:'a',attribs:{href:`/api/attachments/${r.id}`},text:r.name};},
   'en-crypt':(_tag,a)=>({tagName:'pre',attribs:a}),
  },
 });
 return cleanHtml(converted);
}
export {plainText};
