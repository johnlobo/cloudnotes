# CloudNotes: esquema de LoboBase

API: `https://cloudnotes.apps.vps1.digitalpartners.es`.

## Importar las colecciones

1. Abre <https://cloudnotes.apps.vps1.digitalpartners.es/_/> y entra como administrador de esta instancia.
2. En **Settings → Import collections**, selecciona `pb/colecciones.json` (o pega su contenido si el panel muestra un editor).
3. **Activa «Merge with the existing collections»**. En **Review** no debe aparecer ninguna colección ni campo como **Deleted**. Esta casilla equivale a `deleteMissing: false` en la API. El JSON contiene solo las tres colecciones de CloudNotes, no toda la configuración de LoboBase.
4. Confirma la importación. Deben aparecer `notebooks`, `notes` y `attachments`.
5. Comprueba que `owner` apunta a `users`, que `attachments.file` está marcado como **Protected** y que no hay reglas vacías.

El archivo no contiene ni modifica `users`, proveedores OAuth, Rauthy, clientes ni credenciales. Las relaciones usan el identificador de la colección `users` por defecto de PocketBase (`_pb_users_auth_`), que es la que configura LoboBase. No borres ni recrees esa colección.

La importación del JSON solo crea la estructura. Los ejemplos se cargan por separado con `pb/datos.mjs`, de forma opcional y en una instancia de pruebas. La web utiliza estas colecciones mediante el SDK de PocketBase y el login `oidc` de LoboBase; su despliegue es independiente de la importación del esquema. Consulta el README para ejecutarla o desplegarla.

## Colecciones

| Colección | Campos principales | Uso |
| --- | --- | --- |
| `notebooks` | `owner`, `name`, `created`, `updated` | Libretas; nombre único por usuario. |
| `notes` | `owner`, `notebook`, `title`, `content`, `text`, `tags`, `favorite`, `deleted`, `version`, `source_hash`, `source_created`, `source_updated`, `created`, `updated` | Notas con HTML, texto para búsqueda, etiquetas, papelera y datos de migración. |
| `attachments` | `owner`, `note`, `file`, `filename`, `mime`, `source_hash`, `created`, `updated` | Un archivo protegido por registro; máximo 20 MiB por archivo. |

- `tags` es JSON: la web enviará un array de cadenas, por ejemplo `["Ideas", "Personal"]`. No hace falta una colección de etiquetas para esta versión. El esquema limita el tamaño del JSON; la web debe validar su forma y límites de etiquetas.
- `content` almacena HTML, y `text` su versión sin formato para búsquedas. El importador/editor debe sanear el HTML antes de guardarlo y mostrarlo; el esquema no lo sanea.
- `created` y `updated` son campos **autodate** de PocketBase. `source_created` y `source_updated` conservan las fechas originales de Evernote, sin confundirlas con la fecha de importación.
- `source_hash` en `notes` es un SHA-256 hexadecimal opcional: evita importar dos veces la misma nota del mismo usuario, incluida una nota que esté en la papelera. Las notas nuevas dejan este campo vacío. Tras crearla no se puede modificar este hash mediante la API de usuario.
- `filename` guarda el nombre original del adjunto; `file` es el nombre de almacenamiento asignado por PocketBase. `mime` es metadata del cliente, no una garantía de que el archivo sea seguro para ejecutar o mostrar en línea.

## Permisos y relaciones

- Todas las operaciones requieren un usuario autenticado y propietario del registro.
- El propietario no se puede cambiar.
- Una nota solo se puede crear o mover a una libreta del propio usuario. Conocer el identificador de una libreta ajena no concede acceso.
- Un adjunto solo se puede crear para una nota propia que no esté en la papelera. Las lecturas de archivos también comprueban al propietario de la nota.
- Los adjuntos son inmutables mediante la API (`updateRule: null`): para reemplazarlos se crea otro registro y se elimina el antiguo.
- Una nota se envía a la papelera con `deleted: true` y se restaura con `deleted: false`. El borrado definitivo mediante `DELETE` solo se permite si ya está en la papelera.
- Borrar definitivamente una nota elimina sus registros de adjuntos y archivos mediante la relación con `cascadeDelete: true`.
- Una libreta que contiene notas no se puede eliminar, tampoco si las notas están en la papelera: la relación es obligatoria y no tiene borrado en cascada. Primero hay que mover o eliminar sus notas.
- Los superusuarios omiten las reglas de API de PocketBase. La web debe usar siempre la sesión del usuario, nunca credenciales de administrador.

### Guardado y conflictos

Al crear una nota hay que enviar `version: 1`. En cada actualización de `notes`:

