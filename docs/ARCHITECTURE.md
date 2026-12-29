# Arquitectura · Cognisphere Bot

## 1. Visión general

Cognisphere Bot separa de forma deliberada dos mundos:

```text
┌─────────────────────────────── Dispositivo del usuario ───────────────────────────────┐
│                                                                                        │
│  React + TypeScript + Tailwind (webview de Tauri)                                      │
│                                                                                        │
│   App.tsx ──► AuthProvider (Supabase Auth: solo sesión y perfil)                       │
│     │             │                                                                    │
│     │             ▼                                                                    │
│     │       public.profiles  ◄──── HTTPS (RLS) ────► Supabase (único dato remoto)      │
│     │                                                                                  │
│     ▼                                                                                  │
│   WorkspaceProvider ──► workspaceStore (Zustand + persist)                             │
│     │                       │                                                          │
│     │                       ├─► localStore ──► invoke('save_local_store') ──► JSON 0600│
│     │                       │                  (cognisphere-store.json)                │
│     │                       └─► ChatProvider (BYOK router │ mock offline)          │
│     ▼                                                                            │     │
│   AppShell (Sidebar · Header · ChatView · SettingsView)                          │     │
│   BotAvatar (SVG mascotas) ──► Sidebar / Header / Chat / Ajustes                 │     │
│                                                                                  ▼     │
│   byokStore ──► keychain del SO (fallback archivo AES-256-GCM 0600)                     │
│   byok_chat (Rust) ──► reqwest streaming ──► proveedor BYOK del usuario                 │
│   sessionStore ──► AES-256-GCM ──► JSON 0600 (sesión + PKCE)                           │
│   projectStore ──► carpeta local vinculada ──► MCP local (Rust, confinado al root)     │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

Con proveedores BYOK configurados, el router elige proveedor/modelo por tarea
y Rust envía la petición HTTP streaming al endpoint del usuario; sin claves
BYOK se usa el proveedor simulado offline. El historial completo no sale del
dispositivo ni se guarda en Supabase.

Reglas que sostienen el diseño:

1. **Nada de chats en Supabase.** El cliente de Supabase solo se usa en
   `AuthProvider` para auth y para leer/actualizar `profiles`.
2. **El chat no conoce Supabase ni Tauri.** La UI habla con el store; el store
   habla con `ChatProvider`; la persistencia es un detalle del store.
3. **Todo lo que entra de disco o de la red se valida.** El workspace se
   sanitiza al rehidratar; los metadatos de registro se validan en el trigger
   SQL antes de guardarse.

## 2. Estructura de carpetas

| Ruta | Responsabilidad |
| --- | --- |
| `src/App.tsx` | Máquina de estados de alto nivel: configuración → sesión → callback OAuth/recuperación → perfil → gate de términos → `WorkspaceProvider` + `AppShell`. |
| `src/providers/auth/AuthProvider.tsx` | Sesión de Supabase, carga del perfil con reintentos, deep links (`cognisphere://`), recuperación de contraseña, OAuth (`signInWithOAuth`), aceptación de términos, edición de perfil. |
| `src/providers/workspace/WorkspaceProvider.tsx` | Espera la hidratación del store, garantiza el workspace del usuario (seed la primera vez), expone estado y acciones tipadas. |
| `src/store/workspaceStore.ts` | Fuente de verdad local: CRUD de agentes y conversaciones, streaming, aprobaciones, reintentos, limpieza, sanitización. |
| `src/providers/chat/` | Contrato `ChatProvider`, `ByokRouterProvider` (router por tarea, fallback, function calling MCP) y `MockChatProvider` offline. |
| `src/lib/` | Supabase, Tauri, OAuth (`oauth.ts`, `authUrls.ts`), BYOK presets/router (`byok.ts`), OpenCode (`opencode.ts`), MCP local (`mcp.ts`), MCP externo (`mcpServers.ts`), backups (`backup.ts`), almacenamiento/sesión, seed, utilidades, constantes. |
| `src/components/bots/` | `BotAvatar.tsx`, `botAvatarVariants.ts` (41 variantes + ids personalizados), `BotAvatarGallery.tsx` y `BotAvatarCustomizer.tsx`. |
| `src/components/` | UI por dominio: `auth`, `bots`, `chat`, `layout`, `agents`, `settings`, `projects`, `legal`, `ui`. |
| `src-tauri/` | Cáscara nativa: comandos de archivo, plugins, CSP, capabilities y configuración de bundle. |
| `supabase/migrations/` | Esquema remoto (`profiles`), triggers, RLS y privilegios. |

