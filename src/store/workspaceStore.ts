import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type {
  Agent,
  AgentDraft,
  AgentMemory,
  ChatRequest,
  ConnectorConfig,
  ConnectorDraft,
  Conversation,
  GroupDraft,
  GroupMessageResult,
  MemoryWriteResult,
  Message,
  ProjectRef,
  Routine,
  RoutineDraft,
  Skill,
  SkillDraft,
  ToolCall,
  ToolDecision,
  ToolDecisionResult,
  ToolDecisionResponse,
  UserWorkspace,
} from '../types';
import { LIMITS, STORAGE_KEY } from '../lib/constants';
import { getWorkspaceStorage } from '../lib/localStore';
import { normalizeAutonomy } from '../lib/autonomy';
import { MAX_CONNECTORS, normalizeConnector, notifyConnectors } from '../lib/connectors';
import { normalizeLanguage } from '../lib/i18n';
import { createEmptyWorkspace, createStarterWorkspace } from '../lib/seed';
import {
  isBotAvatarVariantId,
  pickBotAvatarForSeed,
  pickUnusedBotAvatar,
} from '../components/bots/botAvatarVariants';
import {
  generateId,
  getErrorMessage,
  isAbortError,
  makeConversationTitle,
} from '../lib/utils';
import { getChatProvider } from '../providers/chat';

interface ActiveRun {
  controller: AbortController;
  approvals: Map<string, (result: ToolDecisionResult) => void>;
  questions: Map<string, (answer: string | null) => void>;
}

/** Ejecuciones en curso, fuera del estado persistido. Clave: conversationId. */
const activeRuns = new Map<string, ActiveRun>();

interface PendingGroupTurn {
  userId: string;
  groupId: string;
  senderAgentId: string;
  senderName: string;
  messageId: string;
  prompt: string;
}

/** Mensajes de bots a grupos que llegaron mientras el grupo estaba respondiendo. */
const pendingGroupTurns = new Map<string, PendingGroupTurn[]>();

type StoreSet = (updater: (state: WorkspaceState) => Partial<WorkspaceState>) => void;
type StoreGet = () => WorkspaceState;

export interface WorkspaceState {
  workspaces: Record<string, UserWorkspace>;
  hydrated: boolean;
  setHydrated: (hydrated: boolean) => void;

  ensureWorkspace: (userId: string) => void;
  createAgent: (userId: string, draft: AgentDraft) => string | null;
  updateAgent: (userId: string, agentId: string, draft: AgentDraft) => void;
  duplicateAgent: (userId: string, agentId: string) => string | null;
  setAgentPinned: (userId: string, agentId: string, pinned: boolean) => void;
  setAgentHidden: (userId: string, agentId: string, hidden: boolean) => void;
  createGroup: (userId: string, draft: GroupDraft) => string | null;
  updateGroup: (userId: string, groupId: string, draft: GroupDraft) => void;
  setAgentAvatar: (userId: string, agentId: string, avatarId: string) => void;
  deleteAgentMemory: (userId: string, agentId: string, memoryId: string) => void;
  createSkill: (userId: string, draft: SkillDraft) => string | null;
  updateSkill: (userId: string, skillId: string, draft: SkillDraft) => void;
  setSkillEnabled: (userId: string, skillId: string, enabled: boolean) => void;
  deleteSkill: (userId: string, skillId: string) => void;
  createRoutine: (userId: string, draft: RoutineDraft) => string | null;
  updateRoutine: (userId: string, routineId: string, draft: RoutineDraft) => void;
  setRoutineEnabled: (userId: string, routineId: string, enabled: boolean) => void;
  deleteRoutine: (userId: string, routineId: string) => void;
  runRoutineNow: (userId: string, routineId: string) => boolean;
  runDueRoutines: (userId: string) => void;
  deleteAgent: (userId: string, agentId: string) => void;
  setActiveAgent: (userId: string, agentId: string) => void;

  setProject: (userId: string, project: ProjectRef | null) => void;
  selectProject: (userId: string, projectPath: string) => void;
  removeProject: (userId: string, projectPath: string) => void;
  setOpenCodeEnabled: (userId: string, enabled: boolean) => void;
  setOpenCodeShareMcp: (userId: string, enabled: boolean) => void;
  setOpenCodeModel: (userId: string, model: string) => void;
  setFastMode: (userId: string, enabled: boolean) => void;
  setSilentTools: (userId: string, enabled: boolean) => void;
  setLanguage: (userId: string, language: 'es' | 'en') => void;
  setOnboardingCompleted: (userId: string, completed: boolean) => void;
  saveConnector: (userId: string, draft: ConnectorDraft) => string | null;
  deleteConnector: (userId: string, connectorId: string) => void;
  restoreWorkspace: (userId: string, workspace: unknown) => boolean;
  startNewChat: (userId: string) => void;
  selectConversation: (userId: string, agentId: string, conversationId: string) => void;
  deleteConversation: (userId: string, conversationId: string) => void;
  clearActiveChat: (userId: string) => void;

  sendMessage: (userId: string, text: string, options?: { replyToId?: string | null }) => void;
  toggleReaction: (userId: string, conversationId: string, messageId: string, emoji: string) => void;
  stopStreaming: (conversationId: string) => void;
  resolveToolApproval: (
    userId: string,
    conversationId: string,
    assistantMessageId: string,
    toolCallId: string,
    decision: ToolDecision,
    editedInput?: string,
  ) => void;
  answerPersonQuestion: (
    conversationId: string,
    toolCallId: string,
    answer: string | null,
  ) => void;
  retryAssistantMessage: (
    userId: string,
    conversationId: string,
    assistantMessageId: string,
  ) => void;

  clearWorkspace: (userId: string) => void;
  cancelAllStreams: () => void;
}

// ── Helpers de actualización inmutable ─────────────────────────────────────

function upsertToolCall(calls: ToolCall[] | undefined, call: ToolCall): ToolCall[] {
  const current = calls ?? [];
  const index = current.findIndex((item) => item.id === call.id);
  if (index === -1) return [...current, call];
  const next = [...current];
  next[index] = { ...next[index], ...call };
  return next;
}

function expireOpenToolCalls(calls: ToolCall[] | undefined): ToolCall[] | undefined {
  if (!calls || calls.length === 0) return calls;
  let changed = false;
  const next = calls.map((call) => {
    if (call.status === 'pending' || call.status === 'running') {
      changed = true;
      return { ...call, status: call.status === 'pending' ? ('expired' as const) : ('failed' as const) };
    }
    return call;
  });
  return changed ? next : calls;
}

function updateMessage(
  workspace: UserWorkspace,
  conversationId: string,
  messageId: string,
  updater: (message: Message) => Message,
): UserWorkspace {
  let conversationChanged = false;
  const conversations = workspace.conversations.map((conversation) => {
    if (conversation.id !== conversationId) return conversation;
    let messageChanged = false;
    const messages = conversation.messages.map((message) => {
      if (message.id !== messageId) return message;
      const next = updater(message);
      if (next !== message) messageChanged = true;
      return next;
    });
    if (!messageChanged) return conversation;
    conversationChanged = true;
    return { ...conversation, messages, updatedAt: new Date().toISOString() };
  });
  return conversationChanged ? { ...workspace, conversations } : workspace;
}

function createConversation(
  agentId: string,
  now: string,
  projectPath: string | null = null,
): Conversation {
  return {
    id: generateId('conv'),
    agentId,
    title: 'Nuevo chat',
    messages: [],
    createdAt: now,
    updatedAt: now,
    projectPath,
  };
}

function normalizeProjectRef(input: unknown): ProjectRef | null {
  if (!input || typeof input !== 'object') return null;
  const candidate = input as Partial<ProjectRef>;
  if (typeof candidate.path !== 'string') return null;
  const path = candidate.path.trim();
  if (!path || path.length > 4096) return null;
  return {
    path,
    name:
      typeof candidate.name === 'string' && candidate.name.trim().length > 0
        ? candidate.name.trim().slice(0, 120)
        : path.split(/[\\/]/).filter(Boolean).pop() || 'Proyecto',
  };
}

function normalizeProjects(input: unknown, active: ProjectRef | null): ProjectRef[] {
  const result: ProjectRef[] = [];
  const seen = new Set<string>();
  const list = Array.isArray(input) ? input : [];
  for (const raw of list) {
    const project = normalizeProjectRef(raw);
    if (!project || seen.has(project.path)) continue;
    seen.add(project.path);
    result.push(project);
  }
  if (active && !seen.has(active.path)) result.push(active);
  return result.slice(0, 20);
}

