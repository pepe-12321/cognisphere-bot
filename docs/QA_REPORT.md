# Informe QA · Cognisphere Bot v0.1.0

Fecha: 29 de diciembre de 2026
Alcance: autenticación, chat individual y grupal, mensajería entre bots, BYOK/router, MCP local y externo, OpenCode, proyecto local, copias de seguridad, memoria, habilidades, rutinas, búsqueda global, almacenamiento y UI responsive.

## Resultado

- **Críticos abiertos:** 0.
- **Altos abiertos:** 0.
- **Medios abiertos:** 0.
- **Bajos abiertos:** 0.
- Todos los hallazgos QA-01 … QA-27 fueron corregidos en esta iteración.

## Verificación

- `npm run typecheck` ✅
- Vitest: **108/108** pruebas ✅.
- Rust: **17 pasadas + 1 ignorada** (`cargo test --lib`) ✅.
- E2E Playwright (`qa_new_features.cjs`): Términos v1.1, nuevas secciones de Ajustes, presets MCP Memory/Sequential Thinking, CRUD de habilidades, rutina creada/ejecutada/persistida, memoria recordada/borrada, nombres duplicados, paleta `Ctrl+K`, búsqueda en historial, sin errores de consola ✅.
- E2E modo rápido (`qa_fast_toggle.cjs`): activado por defecto, desactivación persistente y reactivación ✅.
- E2E integración Grok Bot/OpenBot/CopilotKit (`qa_goal_features.cjs`): aprobación de memoria, `ask_person`, `@everyone`, respuesta/hilo/reacciones, habilidad con herramientas, plantilla importada, habilidad por bot y fijar/ocultar/duplicar ✅.
- E2E previos: grupo/edición/menciones/`message_agent`; relay `dile a asistente que mande mensaje en el grupo…`; respuestas simultáneas de 3 bots (primer texto a ~422 ms, todos a ~2041 ms) ✅.
- `npm run verify:bundle`: **596 archivos, sin datos de usuario ni secretos** ✅.
- Build Tauri Linux final: `.deb` **4.00 MiB**, `.AppImage` **80.50 MiB**; binario instalado en `~/.local/bin/cognisphere-bot` y abierto.

## Hallazgos corregidos

### Alta

| ID | Estado | Hallazgo y corrección |
| --- | --- | --- |
| QA-01 | **Corregido** | **Términos v1.0 obsoletos** (decían respuestas simuladas y que MCP/terminal no existían). Se reescribieron las secciones 2, 4, 6 y 8 de `TermsContent.tsx` para reflejar BYOK, MCP, OpenCode, grupos, memoria, habilidades, rutinas y copias. Se subió `TERMS_VERSION` a **1.1** y fecha de vigencia a **29 de diciembre de 2026**; los usuarios con 1.0 verán el gate de nueva aceptación. |
| QA-02 | **Corregido** | **Bots que no podían publicar en grupos.** Se añadió `message_group`, conocimiento de grupos en el prompt, soporte en subagentes y modo simulado, y respuestas grupales. |
| QA-03 | **Corregido** | **Fuga de API key BYOK al cambiar proveedor/URL base.** Ahora se exige reintroducir la clave si cambia el destino. |
| QA-04 | **Corregido** | **Fuga de token MCP al cambiar preset/URL.** Se firma el destino, se limpian secretos anteriores y Rust distingue `None` (conservar) de `Some({})` (borrar). |
| QA-05 | **Corregido** | **OpenCode `ECONNREFUSED`.** Corte rápido de reintentos, fallback configurable con modelos gratuitos de OpenRouter y campo «Modelo de OpenCode» en Ajustes. |
| QA-06 | **Corregido** | **Router BYOK: 403 de límite tratado como clave rechazada.** Solo bloquea la cuenta con 401/403 de clave inválida; respeta límites de gasto y prueba modelos gratuitos. |

### Media