## 3. Flujo de arranque y autenticación

```text
App
 └─ isSupabaseConfigured? ── no ──► SupabaseSetupScreen
      │ sí
      ▼
   sessionChecked? ── no ──► BootScreen
      │ sí
      ├─ oauthCallbackBusy ────────► BootScreen («Completando inicio de sesión…»)
      ├─ recoveryMode && session ──► ResetPasswordScreen
      ├─ sin sesión ───────────────► AuthScreen (login | registro | recuperación)
      └─ con sesión
           └─ perfil loading/idle ──► BootScreen
              ├─ error / sin perfil ──► ProfileErrorScreen
              ├─ sin términos o versión distinta ──► TermsAcceptanceGate
              └─ ok ──► WorkspaceProvider → AppShell
```

### Registro

1. `RegisterForm` valida nombre, correo, contraseña (mínimo 8 caracteres, letra
   y número), confirmación y checkbox de Términos obligatorio.
2. `AuthProvider.signUp` llama a `supabase.auth.signUp` enviando en
   `options.data`: `full_name`, `terms_version` (`1.0`) y
   `terms_accepted_at` (ISO-8601).
3. El trigger `on_auth_user_created` → `public.handle_new_user()` valida y
   acota esos metadatos e inserta la fila en `public.profiles`.
4. Si Supabase devuelve sesión inmediata, el cliente refuerza la aceptación de
   términos con un `UPDATE` permitido por RLS. Si la confirmación de correo
   está activa, se muestra un panel de «revisa tu correo».
5. Cualquier usuario sin términos (incluidos los existentes tras el backfill)
   pasa por `TermsAcceptanceGate`, que actualiza `terms_accepted_at` y
   `terms_version`.

### OAuth (Google y GitHub)

1. `LoginForm` y `RegisterForm` muestran `OAuthButtons` con Google y
   GitHub. Al pulsar uno, `AuthProvider.signInWithOAuth` consulta
   `/auth/v1/settings` y, si el proveedor no está habilitado en Supabase,
   lanza un error traducido sin abrir el navegador.
2. Llama a `supabase.auth.signInWithOAuth({ provider, options: { redirectTo,
   skipBrowserRedirect: true } })`. El verificador PKCE queda guardado en
   `sessionStore` (archivo `cognisphere-session.json` en Tauri o
   `localStorage` en web).
3. **Escritorio**: el comando Tauri `open_auth_url` valida la URL
   (`https://*.supabase.co/auth/v1/authorize` con proveedor permitido) y la
   abre en el navegador del sistema con `tauri-plugin-opener`. La UI muestra
   un aviso de «completa el inicio de sesión en tu navegador» con opción de
   cancelar. **Navegador**: se navega a la URL en la misma pestaña.
4. El proveedor redirige a Supabase y este a `cognisphere://auth/callback?code=…`
   (escritorio) o `${origin}/auth/callback?code=…` (web). El deep link llega
   por `deep-link`/`single-instance`; en web se detecta al cargar la página.
5. `parseAuthCallbackUrl` (`src/lib/authUrls.ts`) valida ruta, código y errores.
   El `code` se canjea una sola vez con `exchangeCodeForSession`; mientras
   tanto se muestra `BootScreen`. Después se limpia la URL en web.
6. El perfil lo crea el trigger `handle_new_user`, que usa los metadatos del
   proveedor (`full_name`, `name`, `user_name`, `preferred_username`) como
   nombre. Los términos quedan en `NULL`, así que el usuario nuevo pasa por
   `TermsAcceptanceGate` (checkbox obligatorio) antes de entrar.

### Recuperación de contraseña

- `requestPasswordReset` llama a `resetPasswordForEmail` con `redirectTo`:
  - escritorio: `cognisphere://auth/reset-password`;
  - navegador: `${window.location.origin}/reset-password`;
  - o `VITE_AUTH_REDIRECT_URL` si está definida.
