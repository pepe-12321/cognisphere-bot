# Seguridad · Cognisphere Bot

Este documento resume el modelo de amenaza y los controles implementados en
Cognisphere Bot (auth OAuth Google/GitHub, BYOK con router automático,
MCP local integrado, cifrado en reposo y copias de seguridad).

## 1. Principio de diseño: local-first

| Dato | Dónde vive | ¿Sale del dispositivo? |
| --- | --- | --- |
| Agentes (nombre, descripción, system prompt, mascota, modelo) | Archivo JSON local | No |
| Conversaciones y mensajes (almacenamiento) | Archivo JSON local | No |
| Tarjetas de herramientas y aprobaciones | Archivo JSON local | No |
| Contexto enviado para generar una respuesta | Petición HTTPS desde Rust al proveedor BYOK elegido por el router | Sí (solo ese contexto al proveedor elegido; no se almacena en Supabase) |
| Correo, nombre y aceptación de Términos | Supabase (`public.profiles`) | Sí (único dato remoto en Supabase) |
| Sesión de Supabase Auth + verificador PKCE | Archivo local `0600` | Solo el token hacia Supabase Auth |
| Claves BYOK de proveedores | Keychain del SO por usuario (fallback `cognisphere-byok.json` cifrado `0600`) | Solo como cabecera `Authorization` en la petición Rust→proveedor |
| Publishable / anon key | Variables `VITE_*` compiladas en el bundle | No es un secreto |

La app **no** tiene tablas de agentes, chats o mensajes en Supabase ni las
tendrá. El cliente de chat (`ChatProvider`) no recibe el cliente de Supabase ni
credenciales de usuario. Con proveedores BYOK configurados, el router elige
proveedor/modelo por tarea y Rust envía el system prompt y los últimos turnos
de la conversación al proveedor para obtener la respuesta; el historial
completo sigue viviendo solo en disco.

## 2. Supabase

### Esquema y RLS

La migración [`supabase/migrations/20261228000000_create_profiles.sql`](../supabase/migrations/20261228000000_create_profiles.sql)
es la única fuente de verdad remota (la migración
[`20261229000000_handle_new_user_oauth_names.sql`](../supabase/migrations/20261229000000_handle_new_user_oauth_names.sql)
solo actualiza `handle_new_user` para admitir nombres de proveedores OAuth):

- Tabla `public.profiles`: `id`, `email`, `full_name`, `terms_accepted_at`,
  `terms_version`, `created_at`.
- RLS activada. Políticas `SELECT` y `UPDATE` para `authenticated` con
  `(select auth.uid()) = id` en `USING` y `WITH CHECK`.
- Sin políticas de `INSERT` ni `DELETE`: las filas nacen de un trigger
  `security definer` sobre `auth.users` y se eliminan con `ON DELETE CASCADE`.
- Privilegios recortados: `REVOKE ALL` a `public`, `anon` y `authenticated`;
  solo `SELECT` sobre la tabla y `UPDATE` limitado a las columnas
  `full_name`, `terms_accepted_at` y `terms_version`. Un usuario no puede
  modificar su `id`, su `email` ni su `created_at` desde la API.
- Triggers con `security definer set search_path = ''`, referencias
  cualificadas (`public.profiles`, `auth.uid()`) y validación de los metadatos
  de registro (`full_name`, `terms_version`, `terms_accepted_at`).
- No se usa `FORCE ROW LEVEL SECURITY` para que los triggers puedan escribir
  cuando `auth.uid()` es `NULL`.
- Las funciones de trigger tienen `EXECUTE` revocado para `public`, `anon` y
  `authenticated`.

### Claves

- Solo se admite la **publishable key** (`sb_publishable_...`) o la **anon
  key**. `src/lib/supabase.ts` rechaza cualquier clave que contenga
  `service_role` o cuyo JWT tenga `role: "service_role"`.
- La publishable/anon key no es un secreto: está diseñada para el cliente y su
  poder está acotado por RLS. Aun así no debe confundirse con la `service_role`
  key, que **nunca** debe entrar en `.env.local`, en el bundle ni en el
  repositorio.
- Las claves BYOK de cualquier proveedor se guardan por `user.id` en el
  keychain del SO (`byok-accounts`), escritas por Rust con validación. Si el
  keychain no está disponible se usa `cognisphere-byok.json` cifrado con
  AES-256-GCM y permisos `0600`. No se guardan en Supabase, en el workspace,
  en `.env`, en el repositorio ni en el bundle. La UI solo muestra el final
  enmascarado (`••••1234`).
