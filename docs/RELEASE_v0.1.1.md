# Cognisphere Bot v0.1.1 — Notas de versión

**Fecha:** 30 de diciembre de 2026

## Novedades principales

- **Marketplace de MCP** dentro de la app (23 servidores, búsqueda, filtros, permisos e instalación en un clic).
- **Autonomía de bots:** niveles Supervisado, Asistido y Autónomo con autoaprobación selectiva, más rondas de herramientas y directiva de resolución autónoma.
- **Puente MCP OpenCode ↔ Cognisphere:** comparte tus MCP de Cognisphere con cada ejecución de OpenCode y detecta/importa los MCP configurados en OpenCode.
- **Onboarding interactivo** de 3 pasos con primera victoria simulada y aprobación humana.
- **Internacionalización es/en** con selector de idioma en onboarding y Ajustes.
- **Agent Lab** para evaluar prompts/modelos con casos repetibles, latencia y diff de resultados.
- **Modelos locales:** detección de Ollama y LM Studio + hardware y alta en BYOK.
- **Dashboard BYOK local** de latencia, éxito, tokens y coste estimado.
- **Packs de equipo** (Equipo backend, Revisión de PR, Research local, Agencia) y biblioteca exportable/importable con bots, skills, rutinas y autonomía.
- **Espacios de equipo cifrados** (Argon2id + AES-256-GCM) con sincronización manual opt-in.
- **Aprobaciones remotas E2EE** por LAN para aprobar/rechazar desde el móvil con AES-GCM.
- **Conectores** Slack, Discord y Telegram con notificaciones de aprobaciones, rutinas y respuestas.
- **BYOK simplificado:** el modal de proveedor pide solo Proveedor, Modelo y API key (los ajustes técnicos desaparecen; proveedor personalizado añade solo la URL base).
- **Web:** captura de email para móviles con handoff al escritorio, badge “Open source MIT · local-first”, tests web y mejoras de CSP/contraste.

## Correcciones incluidas

- Panel de herramientas agrupado/colapsable, auto-colapso y truncado de salida.
- Visor de diffs para escrituras/ediciones de archivos.
- Multi-proyecto con historial aislado por carpeta.
- Dictado por voz en el composer.
- Plan de ejecución de OpenCode con Aprobar / Editar / Cancelar.
- Imágenes MCP inline (Computer Use y capturas).
- Correcciones QA: Ctrl/Cmd+K contextual, CSP en la web, contraste AA, `email_updates` opt-in por defecto, terminación de procesos en Windows y carga de perfil.

## Instaladores

Windows x64 (`.exe`, `.msi`), macOS universal (`.dmg`), Linux x64 (`.deb`, `.rpm`, `.AppImage`). Beta sin firma de código: ver avisos de SmartScreen/Gatekeeper en la web.

## Pendiente conocido

- Firma/notarización de instaladores (Apple Developer ID / certificado Windows).
- Envío real de correos (SMTP verificado) y verificación de email en registro.
- La aprobación remota E2EE funciona en la misma red Wi-Fi con la app abierta.