- En escritorio, el plugin `deep-link` entrega la URL. `single-instance` se
  registra **antes** que `deep-link` y con la feature `deep-link` para que, en
  Windows/Linux, una segunda instancia reenvíe los argumentos a la ventana
  existente.
- `AuthProvider` usa `parseAuthCallbackUrl` (`src/lib/authUrls.ts`), que acepta
  solo URLs `cognisphere://…/reset-password` o `…/auth/callback` (y sus rutas
  web `/reset-password` y `/auth/callback`) con `code` o error. El `code` se
  canjea una sola vez con `exchangeCodeForSession` y se limpia la URL del
  navegador. Los errores de recuperación se muestran en `RecoveryForm` y los
  de OAuth en `OAuthButtons`.
- Con `recoveryMode` activo se muestra `ResetPasswordScreen`, que llama a
  `supabase.auth.updateUser({ password })`.

### Sesión

- Cliente Supabase con `flowType: 'pkce'`, `detectSessionInUrl: false`,
  `autoRefreshToken: true`.
- `sessionStore` abstrae el almacenamiento:
  - Tauri: archivo `cognisphere-session.json` (mapa JSON clave→valor con la
    sesión y el verificador PKCE), escrito por `save_auth_session` con permisos
    `0600` y escritura atómica.
  - Navegador: `localStorage` (solo desarrollo).
- El listener `onAuthStateChange` solo actualiza estado; la carga del perfil
  ocurre en un efecto separado para no provocar bloqueos con el lock interno
  de Supabase.

## 4. Estado local

### Modelo

```ts
UserWorkspace {
  initialized: boolean
  agents: Agent[]
  conversations: Conversation[]
  activeAgentId: string | null
  activeConversationByAgent: Record<string, string | undefined>
}
```

- `workspaces` está indexado por `user.id` de Supabase: varias cuentas en el
  mismo equipo no comparten datos.
- `createStarterWorkspace()` siembra «Arquitecto» (arena) y «Revisor»
  (salvia), cada uno con una conversación vacía. Solo ocurre la primera vez
  que no existe entrada para ese usuario.
- `clearWorkspace()` guarda un workspace vacío (`initialized: true`, sin
  agentes) para que **no se vuelvan a sembrar** los agentes iniciales tras
  «Limpiar datos locales».

### Persistencia

- Zustand `persist` con `name: 'cognisphere.local.v1'`, `version: 1` y
  `partialize: (state) => ({ workspaces: state.workspaces })`. El estado
  efímero (`hydrated`, aprobaciones, generaciones) no se escribe.
- `localStore`:
  - Tauri: `setItem` agenda un debounce de 140 ms; `flushPending()` serializa
    las escrituras en una cadena de promesas y llama a
    `invoke('save_local_store', { contents })`. `removeItem` limpia el debounce
    y llama a `clear_local_store`.
  - Navegador: `localStorage`.
- Al cerrar u ocultar la ventana, `App.tsx` llama a `flushLocalStore()` para
  volcar cambios pendientes.
- **Rehidratación defensiva** (`sanitizeWorkspaces`):
  - descarta conversaciones cuyo `agentId` no existe;
  - repara `activeAgentId` y `activeConversationByAgent` inválidos;
  - convierte mensajes `streaming` en `cancelled`;
  - convierte herramientas `pending` en `expired` y `running` en `failed`.
- Si la carga falla, `onRehydrateStorage` marca `hydrated = true` igualmente
  para que la app no se quede bloqueada en el loader.

## 5. Chat desacoplado

### Contrato

```ts
interface ChatProvider {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  sendMessage(request: ChatRequest, handlers: ChatHandlers, signal: AbortSignal): Promise<void>;
}

interface ChatHandlers {
  onTextDelta: (delta: string) => void;
  onToolCall?: (call: ToolCall) => Promise<ToolDecision> | ToolDecision | void;
}
```

- `ChatRequest` incluye el agente (para su system prompt), el historial previo
  y el prompt actual.
- `onTextDelta` emite texto incremental.
- `onToolCall` notifica una acción de herramienta. Si `requiresApproval` es
  `true` y el estado es `pending`, el proveedor **espera** la promesa devuelta
  (`'approved' | 'rejected'`).

### Flujo de un mensaje

