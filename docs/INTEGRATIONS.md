# Funciones de OpenBot, Grok Bot y otras referencias · qué integramos en Cognisphere Bot

Fecha de investigación: 29 de diciembre de 2026.

## Fuentes consultadas

- **OpenBot (openbot.run)** — «Run a team of AI agents on your computer»: agentes persistentes con nombre, instrucciones y espacio propios; mensajes y handoffs entre agentes; archivos compartidos; workflows; proveedores Codex, Claude Code, Gemini, Grok, OpenCode, Cursor, etc.; datos locales; modo multijugador y móvil.
- **OpenBot / CopilotKit (GitHub y docs de arquitectura)** — `group_bot_threads`, `group_messages` con autoría por hablante, handoffs `@Name`, `message_agent`, tareas en segundo plano y conectores externos (Slack, Discord, Telegram, WhatsApp).
- **Grok Bot (grok.com/product/bot y docs.grok.com/grok-bot)**:
  - `bots`: bots duraderos con memoria e identidad; memoria por bot; plantillas; fijar/ocultar/duplicar.
  - `chat-and-collaboration`: grupos de 2–6 bots, `@` menciones, `@everyone`, reply/hilos/reacciones, handoffs asíncronos, dictado y voz, adjuntos, paleta de comandos (`Cmd/Ctrl+K`), búsqueda de mensajes y archivos, atajos de teclado.
  - `skills-routines-and-automations`: **skills** (instrucciones reutilizables compartidas entre bots) y **rutinas** (tareas programadas o por evento, con pausa, test, historial).
  - Aprobaciones y borradores antes de enviar, conectores/plugins, equipos y modo móvil.
- **Otras referencias del sector** (MCP oficial, agentes de escritorio): memoria persistente vía MCP Memory, razonamiento estructurado vía Sequential Thinking, conectores MCP como Playwright/GitHub/Context7/Fetch.

## Matriz de integración

