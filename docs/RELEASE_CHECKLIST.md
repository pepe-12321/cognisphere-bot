# Checklist de publicación · Cognisphere Bot

Fecha: 29 de diciembre de 2026

## Estado del código (resuelto en el repositorio)

- [x] Workflow de CI inyecta `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_EMAIL_CONFIRM_REDIRECT_URL` y `VITE_LEGAL_CONTACT_EMAIL` desde secrets de GitHub.
- [x] El workflow falla si faltan las variables públicas de Supabase y ejecuta `typecheck`, Vitest, `cargo test --lib`, build y `verify:bundle`.
- [x] `verify:bundle` escanea contenido de `dist/`, archivos de texto del bundle y el binario principal en busca de claves (`sk-or-v1-`, `sk-proj-`, `sk-ant-`, tokens GitHub, Google API, PEM, JWT `service_role`) y rutas personales.
- [x] Registro con confirmación de correo usa `emailRedirectTo` (deep link/callback de la app o `VITE_EMAIL_CONFIRM_REDIRECT_URL`).
- [x] Política de Privacidad integrada en la app (registro, login y Ajustes) y Términos v1.1 actualizados.
- [x] `LICENSE` MIT añadido (código abierto); `homepage` muerto eliminado de `tauri.conf.json`.
- [x] `LEGAL_CONTACT_EMAIL` y URL de confirmación configurables por variables de entorno.

## Bloqueos externos (requieren credenciales, cuentas o decisiones del titular)

- [x] **Repositorio propio:** `cognisphere-bot/` es un repositorio público independiente (licencia MIT) en `https://github.com/pepe-12321/cognisphere-bot`, con el workflow `.github/workflows/release.yml` en su raíz.
- [x] **Secrets públicos de Supabase en GitHub Actions:** `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` configurados en el repositorio.
- [ ] **Secrets opcionales y de firma/updater:**
  - opcionales: `VITE_EMAIL_CONFIRM_REDIRECT_URL`, `VITE_LEGAL_CONTACT_EMAIL`
  - firma macOS: `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`
  - firma Windows: configurar certificado y pasos de firma en el runner (pendiente de credenciales)
  - updater: `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` + endpoint público si se activa actualización automática
- [x] **Workflow ejecutado en ubuntu-22.04, windows-latest y macos-latest:** run `52643331091` en verde (typecheck, Vitest 108/108, `cargo test --lib`, build y `verify:bundle` en los tres runners). Instaladores descargados en `releases/v0.1.0/` (ignorado por git): Windows NSIS `.exe` + MSI, macOS universal `.dmg` + `.app`, Linux `.deb` + `.rpm` + `.AppImage`. Falta probar la instalación en máquinas limpias Windows/macOS.
- [ ] **Firma y notarización:** sin Developer ID + notarización macOS y firma Windows, los sistemas operativos mostrarán bloqueos/advertencias al usuario. Los builds actuales de macOS son ad-hoc (universal x86_64 + arm64) y los de Windows sin firmar.
- [ ] **Auto-updater:** decidir si se publica con actualizaciones manuales (v0.1.0) o configurar `tauri-plugin-updater`, endpoint y claves de firma.
- [ ] **Supabase producción:** confirmar Site URL y Redirect URLs (`cognisphere://auth/callback`, `cognisphere://auth/reset-password`, URL web de producción), proveedores Google/GitHub, plantillas de email y migraciones aplicadas.
- [ ] **Dominio y contacto reales:** `cognisphere.app` no resuelve actualmente. Definir dominio, correo legal real (`VITE_LEGAL_CONTACT_EMAIL`) y publicar la Política de Privacidad/Términos en una URL pública si corresponde.
- [ ] **Revisión legal:** Términos v1.1 y Política de Privacidad v1.0 son textos base; deben revisarse con asesoría legal en la jurisdicción de publicación (consumidor, RGPD, transferencias internacionales, edad mínima y datos de la empresa).
- [ ] **Cuenta/empresa y facturación:** definir titular legal, país, política de reembolsos (si aplica) y datos de contacto.
- [ ] **Etiqueta de versión:** decidir si el primer lanzamiento público es `v0.1.0` beta o una versión `v1.0.0`, y publicar notas de versión.
