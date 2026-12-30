# Novedades · Marketplace MCP, autonomía de bots y roadmap F1–F12

**Fecha:** 30 de diciembre de 2026  
**Estado:** implementado y verificado en local (app + web), pendiente solo de infraestructura externa (SMTP, firma de código, sync en nube opcional).

## Resumen

Se implementaron las 12 iniciativas del estudio de caso y dos peticiones adicionales:

1. **Marketplace de MCP dentro de Cognisphere Bot**, con catálogo listo para añadir.
2. **Más autonomía para los bots** (niveles Supervisado / Asistido / Autónomo).

## Marketplace de MCP

- Catálogo ampliado a **23 servidores** con categorías, etiquetas, descripción, permisos y enlace a documentación.
- Búsqueda instantánea por nombre/caso de uso, filtros por categoría y estado (Disponible / Requiere API key / Próximamente).
- **Instalación en un clic** para servidores sin secretos (Playwright, Fetch, Memory, Sequential Thinking, Everything, Time, Context7 opcional).
- Los que requieren API key/token abren el formulario ya prellenado; los secretos se guardan en el keychain/archivo cifrado.
- Nuevos presets: Everything (demo), Time, Stripe, Hugging Face, Supabase (próximamente), Sentry (próximamente), MongoDB (próximamente).
- Cada tarjeta muestra permisos (lectura automática, escritura con aprobación, aprobación siempre, secreto en keychain, HTTPS/stdio).
- Los servidores instalados muestran badge «Instalado» y se pueden añadir o configurar de nuevo.

## Autonomía de los bots

- Nuevo campo `autonomy` por bot con 3 niveles:
  - **Supervisado:** todo lo que requiere aprobación se pregunta (comportamiento previo).
  - **Asistido (por defecto en bots nuevos y del onboarding):** lecturas, búsqueda y Git se ejecutan solos; escrituras, comandos, memoria y OpenCode siguen pidiendo aprobación.
  - **Autónomo:** ejecuta de principio a fin herramientas del proyecto (leer, escribir, comandos, memoria y OpenCode) sin pausas; los servidores MCP externos mantienen su política propia.
- El prompt del sistema recibe una directiva de resolución autónoma y el límite de rondas de herramientas sube de 4 a 8 (asistido) y 12 (autónomo).
- Selector visual en el editor del bot; el nivel activo se muestra en el encabezado del chat.
- Los conectores MCP externos nunca se autoaprueban (respetan la política del servidor).

## Roadmap F1–F12

| ID | Función | Implementación |
| --- | --- | --- |
| F1 | Onboarding “primera victoria en 2 minutos” | Modal de 3 pasos (idioma → bot → prompt guiado); lanza modo simulado con lectura + aprobación de comando; se puede repetir desde Ajustes. |
| F2 | i18n real es/en | Motor `i18n` con detección de idioma, selector en Ajustes/onboarding, `html lang`, navegación, chat, onboarding, marketplace, autonomía y secciones nuevas traducidas; pruebas de paridad de claves. |
| F3 | Web móvil + captura de email + handoff | Tarjeta móvil detectada por UA/viewport táctil, formulario de lista de espera en Supabase (`public.waitlist`, solo INSERT anónimo, sin SELECT), opt-in explícito desmarcado, checkbox de novedades opcional, botón de deep link `cognisphere://` y descarga. |
| F4 | Confianza/legal | Badge “Open source MIT · Local-first · no telemetry · View source”; opt-in desmarcado por defecto con texto de baja en un clic; correo legal real configurable; política de privacidad enlazada. |
| F5 | Dashboard local BYOK | Métricas por modelo (peticiones, éxito %, latencia media, tokens y coste estimado) guardadas solo en el dispositivo y visibles en Ajustes → BYOK. |
| F6 | Catálogo/marketplace MCP con permisos | Marketplace completo descrito arriba. |
| F7 | Gestor de modelos locales | Comando Rust `detect_local_models` para Ollama (`:11434`) y LM Studio (`:1234`) + hardware (CPU/RAM/plataforma); UI en Ajustes con botón para añadir los modelos detectados a BYOK. |
| F8 | Packs de equipo / biblioteca compartida | Paquete JSON ampliado con rutinas y autonomía; 4 packs listos (Equipo backend, Revisión de PR, Research local, Agencia) importables en un clic; la biblioteca exporta/importa bots + skills + rutinas. |
| F9 | Aprobaciones remotas E2EE | Servidor local Rust en LAN + página móvil con AES-GCM en el navegador: la solicitud y la decisión viajan cifradas, la clave va en el fragmento `#` (nunca llega al servidor), caducidad 10 min, botón «Remoto E2EE» en aprobaciones pendientes. Requiere misma red Wi-Fi y app abierta. |
| F10 | Agent Lab | Laboratorio local para editar casos (nombre, prompt, texto esperado), elegir bot y modelo BYOK o modo simulado, ejecutar y ver pass/fail, latencia y salida; persistencia local. |
| F11 | Espacios de equipo con sync opcional cifrada | Exportación/importación cifrada con contraseña (Argon2id + AES-256-GCM) de bots, skills y rutinas; sin nube ni subida automática, apta para carpeta compartida/Git. |
| F12 | Voz y conectores | Dictado ya disponible y ahora usa el idioma de la app; conectores Slack/Discord/Telegram con validación, envío de prueba y notificaciones de aprobaciones pendientes, rutinas completadas y respuestas terminadas. |

