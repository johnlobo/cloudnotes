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
  await page.screenshot({path:'/tmp/notes-desktop.png',fullPage:true});
  await page.reload();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();
  await page.getByLabel('Contenido de la nota').waitFor();assert((await page.getByLabel('Contenido de la nota').innerText()).includes('Una idea guardada'));
  // Native Ctrl+V uploads the clipboard image at the cursor and survives reload.
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  const content=page.getByLabel('Contenido de la nota');
  await content.fill('AntesDespués');
  await page.waitForFunction(async id=>(await (await fetch('/api/notes/'+id)).json()).content.includes('AntesDespués'),process.env.CN_TEST_NOTE);
  await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  await page.evaluate(async()=>{
   const canvas=document.createElement('canvas');canvas.width=4;canvas.height=4;canvas.getContext('2d').fillRect(0,0,4,4);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
   await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);
  });
  await content.evaluate(element=>{
   element.focus();const range=document.createRange();range.setStart(element.querySelector('p').firstChild,5);range.collapse(true);
   const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);document.dispatchEvent(new Event('selectionchange'));
  });
  await page.waitForFunction(()=>window.getSelection()?.anchorOffset===5);
  await page.keyboard.press('Control+V');
  await page.locator('.note-content img').waitFor();
  await page.waitForFunction(async id=>(await (await fetch('/api/notes/'+id)).json()).content.includes('<img'),process.env.CN_TEST_NOTE);
  await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  let pasted=await (await page.request.get(origin+'/api/notes/'+process.env.CN_TEST_NOTE)).json();
  assert(pasted.content.indexOf('Antes')<pasted.content.indexOf('<img')&&pasted.content.indexOf('<img')<pasted.content.indexOf('Después'),'Paste lost its cursor position: '+pasted.content);
  assert(!pasted.content.includes('data:image/'),'Images must use private attachments');
  const src=await page.locator('.note-content img').getAttribute('src');assert(src.startsWith('/api/attachments/'));
  const anonymous=await browser.newContext();assert.equal((await anonymous.request.get(origin+src)).status(),401);await anonymous.close();
  await page.reload();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();
  await page.locator('.note-content img').waitFor();
  await page.waitForFunction(()=>document.querySelector('.note-content img')?.naturalWidth>0);
  // Ordinary text still pastes normally, alongside existing image nodes.
  await page.getByLabel('Contenido de la nota').focus();await page.keyboard.press('Control+End');
  await page.evaluate(()=>navigator.clipboard.writeText(' texto pegado'));
  await page.keyboard.press('Control+V');
  await page.waitForFunction(()=>document.querySelector('.note-content')?.textContent.includes('texto pegado'));
  // A clipboard can contain multiple files plus an HTML image preview: insert each file only once.
  await page.getByLabel('Contenido de la nota').evaluate(async element=>{
   const canvas=document.createElement('canvas');canvas.width=3;canvas.height=3;canvas.getContext('2d').fillRect(0,0,3,3);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
   const transfer=new DataTransfer();transfer.items.add(new File([blob],'primera.png',{type:'image/png'}));transfer.items.add(new File([blob],'segunda.png',{type:'image/png'}));
   transfer.setData('text/html','<img src="data:image/png;base64,preview">');
   element.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));
  });
  await page.waitForFunction(()=>document.querySelectorAll('.note-content img').length===3);
  await page.waitForFunction(async id=>((await (await fetch('/api/notes/'+id)).json()).content.match(/<img/g)||[]).length===3,process.env.CN_TEST_NOTE);
  await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  // A failed upload must leave the note intact, without broken images or data URLs.
  await page.route('**/api/notes/*/attachments',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Subida de imagen no disponible (prueba)'})}));
  await page.getByLabel('Contenido de la nota').evaluate(async element=>{
   const canvas=document.createElement('canvas');canvas.width=2;canvas.height=2;
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
   const transfer=new DataTransfer();transfer.items.add(new File([blob],'error.png',{type:'image/png'}));
   element.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));
  });
  await page.getByRole('alert').filter({hasText:'Subida de imagen no disponible'}).waitFor();
  assert.equal(await page.locator('.note-content img').count(),3);
  await page.unroute('**/api/notes/*/attachments');await page.getByRole('button',{name:'Cerrar aviso'}).click();
  await page.reload();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.note-content img').length===3);
  pasted=await (await page.request.get(origin+'/api/notes/'+process.env.CN_TEST_NOTE)).json();
  assert(!pasted.content.includes('data:image/'));assert(pasted.content.includes('texto pegado'));
  assert.equal(pasted.attachments.filter(a=>a.mime==='image/png').length,3);
  // Click selection, native clipboard actions, toolbar actions, undo and save/reload.
  async function imageCount(count){
   await page.waitForFunction(count=>document.querySelectorAll('.note-content img').length===count,count);
   await page.waitForFunction(async({id,count})=>((await(await fetch('/api/notes/'+id)).json()).content.match(/<img/g)||[]).length===count,{id:process.env.CN_TEST_NOTE,count});
   await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  }
  async function imageClipboardReady(){
   await page.waitForFunction(async()=>{for(const item of await navigator.clipboard.read())if(item.types.includes('text/html')&&(await(await item.getType('text/html')).text()).includes('/api/attachments/'))return true;return false;});
   await page.getByRole('button',{name:'Copiar imagen',exact:true}).waitFor();
  }
  async function endOfNote(){
   await page.getByLabel('Contenido de la nota').evaluate(element=>{element.focus();const range=document.createRange();range.selectNodeContents(element);range.collapse(false);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);document.dispatchEvent(new Event('selectionchange'));});
  }
  await page.locator('.note-content img').first().click();
  await page.locator('.note-content img.ProseMirror-selectednode').waitFor();
  await page.getByRole('toolbar',{name:'Acciones de imagen'}).waitFor();
  await page.keyboard.press('Control+C');await imageClipboardReady();
  await endOfNote();await page.keyboard.press('Control+V');await imageCount(4);
  await page.locator('.note-content img').first().click();await page.keyboard.press('Control+X');await imageCount(3);
  assert(await page.getByLabel('Contenido de la nota').evaluate(e=>e===document.activeElement||e.contains(document.activeElement)),'Cut must preserve editor focus');
  await page.keyboard.press('Control+V');await imageCount(4);
  await page.locator('.note-content img').last().click();await page.keyboard.press('Delete');await imageCount(3);
  await page.keyboard.press('Control+Z');await imageCount(4);
  await page.locator('.note-content img').first().click();await page.getByRole('button',{name:'Borrar imagen',exact:true}).click();await imageCount(3);
  await page.locator('.note-content img').first().click();await page.getByRole('button',{name:'Copiar imagen',exact:true}).click();await imageClipboardReady();
  await page.getByRole('button',{name:'Cortar imagen',exact:true}).click();await imageCount(2);
  await endOfNote();await page.getByRole('button',{name:'Pegar imagen',exact:true}).click();await imageCount(3);
  await page.locator('.note-content img').last().click();await page.keyboard.press('Backspace');await imageCount(2);await page.keyboard.press('Control+Z');await imageCount(3);
  await page.reload();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();await page.waitForFunction(()=>document.querySelectorAll('.note-content img').length===3);
  // A cut whose clipboard write fails must preserve the selected image.
  await page.route('**/api/attachments/*',route=>route.fulfill({status:503,body:'Unavailable'}));
  await page.locator('.note-content img').first().click();await page.getByRole('button',{name:'Cortar imagen',exact:true}).click();
  await page.locator('.error-banner[role=alert]').waitFor();assert.equal(await page.locator('.note-content img').count(),3);
  await page.unroute('**/api/attachments/*');await page.getByRole('button',{name:'Cerrar aviso'}).click();
  // Copying to another note uploads an independent private attachment, rather than a forbidden foreign-note reference.
  await page.locator('.note-content img').first().click();await page.keyboard.press('Control+C');await imageClipboardReady();
  await page.locator('.new-note').click();await page.getByLabel('Título de la nota').fill('Destino de imagen');
  await page.getByLabel('Contenido de la nota').focus();await page.keyboard.press('Control+V');await page.locator('.note-content img').waitFor();
  await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  await page.waitForFunction(async()=>{const notes=await(await fetch('/api/notes?q=Destino%20de%20imagen')).json();if(!notes[0])return false;const n=await(await fetch('/api/notes/'+notes[0].id)).json();return n.content.includes('<img')&&n.attachments.length===1;});
  await page.getByRole('button',{name:'Todas las notas',exact:true}).click();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.note-content img').length===3);
  console.log('PASS: image click selection, keyboard and toolbar copy/cut/paste/delete, undo, persistence and cross-note private copies');
  console.log('PASS: native image paste at cursor, private storage, multiple images, normal text, upload failure and persistence');
  // Rich text and structural table operations must survive autosave and reload.
  await endOfNote();await page.keyboard.press('Enter');await page.keyboard.type('Texto tachado');
  await page.locator('.note-content').evaluate(element=>{const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);let node;while(node=walker.nextNode()){const start=node.textContent.indexOf('Texto tachado');if(start>=0){const range=document.createRange();range.setStart(node,start);range.setEnd(node,start+13);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);document.dispatchEvent(new Event('selectionchange'));break;}}});
  await page.getByRole('button',{name:'Tachado',exact:true}).click();await page.locator('.note-content s').filter({hasText:'Texto tachado'}).waitFor();
  await endOfNote();await page.keyboard.press('Enter');await page.getByRole('button',{name:'Insertar tabla',exact:true}).click();
  await page.getByLabel('Filas',{exact:true}).fill('2');await page.getByLabel('Columnas',{exact:true}).fill('2');await page.getByRole('button',{name:'Insertar',exact:true}).click();
  const table=page.locator('.note-content table');assert.equal(await table.locator('tr').count(),2);assert.equal(await table.locator('th').count(),2);
  await table.locator('td').first().click();await page.keyboard.type('Celda editable');
  await page.getByRole('button',{name:'Añadir fila antes',exact:true}).click();
  await page.getByRole('button',{name:'Añadir fila después',exact:true}).click();
  await table.locator('tr').nth(1).locator('td').first().click();await page.getByRole('button',{name:'Eliminar fila',exact:true}).click();assert.equal(await table.locator('tr').count(),3);
  await table.getByText('Celda editable',{exact:true}).click();
  await page.getByRole('button',{name:'Añadir columna antes',exact:true}).click();
  await page.getByRole('button',{name:'Añadir columna después',exact:true}).click();
  await table.locator('tr').last().locator('td').first().click();await page.getByRole('button',{name:'Eliminar columna',exact:true}).click();assert.equal(await table.locator('tr').first().locator('th,td').count(),3);
  await page.getByRole('button',{name:'Fila de encabezado',exact:true}).click();assert.equal(await table.locator('th').count(),0);
  await page.getByRole('button',{name:'Fila de encabezado',exact:true}).click();assert.equal(await table.locator('th').count(),3);
  const cells=table.locator('tr').last().locator('td');await cells.nth(1).click();await cells.nth(2).click({modifiers:['Shift']});
  await page.getByRole('button',{name:'Combinar celdas',exact:true}).click();await table.locator('[colspan="2"]').waitFor();
  await page.getByRole('button',{name:'Dividir celda',exact:true}).click();assert.equal(await table.locator('[colspan="2"]').count(),0);
  const edge=await table.locator('th').first().boundingBox();await page.mouse.move(edge.x+edge.width-1,edge.y+edge.height/2);await page.mouse.down();await page.mouse.move(edge.x+edge.width+39,edge.y+edge.height/2,{steps:10});await page.mouse.up();
  await table.locator('th[colwidth]').first().waitFor();
  await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  await page.reload();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();
  await table.locator('th[colwidth]').first().waitFor();
  await table.getByText('Celda editable',{exact:true}).waitFor();assert.equal(await table.locator('tr').count(),3);await page.locator('.note-content s').filter({hasText:'Texto tachado'}).waitFor();
  await table.locator('td').first().click();await page.getByRole('button',{name:'Eliminar tabla',exact:true}).click();await table.waitFor({state:'hidden'});
  await page.keyboard.press('Control+Z');await table.waitFor();await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  await table.locator('td').first().click();await page.getByRole('button',{name:'Eliminar tabla',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  await page.reload();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();assert.equal(await table.count(),0);
  console.log('PASS: strikethrough, table insertion, row/column edits, headers, merge/split, deletion, undo and persistence');
  // Alt shortcuts affect the editor selection, preserve existing shortcuts and expose English names.
  await endOfNote();await page.keyboard.press('Enter');
  for(const [key,text,tag,label,english] of [['B','Bold shortcut','strong','Negrita','Bold'],['I','Italic shortcut','em','Cursiva','Italic'],['U','Underline shortcut','u','Subrayado','Underline'],['S','Strike shortcut','s','Tachado','Strikethrough']]){
   const button=page.getByRole('button',{name:label,exact:true});assert((await button.getAttribute('title')).includes(english+' ·'));assert.equal(await button.getAttribute('aria-keyshortcuts'),'Alt+'+key);if(await button.getAttribute('aria-pressed')==='true')await button.click();
   await page.keyboard.press('Alt+Key'+key);await page.keyboard.type(text);await page.keyboard.press('Alt+Key'+key);await page.keyboard.press('Enter');await page.locator('.note-content '+tag).filter({hasText:text}).waitFor();
  }
  for(const [key,selector] of [['H','h2'],['L','ul:not([data-type])'],['O','ol'],['C','ul[data-type="taskList"]'],['Q','blockquote']]){
   await page.keyboard.press('Alt+Key'+key);await page.locator('.note-content '+selector).waitFor();await page.keyboard.press('Alt+Key'+key);
  }
  page.once('dialog',dialog=>dialog.accept('https://example.com'));
  await page.keyboard.press('Alt+KeyK');await page.keyboard.type('Shortcut link');await page.locator('.note-content a[href="https://example.com"]').waitFor();
  await endOfNote();await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');await page.keyboard.press('Alt+KeyT');await page.getByRole('form',{name:'Insertar tabla',exact:true}).waitFor();await page.getByRole('button',{name:'Cancelar',exact:true}).click();
  await endOfNote();await page.keyboard.type(' Undo marker');await page.keyboard.press('Alt+KeyZ');await page.waitForFunction(()=>!document.querySelector('.note-content').textContent.includes('Undo marker'));await page.keyboard.press('Alt+KeyY');await page.waitForFunction(()=>document.querySelector('.note-content').textContent.includes('Undo marker'));
  await page.waitForFunction(()=>document.querySelector('.save-status')?.textContent?.trim()==='Guardado');
  const imagePath=await page.locator('.note-content img').first().getAttribute('src');
  await page.locator('.attachment-row').filter({has:page.locator(`a[href="${imagePath}"]`)}).getByRole('button').click();
  await page.locator('.error-banner').filter({hasText:'Primero quita la imagen o el enlace'}).waitFor();assert.equal((await page.request.get(origin+imagePath)).status(),200);await page.getByRole('button',{name:'Cerrar aviso'}).click();
  await endOfNote();await page.locator('input[type="file"]').first().setInputFiles({name:'deletion-test.txt',mimeType:'text/plain',buffer:Buffer.from('Delete only this test attachment')});
  const link=page.locator('.note-content a').filter({hasText:'deletion-test.txt'});await link.waitFor();const deletePath=await link.getAttribute('href');
  await link.evaluate(element=>{const range=document.createRange();range.selectNode(element);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);element.closest('.note-content').focus();document.dispatchEvent(new Event('selectionchange'));});await page.keyboard.press('Backspace');await link.waitFor({state:'hidden'});
  const deleteButton=page.getByRole('button',{name:'Eliminar adjunto: deletion-test.txt',exact:true});
  page.once('dialog',dialog=>dialog.dismiss());await deleteButton.click();assert.equal((await page.request.get(origin+deletePath)).status(),200);
  await page.route('**'+deletePath,route=>route.request().method()==='DELETE'?route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Borrado no disponible (prueba)'})}):route.continue());
  page.once('dialog',dialog=>dialog.accept());await deleteButton.click();await page.locator('.error-banner').filter({hasText:'Borrado no disponible'}).waitFor();assert.equal((await page.request.get(origin+deletePath)).status(),200);await page.unroute('**'+deletePath);await page.getByRole('button',{name:'Cerrar aviso'}).click();
  page.once('dialog',dialog=>dialog.accept());await deleteButton.click();await deleteButton.waitFor({state:'hidden'});assert.equal((await page.request.get(origin+deletePath)).status(),404);
  await page.reload();await page.locator('.note-card').filter({hasText:'Edición desde el navegador'}).click();await page.getByLabel('Contenido de la nota').waitFor();assert.equal(await deleteButton.count(),0);assert.equal(await page.locator('.note-content img').count(),3);
  console.log('PASS: Alt formatting shortcuts, English tooltips, attachment reference protection, cancel, failure and permanent deletion');
  await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Notas',exact:true}).click();
  await page.getByRole('button',{name:'Abrir menú'}).click();await page.getByRole('button',{name:'Nueva libreta',exact:true}).click();
  await page.getByLabel('Nombre de la libreta').fill('Desde el móvil');await page.getByRole('button',{name:'Crear libreta',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right<=0.5);
  await page.locator('.note-list .loading').waitFor({state:'hidden'});
  await page.screenshot({path:'/tmp/notes-mobile.png',fullPage:true});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile horizontal overflow');
  await page.getByRole('button',{name:'Abrir menú'}).click();await page.getByRole('button',{name:'Cerrar sesión'}).click();await page.getByRole('link',{name:'Entrar con LoboBase'}).waitFor();
  assert.equal((await page.request.get(origin+'/api/session')).status(),401);
  assert.deepEqual(errors,[]);
  console.log('PASS: browser same-tab OAuth login with PKCE, note editing/autosave/reload, mobile notebook creation and logout');
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