1. `sendMessage` añade el mensaje del usuario y un mensaje assistant vacío en
   estado `streaming`; titula la conversación con el primer mensaje.
2. `startGeneration` crea un `AbortController` y registra el run activo en un
   `Map` fuera del estado persistido (clave: `conversationId`).
3. El proveedor emite deltas → se aplican al mensaje assistant.
4. Si llega una herramienta con aprobación, el store guarda un `resolver` en
   el run y devuelve una promesa. `ToolCallCard` muestra Aprobar / Rechazar;
   `resolveToolApproval` resuelve la promesa, actualiza la tarjeta a
   `running`/`rejected` y el proveedor continúa.
5. Al terminar: `status: 'done'` y se cierran herramientas abiertas.
6. Si se detiene: `abortRun` aborta el `AbortSignal`, resuelve aprobaciones
   pendientes como rechazadas y marca el mensaje `cancelled`.
7. Si falla: `status: 'error'` con mensaje y botón Reintentar
   (`retryAssistantMessage` reemplaza el mensaje fallido por uno nuevo y
   reenvía el historial hasta el último mensaje del usuario).

### BYOK + router automático por tarea

- `src/lib/byok.ts` define presets editables para OpenRouter, OpenAI,
  Anthropic (capa compatible OpenAI), Gemini, Groq, Mistral, DeepSeek, xAI,
  Together, Fireworks, Cerebras, NVIDIA NIM, Ollama/LM Studio local y
  cualquier endpoint personalizado compatible con `/chat/completions`.
- Las cuentas BYOK se guardan por `userId` en el keychain del SO (fallback
  cifrado `cognisphere-byok.json`) mediante `save_byok_account`,
  `delete_byok_account` y `load_byok_accounts`; el frontend solo recibe un
  `keyHint` enmascarado y `hasKey`, nunca la clave.
- `rankByokCandidates` puntúa todos los modelos de proveedores activos según
  la tarea detectada (`code`, `review`, `plan`, `general`), agrupa por
  puntuación y rota en empates para repartir carga. El router mantiene un
  cursor global y, ante 401/403 bloquea esa cuenta, ante 404/400/429/5xx/red
  pasa al siguiente candidato (máx. 8 intentos por ronda).
- `ByokRouterProvider` construye los mensajes (incluido el contexto de
  proyecto si hay carpeta vinculada), llama a `streamByokChat` (comando Tauri
  `byok_chat` con `Channel` para deltas SSE) y ejecuta el bucle de
  herramientas MCP con aprobación. Las peticiones salen de Rust
  (`reqwest` + `rustls`): la clave nunca entra al webview y no hay problemas
  de CORS con proveedores.
- Si un proveedor no soporta `tools` (400 con tool/function), se reintenta ese
  candidato sin herramientas.
- Sin cuentas BYOK configuradas se delega en `MockChatProvider` (modo offline).

### Integración con OpenCode (cliente CLI/JSONL)

- `src-tauri/src/opencode.rs` detecta el ejecutable (`opencode` en PATH,
  `~/.opencode/bin/opencode`, rutas habituales o `COGNISPHERE_OPENCODE_BIN`),
  comprueba versión y expone `opencode_status`, `opencode_run` y
  `opencode_cancel`.
- `opencode_run` lanza `opencode run --format json --standalone --auto --session <id> -- <prompt>`
  en la carpeta del proyecto vinculado, lee JSONL línea a línea y emite por
  canal IPC `session`, `delta`, `tool` y `error`. Soporta cancelación matando el
  proceso.
- `ByokRouterProvider` detecta tareas `code`; si OpenCode está disponible, el
  usuario lo tiene activado y hay proyecto, muestra una tarjeta `opencode`
  pendiente de aprobación. Al aprobar, transmite los textos de OpenCode al
  mensaje y convierte sus `tool_use` en tarjetas completadas; guarda
  `conversation.opencodeSessionId` para continuar la sesión. Si falla, hace
  fallback al router BYOK.
- Los modelos BYOK también disponen de la herramienta MCP `opencode_task`
  (requiere aprobación) cuando hay proyecto vinculado.
- OpenCode se ejecuta con su propia configuración de proveedores y sus propios
  servidores MCP (`~/.config/opencode/opencode.json`); Cognisphere actúa como
  cliente de OpenCode y no extrae claves de OpenCode.