1. Enviar el valor de la versión leída en la cabecera `X-Expected-Version`.
2. Enviar una versión mayor en el cuerpo (la web usará la anterior más uno).

Ejemplo para una nota que está en versión 4:

```js
await pb.collection('notes').update(note.id, {
  title: 'Título actualizado',
  version: note.version + 1,
}, {
  headers: { 'X-Expected-Version': String(note.version) },
});
```

La comprobación pertenece a las reglas de PocketBase, por lo que también se aplica si alguien accede directamente a la API. Una versión obsoleta, una cabecera ausente o un cambio sin incremento se rechaza; PocketBase devuelve **404** para actualizaciones que no satisfacen las reglas. La web deberá recuperar la nota para distinguir un conflicto de un registro borrado o inaccesible, y ofrecer conservar el texto local en caso de conflicto. No reintentar automáticamente sobrescribiendo la versión más reciente.

### Archivos privados

No guardes URLs con tokens dentro del HTML de la nota: los tokens de archivo caducan. Guarda el identificador del registro de `attachments` y resuelve la URL al mostrarlo:

```js
const fileToken = await pb.files.getToken();
const url = pb.files.getURL(attachment, attachment.file, { token: fileToken });
```

Para mostrar de nuevo la imagen o descargar después de que caduque el token, solicita otro. Las reglas de vista de `attachments` se aplican al acceso a los archivos protegidos.

## Verificación realizada

El esquema se ha importado y probado con **PocketBase 0.40.6**, versión fijada en el `compose.yaml` de LoboBase consultado. El script usa exclusivamente una instancia local desechable y dos usuarios de prueba; no necesita credenciales de producción:

```bash
python3 scripts/check-pocketbase-schema.py --pocketbase /ruta/al/binario/pocketbase
```

Prueba importación y reimportación sin modificar `users`; reproducción del error de relación al desactivar Merge; ejecución repetida del script de ejemplos sin cambios ni duplicados; aislamiento de libretas, notas y adjuntos; bloqueo de cambios de propietario y relaciones ajenas; descargas protegidas; duplicados de importación; control de versiones; papelera, restauración y borrado en cascada.

No se ha importado nada en la instancia de producción ni se ha probado aún el login real de CloudNotes con Rauthy.

## Referencias

- [Guía de LoboBase](https://github.com/johnlobo/LoboBase/blob/main/docs/nueva-app.md)
- [Reglas de API de PocketBase](https://pocketbase.io/docs/api-rules-and-filters/)
- [Archivos protegidos de PocketBase](https://pocketbase.io/docs/files-handling/)
- [Importación de colecciones](https://pocketbase.io/docs/api-collections/)

## Datos de prueba opcionales

`pb/datos.mjs` usa el SDK `pocketbase` y variables de entorno; no contiene credenciales. Crea una libreta, dos notas y un pequeño adjunto privado por persona: el correo `OWNER_EMAIL` y dos personas ficticias (`ana@example.test` y `luis@example.test`). Los registros existentes se conservan sin cambios. No modifica colecciones ni la configuración de identidad; se niega a continuar si detecta login con contraseña habilitado o registro sin la restricción OAuth esperada.

Ejecuta solo en una app de pruebas con el esquema importado (Node 18 o posterior, `npm install pocketbase`):

```powershell
$env:PB_URL = "https://cloudnotes-dev.apps.vps1.digitalpartners.es"
$env:PB_ADMIN_EMAIL = "tu-correo-de-administrador"
$cred = Get-Credential -UserName $env:PB_ADMIN_EMAIL -Message "Administrador de la app de pruebas"
$env:PB_ADMIN_PASSWORD = $cred.GetNetworkCredential().Password
$env:OWNER_EMAIL = "tu-correo-en-rauthy"
try { node pb/datos.mjs } finally { Remove-Item Env:PB_ADMIN_PASSWORD }
```

La URL `cloudnotes-dev` es un ejemplo: primero crea esa app de pruebas en LoboBase o usa otra app de pruebas existente. No se ha creado automáticamente.

Los usuarios ficticios se crean solo en PocketBase con contraseña aleatoria y verificados; el login por contraseña sigue deshabilitado. No se crean usuarios en Rauthy. Esos correos no pueden iniciar sesión salvo que exista una cuenta correspondiente en Rauthy; los registros sirven como muestras de aislamiento en el administrador. Para comprobar el acceso real desde la web usa dos cuentas de Rauthy autorizadas. El enlace por correo de un usuario precreado con la identidad real de Rauthy queda pendiente de probar, como señala la guía de LoboBase.

No se ha ejecutado este script ni importado el esquema en producción.
