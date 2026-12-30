import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from 'react';
import type {
  Agent,
  AgentDraft,
  ConnectorConfig,
  ConnectorDraft,
  Conversation,
  GroupDraft,
  ProjectRef,
  Routine,
  RoutineDraft,
  Skill,
  SkillDraft,
  ToolDecision,
  UserWorkspace,
} from '../../types';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { Loader2 } from 'lucide-react';
import { LogoMark } from '../../components/ui/Logo';

interface WorkspaceActions {
  createAgent: (draft: AgentDraft) => string | null;
  updateAgent: (agentId: string, draft: AgentDraft) => void;
  duplicateAgent: (agentId: string) => string | null;
  setAgentPinned: (agentId: string, pinned: boolean) => void;
  setAgentHidden: (agentId: string, hidden: boolean) => void;
  createGroup: (draft: GroupDraft) => string | null;
  updateGroup: (groupId: string, draft: GroupDraft) => void;
  setAgentAvatar: (agentId: string, avatarId: string) => void;
  deleteAgentMemory: (agentId: string, memoryId: string) => void;
  createSkill: (draft: SkillDraft) => string | null;
  updateSkill: (skillId: string, draft: SkillDraft) => void;
  setSkillEnabled: (skillId: string, enabled: boolean) => void;
  deleteSkill: (skillId: string) => void;
  createRoutine: (draft: RoutineDraft) => string | null;
  updateRoutine: (routineId: string, draft: RoutineDraft) => void;
  setRoutineEnabled: (routineId: string, enabled: boolean) => void;
  deleteRoutine: (routineId: string) => void;
  runRoutineNow: (routineId: string) => boolean;
  setProject: (project: ProjectRef | null) => void;
  selectProject: (projectPath: string) => void;
  removeProject: (projectPath: string) => void;
  setOpenCodeEnabled: (enabled: boolean) => void;
  setOpenCodeShareMcp: (enabled: boolean) => void;
  setOpenCodeModel: (model: string) => void;
  setFastMode: (enabled: boolean) => void;
  setSilentTools: (enabled: boolean) => void;
  setLanguage: (language: 'es' | 'en') => void;
  setOnboardingCompleted: (completed: boolean) => void;
  saveConnector: (draft: ConnectorDraft) => string | null;
  deleteConnector: (connectorId: string) => void;
  restoreWorkspace: (workspace: unknown) => boolean;
  deleteAgent: (agentId: string) => void;
  setActiveAgent: (agentId: string) => void;
  startNewChat: () => void;
  selectConversation: (agentId: string, conversationId: string) => void;
  deleteConversation: (conversationId: string) => void;
  clearActiveChat: () => void;
  sendMessage: (text: string, options?: { replyToId?: string | null }) => void;
  toggleReaction: (conversationId: string, messageId: string, emoji: string) => void;
  stopStreaming: (conversationId: string) => void;
  resolveToolApproval: (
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
  retryAssistantMessage: (conversationId: string, assistantMessageId: string) => void;
  clearWorkspace: () => void;
}

interface WorkspaceContextValue {
  userId: string;
  workspace: UserWorkspace;
  agents: Agent[];
  currentAgent: Agent | null;
  project: ProjectRef | null;
  projects: ProjectRef[];
  opencodeEnabled: boolean;
  opencodeShareMcp: boolean;
  opencodeModel: string;
  fastMode: boolean;
  silentTools: boolean;
  language: 'es' | 'en';
  onboardingCompleted: boolean;
  connectors: ConnectorConfig[];
  skills: Skill[];
  routines: Routine[];
  activeConversation: Conversation | null;
  agentConversations: Conversation[];
  totalConversations: number;
  totalMessages: number;
  actions: WorkspaceActions;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const hydrated = useWorkspaceStore((state) => state.hydrated);
  const workspace = useWorkspaceStore((state) => state.workspaces[userId]);
  const ensureWorkspace = useWorkspaceStore((state) => state.ensureWorkspace);

  useEffect(() => {
    if (!hydrated) return;
    ensureWorkspace(userId);
  }, [hydrated, userId, ensureWorkspace]);