/** Activa un proyecto y enlaza cada agente con su última conversación de ese proyecto. */
function applyActiveProject(
  workspace: UserWorkspace,
  project: ProjectRef | null,
  explicitProjects?: ProjectRef[],
): UserWorkspace {
  const baseProjects = explicitProjects ?? normalizeProjects(workspace.projects, workspace.project ?? null);
  const projects = project
    ? normalizeProjects(baseProjects, project)
    : baseProjects.filter((item) => item.path !== undefined);
  const path = project?.path ?? null;
  const activeConversationByAgent = { ...workspace.activeConversationByAgent };
  for (const agent of workspace.agents) {
    const currentId = activeConversationByAgent[agent.id];
    const current = currentId
      ? workspace.conversations.find((conversation) => conversation.id === currentId)
      : undefined;
    if (current && (current.projectPath ?? null) === path) continue;
    const match = workspace.conversations
      .filter(
        (conversation) =>
          conversation.agentId === agent.id && (conversation.projectPath ?? null) === path,
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    if (match) activeConversationByAgent[agent.id] = match.id;
    else delete activeConversationByAgent[agent.id];
  }
  return {
    ...workspace,
    project,
    projects,
    activeProjectPath: path,
    activeConversationByAgent,
  };
}

/** Garantiza que el agente tenga una conversación activa válida para el proyecto activo. */
function withActiveConversation(workspace: UserWorkspace, agentId: string): UserWorkspace {
  const projectPath = workspace.project?.path ?? null;
  const currentId = workspace.activeConversationByAgent[agentId];
  const current = currentId
    ? workspace.conversations.find((conversation) => conversation.id === currentId)
    : undefined;
  if (current && (current.projectPath ?? null) === projectPath) return workspace;
  const existing = workspace.conversations
    .filter(
      (conversation) =>
        conversation.agentId === agentId && (conversation.projectPath ?? null) === projectPath,
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const conversation = existing ?? createConversation(agentId, new Date().toISOString(), projectPath);
  return {
    ...workspace,
    conversations: existing ? workspace.conversations : [conversation, ...workspace.conversations],
    activeConversationByAgent: {
      ...workspace.activeConversationByAgent,
      [agentId]: conversation.id,
    },
  };
}

function abortRun(conversationId: string): void {
  const run = activeRuns.get(conversationId);
  if (!run) return;
  activeRuns.delete(conversationId);
  run.controller.abort();
  for (const resolve of Array.from(run.approvals.values())) resolve({ decision: 'rejected' });
  run.approvals.clear();
  for (const resolve of Array.from(run.questions.values())) resolve(null);
  run.questions.clear();
}

function patchWorkspaceMessage(
  set: StoreSet,
  userId: string,
  conversationId: string,
  messageId: string,
  updater: (message: Message) => Message,
): void {
  set((state) => {
    const workspace = state.workspaces[userId];
    if (!workspace) return {};
    const next = updateMessage(workspace, conversationId, messageId, updater);
    if (next === workspace) return {};
    return { workspaces: { ...state.workspaces, [userId]: next } };
  });
}

// ── Memoria persistente por bot ─────────────────────────────────────────────

function rememberForAgent(
  set: StoreSet,
  get: StoreGet,
  userId: string,
  agentId: string,
  rawContent: string,
): MemoryWriteResult {
  const clean = rawContent.replace(/\s+/g, ' ').trim().slice(0, 500);
  if (!clean) return { ok: false, detail: 'El recuerdo está vacío.' };
  const workspace = get().workspaces[userId];
  const agent = workspace?.agents.find(
    (item) => item.id === agentId && item.kind !== 'group',
  );
  if (!workspace || !agent) {
    return { ok: false, detail: 'No se encontró el bot para guardar el recuerdo.' };
  }
  const memories = agent.memories ?? [];
  const lower = clean.toLocaleLowerCase('es');
  if (memories.some((memory) => memory.content.toLocaleLowerCase('es') === lower)) {
    return { ok: true, detail: `Ya lo tenía en mi memoria: «${clean}».`, memories };
  }
  const now = new Date().toISOString();
  const memory: AgentMemory = { id: generateId('mem'), content: clean, createdAt: now };
  const nextMemories = [...memories, memory].slice(-50);
  set((state) => {
    const current = state.workspaces[userId];
    if (!current) return {};
    return {
      workspaces: {
        ...state.workspaces,
        [userId]: {
          ...current,
          agents: current.agents.map((item) =>
            item.id === agentId && item.kind !== 'group'
              ? { ...item, memories: nextMemories, updatedAt: now }
              : item,
          ),
        },
      },
    };
  });
  return {
    ok: true,
    detail: `Guardado en mi memoria: «${clean}». Recuerdos guardados: ${nextMemories.length}.`,
    memories: nextMemories,
  };
}

function forgetForAgent(
  set: StoreSet,
  get: StoreGet,
  userId: string,
  agentId: string,
  rawQuery: string,
): MemoryWriteResult {
  const query = rawQuery.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!query) return { ok: false, detail: 'Indica qué recuerdo quieres olvidar.' };
  const workspace = get().workspaces[userId];
  const agent = workspace?.agents.find(
    (item) => item.id === agentId && item.kind !== 'group',
  );
  if (!workspace || !agent) {
    return { ok: false, detail: 'No se encontró el bot para actualizar su memoria.' };
  }
  const memories = agent.memories ?? [];
  const needle = query.toLocaleLowerCase('es');
  const removed = memories.filter((memory) => memory.content.toLocaleLowerCase('es').includes(needle));
  if (removed.length === 0) {
    return {
      ok: false,
      detail: `No encontré recuerdos que coincidan con «${query}».`,
      memories,
    };
  }
  const nextMemories = memories.filter(
    (memory) => !memory.content.toLocaleLowerCase('es').includes(needle),
  );
  const now = new Date().toISOString();
  set((state) => {
    const current = state.workspaces[userId];
    if (!current) return {};
    return {
      workspaces: {
        ...state.workspaces,
        [userId]: {
          ...current,
          agents: current.agents.map((item) =>
            item.id === agentId && item.kind !== 'group'
              ? { ...item, memories: nextMemories, updatedAt: now }
              : item,
          ),
        },
      },
    };
  });
  return {
    ok: true,
    detail: `Olvidé ${removed.length} ${removed.length === 1 ? 'recuerdo' : 'recuerdos'} que coincidía${removed.length === 1 ? '' : 'n'} con «${query}». Quedan ${nextMemories.length}.`,
    memories: nextMemories,
  };
}

// ── Orquestación del proveedor de chat ──────────────────────────────────────

interface GenerationParams {
  userId: string;
  conversationId: string;
  agent: Agent;
  history: Message[];
  prompt: string;
  assistantId: string;
  project?: ProjectRef | null;
  opencodeEnabled?: boolean;
  opencodeModel?: string | null;
  opencodeSessionId?: string | null;
  group?: { id?: string; name: string; memberIds: string[] } | null;
  groupRelayDepth?: number;
}

async function runTurn(
  set: StoreSet,
  get: StoreGet,
  params: GenerationParams,
  controller: AbortController,
  approvals: Map<string, (result: ToolDecisionResult) => void>,
  questions: Map<string, (answer: string | null) => void>,
): Promise<void> {
  const {
    userId,
    conversationId,
    agent,
    history,
    prompt,
    assistantId,
    project,
    opencodeEnabled,
    opencodeModel,
    opencodeSessionId,
    group,
    groupRelayDepth,
  } = params;
  const provider = getChatProvider('byok');
  const patchAssistant = (updater: (message: Message) => Message) =>
    patchWorkspaceMessage(set, userId, conversationId, assistantId, updater);

  // Agrupa los deltas de streaming en frames (~24 ms) para no re-renderizar y
  // serializar el espacio completo por cada token. El primero llega casi al
  // instante y los demás se acumulan; el contenido se vuelca antes de cerrar.
  let pendingDelta = '';
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  const flushPendingDelta = () => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (!pendingDelta) return;
    const chunk = pendingDelta;
    pendingDelta = '';
    if (controller.signal.aborted) return;
    patchAssistant((message) => ({ ...message, content: message.content + chunk }));
  };
  const queueDelta = (delta: string) => {
    if (controller.signal.aborted || !delta) return;
    pendingDelta += delta;
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flushPendingDelta();
    }, 24);
  };

  try {
    const agents = get().workspaces[userId]?.agents ?? [];
    const request: ChatRequest = {
      userId,
      agent,
      conversationId,
      prompt,
      messages: history,
      project: project ?? null,
      opencodeEnabled: opencodeEnabled !== false,
      opencodeModel: opencodeModel ?? null,
      opencodeShareMcp: get().workspaces[userId]?.opencodeShareMcp !== false,
      opencodeSessionId: opencodeSessionId ?? null,
      agents,
      skills: get().workspaces[userId]?.skills ?? [],
      fastMode: get().workspaces[userId]?.fastMode !== false,
      group: group ?? null,
      groupRelayDepth: groupRelayDepth ?? 0,
      delegationDepth: 0,
    };

    await provider.sendMessage(
      request,
      {
        onTextDelta(delta) {
          queueDelta(delta);
        },
        onToolCall(call) {
          if (call.requiresApproval && call.status === 'pending') {
            if (controller.signal.aborted) return Promise.resolve<ToolDecisionResponse>({ decision: 'rejected' });

            patchAssistant((message) => ({
              ...message,
              toolCalls: upsertToolCall(message.toolCalls, call),
            }));
            void notifyConnectors(
              get().workspaces[userId]?.connectors,
              'approval',
              `Cognisphere · ${agent.name}: aprobación pendiente — ${call.title}${call.target ? ` (${call.target})` : ''}. Abre la app para revisar y decidir.`,
            );

            return new Promise<ToolDecisionResponse>((resolve) => {
              const settle = (result: ToolDecisionResult) => {
                const decision = result.decision;
                approvals.delete(call.id);
                if (!controller.signal.aborted) {
                  patchAssistant((message) => ({
                    ...message,
                    toolCalls: (message.toolCalls ?? []).map((item) =>
                      item.id === call.id
                        ? {
                            ...item,
                            status:
                              decision === 'approved' ? ('running' as const) : ('rejected' as const),
                          }
                        : item,
                    ),
                  }));
                }
                resolve(result);
              };

              approvals.set(call.id, settle);
              if (controller.signal.aborted) settle({ decision: 'rejected' });
            });
          }

          patchAssistant((message) => ({
            ...message,
            toolCalls: upsertToolCall(message.toolCalls, call),
          }));
          return undefined;
        },
        onGroupMessage(delivery) {
          if (controller.signal.aborted) {
            return { delivered: false, detail: 'La generación fue cancelada.' };
          }
          return deliverAgentGroupMessage(set, get, {
            userId,
            groupId: delivery.groupId,
            groupName: delivery.groupName,
            senderAgentId: delivery.senderAgentId,
            senderName: delivery.senderName,
            message: delivery.message,
          });
        },
        onRemember(content) {
          if (controller.signal.aborted) {
            return { ok: false, detail: 'La generación fue cancelada.' };
          }
          return rememberForAgent(set, get, userId, agent.id, content);
        },
        onForgetMemory(query) {
          if (controller.signal.aborted) {
            return { ok: false, detail: 'La generación fue cancelada.' };
          }
          return forgetForAgent(set, get, userId, agent.id, query);
        },
        onAskPerson(question) {
          if (controller.signal.aborted) return null;
          return new Promise<string | null>((resolve) => {
            const settle = (answer: string | null) => {
              questions.delete(question.toolCallId);
              resolve(answer);
            };
            questions.set(question.toolCallId, settle);
            if (controller.signal.aborted) settle(null);
          });
        },
        onOpenCodeSession(sessionId) {
          if (!sessionId || controller.signal.aborted) return;
          set((state) => {
            const workspace = state.workspaces[userId];
            if (!workspace) return {};
            let changed = false;
            const conversations = workspace.conversations.map((conversation) => {
              if (
                conversation.id !== conversationId ||
                conversation.opencodeSessionId === sessionId
              ) {
                return conversation;
              }
              changed = true;
              return { ...conversation, opencodeSessionId: sessionId };
            });
            if (!changed) return {};
            return {
              workspaces: { ...state.workspaces, [userId]: { ...workspace, conversations } },
            };
          });
        },
      },
      controller.signal,
    );

    if (!controller.signal.aborted) {
      flushPendingDelta();
      patchAssistant((message) => ({
        ...message,
        status: 'done',
        toolCalls: expireOpenToolCalls(message.toolCalls),
      }));
      void notifyConnectors(
        get().workspaces[userId]?.connectors,
        'done',
        `Cognisphere · ${agent.name} terminó su respuesta.`,
      );
    }
  } catch (error) {
    const aborted = controller.signal.aborted || isAbortError(error);
    if (aborted) {
      pendingDelta = '';
      patchAssistant((message) => ({
        ...message,
        status: 'cancelled',
        toolCalls: expireOpenToolCalls(message.toolCalls),
      }));
    } else {
      flushPendingDelta();
      console.error('[Cognisphere] El proveedor de chat falló.', error);
      patchAssistant((message) => ({
        ...message,
        status: 'error',
        error: getErrorMessage(error) || 'No se pudo completar la respuesta.',
        toolCalls: expireOpenToolCalls(message.toolCalls),
      }));
    }
  } finally {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
  }
}

