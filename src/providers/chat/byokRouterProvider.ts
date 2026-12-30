import type {
  ChatHandlers,
  ChatProvider,
  ChatRequest,
  Message,
  Skill,
  ToolCall,
  ToolDecision,
} from '../../types';
import {
  detectTask,
  loadByokAccounts,
  makeRequestId,
  nextRouterCursor,
  rankByokCandidates,
  streamByokChat,
  type ByokAccountPublic,
  type ByokChatOutcome,
  type ByokWireMessage,
} from '../../lib/byok';
import {
  executeMcpTool,
  getMcpTool,
  openAiToolDefinitions,
  readProjectFileText,
  type McpToolSpec,
} from '../../lib/mcp';
import { createUnifiedDiff } from '../../lib/diff';
import { autonomyPrompt, maxToolRoundsFor, shouldAutoApprove } from '../../lib/autonomy';
import { recordModelOutcome } from '../../lib/modelStats';
import { parseToolDecision } from '../../lib/toolDecision';
import {
  callMcpTool,
  listAllMcpTools,
  mcpToolKind,
  mcpToolRequiresApproval,
  mcpWireToolName,
  type McpRemoteTool,
} from '../../lib/mcpServers';
import {
  getOpenCodeStatus,
  makeOpenCodeRequestId,
  openCodeToolKind,
  openCodeToolTarget,
  runOpenCode,
} from '../../lib/opencode';
import { getErrorMessage, isAbortError } from '../../lib/utils';
import { notifyGlobal } from '../../lib/notices';
import {
  buildAgentIdentityPrompt,
  buildAgentSkillsPrompt,
  buildAgentSystemPrompt,
} from '../../lib/agentPrompt';
import { MockChatProvider } from './mockProvider';

const mockFallback = new MockChatProvider();
const MAX_ROUTER_ATTEMPTS = 12;
const FAST_MAX_ROUTER_ATTEMPTS = 6;
const FAST_FIRST_TOKEN_TIMEOUT_SECS = 12;
const UNKNOWN_MODEL_SPEED_MS = 2000;
const MAX_UI_OUTPUT_CHARS = 12000;

const MEMORY_TOOL_DEFINITIONS: Array<{
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}> = [
  {
    type: 'function',
    function: {
      name: 'remember',
      description:
        'Guarda un hecho, preferencia o regla estable en la memoria local persistente de este bot para futuras conversaciones. Úsalo cuando el usuario diga «recuerda que…» o cuando descubras una preferencia duradera. La propuesta requiere aprobación explícita del usuario antes de guardarse. No guardes secretos, claves de API, contraseñas ni datos sensibles.',
      parameters: {
        type: 'object',
        properties: {
          content: {
            type: 'string',
            description: 'Recuerdo breve y autocontenido (máximo 500 caracteres).',
          },
        },
        required: ['content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'forget_memory',
      description:
        'Olvida recuerdos de la memoria local de este bot cuyo contenido coincida con el texto indicado. La eliminación requiere aprobación explícita del usuario. Úsalo cuando el usuario pida olvidar o corregir algo que el bot recordaba.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Texto que identifica los recuerdos que deben eliminarse.',
          },
        },
        required: ['query'],
      },
    },
  },
];

const ASK_PERSON_DEFINITION: {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
} = {
  type: 'function',
  function: {
    name: 'ask_person',
    description:
      'Pausa el turno y hace al usuario una pregunta estructurada cuando necesitas una decisión, aclaración, aprobación o dato que no puedes resolver por tu cuenta. Devuelve la respuesta literal del usuario para que continúes.',
    parameters: {
      type: 'object',
      properties: {
        question: {
          type: 'string',
          description: 'Pregunta clara y concreta para el usuario.',
        },
        options: {
          type: 'array',
          items: { type: 'string' },
          description: 'Opciones sugeridas (máximo 6) para responder con un clic. Opcional.',
        },
        reason: {
          type: 'string',
          description: 'Por qué necesitas preguntar (contexto breve). Opcional.',
        },
      },
      required: ['question'],
    },
  },
};

const SEARCH_TOOLS_DEFINITION: {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
} = {
  type: 'function',
  function: {
    name: 'search_tools',
    description:
      'Busca herramientas disponibles que no están cargadas todavía y las habilita para los siguientes pasos del turno. Úsala cuando necesites una herramienta que no ves en tu lista actual o cuando una habilidad indique herramientas que no están cargadas.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Qué necesitas hacer o nombre de la herramienta (p. ej. «escribir archivo», «git», «ejecutar comando»).',
        },
      },
      required: ['query'],
    },
  },
};

const KEY_LIMIT_ERROR =
  /key limit|limit exceeded|spend(?:ing)? limit|usage limit|budget|quota|insufficient credits|credits?/i;
const INVALID_KEY_ERROR =
  /invalid api key|incorrect api key|unauthorized|revoked|no auth|authentication/i;

/**
 * Evita volver a intentar durante unos segundos/minutos un modelo que acaba de
 * fallar (clave sin saldo, rate limit, modelo inexistente…). Así las siguientes
 * respuestas van directas al modelo que funciona y se reduce la latencia.
 */
const modelFailureCooldowns = new Map<string, number>();
const modelSpeedSamples = new Map<string, { ms: number; updatedAt: number }>();
const MAX_MESSAGE_COOLDOWN_MS = 5 * 60_000;

function modelKey(accountId: string, model: string): string {
  return `${accountId}::${model}`;
}

function estimatedModelSpeed(accountId: string, model: string): number {
  const key = modelKey(accountId, model);
  const sample = modelSpeedSamples.get(key);
  if (!sample) return UNKNOWN_MODEL_SPEED_MS;
  // Una muestra caducada (10 min) vuelve a considerarse desconocida.
  if (Date.now() - sample.updatedAt > 10 * 60_000) {
    modelSpeedSamples.delete(key);
    return UNKNOWN_MODEL_SPEED_MS;
  }
  return sample.ms;
}

function recordModelSpeed(accountId: string, model: string, elapsedMs: number): void {
  const key = modelKey(accountId, model);
  const clean = Math.max(1, Math.min(60_000, Math.round(elapsedMs)));
  const previous = modelSpeedSamples.get(key);
  const next = previous ? Math.round(previous.ms * 0.45 + clean * 0.55) : clean;
  modelSpeedSamples.set(key, { ms: next, updatedAt: Date.now() });
}

function markModelSlow(accountId: string, model: string, ms = 20_000): void {
  modelSpeedSamples.set(modelKey(accountId, model), {
    ms,
    updatedAt: Date.now(),
  });
}

function modelCooldownUntil(accountId: string, model: string): number {
  const key = modelKey(accountId, model);
  const until = modelFailureCooldowns.get(key);
  if (until === undefined) return 0;
  if (until <= Date.now()) {
    modelFailureCooldowns.delete(key);
    return 0;
  }
  return until;
}

function recordModelFailure(
  accountId: string,
  model: string,
  status: number | undefined,
  message: string,
): void {
  let ttl = 8_000;
  if (status === 403 && KEY_LIMIT_ERROR.test(message)) ttl = MAX_MESSAGE_COOLDOWN_MS;
  else if (status === 401) ttl = 2 * 60_000;
  else if (status === 403) ttl = 60_000;
  else if (status === 404 || status === 400) ttl = MAX_MESSAGE_COOLDOWN_MS;
  else if (status === 408) ttl = 60_000;
  else if (status === 429) ttl = 20_000;
  else if (status === 402) ttl = 2 * 60_000;
  else if (status !== undefined && status >= 500) ttl = 10_000;
  if (/tardó demasiado|timed out|timeout|modo rápido/i.test(message)) {
    ttl = Math.max(ttl, 60_000);
  }
  modelFailureCooldowns.set(modelKey(accountId, model), Date.now() + ttl);
}

function clearModelCooldown(accountId: string, model: string): void {
  modelFailureCooldowns.delete(modelKey(accountId, model));
}

/** Solo para pruebas: limpia la caché de modelos en enfriamiento. */
export function resetRouterFailureCacheForTests(): void {
  modelFailureCooldowns.clear();
  modelSpeedSamples.clear();
}

interface WireToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

class AttemptFailure extends Error {
  status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'AttemptFailure';
    this.status = status;
  }
}

function abortError(): DOMException {
  return new DOMException('La generación fue cancelada.', 'AbortError');
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw abortError();
}

