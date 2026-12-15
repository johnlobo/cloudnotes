'use client';
import { useEffect, useState } from 'react';
import PocketBase, {BaseAuthStore} from 'pocketbase';
import { BookOpen, LoaderCircle, LogIn } from 'lucide-react';
import Workspace from './Workspace';
const url=process.env.NEXT_PUBLIC_POCKETBASE_URL||'https://cloudnotes.apps.vps1.digitalpartners.es';
export default function SessionGate(){
 const [state,setState]=useState<'loading'|'login'|'ready'>('loading'),[busy,setBusy]=useState(false),[error,setError]=useState(''),[name,setName]=useState('Mi espacio');
 async function check(){setError('');try{const r=await fetch('/api/session');if(r.status===401){setState('login');return;}const data=await r.json();if(!r.ok)throw new Error(data.error);setName(data.user.name);setState('ready');}catch(e){setError((e as Error).message);setState('login');}}
 useEffect(()=>{void check();},[]);
 async function login(){
  setBusy(true);setError('');const pb=new PocketBase(url,new BaseAuthStore());
  try{await pb.collection('users').authWithOAuth2({provider:'oidc'});const r=await fetch('/api/session',{method:'POST',headers:{Authorization:`Bearer ${pb.authStore.token}`}});const data=await r.json();if(!r.ok)throw new Error(data.error);setName(data.user.name);setState('ready');}
  catch{setError('No se pudo completar el acceso. Permite la ventana emergente y comprueba que tu cuenta tenga acceso a CloudNotes.');}finally{pb.authStore.clear();setBusy(false);}
 }
 async function logout(){const r=await fetch('/api/session',{method:'DELETE'});if(!r.ok)throw new Error('No se pudo cerrar la sesión');setState('login');}
 if(state==='ready')return <Workspace userName={name} onLogout={logout}/>;
 return <main className="login-screen"><div className="login-card"><span className="brand-mark"><BookOpen size={27}/></span><div className="eyebrow">TU ESPACIO PERSONAL</div><h1>CloudNotes<span>.</span></h1><p>Tus notas, tus ideas.<br/>Un espacio privado para tenerlas a mano.</p>{state==='loading'?<div className="loading"><LoaderCircle className="spin" size={18}/>Conectando…</div>:<button className="primary-button" disabled={busy} onClick={login}>{busy?<LoaderCircle className="spin" size={17}/>:<LogIn size={17}/>} {busy?'Esperando el acceso…':'Entrar con LoboBase'}</button>}{error&&<p role="alert" className="login-error">{error}</p>}<small>Al salir se cierra CloudNotes; tu sesión de identidad de LoboBase permanece abierta.</small></div></main>;
}