## Evidencia de verificación

```text
App:
  npm run typecheck        ✅ sin errores
  npm run test             ✅ 145/145 pruebas (27 archivos)
  cargo test --lib         ✅ 24 passed + 1 ignored
  npm run build            ✅ correcta
  npm run verify:bundle    ✅ limpio
  E2E Playwright features  ✅ 16/16

Web:
  npm test                 ✅ 4/4 (node:test)
  npm run build            ✅ correcta
  Playwright móvil prod    ✅ 6/6 (tarjeta móvil, opt-in, overflow, alta en Supabase)
  Supabase REST            ✅ waitlist INSERT anon 201 · SELECT anon 401
```

## Limitaciones conocidas

- **F3/F4:** la lista de espera guarda el correo y el opt-in; el envío real de correos (descarga y novedades) depende de configurar SMTP/proveedor verificado, pendiente de QA-A01/QA-M08. La verificación de email en registro sigue desactivada en beta.
- **F9:** es una aprobación remota LAN cifrada de un solo uso; no hay relay en Internet ni push móvil (requeriría infraestructura de relay E2EE).
- **F11:** sincronización manual por archivo/carpeta cifrada; no hay servidor de equipo ni subida automática.
- **Marketplace:** los presets `stdio` requieren `npx`/`uvx` instalados y conexión para descargar el paquete la primera vez; los marcados «Próximamente» requieren OAuth o configuración adicional.
- **Modelos locales:** la detección usa localhost; Ollama debe estar escuchando en `127.0.0.1:11434` y LM Studio en `127.0.0.1:1234`.

## Cómo probar

1. **Onboarding/idioma:** borra datos locales o crea cuenta nueva → aparece el modal; cambia a English y completa el prompt guiado; verás una aprobación de comando simulada.
2. **Marketplace MCP:** Ajustes → MCP Marketplace → busca “capturas”, añade Playwright en un clic; intenta añadir GitHub y verás el formulario de token.
3. **Autonomía:** edita un bot → Autonomía del bot → prueba Asistido (lectura automática, comando pide permiso) o Autónomo (comando se ejecuta sin pausa). En el prompt simulado “Revisa … y ejecuta los tests” se observa la diferencia.
4. **Agent Lab:** Ajustes → Agent Lab → editar casos o usar los de ejemplo → Ejecutar evaluación.
5. **Modelos locales:** con Ollama/LM Studio abiertos → Ajustes → Detectar modelos locales → Añadir a BYOK.
6. **Conectores:** Ajustes → Conectores → añadir webhook Slack/Discord o bot Telegram → Enviar prueba.
7. **Equipos:** Ajustes → Espacios de equipo → contraseña ≥ 8 → Exportar; en otro equipo Importar con la misma contraseña. O añade un pack desde Plantillas de bots.
8. **Aprobación remota:** con una aprobación pendiente pulsa «Remoto E2EE» → Generar enlace → ábrelo en el móvil en la misma Wi-Fi → Aprobar/Rechazar.