function buildWireMessages(
  request: ChatRequest,
  systemPrompt: string,
  historyLimit = 22,
): ByokWireMessage[] {
  const messages: ByokWireMessage[] = [];
  if (systemPrompt.trim()) messages.push({ role: 'system', content: systemPrompt.trim() });

  const agentName = (id?: string) =>
    id ? request.agents?.find((agent) => agent.id === id)?.name : undefined;

  const history: Message[] = request.messages.length
    ? request.messages
    : [
        {
          id: 'current',
          role: 'user',
          content: request.prompt,
          createdAt: new Date().toISOString(),
          status: 'done',
        },
      ];

  const historyById = new Map(history.map((message) => [message.id, message]));
  for (const message of history) {
    let content = message.content.trim();
    if (!content) continue;
    if (message.role !== 'user' && message.role !== 'assistant') continue;
    if (message.role === 'user' && message.replyToId) {
      const parent = historyById.get(message.replyToId);
      if (parent) {
        const parentAuthor =
          parent.role === 'user'
            ? 'el usuario'
            : (agentName(parent.authorAgentId) ?? request.agent.name);
        const excerpt = parent.content.replace(/\s+/g, ' ').trim().slice(0, 180);
        content = `[En respuesta a ${parentAuthor}: «${excerpt}»]\n${content}`;
      }
    }
    if (request.group && message.role === 'assistant' && message.authorAgentId) {
      const author = agentName(message.authorAgentId) ?? 'Bot';
      messages.push({ role: 'assistant', content: `[${author}]: ${content}` });
    } else {
      messages.push({ role: message.role, content });
    }
  }

  if (!messages.some((message) => message.role === 'user')) {
    messages.push({ role: 'user', content: request.prompt });
  }

  if (messages.length > historyLimit + 3) {
    const systemMessages = messages.filter((message) => message.role === 'system').slice(0, 2);
    const tail = messages.filter((message) => message.role !== 'system').slice(-historyLimit);
    return [...systemMessages, ...tail];
  }
  return messages;
}

function friendlyRouterFailure(error: AttemptFailure | null): string {
  if (!error) return 'No se pudo completar la respuesta con tus proveedores BYOK.';
  const rawMessage = error.message ?? '';
  if (error.status === 408 || /tardó demasiado/i.test(rawMessage)) {
    return 'Los modelos disponibles tardaron demasiado en empezar a responder. Prueba otro proveedor/modelo, revisa tu conexión o desactiva el Modo rápido en Ajustes → BYOK.';
  }
  if (error.status === 403 && KEY_LIMIT_ERROR.test(rawMessage)) {
    return 'Tu clave alcanzó el límite de gasto o cuota del proveedor. Sube o elimina el límite de la clave en su panel, o usa un modelo gratuito, e inténtalo de nuevo.';
  }
  if (error.status === 401) {
    return 'Un proveedor BYOK rechazó su clave. Revisa tus claves en Ajustes → BYOK.';
  }
  if (error.status === 403) {
    if (INVALID_KEY_ERROR.test(rawMessage)) {
      return 'Un proveedor BYOK rechazó su clave. Revisa tus claves en Ajustes → BYOK.';
    }
    return 'El proveedor denegó la petición (HTTP 403). Revisa los permisos, el país o las restricciones de tu cuenta.';
  }
  if (error.status === 402) {
    return 'Un proveedor BYOK indica que no hay saldo disponible para ese modelo.';
  }
  if (error.status === 429) {
    return 'Los proveedores BYOK están limitando peticiones ahora mismo. Espera unos segundos e inténtalo de nuevo.';
  }
  if (error.status === 404 || error.status === 400) {
    return 'Ningún modelo configurado está disponible en tus proveedores BYOK. Revisa los identificadores de modelo en Ajustes → BYOK.';
  }
  if (error.status && error.status >= 500) {
    return 'El proveedor BYOK no está disponible en este momento. Inténtalo de nuevo en unos segundos.';
  }
  const message = error.message.toLowerCase();
  if (
    message.includes('failed to fetch') ||
    message.includes('network') ||
    message.includes('connect') ||
    message.includes('load failed') ||
    message.includes('error sending request')
  ) {
    return 'No se pudo conectar con tus proveedores BYOK. Comprueba tu conexión o la URL base en Ajustes → BYOK.';
  }
  return error.message || 'No se pudo completar la respuesta con tus proveedores BYOK.';
}

function truncateForUi(text: string): string {
  if (text.length <= MAX_UI_OUTPUT_CHARS) return text;
  return `${text.slice(0, MAX_UI_OUTPUT_CHARS)}\n… (salida truncada para la interfaz)`;
}

function buildOpenCodePrompt(request: ChatRequest): string {
  const project = request.project;
  if (!project) return request.prompt;
  const agent = request.agent;
  const history = request.messages
    .slice(0, -1)
    .filter((message) => message.content.trim().length > 0)
    .slice(-4);
  const parts: string[] = [buildAgentIdentityPrompt(agent)];
  const ocGrantedSkills = (request.skills ?? []).filter(
    (skill) =>
      skill.enabled &&
      (request.agent.skillIds === undefined || request.agent.skillIds.includes(skill.id)),
  );
  const skillsPrompt = buildAgentSkillsPrompt(
    ocGrantedSkills,
    request.fastMode ? 2500 : 7000,
  );
  if (skillsPrompt) parts.push(skillsPrompt);
  if (request.opencodeSessionId) {
    parts.push(`Continúa la conversación como ${agent.name} en el proyecto local «${project.name}».`);
  } else {
    parts.push(
      `Trabajas dentro del proyecto local «${project.name}» (${project.path}) como agente de programación en OpenCode. ` +
        'Dispones de tus propias herramientas de OpenCode (lectura, escritura y edición de archivos, terminal, servidores MCP configurados en OpenCode y servidores MCP compartidos desde Cognisphere si están activos). ' +
        'Úsalas para inspeccionar y modificar el proyecto cuando sea necesario; no inventes archivos, comandos ni resultados.',
    );
    if (history.length > 0) {
      const context = history
        .map(
          (message) =>
            `${message.role === 'user' ? 'Usuario' : 'Asistente'}: ${truncateForUi(message.content).slice(0, 1500)}`,
        )
        .join('\n');
      parts.push(`Contexto reciente de la conversación:\n${context.slice(0, 4000)}`);
    }
  }
  parts.push(`Solicitud del usuario:\n${request.prompt}`);
  return parts.join('\n\n').slice(0, 23000);
}

const AGENT_DELEGATION_INTENT =
  /\b(dile|decirle|pide|pídele|pedir|pregunta|pregúntale|avisa|avísale|delega|delégale|manda|mándale|env[ií]a|envíale|habla|háblale|mensaje)\b/i;
const AGENT_DELEGATION_PRONOUN =
  /\b(dile|decirle|pídele|pregúntale|avísale|delégale|mándale|envíale|háblale)\b/i;

/**
 * Detecta «dile a BotX que…» para que el router no entregue el turno completo
 * a OpenCode: primero el bot actual debe usar `message_agent` y será el bot
 * destino quien decida si delega la reparación en OpenCode.
 */
function asksToMessageAnotherBot(request: ChatRequest): boolean {
  if ((request.delegationDepth ?? 0) >= 2) return false;
  const candidates = (request.agents ?? []).filter(
    (agent) =>
      agent.kind !== 'group' &&
      agent.id !== request.agent.id &&
      (!request.group || request.group.memberIds.includes(agent.id)),
  );
  if (candidates.length === 0) return false;
  if (AGENT_DELEGATION_PRONOUN.test(request.prompt)) return true;
  const lower = request.prompt.toLocaleLowerCase('es');
  const mentionsBot = candidates.some((agent) => {
    const name = agent.name.trim().toLocaleLowerCase('es');
    return name.length > 0 && lower.includes(name);
  });
  return mentionsBot && AGENT_DELEGATION_INTENT.test(request.prompt);
}

function buildOpenCodePlanSteps(userPrompt: string): string[] {
  const cleaned = userPrompt
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter((line) => line.length >= 12 && line.length <= 180);
  const actionable = cleaned
    .filter((line) =>
      /analiz|revis|crear|añad|edit|actualiz|ejecut|compil|probar|valid|document|refactor|arregl|fix|implement|test|migr/i.test(
        line,
      ),
    )
    .slice(0, 4);
  if (actionable.length >= 2) return actionable;
  return [
    'Analizar el proyecto y localizar los archivos relevantes',
    'Preparar los cambios propuestos y revisar riesgos',
    'Aplicar las ediciones necesarias',
    'Ejecutar validaciones o pruebas y resumir el resultado',
  ];
}

