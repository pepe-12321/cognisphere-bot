import type { Agent, AgentMemory, ProjectRef, Skill } from '../types';

export interface ExternalServerKnowledge {
  serverName: string;
  tools: Array<{ name: string; wireName: string; description?: string | null }>;
}

export interface AgentPromptContext {
  project?: ProjectRef | null;
  opencodeEnabled?: boolean;
  opencodeAvailable?: boolean;
  externalServers?: ExternalServerKnowledge[];
  externalServerErrors?: Array<{ serverName: string; error: string }>;
  skills?: Skill[];
  /** Reduce descripciones y presupuesto de habilidades para el modo rápido. */
  compact?: boolean;
  /** Hay herramientas ocultas que pueden cargarse con search_tools. */
  searchToolsEnabled?: boolean;
  otherAgents?: Array<Pick<Agent, 'name' | 'description'>>;
  otherGroups?: Array<Pick<Agent, 'name' | 'description' | 'memberIds'>>;
  group?: { name: string; memberNames: string[] } | null;
}

/**
 * Identidad base que tienen todos los bots, incluso si el usuario deja el
 * campo de instrucciones vacío. El nombre y la descripción definen siempre el
 * rol; el texto libre del usuario se añade como instrucciones adicionales.
 */
export function buildAgentIdentityPrompt(
  agent: Pick<Agent, 'name' | 'description' | 'systemPrompt'> & { memories?: AgentMemory[] },
): string {
  const name = agent.name.trim() || 'Asistente';
  const description = agent.description.trim();
  const custom = agent.systemPrompt.trim();
  const lines = [
    `Eres «${name}», un bot local de Cognisphere Bot.`,
    description
      ? `Tu rol y propósito: ${description}`
      : 'Tu propósito es ayudar al usuario con tareas de desarrollo, análisis y organización de forma clara y práctica.',
    'Tu nombre y tu descripción definen tu identidad y rol: actúa siempre de forma coherente con ellos. Responde en el idioma del usuario (por defecto en español), sé directo y no inventes datos, archivos ni resultados.',
  ];

  if (custom) {
    lines.push(
      '',
      'Instrucciones adicionales del usuario para tu personalidad y forma de trabajar:',
      custom,
    );
  } else {
    lines.push(
      '',
      'No hay instrucciones adicionales: mantén un tono profesional, cercano y resolutivo, adaptado a tu nombre y descripción.',
    );
  }

  const memories = (agent.memories ?? [])
    .map((memory) => memory.content.trim())
    .filter(Boolean)
    .slice(-30);
  if (memories.length > 0) {
    lines.push(
      '',
      'Memoria local del bot (hechos, preferencias y reglas guardadas de conversaciones anteriores; úsalos cuando apliquen):',
      ...memories.map((memory) => `- ${memory.slice(0, 400)}`),
    );
  }

  return lines.join('\n');
}

/**
 * Conocimiento explícito de las herramientas disponibles. Se inyecta en el
 * system prompt para que el bot sepa qué puede hacer, cuándo usarlo y qué
 * acciones requieren aprobación.
 */
