import { randomBytes, timingSafeEqual } from 'node:crypto';
export const LOGIN_TTL=5*60;
export type PendingLogin={state:string;verifier:string;redirect:string;expires:number};
// Opaque browser cookie; verifier and OAuth state remain on this server, never in URLs or localStorage.
export class LoginStore {
 private entries=new Map<string,PendingLogin>();
 constructor(private now:()=>number=Date.now){}
 private prune(){for(const [id,p] of this.entries)if(p.expires<=this.now())this.entries.delete(id);}
 create(verifier:string,redirect:string){
  this.prune();if(this.entries.size>=1000)throw new Error('Too many pending logins');
  const id=randomBytes(32).toString('base64url'),state=randomBytes(32).toString('base64url');
  this.entries.set(id,{state,verifier,redirect,expires:this.now()+LOGIN_TTL*1000});return {id,state};
 }
 consume(id:string|undefined,state:string|null){
  this.prune();const entry=id?this.entries.get(id):undefined;
  if(!entry||!state)return null;
  const expected=Buffer.from(entry.state),given=Buffer.from(state);
  if(expected.length!==given.length||!timingSafeEqual(expected,given))return null;
  this.entries.delete(id!);return entry;
 }
}
const globalLogin=globalThis as typeof globalThis & {cloudnotesLogins?:LoginStore};
export const logins=globalLogin.cloudnotesLogins??(globalLogin.cloudnotesLogins=new LoginStore());
