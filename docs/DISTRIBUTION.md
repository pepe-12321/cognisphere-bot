# Distribución · Cognisphere Bot

Cognisphere Bot se distribuye como aplicación nativa de escritorio para
**Windows, Linux y macOS** mediante instaladores de Tauri 2.

## Instaladores por plataforma

| Plataforma | Formatos | Comando local |
| --- | --- | --- |
| Windows | NSIS `.exe` y MSI `.msi` | `npm run tauri:build` |
| Linux | `.deb`, `.rpm` y `.AppImage` | `npm run tauri:build` |
| macOS | `.app`, `.dmg` (universal: Apple Silicon + Intel) | `npm run tauri:build -- --target universal-apple-darwin` |

Cada instalador incluye solo el binario de la app, el frontend compilado y sus
iconos. **No incluye los datos locales de ningún usuario**: ni bots, ni chats,
ni rutas de proyecto, ni claves.

## Aislamiento de datos por usuario

- Los agentes, conversaciones, mascotas, proyecto vinculado y copias de
  seguridad se guardan en el directorio de datos local del sistema operativo
  (`com.cognisphere.bot`), fuera del instalador.
- El workspace está separado por `user.id` de Supabase. Si dos personas usan
  la app en el mismo equipo con cuentas distintas, cada una ve solo sus bots y
  conversaciones; crear o borrar bots en una cuenta no afecta a la otra.
- Los bots que un usuario crea no se empaquetan al distribuir la app: al
  instalar en otro equipo se siembran únicamente los agentes iniciales
  genéricos (Arquitecto y Revisor) para la primera cuenta que abra la app.
- Los archivos locales se cifran en reposo con AES-256-GCM; la clave maestra
  y el almacén BYOK (`byok-accounts`) de cada usuario viven por separado en el
  keychain del SO. No hay claves de proveedor preconfiguradas en la app.
- Los presets **Playwright/Fetch MCP** requieren `npx`/`uvx` en el equipo; **GitHub/Context7** usan servidores remotos y token opcional/obligatorio. No se incluyen credenciales.
- **OpenCode** no se empaqueta en el instalador: es una integración opcional
  que usa el CLI `opencode` instalado y configurado por cada usuario (con sus
  propios proveedores y servidores MCP). Si no está disponible, el router usa
  los proveedores BYOK del usuario.
- Las copias de seguridad manuales (`.cogni`) se cifran con contraseña
  (Argon2id + AES-256-GCM) y pertenecen a la cuenta que las exportó: una copia
  de otra cuenta se rechaza al importarla.

## Compilación local

Requisitos generales: Node 22+, Rust estable y las dependencias de Tauri 2 de
cada sistema operativo (ver README).

```bash
npm ci
npm run test
npm run typecheck
npm run tauri:build
```

En Linux solo para `.deb` (no requiere `rpmbuild`):

```bash
npm run tauri:build -- --bundles deb
```

Los artefactos quedan en `src-tauri/target/release/bundle/`.

## Integración continua (GitHub Actions)

El workflow [`.github/workflows/release.yml`](../.github/workflows/release.yml)
compila en `ubuntu-22.04`, `windows-latest` y `macos-latest` (generando en
macOS un binario universal `universal-apple-darwin` para Apple Silicon e
Intel), recopila los instaladores y los sube como artefactos. Al empujar un tag
`v*` crea además un borrador de release con todos los instaladores.

## Firma (opcional)

Sin secretos de firma se generan artefactos válidos pero sin firmar:

- **macOS**: `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD` y
  `APPLE_SIGNING_IDENTITY` para firmar/notarizar.
- **Windows**: configuración de firma de código en el runner.
- **Tauri updater**: `TAURI_SIGNING_PRIVATE_KEY` y
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` si se habilita actualización firmada.

El esquema `cognisphere://` (callback OAuth y recuperación) se registra en el
bundle de macOS/Windows y en tiempo de ejecución en Linux.

## Verificación del binario

```bash
npm run tauri:build -- --no-bundle
./src-tauri/target/release/cognisphere-bot
```

Los datos de prueba y las claves locales se guardan fuera de `src-tauri/` y
del bundle; nunca deben copiarse dentro del repositorio ni de los artefactos.