  // Planificador local de rutinas: solo corre mientras la app está abierta.
  useEffect(() => {
    if (!hydrated) return;
    const tick = () => {
      if (document.visibilityState === 'visible') {
        useWorkspaceStore.getState().runDueRoutines(userId);
      }
    };
    tick();
    const timer = window.setInterval(tick, 15_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [hydrated, userId]);

  // Repara espacios antiguos o parcialmente rehidratados: siempre debe existir
  // una conversación activa válida para el agente seleccionado.
  useEffect(() => {
    if (!hydrated || !workspace?.initialized || workspace.agents.length === 0) return;
    const activeId = workspace.activeAgentId;
    if (!activeId || !workspace.agents.some((agent) => agent.id === activeId)) {
      useWorkspaceStore.getState().setActiveAgent(userId, workspace.agents[0].id);
      return;
    }
    const conversationId = workspace.activeConversationByAgent[activeId];
    const valid =
      Boolean(conversationId) &&
      workspace.conversations.some(
        (conversation) => conversation.id === conversationId && conversation.agentId === activeId,
      );
    if (!valid) {
      useWorkspaceStore.getState().setActiveAgent(userId, activeId);
    }
  }, [hydrated, workspace, userId]);

  useEffect(() => {
    return () => {
      // Al desmontar (cerrar sesión o cambiar de usuario) se cancelan las
      // generaciones en curso; los datos ya persistidos permanecen en disco.
      useWorkspaceStore.getState().cancelAllStreams();
    };
  }, [userId]);

  const actions = useMemo<WorkspaceActions>(() => {
    const store = () => useWorkspaceStore.getState();
    return {
      createAgent: (draft) => store().createAgent(userId, draft),
      updateAgent: (agentId, draft) => store().updateAgent(userId, agentId, draft),
      duplicateAgent: (agentId) => store().duplicateAgent(userId, agentId),
      setAgentPinned: (agentId, pinned) => store().setAgentPinned(userId, agentId, pinned),
      setAgentHidden: (agentId, hidden) => store().setAgentHidden(userId, agentId, hidden),
      createGroup: (draft) => store().createGroup(userId, draft),
      updateGroup: (groupId, draft) => store().updateGroup(userId, groupId, draft),
      setAgentAvatar: (agentId, avatarId) => store().setAgentAvatar(userId, agentId, avatarId),
      deleteAgentMemory: (agentId, memoryId) =>
        store().deleteAgentMemory(userId, agentId, memoryId),
      createSkill: (draft) => store().createSkill(userId, draft),
      updateSkill: (skillId, draft) => store().updateSkill(userId, skillId, draft),
      setSkillEnabled: (skillId, enabled) => store().setSkillEnabled(userId, skillId, enabled),
      deleteSkill: (skillId) => store().deleteSkill(userId, skillId),
      createRoutine: (draft) => store().createRoutine(userId, draft),
      updateRoutine: (routineId, draft) => store().updateRoutine(userId, routineId, draft),
      setRoutineEnabled: (routineId, enabled) =>
        store().setRoutineEnabled(userId, routineId, enabled),
      deleteRoutine: (routineId) => store().deleteRoutine(userId, routineId),
      runRoutineNow: (routineId) => store().runRoutineNow(userId, routineId),
      setProject: (project) => store().setProject(userId, project),
      selectProject: (projectPath) => store().selectProject(userId, projectPath),
      removeProject: (projectPath) => store().removeProject(userId, projectPath),
      setOpenCodeEnabled: (enabled) => store().setOpenCodeEnabled(userId, enabled),
      setOpenCodeShareMcp: (enabled) => store().setOpenCodeShareMcp(userId, enabled),
      setOpenCodeModel: (model) => store().setOpenCodeModel(userId, model),
      setFastMode: (enabled) => store().setFastMode(userId, enabled),
      setSilentTools: (enabled) => store().setSilentTools(userId, enabled),
      setLanguage: (language) => store().setLanguage(userId, language),
      setOnboardingCompleted: (completed) => store().setOnboardingCompleted(userId, completed),
      saveConnector: (draft) => store().saveConnector(userId, draft),
      deleteConnector: (connectorId) => store().deleteConnector(userId, connectorId),
      restoreWorkspace: (workspace) => store().restoreWorkspace(userId, workspace),
      deleteAgent: (agentId) => store().deleteAgent(userId, agentId),
      setActiveAgent: (agentId) => store().setActiveAgent(userId, agentId),
      startNewChat: () => store().startNewChat(userId),
      selectConversation: (agentId, conversationId) =>
        store().selectConversation(userId, agentId, conversationId),
      deleteConversation: (conversationId) =>
        store().deleteConversation(userId, conversationId),
      clearActiveChat: () => store().clearActiveChat(userId),
      sendMessage: (text, options) => store().sendMessage(userId, text, options),
      toggleReaction: (conversationId, messageId, emoji) =>
        store().toggleReaction(userId, conversationId, messageId, emoji),
      stopStreaming: (conversationId) => store().stopStreaming(conversationId),
      resolveToolApproval: (conversationId, assistantMessageId, toolCallId, decision, editedInput) =>
        store().resolveToolApproval(
          userId,
          conversationId,
          assistantMessageId,
          toolCallId,
          decision,
          editedInput,
        ),
      answerPersonQuestion: (conversationId, toolCallId, answer) =>
        store().answerPersonQuestion(conversationId, toolCallId, answer),
      retryAssistantMessage: (conversationId, assistantMessageId) =>
        store().retryAssistantMessage(userId, conversationId, assistantMessageId),
      clearWorkspace: () => store().clearWorkspace(userId),
    };
  }, [userId]);

  const value = useMemo<WorkspaceContextValue | null>(() => {
    if (!hydrated || !workspace?.initialized) return null;
    const agents = workspace.agents;
    const currentAgent =
      agents.find((agent) => agent.id === workspace.activeAgentId) ?? agents[0] ?? null;
    const activeConversationId = currentAgent
      ? workspace.activeConversationByAgent[currentAgent.id]
      : undefined;
    const allConversations = workspace.conversations;
    const activeProjectPath = workspace.project?.path ?? null;
    const projectConversations = allConversations.filter(
      (conversation) => (conversation.projectPath ?? null) === activeProjectPath,
    );
    const activeConversation = activeConversationId
      ? (projectConversations.find((conversation) => conversation.id === activeConversationId) ??
        null)
      : null;
    const agentConversations = currentAgent
      ? projectConversations
          .filter((conversation) => conversation.agentId === currentAgent.id)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      : [];
    const totalConversations = projectConversations.length;
    const totalMessages = projectConversations.reduce(
      (total, conversation) => total + conversation.messages.length,
      0,
    );

    return {
      userId,
      workspace,
      agents,
      currentAgent,
      project: workspace.project ?? null,
      projects: workspace.projects ?? (workspace.project ? [workspace.project] : []),
      opencodeEnabled: workspace.opencodeEnabled !== false,
      opencodeShareMcp: workspace.opencodeShareMcp !== false,
      opencodeModel: workspace.opencodeModel ?? '',
      fastMode: workspace.fastMode !== false,
      silentTools: workspace.silentTools === true,
      language: workspace.language === 'en' ? 'en' : 'es',
      onboardingCompleted: workspace.onboardingCompleted !== false,
      connectors: workspace.connectors ?? [],
      skills: workspace.skills ?? [],
      routines: workspace.routines ?? [],
      activeConversation,
      agentConversations,
      totalConversations,
      totalMessages,
      actions,
    };
  }, [hydrated, workspace, userId, actions]);

  if (!value) {
    return (
      <div className="flex h-screen items-center justify-center bg-canvas text-ink">
        <div className="flex flex-col items-center gap-3">
          <LogoMark size={38} className="animate-pulse text-ink-2" />
          <div className="flex items-center gap-2 text-[12.5px] text-ink-3">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Cargando tu espacio local…
          </div>
        </div>
      </div>
    );
  }

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error('useWorkspace debe usarse dentro de WorkspaceProvider.');
  return context;
}
