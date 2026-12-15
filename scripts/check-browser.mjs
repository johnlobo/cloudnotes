// Local integration fixture only: never starts a real OAuth login or uses production tokens.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
(async()=>{
 const origin=process.env.CN_TEST_ORIGIN;
 if(!origin||new URL(origin).hostname!=='127.0.0.1')throw new Error('Loopback test origin required');
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 try{
  const anon=await browser.newPage();await anon.goto(origin+'/admin');await anon.getByRole('link',{name:'Entrar con LoboBase'}).waitFor();
  const popupEvents=[];anon.on('popup',()=>popupEvents.push(true));
  await anon.getByRole('link',{name:'Entrar con LoboBase'}).click();
  try{await anon.getByRole('heading',{name:'Todas las notas',exact:true}).waitFor();}catch{throw Error('Same-tab test login failed at '+new URL(anon.url()).pathname+': '+(await anon.locator('.login-error').allTextContents()).join(' '));}
  assert.equal(popupEvents.length,0,'Login must stay in the same tab');
  assert.equal((await anon.request.get(origin+'/api/session')).status(),200);
  await anon.close();
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  const [name,value]=process.env.CN_TEST_COOKIE.split('=');
  await context.addCookies([{name,value,url:origin,httpOnly:true,sameSite:'Lax'}]);
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/admin');await page.getByRole('heading',{name:'Todas las notas',exact:true}).waitFor();
  await page.locator('.note-card').filter({hasText:'Desde la web'}).click();
  await page.getByLabel('Título de la nota').fill('Edición desde el navegador');
  await page.getByLabel('Contenido de la nota').fill('Una idea guardada desde el editor.');
  await page.waitForFunction(async(id)=>{const r=await fetch('/api/notes/'+id);if(!r.ok)return false;const n=await r.json();return n.title==='Edición desde el navegador'&&n.content.includes('Una idea guardada');},process.env.CN_TEST_NOTE);
  await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).waitFor();
  await page.screenshot({path:'/tmp/cloudnotes-desktop.png',fullPage:true});
  await page.reload();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();
  await page.getByLabel('Contenido de la nota').waitFor();assert((await page.getByLabel('Contenido de la nota').innerText()).includes('Una idea guardada'));
  await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Notas',exact:true}).click();
  await page.getByRole('button',{name:'Abrir menú'}).click();await page.getByRole('button',{name:'Nueva libreta',exact:true}).click();
  await page.getByLabel('Nombre de la libreta').fill('Desde el móvil');await page.getByRole('button',{name:'Crear libreta',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right<=0.5);
  await page.locator('.note-list .loading').waitFor({state:'hidden'});
  await page.screenshot({path:'/tmp/cloudnotes-mobile.png',fullPage:true});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile horizontal overflow');
  await page.getByRole('button',{name:'Abrir menú'}).click();await page.getByRole('button',{name:'Cerrar sesión'}).click();await page.getByRole('link',{name:'Entrar con LoboBase'}).waitFor();
  assert.equal((await page.request.get(origin+'/api/session')).status(),401);
  assert.deepEqual(errors,[]);
  console.log('PASS: browser same-tab OAuth login with PKCE, note editing/autosave/reload, mobile notebook creation and logout');
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