async function tryOpenCodeDelegation(
  request: ChatRequest,
  handlers: ChatHandlers,
  signal: AbortSignal,
  task: ReturnType<typeof detectTask>,
): Promise<boolean> {
  if (request.group) return false;
  if (asksToMessageAnotherBot(request)) return false;
  if (task !== 'code') return false;
  if (!request.project?.path) return false;
  if (request.opencodeEnabled === false) return false;
  const status = await getOpenCodeStatus();
  if (!status.available) return false;

  const project = request.project;
  const basePrompt = buildOpenCodePrompt(request);
  const planSteps = buildOpenCodePlanSteps(request.prompt);
  const now = new Date().toISOString();
  const approvalId = `opencode_${makeOpenCodeRequestId()}`;
  const configuredModel = request.opencodeModel?.trim() || null;
  const openCodeAuto = shouldAutoApprove({
    autonomy: request.agent.autonomy,
    source: 'opencode',
  });
  const approvalCall: ToolCall = {
    id: approvalId,
    kind: 'opencode',
    title: 'Plan de ejecución · OpenCode',
    target: project.name,
    description:
      (status.version
        ? `OpenCode ${status.version} ejecutará la tarea en la carpeta vinculada con su configuración y servidores MCP.`
        : 'OpenCode ejecutará la tarea en la carpeta vinculada con su configuración y servidores MCP.') +
      (request.opencodeShareMcp !== false
        ? ' Se compartirán tus servidores MCP de Cognisphere con esta ejecución.'
        : '') +
      (configuredModel ? ` Modelo forzado: ${configuredModel}.` : '') +
      (openCodeAuto ? ' El bot está en modo autónomo: se ejecutará sin esperar aprobación.' : ''),
    input: basePrompt.slice(0, 12000),
    plan: planSteps,
    requiresApproval: !openCodeAuto,
    status: openCodeAuto ? 'running' : 'pending',
    createdAt: now,
  };

  if (openCodeAuto) {
    await Promise.resolve(handlers.onToolCall?.(approvalCall));
  }
  let decision: { approved: boolean; editedInput?: string } = { approved: openCodeAuto };
  if (!openCodeAuto && handlers.onToolCall) {
    decision = parseToolDecision(await Promise.resolve(handlers.onToolCall(approvalCall)));
  }
  throwIfAborted(signal);
  if (!decision.approved) {
    await Promise.resolve(
      handlers.onToolCall?.({
        ...approvalCall,
        status: 'rejected',
        output: 'El usuario canceló el plan de ejecución de OpenCode.',
      }),
    );
    handlers.onTextDelta('Entendido: no ejecuté OpenCode ni modifiqué el proyecto.');
    return true;
  }

  const prompt = decision.editedInput?.trim() || basePrompt;
  const runningCall: ToolCall = { ...approvalCall, status: 'running', input: prompt.slice(0, 12000) };
  await Promise.resolve(handlers.onToolCall?.(runningCall));
  throwIfAborted(signal);

  let emitted = false;
  const outcome = await runOpenCode(
    {
      projectRoot: project.path,
      prompt,
      sessionId: request.opencodeSessionId ?? null,
      model: configuredModel,
      requestId: makeOpenCodeRequestId(),
      userId: request.userId ?? null,
      shareMcp: request.opencodeShareMcp !== false,
    },
    {
      onDelta: (text) => {
        if (signal.aborted || !text) return;
        emitted = true;
        handlers.onTextDelta(text);
      },
      onSession: (sessionId) => {
        if (signal.aborted) return;
        handlers.onOpenCodeSession?.(sessionId);
      },
      onTool: (tool) => {
        if (signal.aborted) return;
        const kind = openCodeToolKind(tool.tool);
        const title = tool.title || `OpenCode · ${tool.tool}`;
        const call: ToolCall = {
          id: `oc_${tool.id}`,
          kind,
          title,
          target: openCodeToolTarget(tool.input),
          description: `Acción ejecutada por OpenCode (${tool.tool})`,
          input:
            tool.input &&
            typeof tool.input === 'object' &&
            'command' in (tool.input as Record<string, unknown>) &&
            typeof (tool.input as Record<string, unknown>).command === 'string'
              ? `$ ${String((tool.input as Record<string, unknown>).command)}`
              : undefined,
          output: tool.output ? truncateForUi(tool.output) : undefined,
          requiresApproval: false,
          status:
            tool.status === 'error' || tool.status === 'failed' ? 'failed' : 'completed',
          createdAt: new Date().toISOString(),
        };
        void Promise.resolve(handlers.onToolCall?.(call));
      },
    },
    signal,
  );
  throwIfAborted(signal);

  if (!outcome.ok) {
    let errorMessage = outcome.error || 'OpenCode no pudo completar la tarea.';
    if (/econnrefused|unable to connect|cannot connect to api|connection refused/i.test(errorMessage)) {
      errorMessage +=
        ' Revisa el modelo/proveedor configurado en OpenCode (por ejemplo, un servidor local apagado) o elige otro modelo en Ajustes → OpenCode.';
    }
    await Promise.resolve(
      handlers.onToolCall?.({
        ...runningCall,
        status: 'failed',
        output: errorMessage,
      }),
    );
    if (emitted) throw new Error(errorMessage);
    return false;
  }

  await Promise.resolve(
    handlers.onToolCall?.({
      ...runningCall,
      status: 'completed',
      output: truncateForUi(outcome.text || 'Tarea completada por OpenCode.'),
    }),
  );
  if (!emitted && outcome.text) {
    handlers.onTextDelta(outcome.text);
  }
  return true;
}

function toolTarget(args: Record<string, unknown>): string | undefined {
  if (typeof args.path === 'string') return args.path;
  if (typeof args.command === 'string') return args.command;
  if (typeof args.query === 'string') return `«${args.query}»`;
  return undefined;
}

function toolInput(tool: McpToolSpec, args: Record<string, unknown>): string | undefined {
  if (tool.name === 'run_command' && typeof args.command === 'string') return `$ ${args.command}`;
  if (tool.name === 'write_file' && typeof args.path === 'string') return args.path;
  return undefined;
}

function firstStringArg(args: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = args[key];
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 300);
  }
  return undefined;
}

function mcpArgsTarget(args: Record<string, unknown>): string | undefined {
  return firstStringArg(args, [
    'url',
    'uri',
    'path',
    'filePath',
    'file_path',
    'query',
    'repository',
    'repo',
    'owner',
    'command',
    'title',
    'description',
  ]);
}

function mcpArgsInput(args: Record<string, unknown>): string | undefined {
  if (typeof args.command === 'string' && args.command.trim()) return `$ ${args.command.trim()}`;
  return undefined;
}

export class ByokRouterProvider implements ChatProvider {
  readonly id = 'byok';
  readonly label = 'BYOK Router';
  readonly description =
    'Router automático por tarea entre tus proveedores y modelos BYOK, con claves en el keychain.';

