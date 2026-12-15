'use client';
import { useEffect, useState } from 'react';
import { BookOpen, LoaderCircle, LogIn } from 'lucide-react';
import Workspace from './Workspace';
export default function SessionGate(){
 const [state,setState]=useState<'loading'|'login'|'ready'>('loading'),[error,setError]=useState(''),[name,setName]=useState('Mi espacio');
 async function check(){const errors:Record<string,string>={unavailable:'No se puede conectar con LoboBase. Vuelve a intentarlo.',expired:'El intento de acceso ha caducado o ya se ha utilizado. Vuelve a entrar.',denied:'El acceso no se ha completado. Comprueba los permisos de tu cuenta.',failed:'No se pudo completar el acceso. Vuelve a intentarlo.'};setError(errors[new URLSearchParams(location.search).get('login_error')||'']||'');try{const r=await fetch('/api/session');if(r.status===401){setState('login');return;}const data=await r.json();if(!r.ok)throw new Error(data.error);setName(data.user.name);setState('ready');}catch(e){setError((e as Error).message);setState('login');}}
 useEffect(()=>{void check();},[]);
 async function logout(){const r=await fetch('/api/session',{method:'DELETE'});if(!r.ok)throw new Error('No se pudo cerrar la sesión');setState('login');}
 if(state==='ready')return <Workspace userName={name} onLogout={logout}/>;
 return <main className="login-screen"><div className="login-card"><span className="brand-mark"><BookOpen size={27}/></span><div className="eyebrow">TU ESPACIO PERSONAL</div><h1>CloudNotes<span>.</span></h1><p>Tus notas, tus ideas.<br/>Un espacio privado para tenerlas a mano.</p>{state==='loading'?<div className="loading"><LoaderCircle className="spin" size={18}/>Conectando…</div>:<a className="primary-button" href="/auth/login"><LogIn size={17}/>Entrar con LoboBase</a>}{error&&<p role="alert" className="login-error">{error}</p>}<small>Al salir se cierra CloudNotes; tu sesión de identidad de LoboBase permanece abierta.</small></div></main>;
}