export function buildAgentToolsPrompt(context: AgentPromptContext = {}): string {
  const lines = [
    'Conocimiento de herramientas de Cognisphere Bot:',
    '- Usa herramientas cuando necesites datos reales o ejecutar acciones; nunca inventes archivos, comandos ni resultados. Las herramientas con aprobación se muestran al usuario como tarjetas: explica brevemente qué vas a hacer y espera su decisión.',
    '- Memoria local: dispones de remember (propone guardar una preferencia, regla o hecho estable para futuras conversaciones) y forget_memory (propone olvidar recuerdos que coincidan). Ambas acciones requieren aprobación explícita del usuario en una tarjeta antes de aplicarse. Úsalas cuando el usuario pida recordar u olvidar algo o cuando aprendas una preferencia duradera. No guardes secretos, claves de API, contraseñas ni datos sensibles.',
  ];
  if (context.searchToolsEnabled) {
    lines.push(
      '- Búsqueda dinámica de herramientas: algunas herramientas están asociadas a habilidades y pueden no estar cargadas al inicio. Si necesitas una herramienta que no ves disponible, usa search_tools con una consulta breve para encontrarla y cargarla para los siguientes pasos.',
    );
  }

  const project = context.project;
  if (project?.path) {
    lines.push(
      `- Proyecto local vinculado: «${project.name}» (${project.path}). Todas las rutas de las herramientas locales son relativas a esa carpeta.`,
      '  · list_files: lista archivos y carpetas del proyecto (solo lectura).',
      '  · read_file: lee un archivo de texto (solo lectura).',
      '  · search_text: busca texto en los archivos del proyecto (solo lectura).',
      '  · git_status: muestra el estado de Git del proyecto (solo lectura).',
      '  · write_file: crea o sobrescribe un archivo (requiere aprobación del usuario).',
      '  · run_command: ejecuta un comando de shell en la raíz del proyecto, máximo 30 segundos (requiere aprobación del usuario).',
    );
    if (context.opencodeEnabled === false) {
      lines.push(
        '  · opencode_task está desactivada en Ajustes → OpenCode; si necesitas programar, usa las herramientas locales.',
      );
    } else if (context.opencodeAvailable === false) {
      lines.push(
        '  · OpenCode no está disponible ahora mismo; para programar usa las herramientas locales del proyecto.',
      );
    } else {
      lines.push(
        '  · opencode_task: delega una tarea de programación en OpenCode (requiere aprobación del usuario). Cuando una tarea se clasifica como programación y OpenCode está disponible, la app también puede delegarla automáticamente.',
      );
    }
  } else {
    lines.push(
      '- No hay una carpeta de proyecto vinculada ahora mismo: no puedes listar, leer ni escribir archivos locales ni ejecutar comandos. Si el usuario necesita trabajar con archivos, pídele que vincule una carpeta en «Proyecto local».',
    );
  }

  const servers = context.externalServers ?? [];
  if (servers.length > 0) {
    lines.push(
      '- Servidores MCP externos conectados. Usa el nombre exacto de cada herramienta y respeta la política de permisos del servidor (las de solo lectura pueden ejecutarse directamente; las de escritura o acción pueden requerir aprobación):',
    );
    for (const server of servers) {
      const tools = server.tools
        .map((tool) => {
          const summary = tool.description?.trim()
            ? ` — ${tool.description.trim().slice(0, context.compact ? 60 : 140)}`
            : '';
          return `${tool.wireName}${summary}`;
        })
        .join('; ');
      lines.push(`  · ${server.serverName}: ${tools}`);
    }
  } else {
    lines.push(
      '- No hay servidores MCP externos activos en este momento; no intentes llamar herramientas con prefijo mcp__.',
    );
  }

  const serverErrors = context.externalServerErrors ?? [];
  if (serverErrors.length > 0) {
    lines.push(
      '- Servidores MCP externos con error de conexión (no disponibles ahora mismo; no intentes llamar sus herramientas y avisa al usuario si es relevante):',
    );
    for (const failure of serverErrors) {
      lines.push(`  · ${failure.serverName}: ${failure.error.slice(0, 220)}`);
    }
  }

  const otherAgents = context.otherAgents ?? [];
  if (otherAgents.length > 0) {
    const directory = otherAgents
      .map((bot) => `${bot.name}${bot.description.trim() ? ` (${bot.description.trim()})` : ''}`)
      .join('; ');
    lines.push(
      `- Mensajería entre bots: dispones de la herramienta message_agent para enviar un mensaje o tarea a otro bot local y recibir su respuesta. Bots disponibles: ${directory}. Úsala cuando el usuario te pida decirle, avisar, preguntar o delegar algo en otro bot; indica el nombre del bot y un mensaje completo y autónomo.`,
    );
  }

  const otherGroups = context.otherGroups ?? [];
  if (otherGroups.length > 0) {
    const directory = otherGroups
      .map((group) => {
        const count = group.memberIds?.length ?? 0;
        const description = group.description?.trim() ? ` (${group.description.trim()})` : '';
        return `${group.name}${description}, ${count} ${count === 1 ? 'bot' : 'bots'}`;
      })
      .join('; ');
    lines.push(
      `- Mensajería a grupos: dispones de la herramienta message_group para publicar un mensaje en un grupo local y avisar a sus bots. Grupos disponibles: ${directory}. Úsala cuando el usuario te pida enviar, publicar, avisar o escribir algo en un grupo; indica el nombre del grupo y un mensaje completo. No digas que no puedes publicar en grupos ni inventes el envío: llama a la herramienta y usa su resultado.`,
    );
  }

  const group = context.group;
  if (group) {
    const members = group.memberNames.length > 0 ? group.memberNames.join(', ') : 'los miembros del grupo';
    lines.push(
      `- Estás participando en el chat grupal «${group.name}» junto a ${members}. Responde con tu propia voz, lee lo que hayan dicho los demás bots y coopera con ellos. Si el usuario menciona a otro bot con @Nombre, ese bot responderá; si te mencionan a ti, responde directamente. Si el usuario escribe @everyone, @todos o @all, responderán todos los bots del grupo. Las respuestas a un mensaje concreto se indican con [En respuesta a …] y pertenecen a ese hilo.`,
    );
  }

  return lines.join('\n');
}

/** Habilidades reutilizables habilitadas, acotadas para no inflar el prompt. */
export function buildAgentSkillsPrompt(skills: Skill[] = [], maxChars = 7000): string {
  const active = skills
    .filter((skill) => skill.enabled && skill.name.trim() && skill.instructions.trim())
    .slice(0, 12);
  if (active.length === 0) return '';
  const lines = [
    'Habilidades disponibles (instrucciones reutilizables concedidas a este bot; aplícalas cuando sean relevantes o cuando el usuario las mencione con @Nombre):',
  ];
  if (active.some((skill) => (skill.toolNames ?? []).length > 0)) {
    lines.push(
      'Algunas habilidades declaran herramientas necesarias: se cargan automáticamente cuando la habilidad aplica; si necesitas otra, usa search_tools.',
    );
  }
  let budget = Math.max(300, maxChars);
  for (const skill of active) {
    if (budget <= 80) break;
    const description = skill.description.trim()
      ? `Cuándo usarla: ${skill.description.trim()}\n`
      : '';
    const tools = (skill.toolNames ?? []).length
      ? `Herramientas: ${(skill.toolNames ?? []).join(', ')}\n`
      : '';
    const block = `### ${skill.name.trim()}\n${description}${tools}${skill.instructions.trim()}`;
    const clipped = block.length > budget ? `${block.slice(0, budget)}…` : block;
    lines.push(clipped);
    budget -= clipped.length;
  }
  return lines.join('\n');
}

/** System prompt efectivo de un bot: identidad + rol + instrucciones + herramientas + habilidades. */
export function buildAgentSystemPrompt(
  agent: Pick<Agent, 'name' | 'description' | 'systemPrompt'> & { memories?: AgentMemory[] },
  context: AgentPromptContext = {},
): string {
  return [
    buildAgentIdentityPrompt(agent),
    buildAgentToolsPrompt(context),
    buildAgentSkillsPrompt(context.skills ?? [], context.compact ? 2500 : 7000),
  ]
    .filter((part) => part.trim().length > 0)
    .join('\n\n');
}