function cleanupRun(
  conversationId: string,
  run: ActiveRun,
  approvals: Map<string, (result: ToolDecisionResult) => void>,
  questions: Map<string, (answer: string | null) => void>,
): void {
  for (const resolve of Array.from(approvals.values())) resolve({ decision: 'rejected' });
  approvals.clear();
  for (const resolve of Array.from(questions.values())) resolve(null);
  questions.clear();
  if (activeRuns.get(conversationId) === run) activeRuns.delete(conversationId);
}

function startGeneration(set: StoreSet, get: StoreGet, params: GenerationParams): void {
  const { conversationId } = params;
  abortRun(conversationId);
  const controller = new AbortController();
  const approvals = new Map<string, (result: ToolDecisionResult) => void>();
  const questions = new Map<string, (answer: string | null) => void>();
  const run: ActiveRun = { controller, approvals, questions };
  activeRuns.set(conversationId, run);
  void (async () => {
    try {
      await runTurn(set, get, params, controller, approvals, questions);
    } finally {
      cleanupRun(conversationId, run, approvals, questions);
    }
  })();
}

interface GroupGenerationParams {
  userId: string;
  conversationId: string;
  group: Agent;
  targets: Agent[];
  prompt: string;
  groupRelayDepth?: number;
  /** Hilo al que pertenecen las respuestas de este turno (si es una respuesta). */
  threadRootId?: string;
  /** Si el turno lo originó otro bot enviando un mensaje al grupo. */
  incoming?: { messageId: string; senderName: string } | null;
}

interface AgentGroupDeliveryParams {
  userId: string;
  groupId: string;
  groupName: string;
  senderAgentId: string;
  senderName: string;
  message: string;
}

/** Devuelve los bots mencionados con `@Nombre` respetando límites de palabra. */
function findMentionedMembers(text: string, members: Agent[]): Agent[] {
  const normalized = text.toLocaleLowerCase('es');
  return members.filter((member) => {
    const name = member.name.trim().toLocaleLowerCase('es');
    if (!name) return false;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(
      `(^|[^\\p{L}\\p{N}_])@${escaped}(?=$|[^\\p{L}\\p{N}_])`,
      'iu',
    ).test(normalized);
  });
}

/**
 * Los miembros del grupo responden en paralelo. Todos reciben el mismo
 * historial previo al turno y cada uno actualiza su propio mensaje en cuanto
 * llega su primer token, sin esperar a que terminen los demás.
 */
function startGroupGeneration(set: StoreSet, get: StoreGet, params: GroupGenerationParams): void {
  const {
    userId,
    conversationId,
    group,
    targets,
    prompt,
    groupRelayDepth = 0,
    threadRootId,
    incoming = null,
  } = params;
  abortRun(conversationId);
  const controller = new AbortController();
  const approvals = new Map<string, (result: ToolDecisionResult) => void>();
  const questions = new Map<string, (answer: string | null) => void>();
  const run: ActiveRun = { controller, approvals, questions };
  activeRuns.set(conversationId, run);

  const workspace = get().workspaces[userId];
  const conversation = workspace?.conversations.find((item) => item.id === conversationId);
  if (!workspace || !conversation || targets.length === 0) {
    cleanupRun(conversationId, run, approvals, questions);
    return;
  }

  const history = [...conversation.messages];
  const now = new Date().toISOString();
  const pending = targets.map((target) => ({
    target,
    assistant: {
      id: generateId('msg'),
      role: 'assistant' as const,
      content: '',
      createdAt: now,
      status: 'streaming' as const,
      toolCalls: [],
      authorAgentId: target.id,
      ...(threadRootId ? { threadRootId } : {}),
    },
  }));

  set((state) => {
    const current = state.workspaces[userId];
    if (!current) return {};
    return {
      workspaces: {
        ...state.workspaces,
        [userId]: {
          ...current,
          conversations: current.conversations.map((item) =>
            item.id === conversationId
              ? {
                  ...item,
                  messages: [...item.messages, ...pending.map((entry) => entry.assistant)],
                  updatedAt: now,
                }
              : item,
          ),
        },
      },
    };
  });

  void (async () => {
    try {
      await Promise.all(
        pending.map(({ target, assistant }) => {
          let targetHistory = history;
          if (incoming) {
            const withoutIncoming = history.filter((message) => message.id !== incoming.messageId);
            targetHistory = [
              ...withoutIncoming,
              {
                id: `msg_group_relay_${assistant.id}`,
                role: 'user' as const,
                content:
                  `El bot «${incoming.senderName}» envió este mensaje al grupo: «${prompt}».\n\n` +
                  `Responde como ${target.name} a ese mensaje para el grupo.`,
                createdAt: now,
                status: 'done' as const,
              },
            ];
          }
          return runTurn(
            set,
            get,
            {
              userId,
              conversationId,
              agent: target,
              history: targetHistory,
              prompt,
              assistantId: assistant.id,
              project: workspace.project ?? null,
              opencodeEnabled: workspace.opencodeEnabled !== false,
              opencodeModel: workspace.opencodeModel ?? null,
              opencodeSessionId: null,
              group: { id: group.id, name: group.name, memberIds: group.memberIds ?? [] },
              groupRelayDepth,
            },
            controller,
            approvals,
            questions,
          );
        }),
      );
    } finally {
      cleanupRun(conversationId, run, approvals, questions);
      drainPendingGroupTurns(set, get, conversationId);
    }
  })();
}

function drainPendingGroupTurns(set: StoreSet, get: StoreGet, conversationId: string): void {
  const queue = pendingGroupTurns.get(conversationId);
  if (!queue || queue.length === 0) return;
  while (queue.length > 0) {
    if (activeRuns.has(conversationId)) return;
    const next = queue.shift()!;
    if (queue.length === 0) pendingGroupTurns.delete(conversationId);
    const workspace = get().workspaces[next.userId];
    if (!workspace) continue;
    const group = workspace.agents.find(
      (agent) => agent.id === next.groupId && agent.kind === 'group',
    );
    const conversation = workspace.conversations.find((item) => item.id === conversationId);
    if (!group || !conversation) continue;
    const botAgents = workspace.agents.filter((agent) => agent.kind !== 'group');
    const targets = (group.memberIds ?? [])
      .map((id) => botAgents.find((agent) => agent.id === id))
      .filter((agent): agent is Agent => Boolean(agent))
      .filter((agent) => agent.id !== next.senderAgentId);
    if (targets.length === 0) continue;
    startGroupGeneration(set, get, {
      userId: next.userId,
      conversationId,
      group,
      targets,
      prompt: next.prompt,
      groupRelayDepth: 1,
      incoming: { messageId: next.messageId, senderName: next.senderName },
    });
    return;
  }
}

/**
 * Publica un mensaje de un bot en un grupo local. El mensaje se añade al chat
 * del grupo y, si el grupo está libre, sus miembros responden en paralelo.
 */
function deliverAgentGroupMessage(
  set: StoreSet,
  get: StoreGet,
  params: AgentGroupDeliveryParams,
): GroupMessageResult {
  const clean = params.message.trim();
  if (!clean) return { delivered: false, detail: 'El mensaje para el grupo está vacío.' };
  const workspace = get().workspaces[params.userId];
  if (!workspace) return { delivered: false, detail: 'No se encontró el espacio local.' };
  const group =
    workspace.agents.find(
      (agent) => agent.id === params.groupId && agent.kind === 'group',
    ) ??
    workspace.agents.find(
      (agent) =>
        agent.kind === 'group' &&
        agent.name.toLocaleLowerCase('es') === params.groupName.toLocaleLowerCase('es'),
    );
  if (!group) {
    return {
      delivered: false,
      detail: `No existe el grupo «${params.groupName}» en este espacio local.`,
    };
  }

  let nextWorkspace = withActiveConversation(workspace, group.id);
  const conversationId = nextWorkspace.activeConversationByAgent[group.id];
  if (!conversationId) {
    return { delivered: false, detail: 'No se pudo abrir una conversación para el grupo.' };
  }
  const conversation = nextWorkspace.conversations.find((item) => item.id === conversationId);
  if (!conversation) {
    return { delivered: false, detail: 'No se encontró la conversación del grupo.' };
  }

  const now = new Date().toISOString();
  const incomingMessage: Message = {
    id: generateId('msg'),
    role: 'assistant',
    content: clean.slice(0, LIMITS.message),
    createdAt: now,
    status: 'done',
    authorAgentId: params.senderAgentId,
  };
  const wasBusy = activeRuns.has(conversationId);
  const updatedConversation: Conversation = {
    ...conversation,
    projectPath: conversation.projectPath ?? (workspace.project?.path ?? null),
    title:
      conversation.messages.length === 0
        ? makeConversationTitle(incomingMessage.content)
        : conversation.title,
    messages: [...conversation.messages, incomingMessage],
    updatedAt: now,
  };
  nextWorkspace = {
    ...nextWorkspace,
    conversations: nextWorkspace.conversations.map((item) =>
      item.id === conversationId ? updatedConversation : item,
    ),
  };
  set((state) => ({
    workspaces: { ...state.workspaces, [params.userId]: nextWorkspace },
  }));

  const botAgents = nextWorkspace.agents.filter((agent) => agent.kind !== 'group');
  const targets = (group.memberIds ?? [])
    .map((id) => botAgents.find((agent) => agent.id === id))
    .filter((agent): agent is Agent => Boolean(agent))
    .filter((agent) => agent.id !== params.senderAgentId);

  if (targets.length === 0) {
    return {
      delivered: true,
      detail: `Mensaje publicado en el grupo «${group.name}». No hay otros bots en el grupo para responder.`,
      conversationId,
    };
  }
  if (wasBusy) {
    const queue = pendingGroupTurns.get(conversationId) ?? [];
    if (queue.length >= 12) {
      return {
        delivered: true,
        detail: `Mensaje publicado en el grupo «${group.name}». La cola de turnos del grupo está llena; quedará visible para el siguiente turno manual.`,
        conversationId,
      };
    }
    queue.push({
      userId: params.userId,
      groupId: group.id,
      senderAgentId: params.senderAgentId,
      senderName: params.senderName,
      messageId: incomingMessage.id,
      prompt: incomingMessage.content,
    });
    pendingGroupTurns.set(conversationId, queue);
    return {
      delivered: true,
      detail: `Mensaje publicado en el grupo «${group.name}». El grupo está respondiendo ahora mismo; los bots lo responderán automáticamente en cuanto termine el turno actual.`,
      conversationId,
    };
  }

  startGroupGeneration(set, get, {
    userId: params.userId,
    conversationId,
    group,
    targets,
    prompt: incomingMessage.content,
    groupRelayDepth: 1,
    incoming: { messageId: incomingMessage.id, senderName: params.senderName },
  });

  return {
    delivered: true,
    detail: `Mensaje publicado en el grupo «${group.name}». ${targets.length} ${
      targets.length === 1 ? 'bot del grupo está respondiendo' : 'bots del grupo están respondiendo'
    } allí en paralelo.`,
    conversationId,
  };
}

