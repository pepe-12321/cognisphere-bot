# Cognisphere Bot

Aplicación de escritorio **local-first** para desarrolladores: un chat con
agentes con mascota, historial persistido en tu dispositivo y una estética
oscura, sobria y premium. **Supabase se usa solo para tu cuenta y tu perfil**;
los agentes, prompts, conversaciones y mensajes se guardan en tu equipo.

> **Código abierto (MIT):** [github.com/pepe-12321/cognisphere-bot](https://github.com/pepe-12321/cognisphere-bot) ·
> **Web oficial:** [cognisphere-bot.vercel.app](https://cognisphere-bot.vercel.app) ·
> **Web (código):** [github.com/pepe-12321/cognisphere-web](https://github.com/pepe-12321/cognisphere-web)

> **Estado actual · v0.1 · Local-first + BYOK + MCP + OpenCode.** La app es
> estrictamente **Bring Your Own Keys**: cada persona añade sus propias claves
> de cualquier proveedor desde Ajustes → BYOK (OpenRouter, OpenAI, Anthropic,
> Gemini, Groq, Mistral, DeepSeek, xAI, Together, Fireworks, Cerebras, NVIDIA,
> Ollama/LM Studio local o cualquier endpoint compatible con OpenAI). Un
> **router automático por tarea** elige proveedor y modelo, aplica enfriamiento
> de modelos que fallan y hace fallback entre todos los disponibles. El
> contexto se envía al proveedor elegido para generar la respuesta, pero **no
> se almacena en Supabase ni se sincroniza**. Sin claves BYOK la app conserva
> el modo simulado offline (`MockChatProvider`).

---

## Qué incluye

- **Autenticación con Supabase Auth** (email + contraseña y OAuth):
  - Inicio de sesión, registro con aceptación **obligatoria** de Términos y
    Condiciones (se guarda versión y fecha/hora) y recuperación de contraseña
    con PKCE.
  - Acceso con **Google y GitHub** mediante `signInWithOAuth` (PKCE).
    En escritorio se abre el navegador del sistema y el retorno usa el deep
    link `cognisphere://auth/callback`; en desarrollo web usa
    `/auth/callback`. Los usuarios nuevos de OAuth aceptan los Términos en el
    gate obligatorio antes de entrar.
  - Sesión persistente cifrada en un archivo local con permisos `0600` (en
    Tauri) y renovación automática.
  - Gate de Términos para usuarios sin aceptación o con una versión antigua.
- **Agentes con mascota y chats locales**:
  - CRUD de agentes (nombre, descripción, system prompt y mascota). El modelo
    no es fijo por agente: lo decide el router BYOK según la tarea.
  - **Sistema de mascotas `BotAvatar`** en SVG puro: 41 variantes predefinidas
    (20 formas orgánicas × colores planos vibrantes) con ojos blancos,
    parpadeo, balanceo sutil, inclinación y mirada que sigue al cursor al
    pasar por encima. Personalizador visual (forma, color libre + paleta y
    estilo de ojos) en el editor de agentes y en Ajustes → «Mascotas de los
    bots».
  - Múltiples conversaciones por agente, historial, «Nuevo chat», limpiar chat
    y eliminar conversaciones.
  - Streaming token a token con indicador «Escribiendo…», detención y
    reintento; transiciones suaves al cambiar de bot y aparición gradual de
    mensajes.
  - Tarjetas colapsables de herramientas simuladas (cuando se usa el modo
    offline): lectura de archivo completada y comando pendiente de
    **Aprobar / Rechazar**.
  - Persistencia con Zustand `persist` en un JSON local **cifrado AES-256-GCM**
    (debounced en Tauri) con copia automática de la versión anterior.
  - **Grupos de bots** con respuestas simultáneas en paralelo, menciones
    `@Nombre` y mensajería entre bots (`message_agent`) y hacia grupos
    (`message_group`), con cola automática si el grupo está ocupado.
  - **Memoria local por bot** (`remember` / `forget_memory`) con aprobación
    humana obligatoria en tarjeta antes de guardar u olvidar, visible y
    editable desde el editor del agente.
  - **Habilidades reutilizables** con permisos por bot y herramientas
    declaradas por skill (carga dinámica con `search_tools`), y **rutinas
    locales** programadas (se ejecutan mientras la app está abierta).
  - **Plantillas JSON de bots** (exportar/importar identidad, prompt y
    habilidades), duplicar/fijar/ocultar bots desde la barra lateral.
  - **Pregunta estructurada `ask_person`** (opciones o texto libre) y
    **handoffs tipados** `message_agent` con tarea, límites y formato esperado.
  - **Grupos**: respuestas simultáneas, `@everyone`/`@todos`, responder a
    mensajes, vista de hilo y reacciones rápidas.
  - **Búsqueda global (`Ctrl/Cmd+K`)** de bots, grupos, conversaciones,
    mensajes, habilidades, rutinas, ajustes y acciones; búsqueda en el
    historial de cada chat.
  - **Inspirado en OpenBot y Grok Bot**: ver [`docs/INTEGRATIONS.md`](INTEGRATIONS.md)
    para el análisis de funciones y la hoja de ruta.
- **BYOK · Bring Your Own Keys + router automático por tarea**:
  - No hay claves preconfiguradas ni de ejemplo en la app: cada usuario añade
    sus proveedores y claves desde **Ajustes → BYOK**.
  - Presets editables para OpenRouter, OpenAI, Anthropic, Gemini, Groq,
    Mistral, DeepSeek, xAI, Together, Fireworks, Cerebras, NVIDIA NIM,
    Ollama, LM Studio y proveedor personalizado compatible con OpenAI.
  - El router clasifica cada tarea (`Código`, `Revisión`, `Planificación`,
    `General`), puntúa los modelos de todos los proveedores activos, reparte
    carga entre cuentas/proveedores y hace fallback automático ante 401/403,
    404/400, 429, 5xx o error de red.
  - Las claves se guardan **por usuario** en el keychain del SO (Keychain,
    Credential Manager, Secret Service) y, como fallback, en un archivo local
    cifrado (`0600`). Las peticiones HTTP salen desde Rust: la clave nunca
    llega al webview, no está en `.env`, backups ni repositorio.
  - **Modo rápido** (activado por defecto en Ajustes → BYOK): timeout de 12 s
    para el primer token, prioridad de modelos con menor latencia medida,
    enfriamiento de modelos lentos, límite de 6 intentos y prompt/historial
    compactos para reducir la espera con modelos gratuitos.
- **OpenCode como agente de programación (cliente local)**:
  - Si OpenCode CLI está instalado y hay una carpeta vinculada, las tareas
    clasificadas como programación se delegan a **OpenCode** (`opencode run --format json --standalone --auto`) con tu configuración y tus servidores MCP de OpenCode.
  - Cada ejecución pide aprobación explícita y muestra en el chat los textos y
    las herramientas de OpenCode como tarjetas (`read`, `write`, `edit`, `bash`,
    `grep`, `glob`…).
  - El id de sesión de OpenCode se conserva por conversación para continuar el
    trabajo; todo se puede activar/desactivar en Ajustes → OpenCode.
  - Los modelos BYOK también pueden invocar la herramienta `opencode_task`
    cuando hay proyecto vinculado. Si OpenCode no está disponible o falla, el
    router continúa automáticamente con los proveedores BYOK.
- **Proyecto local + MCP local + cliente MCP genérico**:
  - Vincula una carpeta local (selector nativo en escritorio) por usuario.
  - Herramientas MCP locales incluidas en la app: `list_files`, `read_file`,
    `search_text`, `write_file`, `run_command`, `git_status` y `opencode_task`,
    confinadas a la raíz del proyecto.
  - **Cliente MCP externo** para servidores `stdio` (JSON-RPC persistente) y
    Streamable HTTP, con descubrimiento `tools/list`, ejecución `tools/call` y
    secretos en el keychain. Presets incluidos: **Playwright MCP**, **GitHub
    MCP**, **Context7 MCP**, **Fetch MCP** y servidor personalizado.
  - **Permisos por servidor**: `Lectura auto · escritura pide aprobación`
    (usa `readOnlyHint` de MCP), `Pedir aprobación siempre` o `Autoaprobar`.
    Las herramientas externas se exponen al router BYOK como
    `mcp__<servidor>__<tool>` y muestran su propia tarjeta en el chat.
- **Cifrado en reposo y copias de seguridad**:
  - Workspace, sesión y copia automática cifrados con AES-256-GCM y clave
    maestra en el keychain del SO (fallback local `0600`).
  - Exportación/importación manual `.cogni` cifrada con contraseña
    (Argon2id + AES-256-GCM), validada por cuenta de usuario.
  - Restauración de la última copia automática desde Ajustes.
- **Interfaz**:
  - Estilo oscuro neutro premium (`#1d1d1d` / `#191919` / `#222222`), Geist y
    Geist Mono empaquetadas localmente en `src/assets/fonts/` (`@font-face`
    propio, sin CDN ni peticiones externas).
  - Sidebar con Nuevo chat, «Tus bots» con sus mascotas animadas, proyecto
    local con estado MCP, perfil y acceso a Ajustes.
  - Header con mascota y agente activo, chip `BYOK · router auto`, chip del
    proyecto local, historial y limpiar chat. Responsive con drawer.
  - Markdown con GFM y resaltado de sintaxis; bloques de código con botón de
    copiar.
- **Ajustes**: perfil (nombre), ver Términos, estadísticas y limpieza de datos
  locales, copias de seguridad cifradas, preview y personalizador de mascotas,
  gestión BYOK (proveedores, claves, modelos y vista previa del router),
  cifrado local y cerrar sesión.
- **Distribución**: instaladores para Windows, Linux y macOS con workflow de
  GitHub Actions en [`.github/workflows/release.yml`](.github/workflows/release.yml)
  y guía en [`docs/DISTRIBUTION.md`](docs/DISTRIBUTION.md).
- **Seguridad de escritorio**: CSP estricta (solo IPC + Supabase), capabilities
  mínimas, Tauri `withGlobalTauri: false`, archivos locales atómicos con
  permisos privados.

## Stack

- **Frontend**: React 19 + TypeScript + Vite 6 + Tailwind CSS v4.
- **Estado**: Zustand 5 con `persist` (solo el workspace se persiste).
- **Escritorio**: Tauri 2 (Rust 2021) con `tauri-plugin-deep-link` y
  `tauri-plugin-single-instance` (feature `deep-link`).
- **Backend de cuentas**: Supabase (`@supabase/supabase-js`), única tabla
  remota `public.profiles` con RLS.
- **Markdown**: `react-markdown`, `remark-gfm`, `rehype-highlight`.
- **Pruebas**: Vitest.

---

## Requisitos

- Node.js 22+ y npm.
- Rust **1.90 o superior** (lo exige `tauri-plugin-deep-link` 2.6) y Cargo.
- Dependencias del sistema para Tauri 2:
  - **Linux (Debian/Ubuntu)**:
    ```bash
    sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file \
      libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev \
      libdbus-1-dev pkg-config
    ```
    (En otras distribuciones, consulta la
    [guía de Tauri](https://v2.tauri.app/start/prerequisites/).)
  - **macOS**: Xcode Command Line Tools.
  - **Windows**: WebView2 (incluido en Windows 10/11) y MSVC Build Tools.
- Una cuenta y un proyecto de **Supabase** (plan gratuito suficiente).

---

## Puesta en marcha

### 1. Configurar Supabase

1. Crea un proyecto en [supabase.com/dashboard](https://supabase.com/dashboard).
2. Copia la **Project URL** y la **publishable key** (`sb_publishable_...`) o,
   si tu proyecto aún usa la anon key JWT, la **anon key**.
   ➜ *Project Settings → API Keys*. **Nunca uses la `service_role` key.**
3. Aplica la migración de [`supabase/migrations/20261228000000_create_profiles.sql`](supabase/migrations/20261228000000_create_profiles.sql).
   Con la CLI de Supabase:

   ```bash
   npx supabase login
   npx supabase link --project-ref <TU_PROJECT_REF>
   npx supabase db push
   ```

   También puedes pegarla en **SQL Editor → New query → Run**. La migración es
   idempotente y crea:
   - la tabla `public.profiles` y sus constraints,
   - los triggers `on_auth_user_created` y `on_auth_user_email_updated`,
   - el backfill de usuarios existentes (quedan sin términos aceptados para que
     pasen por el gate),
   - RLS con políticas `SELECT`/`UPDATE` solo para el propio usuario,
   - privilegios mínimos (solo `SELECT` y `UPDATE` de `full_name`,
     `terms_accepted_at` y `terms_version`).
4. En **Authentication → URL Configuration**:
   - **Site URL**: `http://localhost:1420` (o tu URL de desarrollo).
   - **Redirect URLs**: añade
     - `cognisphere://auth/reset-password` (recuperación en escritorio),
     - `http://localhost:1420/reset-password` (recuperación en navegador),
     - `cognisphere://auth/callback` (OAuth en escritorio),
     - `http://localhost:1420/auth/callback` (OAuth en navegador).
   La configuración de este repositorio ya está en
   [`supabase/config.toml`](supabase/config.toml); puedes aplicarla con
   `npx supabase config push --remote` (solo empuja las propiedades declaradas).
5. En **Authentication → Providers → Email**:
   - Mantén Email habilitado.
   - Para probar registro sin correo real, puedes desactivar temporalmente
     *Confirm email*; en producción se recomienda activarlo.
   - Revisa la plantilla *Reset Password* si quieres personalizar el correo.
6. **OAuth con Google y GitHub** (Authentication → Providers):
   - La URL de callback que hay que registrar en **cada proveedor** es:
     `https://<TU_PROJECT_REF>.supabase.co/auth/v1/callback`.
   - **GitHub**: crea una *OAuth App* en
     `https://github.com/settings/applications/new` (Homepage URL: la que
     quieras, p. ej. la del proyecto; Authorization callback URL: la de
     Supabase). Copia el **Client ID** y genera un **Client Secret**, y
     actívalos en Supabase → Providers → GitHub. Un *personal access token*
     de GitHub (`ghp_...`) **no** sirve para esto: el login OAuth necesita las
     credenciales de una OAuth App.
   - **Google**: en Google Cloud Console → APIs & Services → Credentials crea
     un *OAuth client ID* de tipo **Web application**, añade la URL de
     callback de Supabase como *Authorized redirect URI* y pega **Client ID**
     y **Client Secret** en Supabase → Providers → Google.
   - La app comprueba `/auth/v1/settings` antes de abrir el navegador: si un
     proveedor aún no está habilitado en Supabase, muestra un aviso en lugar
     de abrir una página de error.

### 2. Configurar la app

```bash
npm install
cp .env.example .env.local
# Edita .env.local con VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY
```

`.env.local` está ignorado por git. Si faltan las variables o la clave parece
`service_role`, la app muestra una pantalla de configuración y no permite
entrar.

**BYOK (Bring Your Own Keys):** no hay claves de proveedores en `.env.local`,
en el repo ni en el instalador. Al abrir la app, entra en **Ajustes → BYOK →
Añadir proveedor**, elige el preset (o «Otro proveedor compatible OpenAI»),
pega tu API key y guarda. Las claves se guardan por usuario en el keychain del
SO (fallback: archivo local cifrado AES-256-GCM `0600`) y las peticiones HTTP
salen desde Rust. Sin claves configuradas, la app usa el proveedor simulado
offline.

### 3. Ejecutar

**App de escritorio (recomendado):**

```bash
npm run tauri:dev
```

La primera compilación de Rust tarda varios minutos; las siguientes son
incrementales.

**Solo frontend en navegador (desarrollo de UI):**

```bash
npm run dev
# http://localhost:1420
```

En modo navegador la sesión y el workspace usan `localStorage` en lugar de
archivos de Tauri. Es un modo **solo para desarrollo**.

### 4. Compilar

```bash
npm run build          # typecheck + bundle web en dist/
npm run tauri:build    # instaladores/ejecutable de escritorio en src-tauri/target/release/bundle
```

En Linux, si faltan dependencias de empaquetado (AppImage/deb/rpm), puedes
compilar solo el binario con:

```bash
npm run tauri:build -- --no-bundle
```

### Pruebas

```bash
npm run typecheck
npm run test
```

---

## Dónde se guardan los datos

En la app de escritorio (Tauri), dentro del directorio de datos de la app
(`com.cognisphere.bot`):

| Archivo | Contenido | Permisos |
| --- | --- | --- |
| `cognisphere-store.json` | Agentes (con mascota/modelo), conversaciones, mensajes y proyecto vinculado, cifrado AES-256-GCM (todos los usuarios locales, aislados por `user.id`) | `0600` |
| `cognisphere-store.backup.json` | Copia automática cifrada de la versión anterior del workspace | `0600` |
| `cognisphere-session.json` | Sesión de Supabase Auth + verificador PKCE, cifrada AES-256-GCM | `0600` |
| `cognisphere-master.key` | Fallback de la clave maestra local si el keychain del SO no está disponible | `0600` |
| Keychain del SO | Clave maestra local y almacén BYOK por usuario (`byok-accounts`) | Gestionado por el SO |
| `cognisphere-byok.json` | Fallback cifrado del almacén BYOK si no hay keychain | `0600` |
| `*.cogni` (donde elija el usuario) | Copias de seguridad manuales cifradas con contraseña (Argon2id + AES-256-GCM) | Elección del usuario |

Rutas típicas del directorio:

- **Linux**: `~/.local/share/com.cognisphere.bot/`
- **macOS**: `~/Library/Application Support/com.cognisphere.bot/`
- **Windows**: `%APPDATA%\com.cognisphere.bot\`

Los archivos se escriben de forma atómica (temporal + `rename`) y el
directorio se crea con permisos `0700` en Unix. El workspace se guarda con un
debounce de 140 ms durante el streaming y se vuelca al ocultar la ventana.

### Los chats se guardan solo en local

- Supabase **únicamente** almacena: `id`, `email`, `full_name`,
  `terms_accepted_at`, `terms_version`, `created_at` en `public.profiles`.
- No existe ninguna tabla remota de agentes, conversaciones o mensajes.
- No hay sincronización entre dispositivos. Si desinstalas la app o limpias
  los datos locales, el historial se pierde.
- Con proveedores BYOK configurados, el contexto necesario de la conversación
  se envía al proveedor elegido por el router para generar la respuesta; ese
  proveedor no recibe tu cuenta de Supabase y los chats no se almacenan allí.
  Sin claves BYOK, el proveedor `mock` responde offline sin red.
- Los datos locales se separan por `user.id` de Supabase, de modo que dos
  cuentas en el mismo equipo no comparten agentes ni chats.

---

## Estructura del proyecto

```text
cognisphere-bot/
├─ src/
│  ├─ App.tsx                    # Flujo: config → auth → recuperación → gate de términos → workspace
│  ├─ components/
│  │  ├─ auth/                   # Login, registro, OAuth, recuperación, reset, gate de términos, setup
│  │  ├─ bots/                   # BotAvatar.tsx, botAvatarVariants.ts, BotAvatarGallery.tsx, BotAvatarCustomizer.tsx
│  │  ├─ chat/                   # Markdown, CodeBlock, ToolCallCard, MessageList, Composer, etc.
│  │  ├─ layout/                 # AppShell, Sidebar, Header
│  │  ├─ agents/                 # AgentEditorModal (nombre, personalidad, mascota)
│  │  ├─ settings/               # SettingsView + ByokSettings + OpenCodeSettings + McpSettings
│  │  ├─ projects/               # ProjectModal (vincular carpeta local + herramientas MCP)
│  │  ├─ legal/                  # Términos y Condiciones v1.1 + modal
│  │  └─ ui/                     # Button, Input, Modal, ConfirmDialog, Toast, Avatar, Logo
│  ├─ providers/
│  │  ├─ auth/AuthProvider.tsx   # Sesión Supabase, perfil, deep links, términos
│  │  ├─ chat/                   # ChatProvider, ByokRouterProvider (tools) y MockChatProvider
│  │  └─ workspace/              # WorkspaceProvider (estado local por usuario)
│  ├─ store/workspaceStore.ts    # Zustand: agentes, chats, proyecto, streaming, aprobaciones
│  ├─ lib/                       # supabase, tauri, oauth, byok (presets/router), opencode, mcp, backup, localStore, sessionStore, seed, utils, constantes
│  └─ types/index.ts             # Contratos Agent, Conversation, Message, ToolCall, ChatProvider…
├─ src-tauri/
│  ├─ src/lib.rs                 # Comandos de almacenamiento cifrado, keychain, backups, MCP y OAuth
│  ├─ src/crypto.rs              # AES-256-GCM, keychain del SO, Argon2id para backups
│  ├─ src/byok.rs                # Almacén BYOK por usuario + proxy HTTP streaming
│  ├─ src/opencode.rs            # Cliente OpenCode CLI (JSONL streaming + sesión + cancelación)
│  ├─ src/secrets.rs             # Almacén BYOK en keychain/archivo cifrado
│  ├─ src/mcp.rs                 # Herramientas locales MCP con confinamiento de rutas
│  ├─ src/mcp_client.rs          # Cliente MCP externo (stdio JSON-RPC + Streamable HTTP)
│  ├─ capabilities/default.json  # Permisos mínimos de la ventana principal
│  └─ tauri.conf.json            # Ventana, CSP, bundle multi-OS y esquema cognisphere://
├─ .github/workflows/release.yml # CI: instaladores Linux, Windows y macOS
├─ supabase/migrations/          # Migración SQL: profiles, triggers, RLS, grants
├─ docs/SECURITY.md              # Modelo de seguridad
├─ docs/ARCHITECTURE.md          # Decisiones de arquitectura y flujos
├─ docs/DISTRIBUTION.md          # Instaladores, firma, aislamiento de datos
├─ .env.example
└─ README.md
```

---

## Seguridad (resumen)

- **RLS estricta** en `public.profiles`: cada usuario solo lee y actualiza su
  fila; no puede insertar, borrar ni cambiar `email`/`created_at`/`id`.
- **CSP** en producción: `script-src 'self'`, `connect-src` limitado a IPC de
  Tauri y `https://*.supabase.co`; las llamadas a proveedores BYOK salen de
  Rust (no del webview), `frame-ancestors 'none'`.
- **Capabilities** mínimas: `core:default` y `deep-link:default`. Sin shell,
  filesystem, http ni diálogos abiertos al webview. Las herramientas MCP y los
  selectores de carpeta/backup se ejecutan desde comandos Rust acotados; la
  carpeta elegida se confina con `canonicalize` + comprobación de prefijo.
  La apertura del navegador para OAuth se hace desde Rust (`open_auth_url`).
- **BYOK sin secretos en el repositorio**: solo publishable/anon key de
  Supabase; se rechaza `service_role`. Las claves de proveedores viven por
  usuario en el keychain del SO (fallback cifrado `0600`) y las peticiones
  HTTP se hacen desde Rust, nunca desde el webview. Nunca se guardan en
  Supabase ni en el repo.
- **Cifrado en reposo**: workspace, sesión y copia automática se cifran con
  AES-256-GCM y clave maestra en el keychain del SO (fallback `0600`); los
  archivos heredados en texto plano se migran al leerlos.
- **Copias de seguridad**: exportación/importación `.cogni` cifrada con
  contraseña (Argon2id + AES-256-GCM), limitada a la cuenta que la exportó.
- **MCP**: las herramientas locales (`read_file`, `list_files`, `search_text`,
  `write_file`, `run_command`, `git_status`, `opencode_task`) están confinadas
  al proyecto y requieren aprobación para escritura/comandos. Los servidores
  MCP externos (stdio/HTTP) guardan sus secrets en el keychain, aplican la
  política de permisos elegida y se ejecutan fuera del webview. Los chats y
  datos de cada cuenta local están aislados por `user.id` y no se incluyen en
  los instaladores.
- **Markdown** sin `rehype-raw`: el HTML embebido no se ejecuta.

Detalles completos en [`docs/SECURITY.md`](docs/SECURITY.md) y flujos de
arquitectura en [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## Fases siguientes (opcional)

- Firma de código/notarización y actualizador automático en los instaladores.
- Pruebas E2E automáticas en CI además de la suite Vitest + tests Rust.

Consulta [`docs/DISTRIBUTION.md`](docs/DISTRIBUTION.md) para compilar y
distribuir en Windows, Linux y macOS.

---

## Solución de problemas

| Síntoma | Causa probable | Solución |
| --- | --- | --- |
| Pantalla «Conecta tu proyecto de Supabase» | Faltan variables o la clave no es válida | Revisa `.env.local`, reinicia el servidor de desarrollo |
| «No pudimos cargar tu perfil» | Migración sin aplicar o sin sesión | Ejecuta la migración (`supabase db push`) y pulsa Reintentar |
| El correo de recuperación no abre la app | Redirect URL no permitida en Supabase | Añade `cognisphere://auth/reset-password` (y la URL web) en Redirect URLs |
| OAuth dice «no está habilitado en Supabase» | Falta activar el proveedor o sus credenciales | Configura Google/GitHub en Authentication → Providers |
| OAuth no vuelve a la app tras autorizar | Callback de Supabase o Redirect URL incorrectos | En el proveedor usa `https://<REF>.supabase.co/auth/v1/callback`; en Supabase añade `cognisphere://auth/callback` y `http://localhost:1420/auth/callback` |
| El deep link no abre la app en Linux (p. ej. COSMIC) | El `xdg-open` genérico falla con rutas con espacios o con `Exec` entrecomillado | Ejecuta la app desde una ruta sin espacios (p. ej. `~/.local/bin/cognisphere-bot`); en Linux la app registra el handler con `Exec` sin comillas cuando la ruta no tiene caracteres reservados |
| OAuth no muestra el navegador en Linux con Firefox/Wayland | Firefox puede iniciarse sin mapear la ventana en COSMIC/Wayland | La app abre la URL con `MOZ_ENABLE_WAYLAND=0` cuando hay XWayland, de modo que Firefox use la ventana X11; si usas otro navegador, se respeta el predeterminado |
| Un proveedor responde 429 | Límite temporal del proveedor/modelo | El router prueba automáticamente el siguiente modelo/proveedor; espera unos segundos si todos están limitados |
| «Un proveedor BYOK rechazó su clave» | Clave inválida/revocada o proveedor desactivado | Revisa la clave en Ajustes → BYOK (se guarda en el keychain del SO) |
| La app usa respuestas simuladas | No hay proveedores BYOK configurados | Añade tu primera clave en Ajustes → BYOK; no hay claves preconfiguradas |
| Una herramienta MCP no se ejecuta | Proveedor sin function calling, sin carpeta o servidor MCP caído | Usa un modelo compatible con tools, vincula una carpeta y pulsa «Probar» en Ajustes → MCP local |
| Un servidor MCP externo no conecta | npx/uvx no instalado, URL/token incorrectos o servidor caído | Revisa comando/URL y pulsa «Probar»; Playwright/Fetch requieren Node/uv, GitHub/Context7 requieren token si aplica |
| OpenCode no aparece en Ajustes | CLI no instalado o fuera del PATH | Instala OpenCode (`opencode --version`) y pulsa «Comprobar»; en Linux/macOS también se busca en `~/.opencode/bin` |
| OpenCode falla o reintenta sin responder | Su proveedor/modelo configurado no está disponible (p. ej. servidor local apagado) | La app hace fallback a un modelo gratuito si OpenCode tiene OpenRouter; puedes fijar otro modelo en Ajustes → OpenCode |
| Una herramienta MCP dice «solo en la app de escritorio» | Estás en el navegador de desarrollo | Prueba las herramientas locales desde Tauri |
| No se puede restaurar una copia `.cogni` | Contraseña incorrecta o copia de otra cuenta | Usa la misma contraseña y la copia exportada por tu cuenta |
| Registro no inicia sesión | Confirmación de correo activada | Abre el enlace del correo o desactívala solo para pruebas |
| `npm run tauri:dev` falla en Linux | Faltan librerías del sistema | Instala las dependencias de la sección Requisitos |
| `npm run tauri:build` falla al empaquetar | Faltan herramientas de bundle (AppImage/rpm) | Usa `npm run tauri:build -- --no-bundle` o instala esas herramientas |

---

## Licencia

Cognisphere Bot se publica bajo la licencia **MIT** (ver [`LICENSE`](LICENSE)).
Puedes usar, copiar, modificar, fusionar, publicar, distribuir, sublicenciar y
vender copias del software, siempre que se conserve el aviso de copyright y la
licencia. El software se ofrece «tal cual», sin garantías.

Las dependencias, fuentes, componentes y marcas de terceros incluidos o
referenciados (Tauri, React, Supabase, Geist, proveedores de IA, MCP, OpenCode,
etc.) siguen sujetos a sus propias licencias y términos.

---

## Notas legales

El texto de Términos y Condiciones (versión `1.1`) y la Política de Privacidad
(versión `1.0`), vigentes desde el 29 de diciembre de 2026, son textos base que
deben revisarse con asesoría legal antes de publicar. El correo de contacto se
puede configurar con `VITE_LEGAL_CONTACT_EMAIL`. Si cambias los Términos,
actualiza `TERMS_VERSION` en `src/lib/constants.ts`: los usuarios con una
versión anterior verán el gate de aceptación en su próximo inicio de sesión.
Consulta [`docs/RELEASE_CHECKLIST.md`](RELEASE_CHECKLIST.md) para los pasos
externos de publicación (repositorio, secrets, firma, CI y revisión legal).
