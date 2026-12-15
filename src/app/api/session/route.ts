import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { authenticate, SESSION_COOKIE } from '@/lib/pocketbase';
import { publicBaseUrl } from '@/lib/config';
import { HttpError } from '@/lib/errors';
export const dynamic='force-dynamic';
async function session(request:Request){
 try{
  if(request.method!=='GET'&&request.headers.get('origin')!==new URL(publicBaseUrl()).origin)return NextResponse.json({error:'Origen no permitido'},{status:403});
  if(request.method==='DELETE'){const response=NextResponse.json({ok:true});response.cookies.delete(SESSION_COOKIE);return response;}
  const token=request.method==='POST'?request.headers.get('authorization')?.replace(/^Bearer /i,''):(await cookies()).get(SESSION_COOKIE)?.value;
  const pb=await authenticate(token);const response=NextResponse.json({user:{id:pb.authStore.record!.id,name:pb.authStore.record!.name||'Mi espacio'}},{headers:{'Cache-Control':'no-store'}});
  response.cookies.set(SESSION_COOKIE,pb.authStore.token,{httpOnly:true,secure:publicBaseUrl().startsWith('https:'),sameSite:'lax',path:'/',maxAge:7*86400});return response;
 }catch(e){const status=e instanceof HttpError?e.status:503;return NextResponse.json({error:status===401?'Inicia sesión para continuar':'No se puede conectar con LoboBase. Inténtalo de nuevo.'},{status,headers:{'Cache-Control':'no-store'}});}
}
export const GET=session;export const POST=session;export const DELETE=session;