| ID | Estado | Hallazgo y corrección |
| --- | --- | --- |
| QA-07 | **Corregido** | **Grupos por turnos.** `startGroupGeneration` usa `Promise.all`; cada bot actualiza su mensaje en paralelo y el primer mensaje se transmite en cuanto llega. Test unitario de 2 bots: ~2,41 s → ~1,26 s; E2E 3 bots: primer texto 422 ms / todos 2041 ms. |
| QA-08 | **Corregido** | **Toasts tapaban el composer.** Reubicados en `bottom-24/28`; ya no bloquean Enviar/Detener. |
| QA-09 | **Corregido** | **BYOK permitía guardar proveedor con clave vacía.** Validación añadida cuando el preset requiere clave. |
| QA-10 | **Corregido** | **Editar proveedor desactivado lo reactivaba.** Ahora conserva `enabled`. |
| QA-11 | **Corregido** | **MCP local mostraba terminal/git activos sin proyecto.** `McpSettings` y `Sidebar` reflejan `Sin proyecto` hasta vincular carpeta. |
| QA-12 | **Corregido** | **«Limpiar chat» conservaba `opencodeSessionId`.** Se limpia la sesión de OpenCode; test unitario añadido. |
| QA-13 | **Corregido** | **Textos de onboarding obsoletos** («Fase 2», herramientas simuladas, footer BYOK en mock) en `AuthLayout`, `TermsAcceptanceGate`, `Composer` y `ChatEmptyState`. |
| QA-14 | **Corregido** | **Error de OpenCode sin explicación.** Ahora indica revisar modelo/proveedor o elegir otro en Ajustes → OpenCode. |
| QA-15 | **Corregido** | **Timeout/cancelación dejaba procesos hijos.** `run_command` y OpenCode se lanzan en su propio grupo de procesos; `terminate_child_tree` mata el grupo completo (Unix `process_group(0)` + `libc::kill(-pid)`). En Windows se mantiene `child.kill()`. |
| QA-16 | **Corregido** | **Fallos de guardado local silenciosos.** `localStore` emite `cognisphere:notice`; `AppShell` muestra toast de error (con throttle de 9 s) si falla `save_local_store` o se supera el límite. |
| QA-17 | **Corregido** | **Errores de MCP externo ocultos.** Se muestran como toast global y se informan al modelo en el system prompt como servidores no disponibles. |
| QA-18 | **Corregido** | **Argumentos MCP con espacios/comillas.** `parseArgsText` ahora soporta comillas simples/dobles y escapes; tests unitarios añadidos. |
| QA-19 | **Corregido** | **Grupo ocupado no respondía mensajes de bots.** Cola `pendingGroupTurns` por conversación; `cleanupRun` drena el siguiente turno automáticamente. Test de integración añadido. |
| QA-20 | **Corregido** | **Nombres duplicados ambiguos.** Store y editores bloquean nombres repetidos de bots (entre bots) y de grupos (entre grupos), case-insensitive. Test + E2E. |
| QA-21 | **Corregido** | **No había forma explícita de borrar secretos MCP.** Checkbox «Borrar los secretos guardados al guardar» en el editor de servidor. |
| QA-22 | **Corregido** | **Compartir sin fallback de portapapeles.** Helper `copyToClipboard` con fallback `execCommand`, usado por Header y CodeBlock. |
| QA-23 | **Corregido** | **Etiqueta «guardada en keychain» aunque se usara archivo cifrado.** `ByokSettings` recibe `secretBackend` real desde `security_status`. |
| QA-24 | **Corregido** | **Fallback OpenCode hardcodeado.** Lista configurable (`COGNISPHERE_OPENCODE_FALLBACK_MODELS` / `..._MODEL`) con dos modelos gratuitos por defecto; el usuario puede fijar modelo en Ajustes. |
| QA-25 | **Corregido** | **`opencode_task` no mostraba tarjetas internas.** `executeMcpTool` reenvía `onOpenCodeTool` y el router las pinta en vivo como tarjetas `memory`/OpenCode. |
| QA-26 | **Corregido** | **Historial sin búsqueda.** `ChatHistoryModal` filtra por título y contenido de mensajes; la lupa del sidebar abre la búsqueda global. |
| QA-27 | **Corregido** | **Documentación obsoleta.** README, SECURITY y ARCHITECTURE actualizados (versión 1.1, debounce 420 ms, nuevos presets/features, sin «Fase 2»). |

### Baja / mejoras incluidas

| ID | Estado | Detalle |
| --- | --- | --- |
| QA-28 | **Corregido** | Copy de «Limpiar datos locales» ahora aclara que la copia automática cifrada se conserva para recuperación. |
| QA-29 | **Corregido** | `detectTask` incluye la descripción del bot además de nombre y prompt. |
| QA-30 | **Corregido** | La búsqueda de ajustes y la búsqueda global cubren las nuevas secciones (Habilidades, Rutinas). |
| QA-31 | **Corregido** | `TermsAcceptanceGate` y panel de auth renovados; gate de versión 1.1 operativo. |

