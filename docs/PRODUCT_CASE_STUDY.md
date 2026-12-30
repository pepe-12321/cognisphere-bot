# Estudio de caso de producto · Cognisphere Bot

**Fecha:** 30 de diciembre de 2026  
**Base:** auditoría QA (`docs/QA_AUDIT_2026-12-30.md`), producto v0.1.0, web pública, Supabase y lanzamiento programado en Product Hunt para el **6 de enero de 2027**.

---

## 1. Contexto y señales observadas

Cognisphere Bot ya tiene una base técnica sólida y diferenciada:

- Escritorio **local-first** real: workspace, chats, memoria, skills y rutinas cifrados en el dispositivo (AES-256-GCM + keychain del SO).
- **BYOK** con router automático, enfriamiento de modelos, modo rápido y fallback.
- Agentes con mascotas, **grupos en paralelo**, handoffs tipados, `ask_person`, hilos, reacciones y aprobaciones humanas.
- **MCP local/externo**, OpenCode CLI, proyecto local confinado y copias `.cogni`.
- **Open source MIT**, instaladores Windows/macOS/Linux y web en inglés con auth Supabase.
- Lanzamiento en Product Hunt programado para el **6 de enero de 2027**.

Señales que motivan este estudio:

1. **740 clics reportados y 0 registros externos** (solo las 2 cuentas del titular). Los logs de Auth de Supabase no muestran intentos de signup/login ajenos: el embudo se rompe **antes** de llegar al registro.
2. La web y el README están en inglés, pero **la app de escritorio sigue en español** (QA-M06).
3. El registro web se acaba de habilitar, pero sin verificación de email y con `email_updates` activado por defecto (QA-A01, QA-M05).
4. Los instaladores aún no están firmados (QA-A03), lo que añade fricción en Windows/macOS.
5. El tráfico probablemente es móvil y Cognisphere Bot es solo de escritorio.

La conclusión principal es que el mayor retorno ahora **no está en añadir otra función de IA**, sino en reducir la fricción del primer uso, medir el embudo y preparar palancas de retención y colaboración.

---

## 2. Hipótesis del embudo actual

```text
Visita web → clic en descarga → descarga real → instalación → primera apertura
   → creación de cuenta → primer mensaje → primer grupo/aprobación → retención D7
```

Problemas detectados por QA que afectan al embudo:

| Etapa | Fricción detectada | Evidencia |
| --- | --- | --- |
| Visita → descarga | Público móvil no puede instalar una app de escritorio; no hay captura de email ni waitlist | 740 clics / 0 registros; app solo escritorio |
| Descarga → instalación | SmartScreen y Gatekeeper con avisos; instaladores sin firma | QA-A03; avisos en la web |
| Instalación → apertura | No hay verificación de que el instalador abra en Windows/macOS reales | QA: CI compiló, faltan pruebas en máquinas físicas |
| Apertura → registro | App en español vs. web/PH en inglés; registro con emails sin verificar | QA-M06, QA-A01 |
| Registro → valor | No hay onboarding guiado; el usuario debe configurar BYOK/MCP/OpenCode por su cuenta | Código/UX actual; modo simulado existe pero no se presenta como demo guiada |
| Retención | Sin recordatorios, sin resumen de uso, sin dashboard de coste/velocidad, sin companion móvil | Roadmap/UX actual |

---

## 3. Oportunidades de producto priorizadas

### 3.1 Quick wins de conversión (0–2 semanas)

#### F1. Onboarding interactivo “primera victoria en 2 minutos”
- **Problema:** el usuario nuevo no sabe qué hacer; abrir la app y ver un chat vacío + configuración BYOK puede abrumar.
- **Propuesta:** asistente de 3 pasos: (1) elige idioma, (2) crea o elige un bot de ejemplo, (3) pulsa un prompt guiado que use el modo simulado sin claves y muestre una aprobación humana. Después invitar a añadir BYOK.
- **Impacto:** alto. **Esfuerzo:** bajo-medio. **Riesgo:** bajo.
- **Métrica:** % de usuarios nuevos que envían su primer mensaje en <5 min; activación D1.

