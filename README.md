# Notes

Aplicación privada de notas con libretas, etiquetas, favoritos, papelera, editor enriquecido e importación de Evernote (ENEX). Identidad y almacenamiento en [LoboBase](https://github.com/johnlobo/LoboBase), con Rauthy y un PocketBase propio.

## Desarrollo

Node 24. Las colecciones deben estar importadas previamente en la app de LoboBase.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Abre `http://localhost:3000/admin` y pulsa **Entrar con LoboBase**. El enlace redirige a LoboBase en la misma pestaña y regresa a `/auth/callback`, sin ventanas emergentes ni dependencia del canal SSE de PocketBase. No hay contraseñas propias, usuario simulado ni claves de administrador en la web. No se crean datos de ejemplo automáticamente.

`NEXT_PUBLIC_POCKETBASE_URL` es el endpoint público de la app (fijado al construir la web); `POCKETBASE_URL` permite cambiar el endpoint que usa el servidor; `PUBLIC_BASE_URL` debe coincidir exactamente con el origen del navegador para las comprobaciones CSRF. En desarrollo puedes apuntar a una app de pruebas para separar los datos.

## Sesión y datos

El servidor obtiene la configuración OIDC de PocketBase, conserva el verificador PKCE y un estado aleatorio en memoria durante cinco minutos y vincula el intento al navegador con una cookie opaca HttpOnly/SameSite=Lax (con prefijo `__Host-` y Secure en HTTPS). El callback valida y consume el estado una sola vez; canjea el código mediante `users.authWithOAuth2Code()` y guarda la sesión en una cookie HttpOnly/SameSite=Lax. Un reinicio o un intento caducado requiere volver a pulsar el enlace de acceso. Al arrancar y en las operaciones de API, el servidor valida y renueva la sesión mediante `users.authRefresh()`. Cada petición crea su propia instancia del SDK con el token del usuario; no se comparten sesiones entre usuarios ni se usan credenciales de administrador. Los errores de red no se confunden con una sesión caducada.

Los datos y adjuntos se guardan en PocketBase. Las reglas importadas controlan el propietario y las relaciones. El servidor sanea el HTML, valida los adjuntos referenciados y envía `X-Expected-Version` al guardar para evitar sobrescribir cambios de otra ventana. Si hay un conflicto, conserva el borrador y permite descargarlo antes de abrir la versión del servidor.

Las imágenes y descargas pasan por la API autenticada de Notes. El servidor solicita el token temporal del archivo a PocketBase; las notas solo conservan referencias estables `/api/attachments/<id>`. No se graban tokens caducables en el HTML. Al salir se borra la sesión de Notes; la sesión de Rauthy permanece abierta, como describe LoboBase.

## Formato y tablas

El botón **Tachado** aplica o quita el formato al texto seleccionado (también Ctrl/Cmd+Mayús+S). **Insertar tabla** permite elegir entre 1 y 20 filas y columnas y añadir una primera fila de encabezado. Al situar el cursor dentro de una tabla aparecen los controles para añadir o eliminar filas y columnas, alternar el encabezado, combinar celdas seleccionadas, dividirlas y eliminar la tabla. Puedes arrastrar los bordes de las columnas para ajustar su ancho. Los cambios se guardan automáticamente y se pueden deshacer.

## Atajos de teclado

Con el foco en el contenido de la nota, los botones muestran el nombre en inglés y su atajo al pasar el ratón. Se mantienen los atajos habituales de Ctrl/Cmd.

| Acción | Atajo |
| --- | --- |
| Bold · Negrita | Alt+B |
| Italic · Cursiva | Alt+I |
| Underline · Subrayado | Alt+U |
| Strikethrough · Tachado | Alt+S |
| Heading · Título | Alt+H |
| Bullet list · Lista | Alt+L |
| Ordered list · Lista numerada | Alt+O |
| Checklist · Lista de tareas | Alt+C |
| Quote · Cita | Alt+Q |
| Link · Enlace | Alt+K |
| Table · Insertar tabla | Alt+T |
| Undo / Redo · Deshacer / Rehacer | Alt+Z / Alt+Y |

## Eliminar adjuntos

La papelera de cada archivo en **Adjuntos** permite eliminarlo definitivamente tras confirmar. Si sigue insertado en el texto, primero elimina la imagen o el enlace; quitarlo del texto conserva el archivo para deshacer. El borrado definitivo guarda antes los cambios pendientes y reinicia el historial de deshacer de esa nota para evitar recuperar referencias a archivos eliminados. Restaura las notas de la papelera antes de gestionar sus adjuntos.

## Pegar imágenes

Copia una imagen o captura al portapapeles, coloca el cursor en el contenido de una nota y pulsa **Ctrl+V** (o **Cmd+V** en Mac). Se pueden pegar varias imágenes; se suben como adjuntos privados y se insertan en la posición original del cursor. El editor muestra el progreso durante la subida y guarda el contenido automáticamente. El pegado de texto conserva su comportamiento habitual.

Al hacer clic en una imagen se selecciona con un contorno verde y aparecen **Copiar**, **Cortar** y **Borrar**. También funcionan **Ctrl/Cmd+C**, **Ctrl/Cmd+X**, **Ctrl/Cmd+V**, **Supr/Retroceso** y **Deshacer**. El botón **Pegar imagen** de la barra permite pegar desde el portapapeles. Cortar solo quita la imagen cuando se ha copiado correctamente. Las copias entre notas se guardan como adjuntos propios de la nota de destino. Borrar o cortar elimina la imagen del contenido, conservando el archivo adjunto para permitir deshacer y reutilizarlo.

Se admiten PNG, JPEG, GIF, WebP y AVIF de hasta 20 MiB por imagen. Copiar solamente una dirección de imagen pega la dirección como texto. Si una subida falla, se muestra el error y no se inserta una imagen rota; los archivos que se hayan subido correctamente permanecen como adjuntos de la nota.

## Evernote

Selecciona un archivo `.enex` de hasta 50 MiB y 2000 notas, revisa la vista previa y elige una libreta de destino. Se conservan etiquetas, fechas originales (`source_created` y `source_updated`) y adjuntos de hasta 20 MiB. El SHA-256 evita repetir una nota ya importada, incluso si está en la papelera. Los enlaces internos, el texto cifrado y las imágenes remotas se notifican para revisión.

Las vistas previas se mantienen en memoria durante un máximo de una hora; se pierden al reiniciar el contenedor. Hay que volver a seleccionar el archivo si caducan. No se crean notas hasta confirmar. La importación se completa nota a nota: ante un fallo se intenta retirar la nota incompleta y se informa de los problemas; las notas completadas permanecen y se omiten al repetir la importación. No hay una transacción global entre notas, archivos y peticiones a PocketBase. Un cierre abrupto puede dejar una nota incompleta que habrá que revisar manualmente.

## Comprobaciones

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Con un binario oficial de PocketBase 0.40.6, se pueden ejecutar las pruebas contra una instancia local desechable. `--web` comprueba también la web compilada y el navegador. No accede a producción ni usa credenciales reales.

```bash
npx playwright install chromium
python3 scripts/check-pocketbase-schema.py --pocketbase /ruta/pocketbase --web
```

Estas pruebas usan usuarios y tokens locales; la ventana emergente real de Rauthy debe probarse con una cuenta autorizada tras desplegar la web. No necesitan una contraseña de administrador de producción.

## Despliegue

- `Dockerfile`: Next.js standalone en Node 24, usuario sin privilegios, sin SQLite ni volumen local de notas.
- `compose.yml`: red externa `proxy`, sin publicar puertos al host.
- `deploy/notes.caddy`: sitio provisional `notes.vps1.digitalpartners.es`, separado del API `notes.apps.vps1.digitalpartners.es`.
- GitHub Actions: comprobaciones en CI y, al publicar una release, imagen GHCR y despliegue SSH en `/home/ubuntu/docker/notes`.

La acción presupone un repositorio `johnlobo/notes` y los secretos `SSH_HOST`, `SSH_PORT`, `SSH_USER` y `SSH_PRIVATE_KEY`, además del entorno `production`. La release comprueba que los cuatro secretos SSH estén configurados antes de construir la imagen. `deploy/install.sh` prepara `/home/ubuntu/docker/notes`, instala Compose, espera a que la aplicación responda y añade su bloque de Caddy si no existe, con copia de seguridad, validación y restauración en caso de fallo. Usa el Caddy existente en `/home/ubuntu/docker/caddy/Caddyfile`, su contenedor `caddy` y la red `proxy`, siguiendo Go. La acción comprueba después la URL HTTPS pública. No configura secretos ni modifica LoboBase.

Las copias de los datos corresponden a LoboBase (PocketBase y adjuntos). El contenedor web no contiene una segunda base de datos. No se migra automáticamente ningún archivo SQLite de la implementación anterior.

[Esquema e instrucciones de importación](docs/lobobase-schema.md).

### Clave SSH de despliegue

La clave de LinkSafe en este VPS tiene un comando forzado que solo ejecuta su propio despliegue, por lo que no sirve para Notes. Los secretos de host, puerto y usuario se reutilizan; `SSH_PRIVATE_KEY` de Notes contiene una clave nueva y exclusiva. Su parte pública está en `deploy/notes-ci.pub`. Nunca se guarda la parte privada en el repositorio.

Antes del primer despliegue, un administrador debe autorizarla una sola vez en el VPS, como `ubuntu`:

```bash
curl -fsSL https://raw.githubusercontent.com/johnlobo/notes/main/deploy/authorize-notes-key.sh | bash
```

El script conserva las claves existentes y añade la de Notes con `restrict` (sin PTY ni reenvíos SSH). Esta clave permite ejecutar los comandos necesarios para instalar el contenedor y configurar Caddy con los permisos del usuario de despliegue. El workflow exige además un marcador con el SHA desplegado: una clave que ejecute otro comando forzado no se considera un despliegue correcto.

### Callback OIDC de Notes

El cliente Rauthy `app-notes` debe autorizar `https://notes.vps1.digitalpartners.es/auth/callback` además de la ruta original de PocketBase. El workflow manual `Configure same-tab Notes login` añade solo esa URL, con una copia previa de la configuración en el VPS y verificación de que se conservan los demás ajustes, incluida la restricción `notes-users`. La clave del panel se utiliza dentro del VPS y no sale en logs ni llega al navegador. No modifica `users`, colecciones, grupos ni usuarios de Rauthy.
