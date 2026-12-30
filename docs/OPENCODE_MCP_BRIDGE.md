# Puente MCP entre OpenCode y Cognisphere Bot

**Fecha:** 30 de diciembre de 2026

## Qué mejora

Antes, Cognisphere trataba a OpenCode como una caja negra: OpenCode usaba solo su propia configuración MCP (`~/.config/opencode/opencode.json` / `.jsonc`) y Cognisphere no sabía qué servidores tenía, no podía compartirle los suyos ni importar los de OpenCode.

Ahora la conexión MCP es bidireccional y visible:

### 1. Cognisphere → OpenCode (puente automático)

- Nueva opción **«Compartir mis servidores MCP de Cognisphere con OpenCode»** (activada por defecto).
- Antes de cada ejecución de OpenCode (`opencode run` y la herramienta `opencode_task`), Rust:
  1. Lee la configuración de OpenCode del usuario (global y del proyecto, incluyendo JSONC con comentarios y comas finales).
  2. Lee los servidores MCP habilitados en Cognisphere con sus secretos descifrados solo en memoria.
  3. Fusiona ambos en una configuración temporal `opencode-bridge-<requestId>.json` con permisos `0600` dentro del directorio privado de la app, añadiendo los servidores de Cognisphere como `cognisphere-<nombre>`.
  4. Pasa el archivo a OpenCode mediante `OPENCODE_CONFIG` y lo elimina al terminar (también en cancelaciones o errores).
- El `opencode.json` del usuario nunca se modifica y los secretos nunca llegan al webview.
- Los servidores MCP externos de Cognisphere (Playwright, GitHub, Brave, Linear, etc.) quedan disponibles para OpenCode en la misma sesión y respetan las credenciales ya guardadas en el keychain.
- Si el puente está desactivado o no hay MCP activos, OpenCode arranca exactamente como antes con su configuración propia.

### 2. OpenCode → Cognisphere (diagnóstico e importación)

- Nueva tarjeta **«MCP configurados en OpenCode»** en Ajustes → OpenCode:
  - Detecta servidores de `opencode.json`, `opencode.jsonc`, `$OPENCODE_CONFIG`, configuración global y del proyecto (`.opencode/`).
  - Soporta el formato nuevo `mcp.servers.*` y el formato heredado `mcp.*`.
  - Muestra nombre, transporte (`local`/`remote`), estado (`Listo`, `Desactivado`, `Falta comando`, `Inválido`), comando saneado o host remoto, variables/cabeceras por nombre (sin valores) y archivo de origen.
  - Comprueba si el ejecutable local existe en el `PATH` y si la URL remota es `https://` (o `http://` en localhost).
  - Avisa de errores de parseo/archivos ilegibles sin bloquear la app.
- Botón **«Importar a Cognisphere»**:
  - Copia los servidores MCP de OpenCode al almacén MCP cifrado de Cognisphere (`OpenCode · <nombre>`) con sus variables de entorno/cabeceras, sin exponer secretos al frontend.
  - Evita duplicados por nombre, respeta el límite de servidores y reporta importados/omitidos/errores.
  - Emite el evento `cognisphere:mcp-servers-changed` para que el Marketplace MCP se actualice al instante.

### 3. Robustez extra

- El plan de ejecución de OpenCode indica cuando se compartirán los MCP de Cognisphere.
- El prompt de OpenCode menciona explícitamente los servidores MCP configurados en OpenCode y los compartidos desde Cognisphere.
- Compatibilidad con OpenCode v2.3+ (`mcp.servers`) y versiones anteriores con `mcp.*`.
- Sin dependencias nuevas de Rust: parser JSONC propio consciente de cadenas.

## Archivos clave

- `src-tauri/src/opencode_mcp.rs`: parser JSONC, descubrimiento/estado MCP, importación, fusión y configuración temporal del puente.
- `src-tauri/src/opencode.rs`: `OPENCODE_CONFIG` en `run_once` y `bridge_config` propagado a `run_blocking` y fallback.
- `src-tauri/src/lib.rs`: comandos `opencode_mcp_status`, `opencode_import_mcp_servers`; `opencode_run` acepta `user_id` y `share_mcp`.
- `src-tauri/src/mcp_client.rs`: `runtime_servers()` (solo Rust) y campos de entrada `pub(crate)`.
- `src/lib/opencode.ts`: tipos y funciones `getOpenCodeMcpStatus`, `importOpenCodeMcpServers`; `runOpenCode` acepta `userId` y `shareMcp`.
- `src/components/settings/OpenCodeSettings.tsx`: puente, lista de MCP de OpenCode, estados e importación.
- `src/store/workspaceStore.ts` + `src/providers/workspace/WorkspaceProvider.tsx`: ajuste persistente `opencodeShareMcp`.
- `src/providers/chat/byokRouterProvider.ts` + `src/lib/mcp.ts`: propagan `userId`/`shareMcp` en delegación automática y `opencode_task`.

## Verificación

```text
npm run typecheck        ✅
npm run test             ✅ vitest (incluye opencode.test.ts y store)
cargo test --lib         ✅ incluye 5 pruebas de opencode/opencode_mcp (JSONC, formatos MCP, fusión, permisos 0600 y limpieza)
cargo check              ✅
npm run build            ✅
npm run verify:bundle    ✅
E2E Playwright           ✅ sección OpenCode renderiza, puente persiste y no hay errores de consola
```

## Cómo probar

1. Ajustes → OpenCode → comprueba que aparecen tus MCP reales de `~/.config/opencode` (por ejemplo `producthunt`, `rea`, `desktop-pilot`) con su estado.
2. Pulsa **Importar a Cognisphere** y ve a Ajustes → MCP Marketplace: aparecerán como `OpenCode · <nombre>` listos para usar.
3. Añade un MCP en Cognisphere (p. ej. Playwright) y deja activado el puente; lanza una tarea de código en un chat con proyecto vinculado. El plan de ejecución indicará que se compartirán los MCP y OpenCode recibirá `cognisphere-playwright-mcp` en su configuración temporal.
4. Desactiva el puente y verifica que OpenCode vuelve a usar solo su configuración propia.
5. Si un comando local no está instalado, la tarjeta lo marca como «Falta comando» con el detalle antes de ejecutar OpenCode.