- Las peticiones HTTP a proveedores BYOK se hacen desde Rust
  (`src-tauri/src/byok.rs`): la clave nunca llega al webview.
- Los **Client Secret** de Google/GitHub viven únicamente en la configuración
  de Supabase Auth; nunca se envían a la app.

### Autenticación

- Email + contraseña mediante `@supabase/supabase-js` con `flowType: 'pkce'`,
  `detectSessionInUrl: false`, `persistSession: true` y
  `autoRefreshToken: true`.
- El registro envía `full_name`, `terms_version` (`1.0`) y
  `terms_accepted_at` en `options.data`; el trigger los valida y crea el
  perfil. Si Supabase devuelve sesión inmediata, el cliente refuerza la
  aceptación con un `UPDATE` permitido por RLS.
- Cualquier usuario existente sin `terms_accepted_at` o con una
  `terms_version` distinta de la vigente pasa por `TermsAcceptanceGate` antes
  de acceder al espacio de trabajo. La versión vigente es `1.1`.
- La recuperación de contraseña usa PKCE: se solicita el correo con
  `redirectTo`, Supabase devuelve un `?code=...` al redirect configurado y la
  app lo canjea con `exchangeCodeForSession` antes de mostrar el formulario de
  nueva contraseña.
  - Navegador (desarrollo): `<origin>/reset-password`.
  - Escritorio: `cognisphere://auth/reset-password` (plugin Tauri
    `deep-link` + `single-instance` con feature `deep-link`).
- **OAuth (Google y GitHub)** con `signInWithOAuth` y PKCE:
  - Antes de abrir el navegador se consulta `/auth/v1/settings` para
    comprobar que el proveedor está habilitado; si no, se muestra un aviso y
    no se navega.
  - En escritorio se usa `skipBrowserRedirect: true` y la URL de autorización
    se abre en el navegador del sistema mediante el comando Rust
    `open_auth_url` (solo `https://*.supabase.co/auth/v1/authorize` con
    proveedor `google` o `github`).
  - Supabase redirige a `cognisphere://auth/callback?code=...` (escritorio) o
    `${origin}/auth/callback?code=...` (navegador); la app canjea el código con
    `exchangeCodeForSession` una sola vez y limpia la URL en web.
  - El trigger crea el perfil usando metadatos del proveedor (`full_name`,
    `name`, `user_name`, `preferred_username`). Los términos quedan en `NULL`
    hasta que el usuario los acepta explícitamente en `TermsAcceptanceGate`,
    que sigue siendo obligatorio antes de entrar.
  - Los proveedores y sus secretos se configuran en Supabase; la app solo
    necesita la publishable/anon key y las Redirect URLs permitidas.
- No existe modo demo ni bypass de autenticación en producción. Si faltan
  variables de entorno, la app muestra `SupabaseSetupScreen` y no permite
  entrar.

### Redirect URLs que deben permitirse en Supabase

En **Authentication → URL Configuration → Redirect URLs** añade:

- `cognisphere://auth/reset-password` (recuperación en escritorio)
- `http://localhost:1420/reset-password` (recuperación en desarrollo web)
- `cognisphere://auth/callback` (OAuth en escritorio)
- `http://localhost:1420/auth/callback` (OAuth en desarrollo web)
- Si usas otro puerto/host en desarrollo, añade el que corresponda.

Además, cada proveedor OAuth (consola de Google o GitHub) debe tener como
callback `https://<PROJECT_REF>.supabase.co/auth/v1/callback`.

## 3. Aplicación de escritorio (Tauri 2)

- `withGlobalTauri: false`: no se expone `window.__TAURI__` global.
- **CSP** en `src-tauri/tauri.conf.json`:
  - `default-src 'self'`, `script-src 'self'` (sin `unsafe-inline` ni
    `unsafe-eval` en producción), `frame-ancestors 'none'`, `base-uri 'self'`,
    `form-action 'self'`, `object-src` restringido por `default-src`.
  - `connect-src` limitado a `ipc:`/`http://ipc.localhost` y
    `https://*.supabase.co`. Las llamadas a proveedores BYOK se hacen desde
    Rust, no desde el webview.
  - `devCsp` solo se aplica en desarrollo y añade lo necesario para HMR de
    Vite (`ws://localhost:1420`). El servidor de desarrollo escucha en
    `localhost:1420` (`strictPort`, `host` configurable).