#### F2. Internacionalización real de la app (es/en)
- **Problema:** web en inglés, Product Hunt en inglés, app en español (QA-M06). El lanzamiento atraerá tráfico inglés hacia una app en español.
- **Propuesta:** i18n ligero (diccionario `es/en`, detección por `navigator.language`, selector en Ajustes), empezando por auth, navegación, chat, aprobaciones y ajustes.
- **Impacto:** alto para lanzamiento. **Esfuerzo:** medio. **Riesgo:** bajo.
- **Métrica:** conversión de visitantes EN → primer mensaje.

#### F3. Web móvil con captura de email + handoff al escritorio
- **Problema:** la mayoría de clics en redes son móviles y no pueden instalar el `.exe`/`.dmg`.
- **Propuesta:** detectar móvil y mostrar “Cognisphere Bot es una app de escritorio; te avisamos cuando haya versión móvil/web” con captura de email y botón “Enviar enlace de descarga a mi correo”. Añadir `mailto`/mágic link o deep link `cognisphere://` para abrir la app si ya está instalada.
- **Impacto:** alto (convierte tráfico desperdiciado en lista de espera). **Esfuerzo:** bajo. **Riesgo:** bajo (privacidad: opt-in explícito).
- **Métrica:** visitas móviles → emails captados; conversión móvil → escritorio.

#### F4. Confianza y cumplimiento antes del lanzamiento
- **Problema:** QA-A01/A02/M05: emails sin verificar, correo legal inexistente, opt-in premarcado.
- **Propuesta:** confirmación de email o doble opt-in, checkbox desmarcado, correo legal real y enlace de baja; mostrar “Open source MIT · datos locales” cerca del CTA.
- **Impacto:** alto en confianza y legal. **Esfuerzo:** bajo. **Riesgo:** bajo.

### 3.2 Retención y valor diario (30 días)

#### F5. Dashboard local de modelos, coste y velocidad
- **Problema:** los proveedores gratuitos son lentos/inestables; el usuario no ve por qué un modelo tarda ni cuánto gasta.
- **Propuesta:** panel en Ajustes → BYOK con latencia media, tasa de éxito, tokens/coste estimado por modelo, último uso y botón “probar modelos”. Todo local, sin telemetría.
- **Impacto:** alto (mejora percepción de velocidad y control BYOK). **Esfuerzo:** medio. **Riesgo:** bajo.
- **Métrica:** usuarios que configuran al menos 2 modelos; reducción de latencia percibida; retención D7.

#### F6. Catálogo curado de MCP + instalación con permisos
- **Problema:** MCP es una función potente, pero configurar servidores, tokens y permisos es técnico.
- **Propuesta:** marketplace/registro integrado con presets verificados (Playwright, GitHub, Context7, Fetch, Memory, Sequential Thinking) y permisos por herramienta; instalación en un clic con explicación de riesgos.
- **Impacto:** alto (ecosistema y diferenciación). **Esfuerzo:** medio-alto. **Riesgo:** medio (seguridad de servidores de terceros).
- **Métrica:** % de usuarios con al menos un MCP activo; número de herramientas aprobadas.

#### F7. Gestor de modelos locales (Ollama / LM Studio)
- **Problema:** la promesa local-first se queda a medias si el usuario depende de APIs en la nube.
- **Propuesta:** detectar Ollama/LM Studio, comprobar hardware/RAM/VRAM, recomendar modelos por tarea y descargar/verificar con un clic; marcar modelos locales como “sin salida a Internet”.
- **Impacto:** alto para privacidad y offline. **Esfuerzo:** medio. **Riesgo:** bajo-medio.
- **Métrica:** usuarios con modelo local configurado; sesiones sin red.

#### F8. Plantillas de equipos y biblioteca compartida
- **Problema:** crear bots, skills y rutinas desde cero cuesta; los casos de uso no son evidentes.
- **Propuesta:** packs exportables/importables por rol (por ejemplo “Equipo backend”, “Revisión de PR”, “Research local”, “Agencia”) con agentes, skills, rutinas y prompts; compartir por archivo o GitHub.
- **Impacto:** medio-alto. **Esfuerzo:** bajo-medio. **Riesgo:** bajo.
- **Métrica:** % de usuarios que importan una plantilla; conversaciones por usuario.