| Función de referencia | Estado en Cognisphere Bot | Implementación |
| --- | --- | --- |
| Varios agentes con nombre, rol y prompts | Ya existía; reforzado | System prompt automático por nombre + descripción + herramientas; 41 avatares y personalización. |
| Delegación entre bots (`message_agent`) | Ya existía; reforzado | Límite de profundidad 2, tarjetas de delegación, visible en el chat de origen. |
| Grupos de bots y handoffs al grupo | **Integrado y mejorado** | `message_group`, grupos de hasta 8 bots, respuestas **simultáneas** y cola si el grupo está ocupado; el emisor puede ser un subagente. |
| Memoria persistente por bot | **Integrado** | Herramientas `remember` / `forget_memory` con **aprobación humana obligatoria** en tarjeta antes de guardar u olvidar; memoria aprobada incluida en el system prompt; editor para revisar y borrar; límite 50 recuerdos. |
| Habilidades (skills) reutilizables | **Integrado** | Biblioteca local en Ajustes → Habilidades (CRUD, activar/desactivar, búsqueda). **Permisos por bot**: cada bot recibe solo las habilidades marcadas en su editor. Cada habilidad declara **herramientas necesarias** (`toolNames`, `external_mcp`): las herramientas reclamadas se ocultan hasta que la habilidad aplica o el modelo las carga con **`search_tools`** (skill-to-tools dinámico). |
| Rutinas programadas | **Integrado (local)** | Ajustes → Rutinas: bot, instrucción, intervalo (15 min–1 semana), pausar/reanudar, editar, eliminar y «Ejecutar ahora». Planificador local cada ~15 s mientras la app está abierta; si el bot está ocupado se reintenta. |
| Paleta de comandos / búsqueda global | **Integrado** | `Ctrl/Cmd+K` o lupa del sidebar: busca bots, grupos, conversaciones, mensajes, habilidades, rutinas, ajustes y acciones; navegación con flechas/Enter. Búsqueda añadida también al historial de chats. |
| Conectores / plugins MCP | Ya existía; ampliado | Cliente MCP stdio + Streamable HTTP con permisos; presets Playwright, GitHub, Context7, Fetch y nuevos **Memory MCP** y **Sequential Thinking MCP**; secretos en keychain. |
| Cambiar de proveedor manteniendo al agente | Ya existía; reforzado | Router BYOK multi-proveedor con enfriamiento de modelos que fallan, fallback y OpenCode; OpenCode con fallback a modelo gratuito configurable. |
| Aprobaciones antes de acciones | Ya existía; ampliado | `write_file`, `run_command`, OpenCode, MCP externo y ahora **memoria** (`remember`/`forget_memory`) requieren aprobación. Nuevo **`ask_person`**: pregunta estructurada con opciones o texto libre que pausa el turno y devuelve la respuesta al modelo. **Handoffs tipados** en `message_agent` con `task`, `bounds` y `expected_format`. |
| Plantillas de bots / duplicar / fijar / ocultar | **Integrado** | Plantillas JSON locales exportables/importables desde Ajustes → Plantillas de bots (identidad, prompt y habilidades, sin memoria ni historial); duplicar bot desde el menú de la barra lateral (sin memoria ni conversaciones); fijar arriba y ocultar/mostrar bots. |
| `@everyone`, reply/hilos, reacciones | **Integrado** | `@everyone`/`@todos`/`@all` activa a todos los miembros; responder a un mensaje cita el original y dirige la respuesta al bot destinatario en grupos; vista de hilo filtrada; reacciones rápidas (👍 ❤️ 😂 🎉) locales con quitar/poner. |
| Voz (dictado, chat de voz, notas de voz) | **Pendiente** | Requiere Web Speech/WebRTC y permisos de micrófono; se puede añadir dictado con degradación elegante. |
| Conectores a Slack/Discord/Telegram/WhatsApp | **Pendiente** | Requiere servicios externos y secretos; encaja con el cliente MCP/HTTP y aprobaciones, pero debe ser opt-in y documentar salida de datos. |
| Multijugador / equipos / móvil / nube siempre activa | **Fuera del alcance local-first actual** | Supabase solo guarda cuenta/perfil/términos; no se almacenan chats en la nube. Las rutinas solo corren con la app abierta. |

## Decisiones de diseño

1. **Local-first intacto**: memoria, habilidades, rutinas, grupos y búsquedas viven en el workspace cifrado local y en las copias `.cogni`. Supabase sigue limitado a autenticación y perfil.
2. **Prompts acotados**: las habilidades activas se recortan a 12 y ~7000 caracteres; la memoria a 30 recuerdos recientes; los recuerdos por bot a 50.
3. **Rutinas honestas**: se ejecutan solo con la aplicación abierta y muestran claramente que consumen cuota de los proveedores; no prometen ejecución en la nube.
4. **Control del usuario**: el usuario ve y borra recuerdos, activa/desactiva habilidades/rutinas y mantiene las aprobaciones para herramientas que modifican archivos o ejecutan comandos.

## Próximos pasos sugeridos

1. **Dictado por voz** en el composer con permiso explícito y fallback cuando el webview no soporte Web Speech.
2. **Conectores de mensajería** (Telegram/Discord/Slack) como servidores MCP/HTTP opcionales con secretos en keychain.
3. **Rutinas con disparadores** (hora concreta, evento local) y cola persistente de ejecuciones; ejecución en segundo plano con la app cerrada.
4. **Autoría de skills en conversación** (`create_bot`, `write_skill`, `save_skill` con tarjeta de aprobación) y reducción de catálogos MCP de más de 50 herramientas con carga diferida.
5. **Memoria con fuentes y revisión** (memorias propuestas por el bot en segundo plano, no solo durante un turno) y auditoría exportable.
6. **Equipos/multijugador/móvil** y **componentes interactivos** en el chat.