  async sendMessage(
    request: ChatRequest,
    handlers: ChatHandlers,
    signal: AbortSignal,
  ): Promise<void> {
    const task = detectTask(request.agent, request.prompt);

    // Programación → OpenCode local (si está instalado, activado y hay proyecto).
    if (await tryOpenCodeDelegation(request, handlers, signal, task)) {
      return;
    }

    if (!request.userId) {
      await mockFallback.sendMessage(request, handlers, signal);
      return;
    }
    const accounts = await loadByokAccounts(request.userId);
    if (accounts.length === 0) {
      // Sin claves BYOK configuradas se conserva el modo simulado offline.
      await mockFallback.sendMessage(request, handlers, signal);
      return;
    }
    const enabledAccounts = accounts.filter((account) => account.enabled);
    if (enabledAccounts.length === 0) {
      throw new Error('Todos tus proveedores BYOK están desactivados. Actívalos en Ajustes → BYOK.');
    }
    const candidates = rankByokCandidates(accounts, task, nextRouterCursor());
    if (candidates.length === 0) {
      throw new Error('Tus proveedores BYOK activos no tienen modelos configurados.');
    }

    const project = request.project && request.project.path ? request.project : null;
    const projectToolDefinitions = project ? openAiToolDefinitions(project.name) : [];
    const mcpBundle = request.userId
      ? await listAllMcpTools(request.userId)
      : { tools: [], errors: [] };
    const externalTools = new Map<string, McpRemoteTool>();
    const externalDefinitions: Array<{
      type: 'function';
      function: { name: string; description: string; parameters: Record<string, unknown> };
    }> = [];
    const usedToolNames = new Set<string>(
      projectToolDefinitions.map((tool) => tool.function.name),
    );
    for (const remote of mcpBundle.tools) {
      let wireName = mcpWireToolName(remote.serverId, remote.name);
      let counter = 2;
      while (usedToolNames.has(wireName) && counter < 20) {
        wireName = `${mcpWireToolName(remote.serverId, remote.name).slice(0, 58)}_${counter}`;
        counter += 1;
      }
      usedToolNames.add(wireName);
      externalTools.set(wireName, remote);
      const parameters =
        remote.inputSchema && typeof remote.inputSchema === 'object'
          ? remote.inputSchema
          : { type: 'object', properties: {} };
      externalDefinitions.push({
        type: 'function',
        function: {
          name: wireName,
          description: `${remote.serverName} · ${remote.title || remote.name}: ${remote.description ?? ''}`.slice(
            0,
            1000,
          ),
          parameters,
        },
      });
    }
    const delegationDepth = request.delegationDepth ?? 0;
    const allOtherBots = (request.agents ?? []).filter(
      (agent) => agent.kind !== 'group' && agent.id !== request.agent.id,
    );
    const groupMemberIds = request.group ? new Set(request.group.memberIds) : null;
    const agentDirectory = groupMemberIds
      ? allOtherBots.filter((agent) => groupMemberIds.has(agent.id))
      : allOtherBots;
    const canMessageAgents = agentDirectory.length > 0 && delegationDepth < 2;
    const groupRelayDepth = request.groupRelayDepth ?? 0;
    const allGroups = (request.agents ?? []).filter(
      (agent) =>
        agent.kind === 'group' && (!request.group?.id || agent.id !== request.group.id),
    );
    const canMessageGroups = allGroups.length > 0 && groupRelayDepth < 1 && delegationDepth < 2;
    const messageGroupDefinition = canMessageGroups
      ? {
          type: 'function' as const,
          function: {
            name: 'message_group',
            description:
              `Publica un mensaje en un grupo local para que sus bots lo vean y respondan en el chat del grupo. ` +
              `Grupos disponibles: ${allGroups
                .map(
                  (group) =>
                    `${group.name}${group.description ? ` (${group.description})` : ''} · ${(group.memberIds ?? []).length} bots`,
                )
                .join('; ')}. ` +
              'Úsalo cuando el usuario te pida enviar, publicar, avisar o escribir algo en un grupo. No respondas que no puedes publicar en grupos: llama a esta herramienta y usa su resultado.',
            parameters: {
              type: 'object',
              properties: {
                group: {
                  type: 'string',
                  description: `Nombre del grupo destino (${allGroups.map((group) => group.name).join(', ')}).`,
                },
                message: {
                  type: 'string',
                  description: 'Mensaje completo que se publicará en el chat del grupo.',
                },
              },
              required: ['group', 'message'],
            },
          },
        }
      : null;
    const messageAgentDefinition = canMessageAgents
      ? {
          type: 'function' as const,
          function: {
            name: 'message_agent',
            description:
              `Envía un handoff tipado a otro bot local y recibe su respuesta. ` +
              `Bots disponibles: ${agentDirectory
                .map((bot) => `${bot.name}${bot.description ? ` (${bot.description})` : ''}`)
                .join('; ')}. ` +
              'Úsalo cuando el usuario te pida decirle, preguntarle, avisar o delegar una tarea en otro bot. Define una tarea concreta, los límites (qué puede y qué no puede hacer) y el formato esperado de la respuesta.',
            parameters: {
              type: 'object',
              properties: {
                agent: {
                  type: 'string',
                  description: `Nombre del bot destino (${agentDirectory.map((bot) => bot.name).join(', ')}).`,
                },
                task: {
                  type: 'string',
                  description: 'Tarea concreta y autocontenida que debe realizar el bot destino.',
                },
                bounds: {
                  type: 'string',
                  description: 'Límites y restricciones del encargo: alcance, archivos permitidos, qué no debe hacer (opcional pero recomendado).',
                },
                expected_format: {
                  type: 'string',
                  description: 'Formato o estructura esperada de la respuesta y criterio de éxito (opcional pero recomendado).',
                },
              },
              required: ['agent', 'task'],
            },
          },
        }
      : null;

    const fullToolDefinitions = [
      ...projectToolDefinitions,
      ...externalDefinitions,
      ...(messageAgentDefinition ? [messageAgentDefinition] : []),
      ...(messageGroupDefinition ? [messageGroupDefinition] : []),
      ...MEMORY_TOOL_DEFINITIONS,
      ASK_PERSON_DEFINITION,
    ];

    // Permisos de habilidades por bot y reducción dinámica de herramientas.
    const enabledSkills = (request.skills ?? []).filter((skill) => skill.enabled);
    const grantedSkillIds =
      request.agent.skillIds === undefined
        ? new Set(enabledSkills.map((skill) => skill.id))
        : new Set(request.agent.skillIds);
    const grantedSkills = enabledSkills.filter((skill) => grantedSkillIds.has(skill.id));

    const resolveSkillTools = (skill: Skill): Set<string> => {
      const names = new Set<string>();
      for (const raw of skill.toolNames ?? []) {
        const value = raw.trim();
        if (!value) continue;
        if (value === 'external_mcp' || value === 'mcp__*') {
          for (const definition of fullToolDefinitions) {
            if (definition.function.name.startsWith('mcp__')) {
              names.add(definition.function.name);
            }
          }
        } else if (fullToolDefinitions.some((definition) => definition.function.name === value)) {
          names.add(value);
        }
      }
      return names;
    };

    const toolClaimants = new Map<string, Set<string>>();
    for (const skill of enabledSkills) {
      for (const toolName of resolveSkillTools(skill)) {
        const claimants = toolClaimants.get(toolName) ?? new Set<string>();
        claimants.add(skill.id);
        toolClaimants.set(toolName, claimants);
      }
    }
    const gatedToolNames = new Set(toolClaimants.keys());
    const allowedGatedToolNames = new Set(
      Array.from(gatedToolNames).filter((toolName) =>
        Array.from(toolClaimants.get(toolName) ?? []).some((skillId) =>
          grantedSkillIds.has(skillId),
        ),
      ),
    );
    const coreToolDefinitions = fullToolDefinitions.filter(
      (definition) => !gatedToolNames.has(definition.function.name),
    );
    const offeredToolNames = new Set(
      coreToolDefinitions.map((definition) => definition.function.name),
    );
    const promptLower = request.prompt.toLocaleLowerCase('es');
    const descriptionStopWords = new Set([
      'cuando', 'usuario', 'pida', 'pidan', 'para', 'como', 'este', 'esta', 'esto', 'sobre',
      'desde', 'hasta', 'entre', 'cada', 'todo', 'toda', 'todos', 'todas', 'sean', 'debe',
      'deben', 'hacer', 'tarea', 'puede', 'pueden', 'utiliza', 'usala', 'skill', 'habilidad',
      'ejemplo', 'breve', 'claro', 'clara', 'solo', 'sola', 'mas', 'muy', 'con', 'sin',
    ]);
    const skillMatchesPrompt = (skill: Skill): boolean => {
      const name = skill.name.trim().toLocaleLowerCase('es');
      if (name && (promptLower.includes(`@${name}`) || promptLower.includes(name))) return true;
      const tokens =
        `${skill.description} ${skill.instructions}`.toLocaleLowerCase('es').match(/[a-záéíóúüñ0-9]{4,}/g) ??
        [];
      return tokens.some(
        (token) => !descriptionStopWords.has(token) && promptLower.includes(token),
      );
    };
    const matchedSkills = grantedSkills.filter(skillMatchesPrompt);
    for (const skill of matchedSkills) {
      for (const toolName of resolveSkillTools(skill)) {
        if (allowedGatedToolNames.has(toolName)) offeredToolNames.add(toolName);
      }
    }
    const searchToolsEnabled = allowedGatedToolNames.size > 0;
    const computeOfferedTools = () => {
      const offered = fullToolDefinitions.filter((definition) =>
        offeredToolNames.has(definition.function.name),
      );
      if (searchToolsEnabled) offered.push(SEARCH_TOOLS_DEFINITION);
      return offered;
    };
    let toolDefinitions = computeOfferedTools();

    const externalServerErrors = (mcpBundle.errors ?? []).map((failure) => ({
      serverName: failure.serverName,
      error: failure.error,
    }));
    if (externalServerErrors.length > 0) {
      const summary = externalServerErrors
        .map((failure) => `${failure.serverName}: ${failure.error}`)
        .join(' · ')
        .replace(/\s+/g, ' ')
        .slice(0, 220);
      notifyGlobal('error', `Servidor MCP externo no disponible · ${summary}`, {
        key: `mcp-errors:${externalServerErrors.map((failure) => failure.serverName).join(',')}:${summary}`,
        cooldownMs: 12_000,
      });
    }
    const externalServerMap = new Map<
      string,
      { serverName: string; tools: Array<{ name: string; wireName: string; description?: string | null }> }
    >();
    for (const remote of mcpBundle.tools) {
      const wireName = [...externalTools.entries()].find(([, tool]) => tool === remote)?.[0];
      if (!wireName) continue;
      const entry = externalServerMap.get(remote.serverId) ?? {
        serverName: remote.serverName,
        tools: [],
      };
      entry.tools.push({
        name: remote.name,
        wireName,
        description: remote.description,
      });
      externalServerMap.set(remote.serverId, entry);
    }
    const groupMemberNames = request.group
      ? request.group.memberIds
          .filter((id) => id !== request.agent.id)
          .map((id) => request.agents?.find((agent) => agent.id === id)?.name)
          .filter((name): name is string => Boolean(name))
      : [];
    const systemPrompt = buildAgentSystemPrompt(request.agent, {
      project,
      opencodeEnabled: request.opencodeEnabled !== false,
      externalServers: Array.from(externalServerMap.values()),
      externalServerErrors,
      skills: grantedSkills,
      searchToolsEnabled: searchToolsEnabled,
      compact: request.fastMode === true,
      otherAgents: canMessageAgents ? agentDirectory : [],
      otherGroups: canMessageGroups ? allGroups : [],
      group: request.group ? { name: request.group.name, memberNames: groupMemberNames } : null,
    });
    const autonomyDirective = autonomyPrompt(request.agent.autonomy);
    const effectiveSystemPrompt = autonomyDirective
      ? `${systemPrompt}\n\n${autonomyDirective}`
      : systemPrompt;
    const workingMessages = buildWireMessages(
      request,
      effectiveSystemPrompt,
      request.fastMode ? 10 : 22,
    );

    const streamCompletion = async (
      messages: ByokWireMessage[],
    ): Promise<{ content: string; toolCalls: WireToolCall[] }> => {
      let emittedAny = false;
      let lastError: AttemptFailure | null = null;
      let attempts = 0;
      const blockedAccounts = new Set<string>();
      const tried = new Set<string>();

      const trackedHandlers: ChatHandlers = {
        ...handlers,
        onTextDelta: (delta) => {
          emittedAny = true;
          handlers.onTextDelta(delta);
        },
      };

      const fastMode = request.fastMode === true;
      const maxAttempts = fastMode ? FAST_MAX_ROUTER_ATTEMPTS : MAX_ROUTER_ATTEMPTS;
      const firstTokenTimeoutSecs = fastMode ? FAST_FIRST_TOKEN_TIMEOUT_SECS : null;

      const inputChars = messages.reduce(
        (total, message) => total + (message.content?.length ?? 0),
        0,
      );
      const attempt = async (
        account: ByokAccountPublic,
        model: string,
        useTools: boolean,
      ): Promise<ByokChatOutcome> => {
        const requestId = makeRequestId();
        const startedAt = Date.now();
        let firstResponseAt: number | null = null;
        try {
          const outcome = await streamByokChat(
            {
              userId: request.userId!,
              accountId: account.id,
              model,
              messages,
              tools: useTools && toolDefinitions.length > 0 ? toolDefinitions : null,
              firstTokenTimeoutSecs,
              requestId,
            },
            (delta) => {
              if (firstResponseAt === null) firstResponseAt = Date.now();
              trackedHandlers.onTextDelta(delta);
            },
            signal,
          );
          recordModelOutcome({
            accountId: account.id,
            providerId: account.providerId,
            accountName: account.name,
            model,
            ok: outcome.ok,
            latencyMs: Date.now() - startedAt,
            inputChars,
            outputChars: outcome.content?.length ?? 0,
          });
          if (outcome.ok) {
            // Sin deltas (p. ej. tool call directo) usamos la latencia total como proxy.
            recordModelSpeed(account.id, model, (firstResponseAt ?? Date.now()) - startedAt);
          }
          return outcome;
        } catch (error) {
          recordModelOutcome({
            accountId: account.id,
            providerId: account.providerId,
            accountName: account.name,
            model,
            ok: false,
            latencyMs: Date.now() - startedAt,
            inputChars,
          });
          throw error;
        }
      };

      const now = Date.now();
      const freshCandidates = candidates.filter(
        (candidate) => modelCooldownUntil(candidate.account.id, candidate.model) <= now,
      );
      if (fastMode && freshCandidates.length > 1) {
        // En modo rápido los modelos que ya respondieron rápido van primero;
        // los desconocidos quedan en un punto medio y los lentos al final.
        freshCandidates.sort(
          (a, b) =>
            estimatedModelSpeed(a.account.id, a.model) -
            estimatedModelSpeed(b.account.id, b.model),
        );
      }
      const coolingCandidates = candidates
        .filter((candidate) => modelCooldownUntil(candidate.account.id, candidate.model) > now)
        .sort(
          (a, b) =>
            modelCooldownUntil(a.account.id, a.model) -
            modelCooldownUntil(b.account.id, b.model),
        );
      // Primero los modelos sanos; los que están en enfriamiento quedan al final
      // como último recurso si todos los demás fallan.
      const orderedCandidates =
        freshCandidates.length > 0 ? [...freshCandidates, ...coolingCandidates] : candidates;

      for (const candidate of orderedCandidates) {
        if (attempts >= maxAttempts) break;
        if (blockedAccounts.has(candidate.account.id)) continue;
        const key = modelKey(candidate.account.id, candidate.model);
        if (tried.has(key)) continue;
        tried.add(key);
        attempts += 1;
        throwIfAborted(signal);

        let useTools = toolDefinitions.length > 0;
        let outcome: ByokChatOutcome;
        try {
          outcome = await attempt(candidate.account, candidate.model, useTools);
        } catch (error) {
          if (signal.aborted || isAbortError(error)) throw abortError();
          if (emittedAny) {
            throw new Error(getErrorMessage(error) || 'Se interrumpió la respuesta del proveedor.');
          }
          const message = getErrorMessage(error) || 'Error de conexión.';
          lastError = new AttemptFailure(message);
          recordModelFailure(candidate.account.id, candidate.model, undefined, message);
          continue;
        }

        // Algunos proveedores no soportan función calling: reintenta sin tools.
        if (
          !outcome.ok &&
          useTools &&
          outcome.status === 400 &&
          /tool|function/i.test(outcome.error ?? '')
        ) {
          useTools = false;
          try {
            outcome = await attempt(candidate.account, candidate.model, false);
          } catch (error) {
            if (signal.aborted || isAbortError(error)) throw abortError();
            outcome = { ok: false, error: getErrorMessage(error), content: '', toolCalls: [], model: candidate.model };
          }
        }

        if (signal.aborted) throw abortError();

        if (outcome.ok) {
          clearModelCooldown(candidate.account.id, candidate.model);
          return {
            content: outcome.content,
            toolCalls: (outcome.toolCalls ?? []) as WireToolCall[],
          };
        }

        const status = outcome.status ?? undefined;
        const error = new AttemptFailure(
          outcome.error || `HTTP ${status ?? 'desconocido'}`,
          status,
        );
        lastError = error;
        recordModelFailure(candidate.account.id, candidate.model, status, error.message);
        if (
          fastMode &&
          (status === 408 || /tardó demasiado|timed out|timeout|modo rápido/i.test(error.message))
        ) {
          markModelSlow(candidate.account.id, candidate.model, 20_000);
        }
        if (emittedAny) throw new Error(friendlyRouterFailure(error));
        if (
          status === 401 ||
          (status === 403 &&
            !KEY_LIMIT_ERROR.test(outcome.error ?? '') &&
            INVALID_KEY_ERROR.test(outcome.error ?? ''))
        ) {
          // 401 (clave inválida) invalida la cuenta completa. Un 403 por límite
          // de gasto de un modelo de pago no: los modelos gratuitos de la misma
          // cuenta pueden seguir funcionando.
          blockedAccounts.add(candidate.account.id);
        }
        // 400/403 de modelo/404/429/5xx/red: continúa con el siguiente modelo o proveedor.
      }

      throw new Error(friendlyRouterFailure(lastError));
    };

    const maxToolRounds = maxToolRoundsFor(request.agent.autonomy);
    for (let round = 0; round <= maxToolRounds; round += 1) {
      throwIfAborted(signal);
      toolDefinitions = computeOfferedTools();
      const result = await streamCompletion(workingMessages);
      if (result.toolCalls.length === 0) return;
      if (round === maxToolRounds) {
        throw new Error(
          `El modelo solicitó demasiadas herramientas seguidas (límite ${maxToolRounds}).`,
        );
      }

      workingMessages.push({
        role: 'assistant',
        content: result.content.trim() ? result.content : null,
        tool_calls: result.toolCalls,
      });

      for (const wireCall of result.toolCalls) {
        throwIfAborted(signal);
        const external = externalTools.get(wireCall.function.name);
        const spec = external ? null : getMcpTool(wireCall.function.name);
        let parsedArgs: Record<string, unknown> = {};
        let parseError: string | null = null;
        try {
          const parsed: unknown = JSON.parse(wireCall.function.arguments || '{}');
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            parsedArgs = parsed as Record<string, unknown>;
          } else {
            parseError = 'Los argumentos de la herramienta no son un objeto JSON.';
          }
        } catch {
          parseError = 'Los argumentos de la herramienta no son JSON válido.';
        }

        if (wireCall.function.name === 'search_tools' && searchToolsEnabled) {
          const rawQuery = typeof parsedArgs.query === 'string' ? parsedArgs.query.trim() : '';
          const nowIso = new Date().toISOString();
          const tokens =
            rawQuery.toLocaleLowerCase('es').match(/[\p{L}\p{N}_-]{2,}/gu) ?? [];
          const candidates = fullToolDefinitions.filter(
            (definition) =>
              allowedGatedToolNames.has(definition.function.name) &&
              !offeredToolNames.has(definition.function.name),
          );
          const scored = candidates
            .map((definition) => {
              const name = definition.function.name.toLowerCase();
              const haystack = `${name} ${definition.function.description.toLowerCase()}`;
              let score = 0;
              for (const token of tokens) {
                if (name.includes(token)) score += 5;
                else if (haystack.includes(token)) score += 1;
              }
              return { definition, score };
            })
            .filter((entry) => tokens.length === 0 || entry.score > 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, 6);
          for (const entry of scored) offeredToolNames.add(entry.definition.function.name);
          const searchOutput = scored.length
            ? scored
                .map(
                  (entry) =>
                    `- ${entry.definition.function.name}: ${truncateForUi(entry.definition.function.description).slice(0, 150)}`,
                )
                .join('\n')
            : 'No hay herramientas adicionales permitidas que coincidan con esa búsqueda (o ya están cargadas).';
          const searchCall: ToolCall = {
            id: wireCall.id,
            kind: 'search',
            title: 'Buscar herramientas',
            target: rawQuery ? truncateForUi(rawQuery).slice(0, 120) : 'todas las disponibles',
            description: 'Cargando herramientas para los siguientes pasos',
            input: rawQuery || undefined,
            output: searchOutput,
            requiresApproval: false,
            status: scored.length ? 'completed' : 'failed',
            createdAt: nowIso,
          };
          await Promise.resolve(handlers.onToolCall?.(searchCall));
          const searchResult = scored.length
            ? `Herramientas cargadas para los siguientes pasos:\n${searchOutput}`
            : searchOutput;
          workingMessages.push({
            role: 'tool',
            tool_call_id: wireCall.id,
            content: searchResult,
          });
          throwIfAborted(signal);
          continue;
        }

        if (wireCall.function.name === 'ask_person') {
          const nowIso = new Date().toISOString();
          const rawQuestion =
            typeof parsedArgs.question === 'string' ? parsedArgs.question.trim() : '';
          const rawReason = typeof parsedArgs.reason === 'string' ? parsedArgs.reason.trim() : '';
          const options = Array.isArray(parsedArgs.options)
            ? parsedArgs.options
                .filter((item): item is string => typeof item === 'string')
                .map((item) => item.replace(/\s+/g, ' ').trim().slice(0, 160))
                .filter(Boolean)
                .slice(0, 6)
            : [];
          const failureReason = parseError
            ? parseError
            : !rawQuestion
              ? 'La pregunta para el usuario está vacía.'
              : rawQuestion.length > 1200
                ? 'La pregunta excede el máximo de 1200 caracteres.'
                : null;
          const questionCall: ToolCall = {
            id: wireCall.id,
            kind: 'question',
            title: 'Pregunta al usuario',
            target: rawQuestion ? truncateForUi(rawQuestion).slice(0, 120) : undefined,
            description: rawReason || 'El bot necesita tu respuesta para continuar',
            input: rawQuestion ? truncateForUi(rawQuestion).slice(0, 1000) : undefined,
            requiresApproval: false,
            status: failureReason ? 'failed' : 'pending',
            output: failureReason ?? undefined,
            createdAt: nowIso,
            ...(failureReason
              ? {}
              : {
                  question: {
                    text: rawQuestion,
                    options,
                    ...(rawReason ? { reason: rawReason } : {}),
                  },
                }),
          };
          let askResult: string;
          if (failureReason) {
            await Promise.resolve(handlers.onToolCall?.(questionCall));
            askResult = failureReason;
          } else {
            await Promise.resolve(handlers.onToolCall?.(questionCall));
            try {
              const answer = await Promise.resolve(
                handlers.onAskPerson?.({
                  toolCallId: wireCall.id,
                  question: rawQuestion,
                  options,
                  reason: rawReason || undefined,
                }),
              );
              throwIfAborted(signal);
              const cleanAnswer = typeof answer === 'string' ? answer.trim() : '';
              if (!cleanAnswer) {
                askResult =
                  'El usuario omitió o no respondió la pregunta. No supongas la respuesta: indícalo o continúa con una opción segura.';
                await Promise.resolve(
                  handlers.onToolCall?.({
                    ...questionCall,
                    status: 'rejected',
                    output: askResult,
                  }),
                );
              } else {
                askResult = `Respuesta del usuario: ${cleanAnswer}`;
                await Promise.resolve(
                  handlers.onToolCall?.({
                    ...questionCall,
                    status: 'completed',
                    output: truncateForUi(cleanAnswer),
                    question: {
                      ...(questionCall.question ?? { text: rawQuestion, options }),
                      answer: cleanAnswer,
                    },
                  }),
                );
              }
            } catch (error) {
              if (signal.aborted || isAbortError(error)) throw abortError();
              const message = getErrorMessage(error) || 'No se pudo obtener la respuesta del usuario.';
              askResult = message;
              await Promise.resolve(
                handlers.onToolCall?.({
                  ...questionCall,
                  status: 'failed',
                  output: message,
                }),
              );
            }
          }
          workingMessages.push({
            role: 'tool',
            tool_call_id: wireCall.id,
            content: askResult,
          });
          throwIfAborted(signal);
          continue;
        }

        if (
          wireCall.function.name === 'remember' ||
          wireCall.function.name === 'forget_memory'
        ) {
          const isRemember = wireCall.function.name === 'remember';
          const nowIso = new Date().toISOString();
          const rawValue =
            typeof parsedArgs[isRemember ? 'content' : 'query'] === 'string'
              ? String(parsedArgs[isRemember ? 'content' : 'query']).trim()
              : '';
          const maxLength = isRemember ? 500 : 200;
          const failureReason = parseError
            ? parseError
            : !rawValue
              ? isRemember
                ? 'El recuerdo está vacío.'
                : 'Indica qué recuerdo quieres olvidar.'
              : rawValue.length > maxLength
                ? `El texto excede el máximo de ${maxLength} caracteres.`
                : null;
          const memoryAuto = shouldAutoApprove({
            autonomy: request.agent.autonomy,
            source: 'memory',
          });
          const memoryCall: ToolCall = {
            id: wireCall.id,
            kind: 'memory',
            title: memoryAuto
              ? isRemember
                ? 'Recordar (autonomía)'
                : 'Olvidar recuerdo (autonomía)'
              : isRemember
                ? 'Recordar (requiere aprobación)'
                : 'Olvidar recuerdo (requiere aprobación)',
            target: rawValue ? truncateForUi(rawValue).slice(0, 120) : undefined,
            description: memoryAuto
              ? 'El bot ejecuta esta memoria automáticamente según su nivel de autonomía.'
              : isRemember
                ? 'Propuesta de recuerdo para la memoria local del bot. No se guarda hasta que lo apruebes.'
                : 'Propuesta para olvidar recuerdos que coincidan. Requiere tu aprobación.',
            input: rawValue ? truncateForUi(rawValue).slice(0, 800) : undefined,
            requiresApproval: !memoryAuto,
            status: failureReason ? 'failed' : memoryAuto ? 'running' : 'pending',
            output: failureReason ?? undefined,
            createdAt: nowIso,
          };
          let memoryResult: string;
          if (failureReason) {
            await Promise.resolve(handlers.onToolCall?.(memoryCall));
            memoryResult = failureReason;
          } else {
            let memoryApproved = memoryAuto;
            if (memoryAuto) {
              await Promise.resolve(handlers.onToolCall?.(memoryCall));
            } else {
              // Aprobación humana explícita mediante la tarjeta de herramienta.
              const decision = parseToolDecision(
                await Promise.resolve(handlers.onToolCall?.(memoryCall)),
              );
              memoryApproved = decision.approved;
            }
            throwIfAborted(signal);
            if (!memoryApproved) {
              memoryResult = isRemember
                ? 'El usuario rechazó guardar este recuerdo. No se ha guardado.'
                : 'El usuario rechazó olvidar esos recuerdos. No se ha modificado la memoria.';
              await Promise.resolve(
                handlers.onToolCall?.({
                  ...memoryCall,
                  status: 'rejected',
                  output: memoryResult,
                }),
              );
            } else {
              await Promise.resolve(
                handlers.onToolCall?.({
                  ...memoryCall,
                  status: 'running',
                  requiresApproval: false,
                }),
              );
              try {
                const result = isRemember
                  ? await Promise.resolve(handlers.onRemember?.(rawValue))
                  : await Promise.resolve(handlers.onForgetMemory?.(rawValue));
                const available = isRemember
                  ? Boolean(handlers.onRemember)
                  : Boolean(handlers.onForgetMemory);
                const ok = result?.ok ?? false;
                memoryResult =
                  result?.detail ||
                  (ok
                    ? isRemember
                      ? 'Recuerdo guardado.'
                      : 'Recuerdos olvidados.'
                    : available
                      ? 'No se pudo actualizar la memoria local.'
                      : 'La memoria local no está disponible en este contexto.');
                await Promise.resolve(
                  handlers.onToolCall?.({
                    ...memoryCall,
                    status: ok ? 'completed' : 'failed',
                    requiresApproval: false,
                    output: truncateForUi(memoryResult),
                  }),
                );
              } catch (error) {
                if (signal.aborted || isAbortError(error)) throw abortError();
                const message = getErrorMessage(error) || 'No se pudo actualizar la memoria local.';
                memoryResult = message;
                await Promise.resolve(
                  handlers.onToolCall?.({
                    ...memoryCall,
                    status: 'failed',
                    requiresApproval: false,
                    output: message,
                  }),
                );
              }
            }
          }
          workingMessages.push({
            role: 'tool',
            tool_call_id: wireCall.id,
            content: memoryResult,
          });
          throwIfAborted(signal);
          continue;
        }

        if (wireCall.function.name === 'message_group' && canMessageGroups) {
          const nowIso = new Date().toISOString();
          const rawGroup = typeof parsedArgs.group === 'string' ? parsedArgs.group.trim() : '';
          const rawMessage = typeof parsedArgs.message === 'string' ? parsedArgs.message.trim() : '';
          const target =
            allGroups.find((group) => group.id === rawGroup) ??
            allGroups.find((group) => group.name.toLowerCase() === rawGroup.toLowerCase()) ??
            allGroups.find(
              (group) =>
                rawGroup.length > 0 && group.name.toLowerCase().includes(rawGroup.toLowerCase()),
            );
          const failureReason = parseError
            ? parseError
            : !target
              ? `No existe el grupo «${rawGroup || '?'}». Grupos disponibles: ${allGroups.map((group) => group.name).join(', ')}.`
              : !rawMessage
                ? 'El mensaje para el grupo está vacío.'
                : null;
          const groupCall: ToolCall = {
            id: wireCall.id,
            kind: 'group',
            title: target ? `Mensaje al grupo ${target.name}` : 'Mensaje a un grupo',
            target: target?.name ?? (rawGroup || undefined),
            description: `Enviado por ${request.agent.name}`,
            input: rawMessage ? truncateForUi(rawMessage).slice(0, 800) : undefined,
            requiresApproval: false,
            status: failureReason ? 'failed' : 'running',
            output: failureReason ?? undefined,
            createdAt: nowIso,
          };
          await Promise.resolve(handlers.onToolCall?.(groupCall));
          let groupResult: string;
          if (failureReason || !target) {
            groupResult = failureReason ?? 'No se pudo resolver el grupo destino.';
          } else {
            try {
              const delivery = await Promise.resolve(
                handlers.onGroupMessage?.({
                  groupId: target.id,
                  groupName: target.name,
                  senderAgentId: request.agent.id,
                  senderName: request.agent.name,
                  message: rawMessage,
                  sourceConversationId: request.conversationId,
                }),
              );
              throwIfAborted(signal);
              const delivered = delivery?.delivered ?? false;
              groupResult =
                delivery?.detail ||
                (delivered
                  ? `Mensaje publicado en el grupo «${target.name}».`
                  : `No se pudo publicar el mensaje en el grupo «${target.name}».`);
              await Promise.resolve(
                handlers.onToolCall?.({
                  ...groupCall,
                  status: delivered ? 'completed' : 'failed',
                  output: truncateForUi(groupResult),
                }),
              );
            } catch (error) {
              if (signal.aborted || isAbortError(error)) throw abortError();
              const message =
                getErrorMessage(error) || 'No se pudo publicar el mensaje en el grupo.';
              groupResult = `No se pudo publicar el mensaje en el grupo «${target.name}»: ${message}`;
              await Promise.resolve(
                handlers.onToolCall?.({
                  ...groupCall,
                  status: 'failed',
                  output: message,
                }),
              );
            }
          }
          workingMessages.push({
            role: 'tool',
            tool_call_id: wireCall.id,
            content: groupResult,
          });
          throwIfAborted(signal);
          continue;
        }

        if (wireCall.function.name === 'message_agent' && canMessageAgents) {
          const nowIso = new Date().toISOString();
          const rawAgent = typeof parsedArgs.agent === 'string' ? parsedArgs.agent.trim() : '';
          const rawTask =
            typeof parsedArgs.task === 'string'
              ? parsedArgs.task.trim()
              : typeof parsedArgs.message === 'string'
                ? parsedArgs.message.trim()
                : '';
          const rawBounds = Array.isArray(parsedArgs.bounds)
            ? parsedArgs.bounds.filter((item): item is string => typeof item === 'string').join('; ').trim()
            : typeof parsedArgs.bounds === 'string'
              ? parsedArgs.bounds.trim()
              : '';
          const rawExpectedFormat =
            typeof parsedArgs.expected_format === 'string'
              ? parsedArgs.expected_format.trim()
              : '';
          const handoffPrompt = [
            `[Handoff tipado de ${request.agent.name}]`,
            `Tarea: ${rawTask}`,
            `Límites: ${rawBounds || 'Sin límites adicionales; limítate al encargo.'}`,
            `Formato esperado: ${rawExpectedFormat || 'Respuesta clara, concisa y autocontenida.'}`,
          ].join('\n');
          const target =
            agentDirectory.find((agent) => agent.id === rawAgent) ??
            agentDirectory.find(
              (agent) => agent.name.toLowerCase() === rawAgent.toLowerCase(),
            ) ??
            agentDirectory.find(
              (agent) =>
                rawAgent.length > 0 &&
                agent.name.toLowerCase().includes(rawAgent.toLowerCase()),
            );
          const failureReason = parseError
            ? parseError
            : !target
              ? `No existe el bot «${rawAgent || '?'}». Bots disponibles: ${agentDirectory.map((agent) => agent.name).join(', ')}.`
              : !rawTask
                ? 'La tarea para el bot está vacía.'
                : null;
          const messageCall: ToolCall = {
            id: wireCall.id,
            kind: 'agent',
            title: target ? `Mensaje para ${target.name}` : 'Mensaje a otro bot',
            target: target?.name ?? (rawAgent || undefined),
            description: `Handoff de ${request.agent.name}${rawBounds ? ` · Límites: ${rawBounds}` : ''}${rawExpectedFormat ? ` · Formato: ${rawExpectedFormat}` : ''}`,
            input: rawTask ? truncateForUi(handoffPrompt).slice(0, 1200) : undefined,
            requiresApproval: false,
            status: failureReason ? 'failed' : 'running',
            output: failureReason ?? undefined,
            createdAt: nowIso,
          };
          await Promise.resolve(handlers.onToolCall?.(messageCall));
          let agentResult: string;
          if (failureReason || !target) {
            agentResult = failureReason ?? 'No se pudo resolver el bot destino.';
          } else {
            let subText = '';
            try {
              await this.sendMessage(
                {
                  userId: request.userId,
                  agent: target,
                  conversationId: `${request.conversationId}:sub:${wireCall.id}`,
                  prompt: handoffPrompt,
                  messages: [
                    {
                      id: `sub_${wireCall.id}`,
                      role: 'user',
                      content: handoffPrompt,
                      createdAt: nowIso,
                      status: 'done',
                    },
                  ],
                  project: request.project ?? null,
                  opencodeEnabled: request.opencodeEnabled,
                  opencodeModel: request.opencodeModel ?? null,
                  opencodeShareMcp: request.opencodeShareMcp,
                  opencodeSessionId: null,
                  agents: request.agents,
                  skills: request.skills,
                  fastMode: request.fastMode,
                  group: null,
                  groupRelayDepth: request.groupRelayDepth ?? 0,
                  delegationDepth: delegationDepth + 1,
                },
                {
                  onTextDelta: (delta) => {
                    if (delta) subText += delta;
                  },
                  onToolCall: (nestedCall) => {
                    const mappedCall: ToolCall = {
                      ...nestedCall,
                      id: `sub_${wireCall.id}_${nestedCall.id}`,
                    };
                    return handlers.onToolCall?.(mappedCall) as
                      | Promise<ToolDecision>
                      | ToolDecision
                      | void;
                  },
                  onOpenCodeSession: () => undefined,
                  onGroupMessage: handlers.onGroupMessage,
                  onAskPerson: handlers.onAskPerson
                    ? (question) =>
                        handlers.onAskPerson!({
                          ...question,
                          toolCallId: `sub_${wireCall.id}_${question.toolCallId}`,
                        })
                    : undefined,
                },
                signal,
              );
              throwIfAborted(signal);
              agentResult = subText.trim() || `${target.name} no respondió nada.`;
              await Promise.resolve(
                handlers.onToolCall?.({
                  ...messageCall,
                  status: 'completed',
                  output: truncateForUi(agentResult),
                }),
              );
            } catch (error) {
              if (signal.aborted || isAbortError(error)) throw abortError();
              const message = getErrorMessage(error) || `${target.name} no pudo responder.`;
              agentResult = `No se pudo contactar con ${target.name}: ${message}`;
              await Promise.resolve(
                handlers.onToolCall?.({
                  ...messageCall,
                  status: 'failed',
                  output: message,
                }),
              );
            }
          }
          workingMessages.push({
            role: 'tool',
            tool_call_id: wireCall.id,
            content: agentResult,
          });
          throwIfAborted(signal);
          continue;
        }

        const autonomyAuto = external
          ? false
          : shouldAutoApprove({
              autonomy: request.agent.autonomy,
              source: 'local',
              toolName: spec?.name,
              kind: spec?.kind,
            });
        const requiresApproval = external
          ? mcpToolRequiresApproval(external)
          : autonomyAuto
            ? false
            : (spec?.requiresApproval ?? true);
        let writeDiff: string | undefined;
        if (
          !parseError &&
          !external &&
          spec?.name === 'write_file' &&
          project &&
          typeof parsedArgs.path === 'string' &&
          typeof parsedArgs.content === 'string'
        ) {
          const before = await readProjectFileText(project.path, parsedArgs.path);
          const diff = createUnifiedDiff(parsedArgs.path, before, parsedArgs.content);
          if (diff.unified) writeDiff = diff.unified;
        }
        const now = new Date().toISOString();
        const baseCall: ToolCall = {
          id: wireCall.id,
          kind: external ? mcpToolKind(external.name) : (spec?.kind ?? 'generic'),
          title: external
            ? `${external.serverName} · ${external.title || external.name}`
            : (spec?.label ?? (wireCall.function.name || 'Herramienta MCP')),
          target: external ? mcpArgsTarget(parsedArgs) : spec ? toolTarget(parsedArgs) : undefined,
          description: external
            ? external.description || 'Herramienta MCP externa solicitada por el modelo'
            : (spec?.description ?? 'Llamada a herramienta solicitada por el modelo'),
          input: external ? mcpArgsInput(parsedArgs) : spec ? toolInput(spec, parsedArgs) : undefined,
          requiresApproval,
          status: parseError ? 'failed' : requiresApproval ? 'pending' : 'running',
          output: parseError ?? undefined,
          ...(writeDiff ? { diff: writeDiff } : {}),
          createdAt: now,
        };

        let toolResult: string;

        if (parseError) {
          await Promise.resolve(handlers.onToolCall?.(baseCall));
          toolResult = `Error en la llamada a ${wireCall.function.name}: ${parseError}`;
        } else if (!external && !spec) {
          const failed: ToolCall = {
            ...baseCall,
            status: 'failed',
            requiresApproval: false,
            output: `Herramienta MCP no permitida: ${wireCall.function.name}`,
          };
          await Promise.resolve(handlers.onToolCall?.(failed));
          toolResult = failed.output ?? 'Herramienta no permitida.';
        } else if (!external && !project) {
          toolResult = 'No hay una carpeta de proyecto vinculada para ejecutar herramientas MCP.';
          await Promise.resolve(
            handlers.onToolCall?.({
              ...baseCall,
              status: 'failed',
              requiresApproval: false,
              output: toolResult,
            }),
          );
        } else {
          let approved = !requiresApproval;
          if (requiresApproval) {
            const decision = parseToolDecision(
              await Promise.resolve(handlers.onToolCall?.(baseCall)),
            );
            throwIfAborted(signal);
            approved = decision.approved;
          } else {
            await Promise.resolve(handlers.onToolCall?.(baseCall));
            throwIfAborted(signal);
          }

          if (!approved) {
            const rejected: ToolCall = {
              ...baseCall,
              status: 'rejected',
              output: 'El usuario rechazó la ejecución de esta herramienta.',
            };
            await Promise.resolve(handlers.onToolCall?.(rejected));
            toolResult =
              'El usuario rechazó esta acción. No se ejecutó ninguna herramienta; no inventes su resultado.';
          } else {
            try {
              if (external) {
                if (!request.userId) {
                  throw new Error('No hay usuario para ejecutar el servidor MCP.');
                }
                const callResult = await callMcpTool(
                  request.userId,
                  external.serverId,
                  external.name,
                  parsedArgs,
                );
                toolResult =
                  callResult.text || (callResult.isError ? 'Error MCP sin detalle.' : '(sin salida)');
                await Promise.resolve(
                  handlers.onToolCall?.({
                    ...baseCall,
                    status: callResult.isError ? 'failed' : 'completed',
                    output: truncateForUi(toolResult),
                    ...(callResult.images && callResult.images.length > 0
                      ? { images: callResult.images }
                      : {}),
                  }),
                );
              } else if (spec && project) {
                toolResult =
                  spec.name === 'opencode_task'
                    ? await executeMcpTool(spec.name, parsedArgs, project.path, {
                        opencodeModel: request.opencodeModel ?? null,
                        userId: request.userId ?? null,
                        shareMcp: request.opencodeShareMcp !== false,
                        onOpenCodeTool: (tool) => {
                          const kind = openCodeToolKind(tool.tool);
                          const inputRecord =
                            tool.input && typeof tool.input === 'object'
                              ? (tool.input as Record<string, unknown>)
                              : null;
                          void Promise.resolve(
                            handlers.onToolCall?.({
                              id: `oc_task_${tool.id}`,
                              kind,
                              title: tool.title || `OpenCode · ${tool.tool}`,
                              target: openCodeToolTarget(tool.input),
                              description: `Acción ejecutada por OpenCode (${tool.tool}) vía opencode_task`,
                              input:
                                inputRecord && typeof inputRecord.command === 'string'
                                  ? `$ ${inputRecord.command}`
                                  : undefined,
                              output: tool.output ? truncateForUi(tool.output) : undefined,
                              requiresApproval: false,
                              status:
                                tool.status === 'error' || tool.status === 'failed'
                                  ? 'failed'
                                  : 'completed',
                              createdAt: new Date().toISOString(),
                            }),
                          );
                        },
                      })
                    : await executeMcpTool(spec.name, parsedArgs, project.path);
                await Promise.resolve(
                  handlers.onToolCall?.({
                    ...baseCall,
                    status: 'completed',
                    output: truncateForUi(toolResult),
                  }),
                );
              } else {
                throw new Error('No se pudo resolver la herramienta solicitada.');
              }
            } catch (error) {
              const message = getErrorMessage(error) || 'Error ejecutando la herramienta.';
              toolResult = `Error: ${message}`;
              await Promise.resolve(
                handlers.onToolCall?.({
                  ...baseCall,
                  status: 'failed',
                  output: message,
                }),
              );
            }
          }
        }

        workingMessages.push({
          role: 'tool',
          tool_call_id: wireCall.id,
          content: toolResult,
        });
        throwIfAborted(signal);
      }
    }
  }
}

/** Solo para pruebas: delega en el reset del cursor del router. */
export function resetByokRouterCursorForTests(): void {
  // El cursor vive en lib/byok.ts; se expone allí para tests.
}
