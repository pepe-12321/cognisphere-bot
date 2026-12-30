export type AgentColor = 'amber' | 'sage' | 'clay' | 'slate' | 'plum' | 'sand';
export type AgentKind = 'bot' | 'group';

/** Nivel de autonomía de un bot para ejecutar herramientas. */
export type AutonomyLevel = 'supervised' | 'assisted' | 'autonomous';

export interface AgentMemory {
  id: string;
  content: string;
  createdAt: string;
  updatedAt?: string;
}

export interface Skill {
  id: string;
  name: string;
  description: string;
  instructions: string;
  /** Herramientas que declara necesitar la habilidad (nombres o `external_mcp`). */
  toolNames?: string[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SkillDraft {
  name: string;
  description: string;
  instructions: string;
  toolNames?: string[];
  enabled?: boolean;
}

export interface Routine {
  id: string;
  name: string;
  agentId: string;
  prompt: string;
  /** Intervalo mínimo entre ejecuciones (15–10080 minutos). */
  intervalMinutes: number;
  enabled: boolean;
  lastRunAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RoutineDraft {
  name: string;
  agentId: string;
  prompt: string;
  intervalMinutes: number;
  enabled?: boolean;
}

export interface Agent {
  id: string;
  name: string;
  description: string;
  systemPrompt: string;
  /** Compatibilidad con la paleta anterior; el avatar usa `avatar`. */
  color: AgentColor;
  /** Id de variante de `BOT_AVATAR_VARIANTS` (o combinación `custom:`). */
  avatar: string;
  /** `bot` por defecto; `group` representa un chat grupal de bots. */
  kind?: AgentKind;
  /** Ids de los bots miembros (solo para `kind === 'group'`). */
  memberIds?: string[];
  /** Recuerdos locales persistentes del bot (preferencias, reglas, hechos). */
  memories?: AgentMemory[];
  /** Ids de habilidades concedidas a este bot. `undefined` = todas las activas (compatibilidad). */
  skillIds?: string[];
  /** Fijado arriba en la barra lateral. */
  pinned?: boolean;
  /** Oculto de la lista principal de la barra lateral. */
  hidden?: boolean;
  /** Oculta el panel de herramientas durante la respuesta (solo muestra progreso/errores). */
  silentTools?: boolean;
  /** Nivel de autonomía: supervised (todo pregunta), assisted (lecturas seguras), autonomous (proyecto completo). */
  autonomy?: AutonomyLevel;
  createdAt: string;
  updatedAt: string;
}

export interface AgentDraft {
  name: string;
  description: string;
  systemPrompt: string;
  color: AgentColor;
  avatar?: string;
  skillIds?: string[];
  /** Modo silencioso de herramientas para este bot; undefined hereda el ajuste global. */
  silentTools?: boolean;
  /** Nivel de autonomía del bot. */
  autonomy?: AutonomyLevel;
}

export interface GroupDraft {
  name: string;
  description: string;
  avatar?: string;
  memberIds: string[];
}

export interface AgentTemplateSkill {
  name: string;
  description: string;
  instructions: string;
  toolNames: string[];
}

export interface AgentTemplate {
  format: 'cognisphere-agent-template';
  version: 1;
  name: string;
  description: string;
  systemPrompt: string;
  color: AgentColor;
  avatar?: string;
  skills: AgentTemplateSkill[];
}

export type ToolKind =
  | 'read_file'
  | 'run_command'
  | 'write_file'
  | 'search'
  | 'git'
  | 'opencode'
  | 'agent'
  | 'group'
  | 'memory'
  | 'question'
  | 'generic';

export type ToolCallStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'rejected'
  | 'failed'
  | 'expired';

export interface ToolCall {
  id: string;
  kind: ToolKind;
  title: string;
  target?: string;
  description?: string;
  input?: string;
  output?: string;
  requiresApproval: boolean;
  status: ToolCallStatus;
  createdAt: string;
  /** Marca las tarjetas generadas por el proveedor simulado sin modelo real. */
  simulated?: boolean;
  /** Unified diff compacto cuando una herramienta escribe o edita un archivo. */
  diff?: string;
  /** Imágenes devueltas por una herramienta MCP (p. ej. Computer Use / capturas). */
  images?: Array<{ mimeType: string; dataUrl: string; alt?: string }>;
  /** Plan de ejecución propuesto para aprobaciones complejas (p. ej. OpenCode). */
  plan?: string[];
  /** Pregunta estructurada de ask_person pendiente o respondida. */
  question?: {
    text: string;
    options: string[];
    reason?: string;
    answer?: string;
  };
}

export type MessageRole = 'user' | 'assistant';

export type MessageStatus = 'done' | 'streaming' | 'error' | 'cancelled';

export interface Message {
  id: string;
  role: MessageRole;
  content: string;
  createdAt: string;
  status: MessageStatus;
  toolCalls?: ToolCall[];
  error?: string;
  /** Bot que produjo el mensaje dentro de un chat grupal. */
  authorAgentId?: string;
  /** Mensaje al que responde este mensaje (hilo/respuesta). */
  replyToId?: string;
  /** Mensaje raíz del hilo al que pertenece esta respuesta. */
  threadRootId?: string;
  /** Reacciones locales: emoji → ids de usuarios que reaccionaron. */
  reactions?: Record<string, string[]>;
}

export interface Conversation {
  id: string;
  agentId: string;
  title: string;
  messages: Message[];
  createdAt: string;
  updatedAt: string;
  /** Proyecto/workspace local al que pertenece esta conversación. */
  projectPath?: string | null;
  /** Sesión persistente de OpenCode asociada a esta conversación. */
  opencodeSessionId?: string;
}

export interface ProjectRef {
  path: string;
  name: string;
}

export type ConnectorKind = 'slack' | 'discord' | 'telegram';

/** Conector de notificaciones salientes (webhook/Telegram). Los secretos viven en el workspace cifrado. */
export interface ConnectorConfig {
  id: string;
  kind: ConnectorKind;
  label: string;
  /** Webhook HTTPS para Slack/Discord. */
  webhookUrl?: string;
  /** Token de BotFather para Telegram. */
  botToken?: string;
  /** Chat destino de Telegram. */
  chatId?: string;
  enabled: boolean;
  notifyApprovals: boolean;
  notifyRoutines: boolean;
  notifyDone: boolean;
}

export interface ConnectorDraft {
  id?: string;
  kind: ConnectorKind;
  label: string;
  webhookUrl?: string;
  botToken?: string;
  chatId?: string;
  enabled?: boolean;
  notifyApprovals?: boolean;
  notifyRoutines?: boolean;
  notifyDone?: boolean;
}

export interface UserWorkspace {
  initialized: boolean;
  agents: Agent[];
  conversations: Conversation[];
  activeAgentId: string | null;
  activeConversationByAgent: Record<string, string | undefined>;
  /** Carpeta local vinculada por este usuario para las herramientas MCP (proyecto activo). */
  project?: ProjectRef | null;
  /** Proyectos/workspaces locales abiertos por el usuario. */
  projects?: ProjectRef[];
  /** Ruta del proyecto activo (espejo de `project.path`). */
  activeProjectPath?: string | null;
  /** Delegar tareas de programación a OpenCode cuando esté disponible. */
  opencodeEnabled?: boolean;
  /** Modelo explícito para OpenCode (`proveedor/modelo`). Vacío = configuración de OpenCode. */
  opencodeModel?: string;
  /** Compartir los servidores MCP habilitados en Cognisphere con OpenCode al ejecutar tareas. */
  opencodeShareMcp?: boolean;
  /** Habilidades reutilizables compartidas por todos los bots del usuario. */
  skills?: Skill[];
  /** Rutinas locales programadas (se ejecutan mientras la app está abierta). */
  routines?: Routine[];
  /** Modo rápido: timeout corto del primer token, modelos veloces primero y prompt compacto. */
  fastMode?: boolean;
  /** Modo silencioso global de herramientas (salvo errores/pendientes). */
  silentTools?: boolean;
  /** Idioma de la interfaz. */
  language?: 'es' | 'en';
  /** Si el usuario ya completó (o cerró) el onboarding inicial. */
  onboardingCompleted?: boolean;
  /** Conectores de notificaciones salientes configurados localmente. */
  connectors?: ConnectorConfig[];
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  terms_accepted_at: string | null;
  terms_version: string | null;
  created_at: string;
}

export type AuthView = 'login' | 'register' | 'recover';

export interface ChatRequest {
  userId?: string;
  agent: Agent;
  conversationId: string;
  prompt: string;
  /** Historial previo a la respuesta en curso, incluyendo el mensaje del usuario. */
  messages: Message[];
  /** Proyecto local vinculado (habilita las herramientas MCP integradas). */
  project?: ProjectRef | null;
  /** Si OpenCode está disponible y activado para este usuario. */
  opencodeEnabled?: boolean;
  /** Sesión OpenCode existente para continuar la conversación. */
  opencodeSessionId?: string | null;
  /** Modelo explícito para OpenCode; null/undefined usa la configuración de OpenCode. */
  opencodeModel?: string | null;
  /** Compartir servidores MCP de Cognisphere con OpenCode en este turno. */
  opencodeShareMcp?: boolean;
  /** Habilidades habilitadas del usuario para inyectar en el system prompt. */
  skills?: Skill[];
  /** Modo rápido activado en Ajustes. */
  fastMode?: boolean;
  /** Directorio de agentes locales disponibles para `message_agent`. */
  agents?: Agent[];
  /** Contexto si el turno pertenece a un chat grupal. */
  group?: { id?: string; name: string; memberIds: string[] } | null;
  /** Profundidad de cadenas originadas por mensajes de un bot a un grupo (límite 1). */
  groupRelayDepth?: number;
  /** Profundidad de delegación entre agentes (límite 2). */
  delegationDepth?: number;
}

export type ToolDecision = 'approved' | 'rejected';

export interface ToolDecisionResult {
  decision: ToolDecision;
  /** Texto editado por el usuario antes de aprobar (p. ej. plan de OpenCode). */
  editedInput?: string;
}

export type ToolDecisionResponse = ToolDecision | ToolDecisionResult;

export interface GroupMessageDelivery {
  groupId: string;
  groupName: string;
  senderAgentId: string;
  senderName: string;
  message: string;
  sourceConversationId: string;
}

export interface GroupMessageResult {
  delivered: boolean;
  detail: string;
  conversationId?: string;
}

export interface MemoryWriteResult {
  ok: boolean;
  detail: string;
  memories?: AgentMemory[];
}

export interface ChatHandlers {
  onTextDelta: (delta: string) => void;
  /**
   * Notifica una acción de herramienta.
   * Si `requiresApproval` es true y el estado es `pending`, el proveedor puede
   * esperar la decisión del usuario a través del valor devuelto.
   */
  onToolCall?: (
    call: ToolCall,
  ) => Promise<ToolDecisionResponse | void> | ToolDecisionResponse | void;
  /** Guarda el id de sesión de OpenCode para continuar en el siguiente turno. */
  onOpenCodeSession?: (sessionId: string) => void;
  /** Publica un mensaje de un bot en un grupo local y devuelve el resultado. */
  onGroupMessage?: (
    delivery: GroupMessageDelivery,
  ) => Promise<GroupMessageResult> | GroupMessageResult | void;
  /** Guarda un recuerdo persistente en el bot actual. */
  onRemember?: (content: string) => Promise<MemoryWriteResult> | MemoryWriteResult | void;
  /** Olvida recuerdos del bot actual que coincidan con la consulta. */
  onForgetMemory?: (query: string) => Promise<MemoryWriteResult> | MemoryWriteResult | void;
  /** Pregunta estructurada al usuario (ask_person). Devuelve su respuesta o null si la omite. */
  onAskPerson?: (request: AskPersonRequest) => Promise<string | null> | string | null | void;
}

export interface AskPersonRequest {
  toolCallId: string;
  question: string;
  options: string[];
  reason?: string;
}

export interface ChatProvider {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  sendMessage: (request: ChatRequest, handlers: ChatHandlers, signal: AbortSignal) => Promise<void>;
}