- **Capabilities** (`src-tauri/capabilities/default.json`): solo `core:default`
  (eventos básicos) y `deep-link:default` (`get-current`) sobre la ventana
  `main`. No hay permisos de filesystem, shell, http ni diálogos abiertos. El
  plugin `opener` se usa solo desde Rust, sin exponer sus comandos al webview.
- **Comandos Rust propios** (`src-tauri/src/lib.rs`), invocados solo desde la
  ventana principal:
  - `load_local_store` / `save_local_store` / `clear_local_store`:
    `cognisphere-store.json`, límite 25 MB, se valida que sea JSON antes de
    escribir.
  - `load_auth_session` / `save_auth_session`: `cognisphere-session.json`
    (mapa clave→valor con la sesión y el verificador PKCE), límite 256 KB,
    se valida que sea un objeto JSON.
  - `load_byok_accounts` / `save_byok_account` / `delete_byok_account`:
    almacén BYOK por usuario en keychain (`byok-accounts`) o fallback cifrado
    `cognisphere-byok.json`; límite 512 KB, validación de URL (https o
    localhost), modelos y claves; nunca devuelve la clave completa.
  - `byok_chat` / `byok_cancel`: proxy HTTP streaming desde Rust hacia el
    proveedor elegido (`/chat/completions`, SSE); usa la clave del keychain,
    emite deltas por canal IPC, soporta cancelación y devuelve tool calls al
    router. Timeout y límites de línea de stream; no expone la clave al
    webview.
  - Al arrancar se limpian las credenciales heredadas de la versión anterior
    (`openrouter-keys` y `cognisphere-secrets.json`): la app es estrictamente
    BYOK y no trae claves de nadie.
  - `open_auth_url`: abre en el navegador del sistema una URL de autorización
    OAuth de Supabase; valida longitud (≤ 4 KB), esquema `https`, host
    `*.supabase.co`, ruta `/auth/v1/authorize` y proveedor permitido
    (`google`, `github`). Cualquier otra URL se rechaza.
  - `load_local_store_backup`, `encrypt_backup_data`, `decrypt_backup_data`,
    `save_backup_file` y `open_backup_file`: copias `.cogni` cifradas con
    Argon2id + AES-256-GCM; los diálogos nativos se abren fuera del hilo
    principal y los archivos se limitan a 60 MB.
  - `opencode_status`, `opencode_run`, `opencode_cancel`: cliente del CLI
    OpenCode. Solo acepta una carpeta de proyecto existente; ejecuta el
    binario detectado con `--format json --standalone --auto`, prompt limitado
    a 24 000 caracteres, emite eventos IPC, guarda el id de sesión por
    conversación y permite cancelar matando el proceso. La ejecución requiere
    aprobación explícita en la UI; `--auto` aplica solo tras esa aprobación y
    OpenCode hereda sus propios permisos/MCP/config.
  - `mcp_list_servers`, `mcp_save_server`, `mcp_delete_server`,
    `mcp_server_tools`, `mcp_list_all_tools`, `mcp_call_tool`: cliente MCP
    externo. Guarda configuraciones y secretos (env/cabeceras) por usuario en
    el keychain (`mcp-servers`) o fallback cifrado; los procesos stdio se
    mantienen vivos por servidor y se cierran al salir; HTTP usa Streamable
    HTTP con sesión. Límites de tamaño, URL https/localhost, timeout de
    inicialización y 180 s por llamada; salida truncada. Las políticas de
    permisos (`writes`/`always`/`never`) se aplican en la UI antes de ejecutar.
  - `validate_project_folder`, `pick_project_folder`,
    `project_list_files`, `project_read_file`, `project_write_file`,
    `project_search_text`, `project_run_command` y `project_git_status`:
    herramientas MCP locales confinadas con `canonicalize` + `starts_with` a
    la carpeta vinculada; límites de tamaño/tiempo y salida truncada.
  - Escritura **atómica** (archivo temporal + `rename`) y permisos `0600` en
    Unix; directorio de datos `0700`. La ruta siempre se deriva de
    `app_data_dir()`; el frontend nunca elige rutas.
  - El límite de tamaño y la validación JSON evitan escrituras arbitrarias;
    aun así, los archivos se consideran datos no confiables y se **sanitizan**
    al rehidratar (`sanitizeWorkspaces`): se descartan conversaciones de
    agentes inexistentes, se convierten mensajes `streaming` en `cancelled` y
    las herramientas abiertas en `expired`/`failed`.