### 3.3 Colaboración y escala (60–90 días)

#### F9. Aprobaciones remotas y companion móvil (opt-in, cifrado)
- **Problema:** las aprobaciones humanas requieren estar frente al escritorio; los agentes pueden quedar bloqueados.
- **Propuesta:** relay opcional cifrado extremo a extremo para notificaciones push/móvil y aprobar/rechazar desde el teléfono, sin subir el historial completo. Mantener local-first por defecto.
- **Impacto:** alto (diferenciador frente a agentes cloud). **Esfuerzo:** alto. **Riesgo:** alto (seguridad, infraestructura).
- **Métrica:** usuarios que activan relay; tiempo medio de aprobación.

#### F10. Agent Lab: evaluación y replay de agentes
- **Problema:** los desarrolladores no pueden comparar modelos, prompts o skills de forma reproducible; el router cambia de modelo y no hay banco de pruebas.
- **Propuesta:** ejecutar un set de tareas contra varios modelos/MCP, con assertions y grabación de tool calls; ver diff de respuestas y coste/tiempo; exportar resultados locales.
- **Impacto:** alto para el público developer. **Esfuerzo:** medio-alto. **Riesgo:** bajo.
- **Métrica:** usuarios que crean un test; modelos evaluados por usuario.

#### F11. Espacios de equipo con sincronización opcional cifrada
- **Problema:** los equipos quieren compartir agentes/skills/rutinas sin convertir a Cognisphere en una nube de chats.
- **Propuesta:** workspace compartido cifrado de extremo a extremo (solo metadatos/plantillas o chats opt-in), con roles y auditoría local.
- **Impacto:** alto (expansión de escritorio a equipos). **Esfuerzo:** alto. **Riesgo:** alto (privacidad, cumplimiento).
- **Métrica:** equipos activos; asientos por equipo.

#### F12. Extensiones de entrada: voz/dictado y conectores
- **Problema:** escribir prompts largos es lento; el roadmap ya lo menciona.
- **Propuesta:** dictado por voz local/OS, chat de voz opcional, y conectores Slack/Discord/Telegram para notificaciones y aprobaciones.
- **Impacto:** medio. **Esfuerzo:** medio-alto. **Riesgo:** medio (permisos, plataformas).

---

## 4. Matriz de priorización

Escala: impacto y esfuerzo (alto/medio/bajo); riesgo principal.

| ID | Función | Impacto | Esfuerzo | Riesgo | Prioridad |
| --- | --- | --- | --- | --- | --- |
| F1 | Onboarding “primera victoria” | Alto | Bajo-Medio | Bajo | **P0** |
| F2 | i18n app es/en | Alto | Medio | Bajo | **P0** |
| F3 | Captura email móvil + handoff | Alto | Bajo | Bajo | **P0** |
| F4 | Confianza/legal/email doble opt-in | Alto | Bajo | Bajo | **P0** |
| F5 | Dashboard coste/velocidad BYOK | Alto | Medio | Bajo | **P1** |
| F6 | Catálogo MCP con permisos | Alto | Medio-Alto | Medio | **P1** |
| F7 | Gestor modelos locales | Alto | Medio | Bajo-Medio | **P1** |
| F8 | Plantillas de equipos | Medio-Alto | Bajo-Medio | Bajo | **P1** |
| F9 | Aprobaciones móviles E2EE | Alto | Alto | Alto | **P2** |
| F10 | Agent Lab / evaluación | Alto | Medio-Alto | Bajo | **P2** |
| F11 | Workspaces de equipo | Alto | Alto | Alto | **P2** |
| F12 | Voz y conectores | Medio | Medio-Alto | Medio | **P2** |

---

## 5. Roadmap recomendado (90 días)