## Integraciones inspiradas en OpenBot / Grok Bot

Detalle y fuentes en [`docs/INTEGRATIONS.md`](INTEGRATIONS.md). Implementado:

1. **Memoria local por bot** — herramientas `remember` / `forget_memory`, memoria inyectada en el system prompt, límite de 50 recuerdos, editor para revisar/borrar; modo simulado reconoce «recuerda que…» y «olvida…».
2. **Habilidades (Skills)** — biblioteca local compartida, CRUD y activación; se inyectan en el prompt de todos los bots con presupuesto de contexto.
3. **Rutinas locales** — tareas programadas por bot (15 min–1 semana), pausa, edición, «Ejecutar ahora», planificador cada 15 s mientras la app está abierta; no cambian el agente activo; cola natural si el bot está ocupado.
4. **Búsqueda global / paleta de comandos** — `Ctrl/Cmd+K` o lupa del sidebar; busca bots, grupos, conversaciones, mensajes, habilidades, rutinas, ajustes y acciones; navegación con teclado.
5. **Nuevos presets MCP** — Memory MCP (grafo de conocimiento) y Sequential Thinking MCP (razonamiento estructurado), además de Playwright, GitHub, Context7 y Fetch.
6. **Calidad y rendimiento** — enfriamiento de modelos fallidos en router, batching de deltas ~24 ms, memoización de mensajes/Markdown, debounce de persistencia 420 ms, fallback rápido de OpenCode.

## Verificación de rendimiento

- Grupo de 2 bots en test unitario: **1260 ms** (antes ~2400 ms secuenciales).
- Grupo de 3 bots E2E: primer texto visible a **422 ms**, todos a **2041 ms**, con 3 placeholders en streaming simultáneo.
- Router: test de enfriamiento confirma que una segunda petición no vuelve a intentar el modelo que devolvió 403 (1 intento en vez de 2).
- OpenCode: test Rust confirma corte de `retry` con `ECONNREFUSED` y fallback sin esperar el backoff largo (antes ~100 s; ahora inmediato).


## Modo rápido (añadido tras el informe)

- **Activado por defecto** en Ajustes → BYOK; se puede desactivar.
- **Timeout de primer token de 12 s** en Rust para `byok_chat` (corta proveedores colgados y pasa al siguiente modelo).
- **Modelos veloces primero**: el router mide la latencia real de cada modelo y lo asciende; los que superan el timeout se marcan lentos y se enfrian 60 s.
- **Límite de 6 intentos** en modo rápido (12 en modo normal) y fallback más rápido.
- **Prompt compacto**: descripciones MCP más cortas, habilidades limitadas a ~2500 caracteres e historial reciente de 10 mensajes (frente a 22).
- Pruebas: test unitario de priorización por velocidad y timeout de 12 s; test Rust de corte por timeout de primer token con servidor HTTP lento; E2E del toggle y persistencia.


## Ronda de integración Grok Bot / OpenBot / CopilotKit

Implementado y verificado con E2E (`qa_goal_features.cjs`) y tests unitarios:

- **Aprobación humana de recuerdos:** `remember`/`forget_memory` emiten una tarjeta `pending` con Aprobar/Rechazar; el recuerdo solo se guarda/elimina tras aprobación. El rechazo no modifica la memoria. Tests de proveedor, tienda y E2E.
- **Permisos de habilidades por bot + skill-to-tools + `search_tools`:** cada bot recibe solo las habilidades concedidas en su editor; las habilidades declaran herramientas (`toolNames`/`external_mcp`). Las herramientas reclamadas por habilidades quedan ocultas hasta que una habilidad concedida aplica o se cargan con `search_tools`; las reclamadas por habilidades no concedidas nunca se ofrecen. Test de router (write_file oculto, run_command bloqueado, search_tools lo carga) y UI E2E.
- **`ask_person` estructurado:** pausa el turno, muestra pregunta/razón/opciones + respuesta libre + Omitir; la respuesta vuelve al modelo y el turno continúa. Test de router, tienda y E2E.
- **Handoffs tipados:** `message_agent` acepta `task`, `bounds`, `expected_format` (y mantiene `message` legado); el subagente recibe un bloque `[Handoff tipado]` con tarea, límites y formato. Test de router.
- **Plantillas, duplicar, fijar y ocultar:** plantillas JSON exportables/importables desde Ajustes (con habilidades incluidas), duplicado sin memoria/historial, pin arriba y ocultar/mostrar desde el menú de la barra lateral. Tests unitarios, de tienda y E2E.
- **`@everyone`/`@todos`/`@all`, respuestas/hilos y reacciones:** `@everyone` tiene prioridad sobre menciones individuales; responder cita el mensaje y en grupos dirige la respuesta al bot destinatario; vista de hilo filtrada con vuelta a la conversación; reacciones locales (👍 ❤️ 😂 🎉) con toggle. Tests de tienda y E2E.