- **Markdown**: `react-markdown` + `remark-gfm` + `rehype-highlight` sin
  `rehype-raw`, por lo que el HTML embebido en respuestas no se renderiza como
  HTML. Los enlaces externos se abren con `rel="noreferrer noopener"`.
- **Deep links**: `src/lib/authUrls.ts` solo procesa URLs con esquema
  `cognisphere:` (o rutas web equivalentes) para `reset-password` y
  `auth/callback` que contengan un `code` o un error de Supabase. Los códigos
  ya canjeados se recuerdan en memoria para evitar reintentos; el retorno web
  se limpia con `history.replaceState`.
- **Ventana**: `backgroundColor: #0f0f0f` para evitar destello blanco; sin
  decoraciones personalizadas ni privilegios extra.

## 4. Sesión y almacenamiento local

- La sesión de Supabase se guarda en un archivo separado del workspace, con
  permisos `0600` (en navegador de desarrollo, `localStorage`, solo para
  pruebas).
- Al cerrar sesión se llama a `signOut()` y se cancelan todas las
  generaciones en curso; los datos locales del usuario **permanecen** en el
  dispositivo hasta que se limpian desde Ajustes.
- «Limpiar datos locales» elimina agentes, conversaciones y mensajes del
  espacio activo del usuario y no vuelve a sembrar los agentes iniciales. La
  copia automática cifrada se conserva para recuperación; no afecta al perfil
  de Supabase.
- El streaming se persiste con debounce (420 ms) y se vuelca al ocultar la
  ventana (`pagehide`/`visibilitychange`). Los fallos de guardado muestran un
  aviso visible al usuario.

## 5. Claves de API y secretos

Implementado:

1. **BYOK + keychain del sistema operativo** vía crate `keyring` (Keychain
   macOS, Credential Manager Windows, Secret Service Linux). Cada usuario
   guarda sus proveedores y claves en `byok-accounts`; fallback cifrado
   `cognisphere-byok.json` `0600`. No hay claves preconfiguradas.
2. **Proxy HTTP en Rust**: `byok_chat` realiza las peticiones SSE con la clave
   del keychain; el webview nunca recibe la API key. El router
   (`src/lib/byok.ts`) clasifica la tarea, ordena proveedores/modelos y hace
   fallback/rotación automática.
3. **Cifrado en reposo**: `cognisphere-store.json`, `cognisphere-session.json`,
   `cognisphere-store.backup.json` y el fallback BYOK usan AES-256-GCM con
   clave maestra en el keychain del SO (fallback `0600`).
4. **Copias de seguridad** manuales `.cogni` con Argon2id + AES-256-GCM y
   contraseña; validación por `userId` para no mezclar datos entre cuentas.
5. **MCP local** con aprobación para `write_file`/`run_command` y rutas
   confinadas al proyecto del usuario. Los mensajes nunca pasan por Supabase.
6. Los datos locales se separan por `user.id`; los instaladores no incluyen
   datos de usuario ni claves. Ver [`DISTRIBUTION.md`](DISTRIBUTION.md).

## 6. Checklist antes de publicar

- [ ] Migración aplicada y RLS verificada con dos usuarios distintos (cada uno
      solo ve su fila; `UPDATE` de `email`/`created_at` denegado).
- [ ] Redirect URLs de Supabase limitadas a los esquemas/hosts previstos y
      callbacks OAuth configurados solo con `https://<REF>.supabase.co/auth/v1/callback`.
- [ ] Confirmación de correo activada en Supabase (recomendado) y plantillas de
      correo revisadas.
- [ ] Revisar los Términos y Condiciones con asesoría legal en la jurisdicción
      aplicable.
- [ ] `npm run typecheck`, `npm run test`, `npm run build` y
      `npm run tauri:build` en verde.
- [ ] Revisar que no haya secretos en el bundle (`service_role`, claves de
      proveedores) ni archivos `.env.local`, `cognisphere-byok.json`,
      `cognisphere-secrets.json` o `cognisphere-master.key` versionados.