### Días 0–14 — Antes y justo después del lanzamiento (6 ene)
1. Corregir QA-A01/A02/M05: verificación de email, `email_updates` desmarcado por defecto, correo legal real, enlaces de baja.
2. F2: i18n básico de la app (auth, navegación, chat, ajustes) con detección de idioma.
3. F1: onboarding de 3 pasos con modo simulado y primer prompt guiado.
4. F3: mensaje móvil “app de escritorio” + captura de email opt-in + deep link a la app.
5. Analítica privacy-friendly del embudo web (sin cookies invasivas): visita, clic de descarga, apertura de auth, signup, primer prompt.
6. QA-M01/M02/M03/M04: Ctrl+K contextual, CSP, contraste, terminación de procesos Windows.

### Días 15–45
- F5 dashboard BYOK (latencia, coste, tasa de éxito).
- F8 plantillas de equipos y biblioteca compartida.
- F6 catálogo MCP v1 con permisos claros y auditoría local.
- F7 detección de Ollama/LM Studio y recomendaciones.
- Tests E2E web en CI + Lighthouse CI.

### Días 46–90
- F10 Agent Lab (evaluación/replay local).
- F9 relay E2EE para aprobaciones móviles (experimento opt-in).
- F11 espacios de equipo (piloto privado).
- Explorar F12 voz y conectores según feedback del lanzamiento.

---

## 6. Métricas y experimentos

### Norte
- **Activación:** % de cuentas nuevas que envían un primer mensaje en <5 minutos.
- **Retención D7 / D30:** usuarios que vuelven a abrir la app y usan un agente.
- **Valor local:** conversaciones por usuario/semana y aprobaciones gestionadas.

### Embudo a instrumentar (con consentimiento, sin cookies de terceros)
| Paso | Meta inicial sugerida |
| --- | --- |
| Visita web → clic de descarga | 8–15% |
| Clic de descarga → primera apertura (si se puede medir con opt-in) | 25–40% |
| Primera apertura → cuenta creada | 40–60% |
| Cuenta creada → primer mensaje | 55–75% |
| Primer mensaje → primer grupo o MCP configurado | 20–35% |
| Retención D7 | 20–30% |

### Experimentos sugeridos
1. **Landing EN vs ES** con detección de idioma: medir descarga y signup.
2. **Onboarding con modo simulado vs configuración BYOK obligatoria:** tiempo hasta primer mensaje.
3. **Captura de email móvil:** waitlist vs enlace de descarga por correo.
4. **Catálogo MCP:** instalación con un clic vs configuración manual (medir activación).
5. **Dashboard de modelos:** mostrar latencia/coste antes o después del primer chat.

---

## 7. Riesgos y principios a preservar

- **Local-first no negociable:** cualquier sincronización, analítica o relay debe ser opt-in, cifrado y explicado; el historial no debe subir a Supabase.
- **Sin spam ni dark patterns:** opt-in explícito para emails; no premarcar novedades; respetar baja inmediata.
- **Confianza de instalación:** la firma de código es un prerrequisito para escalar; mientras tanto, mantener guía clara de SmartScreen/Gatekeeper y no ocultar que es beta.
- **Seguridad de ecosistema MCP:** catálogo con revisión, permisos por servidor y avisos de riesgo antes de instalar servidores de terceros.
- **Medición ética:** métricas agregadas y locales cuando sea posible; nada de rastrear contenido de chats.

---

## 8. Conclusión

Cognisphere Bot tiene una propuesta diferencial fuerte: **agentes locales que trabajan en equipo, con aprobaciones humanas, MCP/OpenCode y control total de claves y datos**. El lanzamiento en Product Hunt y la web en inglés crean una ventana de oportunidad, pero las señales actuales (740 clics, 0 registros externos) indican que el cuello de botella está en **confianza, idioma, onboarding y embudo móvil**, no en falta de funciones.

La secuencia recomendada es:

1. **Cerrar los hallazgos altos de QA** (email verificado/opt-in, correo legal real, firma).
2. **Invertir en activación:** i18n, onboarding guiado, captura móvil y analítica del embudo.
3. **Convertir la profundidad técnica en hábito:** dashboard BYOK, plantillas, catálogo MCP y modelos locales.
4. **Escalar con colaboración:** Agent Lab y aprobaciones móviles E2EE como apuestas de 60–90 días.
