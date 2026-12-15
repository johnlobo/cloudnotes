// Datos de ejemplo para una app de pruebas. No cambia ni borra registros existentes.
import PocketBase from 'pocketbase';
import { createHash, randomBytes } from 'node:crypto';

const required = ['PB_URL', 'PB_ADMIN_EMAIL', 'PB_ADMIN_PASSWORD', 'OWNER_EMAIL'];
for (const name of required) {
  if (!process.env[name]?.trim()) throw new Error(`Falta la variable ${name}`);
}
const endpoint = new URL(process.env.PB_URL);
if (endpoint.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)) {
  throw new Error('PB_URL debe usar HTTPS, excepto en localhost.');
}
const pb = new PocketBase(endpoint.origin);
pb.autoCancellation(false);

async function ensure(collection, filter, params, data) {
  try {
    return await pb.collection(collection).getFirstListItem(pb.filter(filter, params));
  } catch (error) {
    if (error.status !== 404) throw error;
    return await pb.collection(collection).create(data);
  }
}

try {
  await pb.collection('_superusers').authWithPassword(process.env.PB_ADMIN_EMAIL, process.env.PB_ADMIN_PASSWORD);
  // Fail before seeding if the expected schema or existing auth collection is missing.
  const users = await pb.collections.getOne('users');
  if (users.passwordAuth?.enabled !== false || users.createRule !== "@request.context = 'oauth2'") {
    throw new Error('Esta instancia no tiene las restricciones de login de LoboBase esperadas. No se han creado datos.');
  }
  for (const name of ['notebooks', 'notes', 'attachments']) {
    const collection = await pb.collections.getOne(name);
    if (collection.fields.find(f => f.name === 'owner')?.collectionId !== users.id) {
      throw new Error(`Revisa la relación owner de ${name} antes de crear datos.`);
    }
  }
  const ownerEmail = process.env.OWNER_EMAIL.trim().toLowerCase();
  const people = new Map([
    ['ana@example.test', 'Ana · prueba'],
    ['luis@example.test', 'Luis · prueba'],
    [ownerEmail, 'Mi espacio'],
  ]);
  for (const [email, name] of people) {
    const password = randomBytes(32).toString('base64url');
    const user = await ensure('users', 'email = {:email}', { email }, {
      email, name, password, passwordConfirm: password, verified: true,
    });
    const book = await ensure('notebooks', 'owner = {:owner} && name = {:name}', {
      owner: user.id, name: 'CloudNotes · Ejemplos',
    }, { owner: user.id, name: 'CloudNotes · Ejemplos' });
    for (const [slug, title, content, text, favorite] of [
      ['bienvenida', 'Bienvenido a CloudNotes', '<h2>Un lugar para tus ideas</h2><p>Esta es una nota de ejemplo. Puedes editarla, etiquetarla o enviarla a la papelera.</p>', 'Un lugar para tus ideas. Esta es una nota de ejemplo. Puedes editarla, etiquetarla o enviarla a la papelera.', true],
      ['migracion', 'Preparar la migración de Evernote', '<h2>Primeros pasos</h2><ol><li>Exportar una libreta de Evernote en formato ENEX.</li><li>Importar primero una muestra pequeña.</li><li>Comprobar texto, etiquetas, imágenes y adjuntos.</li></ol>', 'Primeros pasos: exportar una libreta ENEX; importar una muestra; comprobar texto, etiquetas, imágenes y adjuntos.', false],
    ]) {
      const hash = createHash('sha256').update(`cloudnotes-demo-v1:${email}:${slug}`).digest('hex');
      const note = await ensure('notes', 'owner = {:owner} && source_hash = {:hash}', { owner: user.id, hash }, {
        owner: user.id, notebook: book.id, title, content, text,
        tags: ['Ejemplo', 'CloudNotes'], favorite, deleted: false, version: 1,
        source_hash: hash, source_created: '2026-12-15 10:00:00.000Z', source_updated: '2026-12-15 10:00:00.000Z',
      });
      if (slug === 'bienvenida') {
        await ensure('attachments', 'owner = {:owner} && note = {:note} && filename = {:filename}', {
          owner: user.id, note: note.id, filename: 'ejemplo-cloudnotes.txt',
        }, {
          owner: user.id, note: note.id, filename: 'ejemplo-cloudnotes.txt', mime: 'text/plain',
          file: new Blob(['Archivo de ejemplo privado de CloudNotes.\n'], { type: 'text/plain' }),
        });
      }
    }
    console.log(`Listo: ${email}`);
  }
  console.log('Datos preparados. No se han modificado ni eliminado registros existentes.');
} catch (error) {
  console.error(`No se pudo completar la carga: ${error.message}`);
  // Do not dump SDK errors: they can include authentication request bodies.
  process.exitCode = 1;
} finally {
  pb.authStore.clear();
}
