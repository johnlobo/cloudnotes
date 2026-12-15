import PocketBase, { BaseAuthStore, ClientResponseError } from 'pocketbase';
import { HttpError } from './errors';
export const PB_URL=process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://cloudnotes.apps.vps1.digitalpartners.es';
export const SESSION_COOKIE='cloudnotes_pb';
export function newPocketBase(){const pb=new PocketBase(process.env.POCKETBASE_URL || PB_URL,new BaseAuthStore());pb.autoCancellation(false);return pb;}
export async function authenticate(token:string|undefined){
 if(!token)throw new HttpError(401,'Inicia sesión para continuar');
 const pb=newPocketBase();pb.authStore.save(token);
 try{await pb.collection('users').authRefresh();}catch(e){if(e instanceof ClientResponseError&&(e.status===401||e.status===403||e.status===400))throw new HttpError(401,'Tu sesión ha caducado. Vuelve a iniciar sesión.');throw e;}
 return pb;
}