/**
 * Encola un mensaje para un agente concreto (chat normal o rutina) sin cambiar
 * el agente activo de la interfaz. Devuelve true si la generación arrancó.
 */
function dispatchMessage(
  set: StoreSet,
  get: StoreGet,
  userId: string,
  agentId: string,
  rawText: string,
  options?: { replyToId?: string | null },
): boolean {

  const text = rawText.trim();
  if (!text) return false;
  const state = get();
  const workspace = state.workspaces[userId];
  if (!workspace) return false;
  const agent = workspace.agents.find((item) => item.id === agentId);
  if (!agent) return false;

  let nextWorkspace = withActiveConversation(workspace, agentId);
  const conversationId = nextWorkspace.activeConversationByAgent[agentId];
  if (!conversationId) return false;
  const conversation = nextWorkspace.conversations.find(
    (item) => item.id === conversationId,
  );
  if (!conversation) return false;

  if (
    conversation.messages.some((message) => message.status === 'streaming') ||
    activeRuns.has(conversationId)
  ) {
    return false;
  }

  const now = new Date().toISOString();
  const replyTarget = options?.replyToId
    ? conversation.messages.find((message) => message.id === options.replyToId)
    : undefined;
  const userMessage: Message = {
    id: generateId('msg'),
    role: 'user',
    content: text.slice(0, LIMITS.message),
    createdAt: now,
    status: 'done',
    ...(replyTarget
      ? {
          replyToId: replyTarget.id,
          threadRootId: replyTarget.threadRootId ?? replyTarget.id,
        }
      : {}),
  };

  // Chat grupal: responden los bots del grupo (todos o los mencionados con @).
  if (agent.kind === 'group') {
    const botAgents = workspace.agents.filter((item) => item.kind !== 'group');
    const members = (agent.memberIds ?? [])
      .map((id) => botAgents.find((item) => item.id === id))
      .filter((item): item is Agent => Boolean(item));
    const baseConversation: Conversation = {
      ...conversation,
      projectPath: conversation.projectPath ?? (workspace.project?.path ?? null),
      title:
        conversation.messages.length === 0
          ? makeConversationTitle(userMessage.content)
          : conversation.title,
      messages: [...conversation.messages, userMessage],
      updatedAt: now,
    };
    if (members.length === 0) {
      const errorMessage: Message = {
        id: generateId('msg'),
        role: 'assistant',
        content: '',
        createdAt: now,
        status: 'error',
        error: 'Este grupo no tiene bots disponibles. Añade algún bot al grupo para empezar.',
        toolCalls: [],
      };
      baseConversation.messages = [...baseConversation.messages, errorMessage];
      nextWorkspace = {
        ...nextWorkspace,
        conversations: nextWorkspace.conversations.map((item) =>
          item.id === conversationId ? baseConversation : item,
        ),
        activeConversationByAgent: {
          ...nextWorkspace.activeConversationByAgent,
          [agentId]: conversationId,
        },
      };
      set((current) => ({ workspaces: { ...current.workspaces, [userId]: nextWorkspace } }));
      return true;
    }
    const mentionsEveryone =
      /(^|[^\p{L}\p{N}_])@(everyone|todos|all)(?=$|[^\p{L}\p{N}_])/iu.test(
        userMessage.content,
      );
    const mentioned = mentionsEveryone
      ? []
      : findMentionedMembers(userMessage.content, members);
    const replyAuthorId =
      replyTarget?.role === 'assistant' && replyTarget.authorAgentId
        ? replyTarget.authorAgentId
        : null;
    const replyAuthorIsMember =
      replyAuthorId !== null && members.some((member) => member.id === replyAuthorId);
    const targets = mentionsEveryone
      ? members
      : mentioned.length > 0
        ? mentioned
        : replyAuthorIsMember && replyAuthorId
          ? members.filter((member) => member.id === replyAuthorId)
          : members;
    nextWorkspace = {
      ...nextWorkspace,
      conversations: nextWorkspace.conversations.map((item) =>
        item.id === conversationId ? baseConversation : item,
      ),
      activeConversationByAgent: {
        ...nextWorkspace.activeConversationByAgent,
        [agentId]: conversationId,
      },
    };
    set((current) => ({ workspaces: { ...current.workspaces, [userId]: nextWorkspace } }));
    startGroupGeneration(set, get, {
      userId,
      conversationId,
      group: agent,
      targets,
      prompt: userMessage.content,
      ...(userMessage.threadRootId ? { threadRootId: userMessage.threadRootId } : {}),
    });
    return true;
  }

  const assistantMessage: Message = {
    id: generateId('msg'),
    role: 'assistant',
    content: '',
    createdAt: now,
    status: 'streaming',
    toolCalls: [],
    ...(userMessage.threadRootId ? { threadRootId: userMessage.threadRootId } : {}),
  };
  const history = [...conversation.messages, userMessage];
  const updatedConversation: Conversation = {
    ...conversation,
    projectPath: conversation.projectPath ?? (workspace.project?.path ?? null),
    title:
      conversation.messages.length === 0
        ? makeConversationTitle(userMessage.content)
        : conversation.title,
    messages: [...conversation.messages, userMessage, assistantMessage],
    updatedAt: now,
  };

  nextWorkspace = {
    ...nextWorkspace,
    conversations: nextWorkspace.conversations.map((item) =>
      item.id === conversationId ? updatedConversation : item,
    ),
    activeConversationByAgent: {
      ...nextWorkspace.activeConversationByAgent,
      [agentId]: conversationId,
    },
  };

  set((current) => ({ workspaces: { ...current.workspaces, [userId]: nextWorkspace } }));

  startGeneration(set, get, {
    userId,
    conversationId,
    agent,
    history,
    prompt: userMessage.content,
    assistantId: assistantMessage.id,
    project: nextWorkspace.project ?? null,
    opencodeEnabled: nextWorkspace.opencodeEnabled !== false,
    opencodeModel: nextWorkspace.opencodeModel ?? null,
    opencodeSessionId: conversation.opencodeSessionId ?? null,
  });
  return true;
}

// ── Rehidratación defensiva ─────────────────────────────────────────────────

function normalizeMemories(input: unknown): AgentMemory[] {
  if (!Array.isArray(input)) return [];
  const now = new Date().toISOString();
  return input
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      id:
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 120)
          : generateId('mem'),
      content:
        typeof item.content === 'string' ? item.content.replace(/\s+/g, ' ').trim().slice(0, 500) : '',
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : now,
      ...(typeof item.updatedAt === 'string' ? { updatedAt: item.updatedAt } : {}),
    }))
    .filter((memory) => memory.content.length > 0)
    .slice(-50);
}

function normalizeAgent(raw: Agent, index = 0): Agent {
  const seed = typeof raw.id === 'string' && raw.id ? raw.id : `${raw.name ?? 'agent'}:${index}`;
  const kind = raw.kind === 'group' ? 'group' : 'bot';
  return {
    id: raw.id,
    name: raw.name,
    description: typeof raw.description === 'string' ? raw.description : '',
    systemPrompt: typeof raw.systemPrompt === 'string' ? raw.systemPrompt : '',
    color: raw.color ?? 'sand',
    avatar: isBotAvatarVariantId(raw.avatar) ? raw.avatar : pickBotAvatarForSeed(seed).id,
    kind,
    memberIds:
      kind === 'group'
        ? Array.isArray(raw.memberIds)
          ? raw.memberIds.filter((id): id is string => typeof id === 'string')
          : []
        : undefined,
    memories: kind === 'group' ? undefined : normalizeMemories(raw.memories),
    skillIds:
      kind !== 'group' && Array.isArray(raw.skillIds)
        ? Array.from(
            new Set(raw.skillIds.filter((id): id is string => typeof id === 'string')),
          )
        : undefined,
    pinned: kind !== 'group' && raw.pinned === true,
    hidden: kind !== 'group' && raw.hidden === true,
    silentTools:
      kind !== 'group' && typeof raw.silentTools === 'boolean' ? raw.silentTools : undefined,
    autonomy:
      kind !== 'group' && raw.autonomy !== undefined
        ? normalizeAutonomy(raw.autonomy)
        : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

const MAX_SKILLS = 30;
const MAX_ROUTINES = 30;

function normalizeSkillTools(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return Array.from(
    new Set(
      input
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim().slice(0, 80))
        .filter((item) => item.length > 0),
    ),
  ).slice(0, 30);
}

function normalizeSkills(input: unknown): Skill[] {
  if (!Array.isArray(input)) return [];
  const now = new Date().toISOString();
  return input
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      id:
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 120)
          : generateId('skill'),
      name: typeof item.name === 'string' ? item.name.trim().slice(0, 60) : '',
      description:
        typeof item.description === 'string' ? item.description.trim().slice(0, 240) : '',
      instructions:
        typeof item.instructions === 'string' ? item.instructions.trim().slice(0, 6000) : '',
      toolNames: normalizeSkillTools(item.toolNames),
      enabled: item.enabled !== false,
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : now,
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : now,
    }))
    .filter((skill) => skill.name.length >= 2 && skill.instructions.length > 0)
    .slice(0, MAX_SKILLS);
}