### Cifrado en reposo y backups

- `src-tauri/src/crypto.rs`: AES-256-GCM con clave maestra de 32 bytes en el
  keychain del SO (fallback `cognisphere-master.key` `0600`).
- `cognisphere-store.json`, `cognisphere-session.json` y
  `cognisphere-store.backup.json` se guardan como sobre cifrado; los archivos
  heredados en texto plano se migran al leerse.
- `encrypt_backup_data`/`decrypt_backup_data` usan Argon2id + AES-256-GCM con
  contraseña; `save_backup_file`/`open_backup_file` usan diálogos nativos.
- `restoreWorkspace` valida el `userId` de la copia y solo reemplaza el
  workspace de ese usuario; el resto de cuentas locales no se toca.

### Cliente MCP externo

- `src-tauri/src/mcp_client.rs` guarda servidores por usuario en keychain
  (`mcp-servers`) o fallback cifrado y expone `mcp_list_servers`,
  `mcp_save_server`, `mcp_delete_server`, `mcp_server_tools`,
  `mcp_list_all_tools` y `mcp_call_tool`.
- Transporte **stdio**: proceso persistente por usuario+servidor con JSON-RPC
  2.0 por líneas, `initialize`/`notifications/initialized`, `tools/list`,
  `tools/call`, respuesta a `ping`/`roots/list`, timeout y limpieza al salir.
- Transporte **Streamable HTTP**: POST JSON-RPC con `Accept: application/json,
  text/event-stream`, lectura de respuestas JSON o SSE, `Mcp-Session-Id`,
  reintento ante sesión caducada y cabeceras de autenticación.
- `ByokRouterProvider` combina herramientas MCP locales (si hay proyecto) con
  las de servidores externos habilitados (nombres `mcp__<id>__<tool>`), aplica
  la política `always`/`writes`/`never` (usando `readOnlyHint`) y ejecuta con
  tarjetas de aprobación/resultado. `Settings → MCP Local` permite añadir
  presets (Playwright, GitHub, Context7, Fetch, Memory, Sequential Thinking) o servidores personalizados,
  probar conexión y consultar herramientas.

### Adaptador mock

`MockChatProvider` simula:

- latencia inicial, streaming por grupos de tokens y posibilidad de cancelar;
- detección por palabras clave de peticiones de lectura de archivo
  (`read_file`, estado `completed`, salida con un fragmento simulado) y de
  ejecución de comandos (`run_command`, estado `pending` + aprobación);
- respuestas con Markdown, tablas y bloques de código para ejercitar el
  renderizado;
- continuación de la respuesta tras aprobar o rechazar el comando.

Para añadir otro proveedor real basta con implementar `ChatProvider` y
registrarlo en `src/providers/chat/index.ts`; la UI y el store no necesitan
cambios.

## 6. UI

- `AppShell` mantiene la vista (`chat` | `settings`), el drawer móvil y los
  modales (editor de agente, historial, limpieza de chat, eliminación de
  agente/conversación, placeholder de proyectos).
- `Header`: `BotAvatar` animado del agente activo, nombre, chip `BYOK · router auto`,
  chip del proyecto local, historial, editar agente y limpiar chat.
- `Sidebar`: Nuevo chat, «Tus bots» con `BotAvatar` animado y editar/eliminar,
  proyecto local con estado MCP, indicador de almacenamiento local y perfil.
- `BotAvatar` (`src/components/bots/BotAvatar.tsx`): SVG puro 64×64 con 20
  formas orgánicas (incluye la colección de referencia de 16 monitos), ojos
  blancos con inclinación por variante (4 estilos) y animaciones
  `bot-bob`/`bot-blink`/`bot-jelly`,
  pop al cambiar de bot y mirada/inclinación que sigue al cursor (`--bot-look-x/y`)
  mientras el puntero está encima. `BotAvatarGallery` muestra las 41 variantes
  en grid y `BotAvatarCustomizer` permite forma, color libre/paleta y ojos en
  Ajustes y editor de agentes; los ids `custom:forma:color:ojos` se persisten en
  el agente.
- `ChatView` se remonta con `key` por agente/conversación para una transición
  suave; los mensajes usan `animate-message-in` con retardo escalonado.
