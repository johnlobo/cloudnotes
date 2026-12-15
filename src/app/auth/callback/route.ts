import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { publicBaseUrl } from '@/lib/config';
import { newPocketBase, SESSION_COOKIE } from '@/lib/pocketbase';
import { logins } from '@/lib/login';
export const dynamic='force-dynamic';
export async function GET(request:Request){
 const base=publicBaseUrl(),secure=base.startsWith('https:'),cookieName=secure?'__Host-cloudnotes_login':'cloudnotes_login';
 const params=new URL(request.url).searchParams;
 const pending=logins.consume((await cookies()).get(cookieName)?.value,params.get('state'));
 const fail=(reason:string)=>{const response=NextResponse.redirect(`${base}/admin?login_error=${reason}`);response.cookies.delete(cookieName);response.headers.set('Cache-Control','no-store');return response;};
 if(!pending)return fail('expired');
 if(params.has('error')||!params.get('code'))return fail('denied');
 try{
  const pb=newPocketBase();await pb.collection('users').authWithOAuth2Code('oidc',params.get('code')!,pending.verifier,pending.redirect,{}, {fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(15000)})});
  const response=NextResponse.redirect(`${base}/admin`);response.cookies.delete(cookieName);response.headers.set('Cache-Control','no-store');
  response.cookies.set(SESSION_COOKIE,pb.authStore.token,{httpOnly:true,secure,sameSite:'lax',path:'/',maxAge:7*86400});return response;
 }catch{return fail('failed');}
}