## Preparación de publicación (29 dic 2026)

- **CI corregido:** `.github/workflows/release.yml` inyecta las variables públicas de Supabase y falla si faltan; añade `typecheck`, Vitest, `cargo test --lib`, build y `verify:bundle`. Requiere que `cognisphere-bot` sea la raíz de su propio repositorio.
- **Registro con confirmación de correo:** `signUp` envía `emailRedirectTo` (deep link/callback de la app o `VITE_EMAIL_CONFIRM_REDIRECT_URL`); test unitario añadido.
- **Privacidad:** nueva Política de Privacidad v1.0 integrada en registro, login y Ajustes; correo legal configurable con `VITE_LEGAL_CONTACT_EMAIL`.
- **Licencia y metadata:** `LICENSE` MIT añadido (proyecto open source); eliminado `homepage` inexistente de `tauri.conf.json`.
- **Verificación de bundle reforzada:** escanea contenido de `dist/`, archivos de texto del bundle y binario principal en busca de claves/tokens/rutas personales, además de nombres prohibidos.
- **Pendientes externos documentados en `docs/RELEASE_CHECKLIST.md`:** repositorio/remote GitHub, secrets de CI, compilación/pruebas nativas Windows/macOS, certificados de firma/notarización, decisión de auto-updater, dominio/email reales, revisión legal y configuración de producción de Supabase.

## Builds multiplataforma (GitHub Actions, 29 dic 2026)

- **Repositorio:** `https://github.com/pepe-12321/cognisphere-bot` (público, licencia MIT), branch `main`, workflow `.github/workflows/release.yml`.
- **Run verificado:** `52643331091` — ✅ `ubuntu-22.04`, ✅ `windows-latest`, ✅ `macos-latest` (todos los pasos: typecheck, Vitest, `cargo test --lib`, build, `verify:bundle` y subida de artefactos).
- **Correcciones de CI realizadas para las builds nativas:**
  - Node actualizado a **22** (Supabase JS 2.121 exige Node ≥ 22 y WebSocket nativo; en Node 20 fallaba la creación del cliente).
  - Test de `run_command` portable en Windows (`echo hola` vs `printf hola`).
  - `verify-bundle` detecta bundles por target (incluido `universal-apple-darwin`) y el binario `.exe` de Windows; en CI ignora únicamente la ruta del usuario efímero del runner (`runner`/`runneradmin`) que el compilador incrusta en el binario.
  - macOS universal (`--target universal-apple-darwin`) con targets `x86_64-apple-darwin` + `aarch64-apple-darwin`.
  - Variables de firma macOS solo se exportan si `APPLE_CERTIFICATE` existe (antes se exportaban vacías y Tauri intentaba importar un PKCS#12 inexistente).
- **Instaladores generados:**
  - **Windows x64:** NSIS `Cognisphere Bot_0.1.0_x64-setup.exe` (2.46 MiB) y MSI `Cognisphere Bot_0.1.0_x64_en-US.msi` (3.20 MiB).
  - **macOS universal (x86_64 + arm64):** `Cognisphere Bot_0.1.0_universal.dmg` (6.27 MiB) y `.app` (binario Mach-O universal verificado; `com.cognisphere.bot`, esquema `cognisphere://`, mínimo macOS 10.15).
  - **Linux x64:** `.deb` (4.0 MiB), `.rpm` (4.0 MiB) y `.AppImage` (78.65 MiB).
- **Descarga local:** `releases/v0.1.0/` (ignorado por git) con copias planas, `SHA256SUMS.txt` y `README.txt`. Checksums verificados con `sha256sum -c`.
- **Firma:** builds sin certificado; macOS ad-hoc y Windows sin firmar (SmartScreen/Gatekeeper advertirán al usuario). Pendiente de certificados del titular.