- `ChatView`: estado vacío sin agentes, estado vacío del agente con
  sugerencias, lista de mensajes y composer. El composer admite Enter para
  enviar, Shift+Enter para salto de línea y muestra el botón Detener durante
  el streaming.
- `MessageList`: scroll automático si el usuario está cerca del final;
  `AssistantMessage` renderiza herramientas, Markdown, «Escribiendo…»,
  cancelación y error con reintento.
- `ProjectModal`: vincula/desvincula una carpeta local y muestra las 7
  herramientas MCP incluidas (incluida `opencode_task`); el Sidebar, Header y
  Composer reflejan el proyecto activo.
- `SettingsView` + `ByokSettings` + `OpenCodeSettings`: perfil editable,
  términos aceptados, estadísticas cifradas, copias de seguridad
  (exportar/importar `.cogni`, restaurar copia automática), preview y
  personalizador de mascotas, gestión BYOK, estado/toggle de OpenCode, cifrado
  local y cerrar sesión.

### Sistema de diseño

Tokens definidos en `src/index.css` con Tailwind v4 (`@theme`):

| Token | Valor | Uso |
| --- | --- | --- |
| `canvas` | `#0f0f0f` | Fondo base |
| `surface` | `#121110` | Sidebar, header, tarjetas |
| `panel` | `#161513` | Inputs, contenedores |
| `raised` | `#1b1916` | Mensaje del usuario, elementos activos |
| `line` / `line-strong` | `#24211d` / `#35312a` | Bordes |
| `ink` / `ink-2` / `ink-3` / `ink-4` | `#f2eee5` … | Jerarquía de texto |
| `accent` | `#e3a36a` | Acento ámbar sobrio |
| `positive` | `#9ab8a1` | Estados correctos / locales |
| `danger` | `#e58c7e` | Errores y acciones destructivas |

Sin gradientes neón. Tipografía Geist y Geist Mono (WOFF2 variables) en
`src/assets/fonts/`, declaradas con `@font-face` en `src/index.css` y
empaquetadas con Vite/Tauri (sin peticiones a CDN). Jerarquía: 400 cuerpo,
500 navegación/botones, 600 títulos; tracking negativo en titulares y
`tabular-nums` en tiempos, contadores y métricas.

## 7. Capa Tauri

- `src-tauri/src/lib.rs` expone cinco comandos:
  - `load_local_store` / `save_local_store` / `clear_local_store`
  - `load_auth_session` / `save_auth_session`
- Límites: 25 MB para el workspace y 256 KB para la sesión; validación JSON
  antes de escribir (la sesión debe ser un objeto).
- Escritura atómica: archivo temporal en el mismo directorio → `sync_all` →
  `rename`; permisos `0600` en Unix y directorio `0700`.
- Plugins: `single-instance` (con `deep-link`) antes de `deep-link`.
- `tauri.conf.json`: ventana 1360×860 (mínimo 1024×680), `withGlobalTauri:
  false`, CSP de producción y CSP de desarrollo separadas, bundle
  `com.cognisphere.bot`, esquema `cognisphere`.
- `capabilities/default.json`: `core:default` + `deep-link:default`.

## 8. Migración SQL

`supabase/migrations/20261228000000_create_profiles.sql`:

- Tabla `profiles` con FK a `auth.users(id) ON DELETE CASCADE`, longitudes y
  consistencia de términos (`terms_version` y `terms_accepted_at` ambas o
  ninguna).
- `handle_new_user()` y `handle_user_email_updated()`: `security definer set
  search_path = ''`, metadatos validados con regex y bloque `exception`.
- Backfill idempotente desde `auth.users`.
- RLS: `enable row level security` (sin `force`, para no romper los triggers);
  políticas `profiles_select_own` y `profiles_update_own` con
  `(select auth.uid()) = id`.
- Grants: `select` sobre la tabla y `update` de columnas concretas a
  `authenticated`; `execute` revocado en las funciones de trigger.

## 9. Pruebas y calidad

- `npm run typecheck` (TypeScript estricto en `src`).
- `npm run test` (Vitest): utilidades, proveedor mock, store/sanitización y
  chequeo de configuración de Supabase.
- `npm run build` (typecheck + Vite).
- `cargo check` / `npm run tauri:build` para la parte Rust.