function normalizeRoutines(input: unknown, agentIds: Set<string>): Routine[] {
  if (!Array.isArray(input)) return [];
  const now = new Date().toISOString();
  return input
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const interval = Number(item.intervalMinutes);
      return {
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id.trim().slice(0, 120)
            : generateId('routine'),
        name: typeof item.name === 'string' ? item.name.trim().slice(0, 60) : '',
        agentId: typeof item.agentId === 'string' ? item.agentId : '',
        prompt: typeof item.prompt === 'string' ? item.prompt.trim().slice(0, LIMITS.message) : '',
        intervalMinutes: Number.isFinite(interval)
          ? Math.min(10080, Math.max(15, Math.round(interval)))
          : 60,
        enabled: item.enabled !== false,
        lastRunAt:
          typeof item.lastRunAt === 'string' && item.lastRunAt.length > 0 ? item.lastRunAt : null,
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : now,
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : now,
      };
    })
    .filter(
      (routine) =>
        routine.name.length >= 2 &&
        routine.prompt.length > 0 &&
        agentIds.has(routine.agentId),
    )
    .slice(0, MAX_ROUTINES);
}

function sanitizeWorkspaces(input: unknown): Record<string, UserWorkspace> {
  if (!input || typeof input !== 'object') return {};
  const result: Record<string, UserWorkspace> = {};

  for (const [userId, rawWorkspace] of Object.entries(input as Record<string, unknown>)) {
    if (!rawWorkspace || typeof rawWorkspace !== 'object') continue;
    const raw = rawWorkspace as Partial<UserWorkspace>;
    const rawAgents = Array.isArray(raw.agents) ? (raw.agents as Agent[]) : [];
    const agents = rawAgents
      .filter(
        (agent) =>
          agent &&
          typeof agent.id === 'string' &&
          typeof agent.name === 'string' &&
          typeof agent.systemPrompt === 'string',
      )
      .map((agent, index) => normalizeAgent(agent, index));
    const botIds = new Set(
      agents.filter((agent) => agent.kind !== 'group').map((agent) => agent.id),
    );
    for (const agent of agents) {
      if (agent.kind === 'group') {
        agent.memberIds = Array.from(new Set((agent.memberIds ?? []).filter((id) => botIds.has(id))));
      }
    }
    const agentIds = new Set(agents.map((agent) => agent.id));

    const conversations = (Array.isArray(raw.conversations) ? (raw.conversations as Conversation[]) : [])
      .filter((conversation) => conversation && agentIds.has(conversation.agentId))
      .map((conversation) => ({
        ...conversation,
        title: conversation.title || 'Nuevo chat',
        opencodeSessionId:
          typeof conversation.opencodeSessionId === 'string' &&
          conversation.opencodeSessionId.trim().length > 0 &&
          conversation.opencodeSessionId.length <= 128
            ? conversation.opencodeSessionId.trim()
            : undefined,
        messages: (Array.isArray(conversation.messages) ? conversation.messages : []).map(
          (message): Message => {
            if (message.status === 'streaming') {
              return {
                ...message,
                status: 'cancelled',
                toolCalls: expireOpenToolCalls(message.toolCalls),
              };
            }
            return {
              ...message,
              toolCalls: expireOpenToolCalls(message.toolCalls),
            };
          },
        ),
      }));

    const conversationIds = new Set(conversations.map((conversation) => conversation.id));
    const activeConversationByAgent: Record<string, string | undefined> = {};
    if (raw.activeConversationByAgent && typeof raw.activeConversationByAgent === 'object') {
      for (const [agentId, conversationId] of Object.entries(raw.activeConversationByAgent)) {
        if (
          agentIds.has(agentId) &&
          typeof conversationId === 'string' &&
          conversationIds.has(conversationId)
        ) {
          activeConversationByAgent[agentId] = conversationId;
        }
      }
    }

    const activeAgentId =
      typeof raw.activeAgentId === 'string' && agentIds.has(raw.activeAgentId)
        ? raw.activeAgentId
        : (agents[0]?.id ?? null);

    const activeProject =
      normalizeProjectRef(raw.project) ??
      normalizeProjectRef(
        Array.isArray(raw.projects)
          ? raw.projects.find(
              (item) =>
                item &&
                typeof item === 'object' &&
                (item as Partial<ProjectRef>).path === raw.activeProjectPath,
            )
          : null,
      );
    const projects = normalizeProjects(raw.projects, activeProject);

    result[userId] = {
      initialized: raw.initialized !== false,
      agents,
      conversations: conversations.map((conversation) => ({
        ...conversation,
        projectPath: conversation.projectPath ?? activeProject?.path ?? null,
      })),
      activeAgentId,
      activeConversationByAgent,
      project: activeProject,
      projects,
      activeProjectPath: activeProject?.path ?? null,
      opencodeEnabled: raw.opencodeEnabled !== false,
      opencodeShareMcp: raw.opencodeShareMcp !== false,
      opencodeModel:
        typeof raw.opencodeModel === 'string' &&
        raw.opencodeModel.trim().length > 0 &&
        raw.opencodeModel.length <= 180 &&
        !/[\r\n\t]/.test(raw.opencodeModel)
          ? raw.opencodeModel.trim()
          : undefined,
      fastMode: raw.fastMode !== false,
      silentTools: raw.silentTools === true,
      language: normalizeLanguage(raw.language),
      onboardingCompleted: raw.onboardingCompleted !== false,
      connectors: Array.isArray(raw.connectors)
        ? (raw.connectors
            .map((item) => normalizeConnector(item))
            .filter((item): item is ConnectorConfig => item !== null)
            .slice(0, MAX_CONNECTORS))
        : [],
      skills: normalizeSkills(raw.skills),
      routines: normalizeRoutines(
        raw.routines,
        new Set(agents.filter((agent) => agent.kind !== 'group').map((agent) => agent.id)),
      ),
    };
  }

  return result;
}

// ── Store ───────────────────────────────────────────────────────────────────

export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set, get) => ({
      workspaces: {},
      hydrated: false,
      setHydrated: (hydrated) => set({ hydrated }),

      ensureWorkspace: (userId) => {
        if (!userId) return;
        if (get().workspaces[userId]) return;
        set((state) => ({
          workspaces: {
            ...state.workspaces,
            [userId]: createStarterWorkspace(),
          },
        }));
      },

      createAgent: (userId, draft) => {
        const workspace = get().workspaces[userId];
        if (!workspace) return null;
        const name = draft.name.trim().slice(0, LIMITS.agentName);
        if (!name) return null;
        const normalizedName = name.toLocaleLowerCase('es');
        if (
          workspace.agents.some(
            (agent) =>
              agent.kind !== 'group' &&
              agent.name.trim().toLocaleLowerCase('es') === normalizedName,
          )
        ) {
          return null;
        }
        const now = new Date().toISOString();
        const avatar = isBotAvatarVariantId(draft.avatar)
          ? draft.avatar
          : pickUnusedBotAvatar(
              workspace.agents.map((item) => item.avatar),
              `${name}:${workspace.agents.length}`,
            ).id;
        const knownSkills = new Set((workspace.skills ?? []).map((skill) => skill.id));
        const skillIds = Array.from(
          new Set((draft.skillIds ?? []).filter((id) => knownSkills.has(id))),
        );
        const agent: Agent = {
          id: generateId('agent'),
          name,
          description: draft.description.trim().slice(0, LIMITS.agentDescription),
          systemPrompt: draft.systemPrompt.trim().slice(0, LIMITS.agentSystemPrompt),
          color: draft.color ?? 'sand',
          avatar,
          kind: 'bot',
          skillIds,
          ...(draft.silentTools !== undefined ? { silentTools: draft.silentTools } : {}),
          ...(draft.autonomy !== undefined ? { autonomy: normalizeAutonomy(draft.autonomy) } : {}),
          pinned: false,
          hidden: false,
          createdAt: now,
          updatedAt: now,
        };
        const conversation = createConversation(agent.id, now, workspace.project?.path ?? null);
        set((state) => {
          const current = state.workspaces[userId];
          if (!current) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...current,
                agents: [...current.agents, agent],
                conversations: [conversation, ...current.conversations],
                activeAgentId: agent.id,
                activeConversationByAgent: {
                  ...current.activeConversationByAgent,
                  [agent.id]: conversation.id,
                },
              },
            },
          };
        });
        return agent.id;
      },

      updateAgent: (userId, agentId, draft) => {
        const name = draft.name.trim().slice(0, LIMITS.agentName);
        if (!name) return;
        const existingWorkspace = get().workspaces[userId];
        if (!existingWorkspace) return;
        const normalizedName = name.toLocaleLowerCase('es');
        if (
          existingWorkspace.agents.some(
            (agent) =>
              agent.id !== agentId &&
              agent.kind !== 'group' &&
              agent.name.trim().toLocaleLowerCase('es') === normalizedName,
          )
        ) {
          return;
        }
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          const now = new Date().toISOString();
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...workspace,
                agents: workspace.agents.map((agent) =>
                  agent.id === agentId && agent.kind !== 'group'
                    ? {
                        ...agent,
                        name,
                        description: draft.description.trim().slice(0, LIMITS.agentDescription),
                        systemPrompt: draft.systemPrompt
                          .trim()
                          .slice(0, LIMITS.agentSystemPrompt),
                        color: draft.color ?? agent.color,
                        avatar: isBotAvatarVariantId(draft.avatar)
                          ? draft.avatar
                          : agent.avatar,
                        ...(draft.skillIds !== undefined
                          ? {
                              skillIds: Array.from(
                                new Set(
                                  draft.skillIds.filter((id) =>
                                    (workspace.skills ?? []).some((skill) => skill.id === id),
                                  ),
                                ),
                              ),
                            }
                          : {}),
                        silentTools: draft.silentTools,
                        autonomy:
                          draft.autonomy !== undefined
                            ? normalizeAutonomy(draft.autonomy)
                            : undefined,
                        updatedAt: now,
                      }
                    : agent,
                ),
              },
            },
          };
        });
      },

      duplicateAgent: (userId, agentId) => {
        const workspace = get().workspaces[userId];
        if (!workspace) return null;
        const source = workspace.agents.find(
          (agent) => agent.id === agentId && agent.kind !== 'group',
        );
        if (!source) return null;
        const takenNames = new Set(
          workspace.agents
            .filter((agent) => agent.kind !== 'group')
            .map((agent) => agent.name.trim().toLocaleLowerCase('es')),
        );
        let name = `${source.name} (copia)`.slice(0, LIMITS.agentName);
        let counter = 2;
        while (takenNames.has(name.toLocaleLowerCase('es'))) {
          const suffix = ` (copia ${counter})`;
          name = `${source.name.slice(0, LIMITS.agentName - suffix.length)}${suffix}`;
          counter += 1;
        }
        const now = new Date().toISOString();
        const copy: Agent = {
          id: generateId('agent'),
          name,
          description: source.description,
          systemPrompt: source.systemPrompt,
          color: source.color,
          avatar: source.avatar,
          kind: 'bot',
          // La copia hereda permisos de habilidades, no memoria aprendida ni historial.
          skillIds: source.skillIds ? [...source.skillIds] : undefined,
          ...(source.silentTools !== undefined ? { silentTools: source.silentTools } : {}),
          ...(source.autonomy !== undefined ? { autonomy: source.autonomy } : {}),
          memories: [],
          pinned: false,
          hidden: false,
          createdAt: now,
          updatedAt: now,
        };
        const conversation = createConversation(copy.id, now, workspace.project?.path ?? null);
        set((state) => {
          const current = state.workspaces[userId];
          if (!current) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...current,
                agents: [...current.agents, copy],
                conversations: [conversation, ...current.conversations],
                activeAgentId: copy.id,
                activeConversationByAgent: {
                  ...current.activeConversationByAgent,
                  [copy.id]: conversation.id,
                },
              },
            },
          };
        });
        return copy.id;
      },

      setAgentPinned: (userId, agentId, pinned) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...workspace,
                agents: workspace.agents.map((agent) =>
                  agent.id === agentId && agent.kind !== 'group'
                    ? { ...agent, pinned, updatedAt: new Date().toISOString() }
                    : agent,
                ),
              },
            },
          };
        });
      },

      setAgentHidden: (userId, agentId, hidden) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...workspace,
                agents: workspace.agents.map((agent) =>
                  agent.id === agentId && agent.kind !== 'group'
                    ? { ...agent, hidden, updatedAt: new Date().toISOString() }
                    : agent,
                ),
              },
            },
          };
        });
      },

      createGroup: (userId, draft) => {
        const workspace = get().workspaces[userId];
        if (!workspace) return null;
        const name = draft.name.trim().slice(0, LIMITS.agentName);
        if (name.length < 2) return null;
        const normalizedName = name.toLocaleLowerCase('es');
        if (
          workspace.agents.some(
            (agent) =>
              agent.kind === 'group' &&
              agent.name.trim().toLocaleLowerCase('es') === normalizedName,
          )
        ) {
          return null;
        }
        const botIds = new Set(
          workspace.agents.filter((agent) => agent.kind !== 'group').map((agent) => agent.id),
        );
        const memberIds = Array.from(new Set(draft.memberIds.filter((id) => botIds.has(id)))).slice(
          0,
          8,
        );
        if (memberIds.length === 0) return null;
        const now = new Date().toISOString();
        const avatar = isBotAvatarVariantId(draft.avatar)
          ? draft.avatar
          : pickUnusedBotAvatar(
              workspace.agents.map((agent) => agent.avatar),
              `grupo:${name}:${workspace.agents.length}`,
            ).id;
        const group: Agent = {
          id: generateId('group'),
          name,
          description: draft.description.trim().slice(0, LIMITS.agentDescription),
          systemPrompt: '',
          color: 'sand',
          avatar,
          kind: 'group',
          memberIds,
          createdAt: now,
          updatedAt: now,
        };
        const conversation = createConversation(group.id, now, workspace.project?.path ?? null);
        set((state) => {
          const current = state.workspaces[userId];
          if (!current) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...current,
                agents: [...current.agents, group],
                conversations: [conversation, ...current.conversations],
                activeAgentId: group.id,
                activeConversationByAgent: {
                  ...current.activeConversationByAgent,
                  [group.id]: conversation.id,
                },
              },
            },
          };
        });
        return group.id;
      },

      updateGroup: (userId, groupId, draft) => {
        const name = draft.name.trim().slice(0, LIMITS.agentName);
        if (name.length < 2) return;
        const existingWorkspace = get().workspaces[userId];
        if (!existingWorkspace) return;
        const normalizedName = name.toLocaleLowerCase('es');
        if (
          existingWorkspace.agents.some(
            (agent) =>
              agent.id !== groupId &&
              agent.kind === 'group' &&
              agent.name.trim().toLocaleLowerCase('es') === normalizedName,
          )
        ) {
          return;
        }
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          const existing = workspace.agents.find(
            (agent) => agent.id === groupId && agent.kind === 'group',
          );
          if (!existing) return {};
          const botIds = new Set(
            workspace.agents.filter((agent) => agent.kind !== 'group').map((agent) => agent.id),
          );
          const memberIds = Array.from(new Set(draft.memberIds.filter((id) => botIds.has(id)))).slice(
            0,
            8,
          );
          const now = new Date().toISOString();
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...workspace,
                agents: workspace.agents.map((agent) =>
                  agent.id === groupId
                    ? {
                        ...agent,
                        name,
                        description: draft.description.trim().slice(0, LIMITS.agentDescription),
                        avatar: isBotAvatarVariantId(draft.avatar) ? draft.avatar : agent.avatar,
                        memberIds: memberIds.length > 0 ? memberIds : agent.memberIds ?? [],
                        updatedAt: now,
                      }
                    : agent,
                ),
              },
            },
          };
        });
      },

      setAgentAvatar: (userId, agentId, avatarId) => {
        if (!isBotAvatarVariantId(avatarId)) return;
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          const agent = workspace.agents.find((item) => item.id === agentId);
          if (!agent || agent.avatar === avatarId) return {};
          const now = new Date().toISOString();
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...workspace,
                agents: workspace.agents.map((item) =>
                  item.id === agentId ? { ...item, avatar: avatarId, updatedAt: now } : item,
                ),
              },
            },
          };
        });
      },

      deleteAgentMemory: (userId, agentId, memoryId) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          const agent = workspace.agents.find(
            (item) => item.id === agentId && item.kind !== 'group',
          );
          if (!agent?.memories?.some((memory) => memory.id === memoryId)) return {};
          const now = new Date().toISOString();
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...workspace,
                agents: workspace.agents.map((item) =>
                  item.id === agentId && item.kind !== 'group'
                    ? {
                        ...item,
                        memories: (item.memories ?? []).filter((memory) => memory.id !== memoryId),
                        updatedAt: now,
                      }
                    : item,
                ),
              },
            },
          };
        });
      },

      createSkill: (userId, draft) => {
        const workspace = get().workspaces[userId];
        if (!workspace) return null;
        const name = draft.name.trim().slice(0, 60);
        const instructions = draft.instructions.trim().slice(0, 6000);
        if (name.length < 2 || !instructions) return null;
        const skills = workspace.skills ?? [];
        if (skills.length >= MAX_SKILLS) return null;
        const normalizedName = name.toLocaleLowerCase('es');
        if (skills.some((skill) => skill.name.toLocaleLowerCase('es') === normalizedName)) {
          return null;
        }
        const now = new Date().toISOString();
        const skill: Skill = {
          id: generateId('skill'),
          name,
          description: draft.description.trim().slice(0, 240),
          instructions,
          toolNames: normalizeSkillTools(draft.toolNames),
          enabled: draft.enabled !== false,
          createdAt: now,
          updatedAt: now,
        };
        set((state) => {
          const current = state.workspaces[userId];
          if (!current) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: { ...current, skills: [...(current.skills ?? []), skill] },
            },
          };
        });
        return skill.id;
      },

      updateSkill: (userId, skillId, draft) => {
        const workspace = get().workspaces[userId];
        if (!workspace) return;
        const name = draft.name.trim().slice(0, 60);
        const instructions = draft.instructions.trim().slice(0, 6000);
        if (name.length < 2 || !instructions) return;
        const normalizedName = name.toLocaleLowerCase('es');
        if (
          (workspace.skills ?? []).some(
            (skill) =>
              skill.id !== skillId && skill.name.toLocaleLowerCase('es') === normalizedName,
          )
        ) {
          return;
        }
        const now = new Date().toISOString();
        set((state) => {
          const current = state.workspaces[userId];
          if (!current) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...current,
                skills: (current.skills ?? []).map((skill) =>
                  skill.id === skillId
                    ? {
                        ...skill,
                        name,
                        description: draft.description.trim().slice(0, 240),
                        instructions,
                        toolNames:
                          draft.toolNames !== undefined
                            ? normalizeSkillTools(draft.toolNames)
                            : skill.toolNames ?? [],
                        enabled: draft.enabled ?? skill.enabled,
                        updatedAt: now,
                      }
                    : skill,
                ),
              },
            },
          };
        });
      },

      setSkillEnabled: (userId, skillId, enabled) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...workspace,
                skills: (workspace.skills ?? []).map((skill) =>
                  skill.id === skillId
                    ? { ...skill, enabled, updatedAt: new Date().toISOString() }
                    : skill,
                ),
              },
            },
          };
        });
      },

      deleteSkill: (userId, skillId) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...workspace,
                skills: (workspace.skills ?? []).filter((skill) => skill.id !== skillId),
                agents: workspace.agents.map((agent) =>
                  agent.kind !== 'group' && agent.skillIds?.includes(skillId)
                    ? { ...agent, skillIds: agent.skillIds.filter((id) => id !== skillId) }
                    : agent,
                ),
              },
            },
          };
        });
      },

      createRoutine: (userId, draft) => {
        const workspace = get().workspaces[userId];
        if (!workspace) return null;
        const name = draft.name.trim().slice(0, 60);
        const prompt = draft.prompt.trim().slice(0, LIMITS.message);
        const intervalMinutes = Math.min(
          10080,
          Math.max(15, Math.round(Number(draft.intervalMinutes) || 60)),
        );
        if (name.length < 2 || !prompt) return null;
        const agent = workspace.agents.find(
          (item) => item.id === draft.agentId && item.kind !== 'group',
        );
        if (!agent) return null;
        const routines = workspace.routines ?? [];
        if (routines.length >= MAX_ROUTINES) return null;
        if (
          routines.some(
            (routine) =>
              routine.agentId === agent.id &&
              routine.name.toLocaleLowerCase('es') === name.toLocaleLowerCase('es'),
          )
        ) {
          return null;
        }
        const now = new Date().toISOString();
        const routine: Routine = {
          id: generateId('routine'),
          name,
          agentId: agent.id,
          prompt,
          intervalMinutes,
          enabled: draft.enabled !== false,
          lastRunAt: null,
          createdAt: now,
          updatedAt: now,
        };
        set((state) => {
          const current = state.workspaces[userId];
          if (!current) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: { ...current, routines: [...(current.routines ?? []), routine] },
            },
          };
        });
        return routine.id;
      },

      updateRoutine: (userId, routineId, draft) => {
        const workspace = get().workspaces[userId];
        if (!workspace) return;
        const name = draft.name.trim().slice(0, 60);
        const prompt = draft.prompt.trim().slice(0, LIMITS.message);
        const intervalMinutes = Math.min(
          10080,
          Math.max(15, Math.round(Number(draft.intervalMinutes) || 60)),
        );
        if (name.length < 2 || !prompt) return;
        const agent = workspace.agents.find(
          (item) => item.id === draft.agentId && item.kind !== 'group',
        );
        if (!agent) return;
        if (
          (workspace.routines ?? []).some(
            (routine) =>
              routine.id !== routineId &&
              routine.agentId === agent.id &&
              routine.name.toLocaleLowerCase('es') === name.toLocaleLowerCase('es'),
          )
        ) {
          return;
        }
        const now = new Date().toISOString();
        set((state) => {
          const current = state.workspaces[userId];
          if (!current) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...current,
                routines: (current.routines ?? []).map((routine) =>
                  routine.id === routineId
                    ? {
                        ...routine,
                        name,
                        agentId: agent.id,
                        prompt,
                        intervalMinutes,
                        enabled: draft.enabled ?? routine.enabled,
                        updatedAt: now,
                      }
                    : routine,
                ),
              },
            },
          };
        });
      },

      setRoutineEnabled: (userId, routineId, enabled) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...workspace,
                routines: (workspace.routines ?? []).map((routine) =>
                  routine.id === routineId
                    ? { ...routine, enabled, updatedAt: new Date().toISOString() }
                    : routine,
                ),
              },
            },
          };
        });
      },

      deleteRoutine: (userId, routineId) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...workspace,
                routines: (workspace.routines ?? []).filter((routine) => routine.id !== routineId),
              },
            },
          };
        });
      },

      runRoutineNow: (userId, routineId) => {
        const workspace = get().workspaces[userId];
        const routine = workspace?.routines?.find((item) => item.id === routineId);
        if (!workspace || !routine) return false;
        const agent = workspace.agents.find(
          (item) => item.id === routine.agentId && item.kind !== 'group',
        );
        if (!agent) return false;
        const started = dispatchMessage(
          set,
          get,
          userId,
          agent.id,
          `Rutina «${routine.name}»: ${routine.prompt}`,
        );
        if (!started) return false;
        void notifyConnectors(
          workspace.connectors,
          'routine',
          `Cognisphere · rutina «${routine.name}» ejecutada con ${agent.name}.`,
        );
        const now = new Date().toISOString();
        set((state) => {
          const current = state.workspaces[userId];
          if (!current) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...current,
                routines: (current.routines ?? []).map((item) =>
                  item.id === routineId ? { ...item, lastRunAt: now, updatedAt: now } : item,
                ),
              },
            },
          };
        });
        return true;
      },

      runDueRoutines: (userId) => {
        const workspace = get().workspaces[userId];
        if (!workspace?.routines?.length) return;
        const now = Date.now();
        const dueIds = workspace.routines
          .filter((routine) => {
            if (!routine.enabled) return false;
            if (
              !workspace.agents.some(
                (agent) => agent.id === routine.agentId && agent.kind !== 'group',
              )
            ) {
              return false;
            }
            const baseline = routine.lastRunAt
              ? Date.parse(routine.lastRunAt)
              : Date.parse(routine.createdAt);
            if (!Number.isFinite(baseline)) return true;
            return now - baseline >= routine.intervalMinutes * 60_000;
          })
          .map((routine) => routine.id);
        for (const routineId of dueIds) {
          get().runRoutineNow(userId, routineId);
        }
      },

      deleteAgent: (userId, agentId) => {
        const workspace = get().workspaces[userId];
        if (!workspace) return;
        for (const conversation of workspace.conversations) {
          if (conversation.agentId === agentId) {
            abortRun(conversation.id);
            pendingGroupTurns.delete(conversation.id);
          }
        }
        set((state) => {
          const current = state.workspaces[userId];
          if (!current) return {};
          const agents = current.agents
            .filter((agent) => agent.id !== agentId)
            .map((agent) =>
              agent.kind === 'group' && agent.memberIds?.includes(agentId)
                ? {
                    ...agent,
                    memberIds: agent.memberIds.filter((id) => id !== agentId),
                    updatedAt: new Date().toISOString(),
                  }
                : agent,
            );
          const conversations = current.conversations.filter(
            (conversation) => conversation.agentId !== agentId,
          );
          const activeConversationByAgent = { ...current.activeConversationByAgent };
          delete activeConversationByAgent[agentId];
          const activeAgentId =
            current.activeAgentId === agentId
              ? (agents[0]?.id ?? null)
              : current.activeAgentId;
          let next: UserWorkspace = {
            ...current,
            agents,
            conversations,
            activeAgentId,
            activeConversationByAgent,
          };
          if (activeAgentId) next = withActiveConversation(next, activeAgentId);
          return { workspaces: { ...state.workspaces, [userId]: next } };
        });
      },

      setProject: (userId, project) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          const clean = normalizeProjectRef(project);
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: applyActiveProject(workspace, clean),
            },
          };
        });
      },

      selectProject: (userId, projectPath) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          const projects = normalizeProjects(workspace.projects, workspace.project ?? null);
          const target = projects.find((item) => item.path === projectPath) ?? null;
          if (!target) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: applyActiveProject(workspace, target, projects),
            },
          };
        });
      },

      removeProject: (userId, projectPath) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          const currentProjects = normalizeProjects(workspace.projects, workspace.project ?? null);
          const remaining = currentProjects.filter((item) => item.path !== projectPath);
          const nextActive =
            workspace.project?.path === projectPath
              ? (remaining[remaining.length - 1] ?? null)
              : (workspace.project ?? null);
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: applyActiveProject(workspace, nextActive, remaining),
            },
          };
        });
      },

      setOpenCodeEnabled: (userId, enabled) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: { ...workspace, opencodeEnabled: enabled },
            },
          };
        });
      },

      setOpenCodeShareMcp: (userId, enabled) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: { ...workspace, opencodeShareMcp: enabled },
            },
          };
        });
      },

      setOpenCodeModel: (userId, model) => {
        const clean = model.trim().slice(0, 180);
        if (/[\r\n\t]/.test(clean)) return;
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...workspace,
                opencodeModel: clean || undefined,
              },
            },
          };
        });
      },

      setFastMode: (userId, enabled) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: { ...workspace, fastMode: enabled },
            },
          };
        });
      },

      setSilentTools: (userId, enabled) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: { ...workspace, silentTools: enabled },
            },
          };
        });
      },

      setLanguage: (userId, language) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: { ...workspace, language: normalizeLanguage(language) },
            },
          };
        });
      },

      setOnboardingCompleted: (userId, completed) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: { ...workspace, onboardingCompleted: completed },
            },
          };
        });
      },

      saveConnector: (userId, draft) => {
        const workspace = get().workspaces[userId];
        if (!workspace) return null;
        const existing = draft.id
          ? (workspace.connectors ?? []).find((item) => item.id === draft.id)
          : undefined;
        if (!existing && (workspace.connectors ?? []).length >= MAX_CONNECTORS) return null;
        const merged = {
          ...existing,
          ...draft,
          kind: draft.kind,
          label: draft.label,
          webhookUrl: draft.webhookUrl !== undefined ? draft.webhookUrl : existing?.webhookUrl,
          botToken: draft.botToken !== undefined ? draft.botToken : existing?.botToken,
          chatId: draft.chatId !== undefined ? draft.chatId : existing?.chatId,
          enabled: draft.enabled ?? existing?.enabled ?? true,
          notifyApprovals: draft.notifyApprovals ?? existing?.notifyApprovals ?? true,
          notifyRoutines: draft.notifyRoutines ?? existing?.notifyRoutines ?? true,
          notifyDone: draft.notifyDone ?? existing?.notifyDone ?? false,
        };
        const normalized = normalizeConnector({
          ...merged,
          id: existing?.id ?? undefined,
        });
        if (!normalized) return null;
        set((state) => {
          const current = state.workspaces[userId];
          if (!current) return {};
          const list = current.connectors ?? [];
          const next = existing
            ? list.map((item) => (item.id === existing.id ? { ...normalized, id: existing.id } : item))
            : [...list, normalized];
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: { ...current, connectors: next },
            },
          };
        });
        return normalized.id;
      },

      deleteConnector: (userId, connectorId) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...workspace,
                connectors: (workspace.connectors ?? []).filter((item) => item.id !== connectorId),
              },
            },
          };
        });
      },

      restoreWorkspace: (userId, workspace) => {
        const current = get().workspaces[userId];
        if (current) {
          for (const conversation of current.conversations) abortRun(conversation.id);
        }
        const sanitized = sanitizeWorkspaces({ [userId]: workspace })[userId];
        if (!sanitized) return false;
        set((state) => ({
          workspaces: { ...state.workspaces, [userId]: sanitized },
        }));
        return true;
      },

      setActiveAgent: (userId, agentId) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace || !workspace.agents.some((agent) => agent.id === agentId)) return {};
          const next = withActiveConversation(
            { ...workspace, activeAgentId: agentId },
            agentId,
          );
          return { workspaces: { ...state.workspaces, [userId]: next } };
        });
      },

      startNewChat: (userId) => {
        const workspace = get().workspaces[userId];
        if (!workspace) return;
        const agentId = workspace.activeAgentId ?? workspace.agents[0]?.id;
        if (!agentId) return;
        const withConv = withActiveConversation(workspace, agentId);
        const currentId = withConv.activeConversationByAgent[agentId];
        const current = withConv.conversations.find((item) => item.id === currentId);
        if (current && current.messages.length === 0 && !activeRuns.has(current.id)) {
          return; // ya hay un chat nuevo vacío
        }
        if (current) abortRun(current.id);
        const now = new Date().toISOString();
        const conversation = createConversation(agentId, now, workspace.project?.path ?? null);
        set((state) => {
          const latest = state.workspaces[userId];
          if (!latest) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...latest,
                activeAgentId: agentId,
                conversations: [conversation, ...latest.conversations],
                activeConversationByAgent: {
                  ...latest.activeConversationByAgent,
                  [agentId]: conversation.id,
                },
              },
            },
          };
        });
      },

      selectConversation: (userId, agentId, conversationId) => {
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          const conversation = workspace.conversations.find(
            (item) => item.id === conversationId && item.agentId === agentId,
          );
          if (!conversation) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...workspace,
                activeAgentId: agentId,
                activeConversationByAgent: {
                  ...workspace.activeConversationByAgent,
                  [agentId]: conversationId,
                },
              },
            },
          };
        });
      },

      deleteConversation: (userId, conversationId) => {
        const workspace = get().workspaces[userId];
        if (!workspace) return;
        const target = workspace.conversations.find((item) => item.id === conversationId);
        if (!target) return;
        abortRun(conversationId);
        set((state) => {
          const current = state.workspaces[userId];
          if (!current) return {};
          const conversations = current.conversations.filter(
            (item) => item.id !== conversationId,
          );
          const activeConversationByAgent = { ...current.activeConversationByAgent };
          if (activeConversationByAgent[target.agentId] === conversationId) {
            delete activeConversationByAgent[target.agentId];
          }
          pendingGroupTurns.delete(conversationId);
          let next: UserWorkspace = {
            ...current,
            conversations,
            activeConversationByAgent,
          };
          if (current.activeAgentId === target.agentId) {
            next = withActiveConversation(next, target.agentId);
          }
          return { workspaces: { ...state.workspaces, [userId]: next } };
        });
      },

      clearActiveChat: (userId) => {
        const workspace = get().workspaces[userId];
        if (!workspace) return;
        const agentId = workspace.activeAgentId;
        if (!agentId) return;
        const withConv = withActiveConversation(workspace, agentId);
        const conversationId = withConv.activeConversationByAgent[agentId];
        if (!conversationId) return;
        abortRun(conversationId);
        const now = new Date().toISOString();
        set((state) => {
          const current = state.workspaces[userId];
          if (!current) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...current,
                conversations: current.conversations.map((conversation) =>
                  conversation.id === conversationId
                    ? {
                        ...conversation,
                        title: 'Nuevo chat',
                        messages: [],
                        opencodeSessionId: undefined,
                        updatedAt: now,
                      }
                    : conversation,
                ),
              },
            },
          };
        });
      },

      sendMessage: (userId, rawText, options) => {
        const agentId = get().workspaces[userId]?.activeAgentId;
        if (!agentId) return;
        dispatchMessage(set, get, userId, agentId, rawText, options);
      },

      toggleReaction: (userId, conversationId, messageId, emoji) => {
        const clean = emoji.trim().slice(0, 16);
        if (!clean) return;
        set((state) => {
          const workspace = state.workspaces[userId];
          if (!workspace) return {};
          let changed = false;
          const conversations = workspace.conversations.map((conversation) => {
            if (conversation.id !== conversationId) return conversation;
            let messageChanged = false;
            const messages = conversation.messages.map((message) => {
              if (message.id !== messageId) return message;
              const current = message.reactions?.[clean] ?? [];
              const already = current.includes('user');
              const nextList = already
                ? current.filter((id) => id !== 'user')
                : [...current, 'user'];
              const reactions = { ...(message.reactions ?? {}) };
              if (nextList.length > 0) reactions[clean] = nextList;
              else delete reactions[clean];
              messageChanged = true;
              return {
                ...message,
                reactions: Object.keys(reactions).length > 0 ? reactions : undefined,
              };
            });
            if (!messageChanged) return conversation;
            changed = true;
            return { ...conversation, messages, updatedAt: new Date().toISOString() };
          });
          if (!changed) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: { ...workspace, conversations },
            },
          };
        });
      },

      answerPersonQuestion: (conversationId, toolCallId, answer) => {
        const run = activeRuns.get(conversationId);
        const resolver = run?.questions.get(toolCallId);
        if (!resolver) return;
        resolver(answer);
      },

      stopStreaming: (conversationId) => {
        if (!activeRuns.has(conversationId)) return;
        abortRun(conversationId);
        set((state) => {
          const workspaces = { ...state.workspaces };
          let anyChanged = false;
          for (const [userId, workspace] of Object.entries(workspaces)) {
            let changed = false;
            const conversations = workspace.conversations.map((conversation) => {
              if (conversation.id !== conversationId) return conversation;
              let messageChanged = false;
              const messages = conversation.messages.map((message) => {
                if (message.role !== 'assistant' || message.status !== 'streaming') {
                  return message;
                }
                messageChanged = true;
                return {
                  ...message,
                  status: 'cancelled' as const,
                  toolCalls: expireOpenToolCalls(message.toolCalls),
                };
              });
              if (!messageChanged) return conversation;
              changed = true;
              return { ...conversation, messages, updatedAt: new Date().toISOString() };
            });
            if (changed) {
              workspaces[userId] = { ...workspace, conversations };
              anyChanged = true;
            }
          }
          return anyChanged ? { workspaces } : {};
        });
      },

      resolveToolApproval: (
        userId,
        conversationId,
        assistantMessageId,
        toolCallId,
        decision,
        editedInput,
      ) => {
        const run = activeRuns.get(conversationId);
        const resolver = run?.approvals.get(toolCallId);
        if (!resolver) return;
        // El resolver del run actualiza el estado de la herramienta y continúa
        // la generación. Verificamos que el mensaje siga existiendo.
        const workspace = get().workspaces[userId];
        const message = workspace?.conversations
          .find((item) => item.id === conversationId)
          ?.messages.find((item) => item.id === assistantMessageId);
        if (!message) return;
        resolver({ decision, editedInput });
      },

      retryAssistantMessage: (userId, conversationId, assistantMessageId) => {
        const workspace = get().workspaces[userId];
        if (!workspace) return;
        const conversation = workspace.conversations.find(
          (item) => item.id === conversationId,
        );
        if (!conversation) return;
        const owner = workspace.agents.find((item) => item.id === conversation.agentId);
        if (!owner) return;
        const failedMessage = conversation.messages.find(
          (message) => message.id === assistantMessageId && message.status === 'error',
        );
        if (!failedMessage) return;
        const failedIndex = conversation.messages.findIndex(
          (message) => message.id === assistantMessageId && message.status === 'error',
        );
        if (failedIndex === -1) return;
        if (activeRuns.has(conversationId)) return;

        const memberAgent =
          owner.kind === 'group'
            ? workspace.agents.find(
                (item) =>
                  item.id === failedMessage.authorAgentId && item.kind !== 'group',
              )
            : owner;
        const agent = memberAgent ?? owner;
        const history = conversation.messages.slice(0, failedIndex);
        const lastUser = [...history].reverse().find((message) => message.role === 'user');
        if (!lastUser) return;

        const now = new Date().toISOString();
        const newAssistant: Message = {
          id: generateId('msg'),
          role: 'assistant',
          content: '',
          createdAt: now,
          status: 'streaming',
          toolCalls: [],
          authorAgentId: owner.kind === 'group' ? agent.id : undefined,
        };
        const messages = [
          ...conversation.messages.slice(0, failedIndex),
          newAssistant,
          ...conversation.messages.slice(failedIndex + 1),
        ];
        set((state) => {
          const current = state.workspaces[userId];
          if (!current) return {};
          return {
            workspaces: {
              ...state.workspaces,
              [userId]: {
                ...current,
                conversations: current.conversations.map((item) =>
                  item.id === conversationId
                    ? { ...item, messages, updatedAt: now }
                    : item,
                ),
              },
            },
          };
        });
        startGeneration(set, get, {
          userId,
          conversationId,
          agent,
          history,
          prompt: lastUser.content,
          assistantId: newAssistant.id,
          project: workspace.project ?? null,
          opencodeEnabled: workspace.opencodeEnabled !== false,
          opencodeModel: workspace.opencodeModel ?? null,
          opencodeSessionId: conversation.opencodeSessionId ?? null,
          group:
            owner.kind === 'group'
              ? { id: owner.id, name: owner.name, memberIds: owner.memberIds ?? [] }
              : null,
        });
      },

      clearWorkspace: (userId) => {
        const workspace = get().workspaces[userId];
        if (workspace) {
          for (const conversation of workspace.conversations) {
            abortRun(conversation.id);
            pendingGroupTurns.delete(conversation.id);
          }
        }
        set((state) => ({
          workspaces: {
            ...state.workspaces,
            [userId]: createEmptyWorkspace(),
          },
        }));
      },

      cancelAllStreams: () => {
        for (const conversationId of Array.from(activeRuns.keys())) abortRun(conversationId);
      },
    }),
    {
      name: STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => getWorkspaceStorage()),
      partialize: (state) => ({ workspaces: state.workspaces }),
      merge: (persisted, current) => {
        const incoming = (persisted ?? {}) as { workspaces?: unknown };
        return {
          ...current,
          workspaces: sanitizeWorkspaces(incoming.workspaces),
        };
      },
      onRehydrateStorage: () => (state, error) => {
        if (error) {
          console.error('[Cognisphere] No se pudo cargar el almacenamiento local.', error);
        }
        // `setHydrated` está disponible aunque la carga haya fallado.
        if (state) {
          state.setHydrated(true);
        } else {
          useWorkspaceStore.setState({ hydrated: true });
        }
      },
    },
  ),
);

/** Solo para pruebas: limpia ejecuciones activas sin tocar el estado persistido. */
export function resetActiveRunsForTests(): void {
  for (const conversationId of Array.from(activeRuns.keys())) abortRun(conversationId);
}
