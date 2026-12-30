import { useEffect, useState } from 'react';
import type { Agent, AgentDraft, Conversation, GroupDraft } from '../../types';
import { NOTICE_EVENT, type NoticeTone } from '../../lib/notices';
import { pickUnusedBotAvatar } from '../bots/botAvatarVariants';
import { useWorkspace } from '../../providers/workspace/WorkspaceProvider';
import { useToast } from '../ui/Toast';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { AgentEditorModal } from '../agents/AgentEditorModal';
import { GroupEditorModal } from '../agents/GroupEditorModal';
import { ChatHistoryModal } from '../chat/ChatHistoryModal';
import { ChatView } from '../chat/ChatView';
import { ProjectModal } from '../projects/ProjectModal';
import { SettingsView } from '../settings/SettingsView';
import { OnboardingModal } from '../onboarding/OnboardingModal';
import { CommandPalette } from './CommandPalette';
import { Header } from './Header';
import { Sidebar } from './Sidebar';

type AgentEditorState = { mode: 'create' } | { mode: 'edit'; agent: Agent } | null;
type GroupEditorState = { mode: 'create' } | { mode: 'edit'; group: Agent } | null;

export function AppShell() {
  const toast = useToast();
  const { workspace, currentAgent, activeConversation, agentConversations, language, actions } = useWorkspace();

  const [view, setView] = useState<'chat' | 'settings'>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [agentEditor, setAgentEditor] = useState<AgentEditorState>(null);
  const [groupEditor, setGroupEditor] = useState<GroupEditorState>(null);
  const [agentToDelete, setAgentToDelete] = useState<Agent | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [clearChatOpen, setClearChatOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [conversationToDelete, setConversationToDelete] = useState<Conversation | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
    }
  }, [language]);

  useEffect(() => {
    const handleNotice = (event: Event) => {
      const detail = (event as CustomEvent<{ tone?: NoticeTone; message?: string }>).detail;
      if (!detail?.message) return;
      if (detail.tone === 'success') toast.success(detail.message);
      else if (detail.tone === 'error') toast.error(detail.message);
      else toast.info(detail.message);
    };
    window.addEventListener(NOTICE_EVENT, handleNotice);
    return () => window.removeEventListener(NOTICE_EVENT, handleNotice);
  }, [toast]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      // No secuestrar el atajo mientras se escribe ni cuando hay un modal abierto.
      const target = event.target as HTMLElement | null;
      if (
        target?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      setPaletteOpen(true);
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  const openNewAgent = () => {
    setAgentEditor({ mode: 'create' });
    setSidebarOpen(false);
  };

  const openEditAgent = (agent: Agent) => {
    setAgentEditor({ mode: 'edit', agent });
    setSidebarOpen(false);
  };

  const openNewGroup = () => {
    setGroupEditor({ mode: 'create' });
    setSidebarOpen(false);
  };

  const openEditGroup = (group: Agent) => {
    setGroupEditor({ mode: 'edit', group });
    setSidebarOpen(false);
  };

  const openEditCurrent = () => {
    if (!currentAgent) return;
    if (currentAgent.kind === 'group') openEditGroup(currentAgent);
    else openEditAgent(currentAgent);
  };

  const handleSaveGroup = (draft: GroupDraft) => {
    if (groupEditor?.mode === 'edit') {
      actions.updateGroup(groupEditor.group.id, draft);
      toast.success('Grupo actualizado.');
      setGroupEditor(null);
      return;
    }
    const id = actions.createGroup(draft);
    if (id) {
      setView('chat');
      toast.success('Grupo creado y guardado solo en este dispositivo.');
    } else {
      toast.error('No se pudo crear el grupo. Revisa el nombre y añade al menos un bot.');
    }
    setGroupEditor(null);
  };

  const handleSaveAgent = (draft: AgentDraft) => {
    if (agentEditor?.mode === 'edit') {
      actions.updateAgent(agentEditor.agent.id, draft);
      toast.success('Agente actualizado.');
      setAgentEditor(null);
      return;
    }
    const id = actions.createAgent(draft);
    if (id) {
      setView('chat');
      toast.success('Agente creado y guardado solo en este dispositivo.');
    } else {
      toast.error('No se pudo crear el agente. Revisa el nombre e inténtalo de nuevo.');
    }
    setAgentEditor(null);
  };

  const handleNewChat = () => {
    actions.startNewChat();
    setView('chat');
    setSidebarOpen(false);
  };

  const handleSelectAgent = (agentId: string) => {
    actions.setActiveAgent(agentId);
    setView('chat');
    setSidebarOpen(false);
  };

  const handleConfirmClearChat = () => {
    actions.clearActiveChat();
    setClearChatOpen(false);
    toast.success('Chat limpiado. El agente se conserva.');
  };

  const handleConfirmDeleteAgent = () => {
    if (!agentToDelete) return;
    const name = agentToDelete.name;
    const isGroup = agentToDelete.kind === 'group';
    actions.deleteAgent(agentToDelete.id);
    setAgentToDelete(null);
    setHistoryOpen(false);
    toast.success(
      isGroup
        ? `Grupo «${name}» y sus chats locales fueron eliminados.`
        : `Agente «${name}» y sus chats locales fueron eliminados.`,
    );
  };

  const handleConfirmDeleteConversation = () => {
    if (!conversationToDelete) return;
    const agentId = conversationToDelete.agentId;
    actions.deleteConversation(conversationToDelete.id);
    setConversationToDelete(null);
    if (currentAgent && agentId === currentAgent.id) {
      toast.success('Conversación eliminada.');
    }
  };

  const conversationsToDelete = agentToDelete
    ? workspace.conversations.filter((conversation) => conversation.agentId === agentToDelete.id).length
    : 0;

  const openSettingsSection = (sectionId: string) => {
    setView('settings');
    window.setTimeout(() => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const sidebar = (onCloseMobile?: () => void) => (
    <Sidebar
      activeView={view}
      onOpenSettings={() => {
        setView('settings');
        onCloseMobile?.();
      }}
      onBackToChat={() => {
        setView('chat');
        onCloseMobile?.();
      }}
      onSettingsSection={(sectionId) => {
        openSettingsSection(sectionId);
        onCloseMobile?.();
      }}
      onNewChat={handleNewChat}
      onOpenSearch={() => setPaletteOpen(true)}
      onSelectAgent={handleSelectAgent}
      onNewAgent={openNewAgent}
      onNewGroup={openNewGroup}
      onEditAgent={(agent) =>
        agent.kind === 'group' ? openEditGroup(agent) : openEditAgent(agent)
      }
      onRequestDeleteAgent={(agent) => setAgentToDelete(agent)}
      onLinkProject={() => setProjectsOpen(true)}
      onCloseMobile={onCloseMobile}
    />
  );

  return (
    <div className="flex h-dvh min-h-0 overflow-hidden bg-canvas text-ink">
      <div className="hidden h-full shrink-0 lg:block">{sidebar()}</div>

      {/* Drawer móvil */}
      {sidebarOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-black/70 backdrop-blur-[2px] animate-fade-in"
            onClick={() => setSidebarOpen(false)}
            role="presentation"
          />
          <div className="relative h-full w-[280px] animate-rise-in shadow-[20px_0_60px_rgba(0,0,0,0.45)]">
            {sidebar(() => setSidebarOpen(false))}
          </div>
        </div>
      ) : null}

      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        {view === 'settings' ? (
          <SettingsView onBack={() => setView('chat')} onOpenSidebar={() => setSidebarOpen(true)} />
        ) : (
          <>
            <Header
              onOpenSidebar={() => setSidebarOpen(true)}
              onOpenHistory={() => setHistoryOpen(true)}
              onEditAgent={openEditCurrent}
              onRequestClearChat={() => {
                if ((activeConversation?.messages.length ?? 0) > 0) setClearChatOpen(true);
              }}
            />
            <ChatView
              key={`${currentAgent?.id ?? 'none'}:${activeConversation?.id ?? 'none'}`}
              onCreateAgent={openNewAgent}
              onOpenProject={() => setProjectsOpen(true)}
            />
          </>
        )}
      </main>

      <AgentEditorModal
        open={agentEditor !== null}
        agent={agentEditor?.mode === 'edit' ? agentEditor.agent : null}
        onClose={() => setAgentEditor(null)}
        onSave={handleSaveAgent}
        skills={workspace.skills ?? []}
        existingNames={workspace.agents
          .filter(
            (agent) =>
              agent.kind !== 'group' &&
              agent.id !== (agentEditor?.mode === 'edit' ? agentEditor.agent.id : null),
          )
          .map((agent) => agent.name)}
        memories={
          agentEditor?.mode === 'edit'
            ? (workspace.agents.find((agent) => agent.id === agentEditor.agent.id)?.memories ?? [])
            : []
        }
        onDeleteMemory={
          agentEditor?.mode === 'edit'
            ? (memoryId) => actions.deleteAgentMemory(agentEditor.agent.id, memoryId)
            : undefined
        }
        defaultAvatarId={
          pickUnusedBotAvatar(
            workspace.agents.map((agent) => agent.avatar),
            `nuevo:${workspace.agents.length}`,
          ).id
        }
      />

      <GroupEditorModal
        open={groupEditor !== null}
        group={groupEditor?.mode === 'edit' ? groupEditor.group : null}
        agents={workspace.agents}
        onClose={() => setGroupEditor(null)}
        onSave={handleSaveGroup}
        defaultAvatarId={
          pickUnusedBotAvatar(
            workspace.agents.map((agent) => agent.avatar),
            `grupo-nuevo:${workspace.agents.length}`,
          ).id
        }
      />

      {currentAgent ? (
        <ChatHistoryModal
          open={historyOpen}
          conversations={agentConversations}
          activeConversationId={activeConversation?.id}
          agentName={currentAgent.name}
          onClose={() => setHistoryOpen(false)}
          onSelect={(agentId, conversationId) => {
            actions.selectConversation(agentId, conversationId);
            setView('chat');
          }}
          onCreateNew={() => {
            actions.startNewChat();
            setView('chat');
          }}
          onRequestDelete={(conversation) => setConversationToDelete(conversation)}
        />
      ) : null}

      <ProjectModal open={projectsOpen} onClose={() => setProjectsOpen(false)} />
      <OnboardingModal />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onSelectAgent={handleSelectAgent}
        onSelectConversation={(agentId, conversationId) => {
          actions.selectConversation(agentId, conversationId);
          setView('chat');
          setSidebarOpen(false);
        }}
        onOpenSettings={(sectionId) => {
          if (sectionId === 'settings-top') {
            setView('settings');
            window.setTimeout(
              () => document.getElementById('settings-top')?.scrollIntoView({ behavior: 'smooth' }),
              60,
            );
          } else {
            openSettingsSection(sectionId);
          }
        }}
        onNewAgent={openNewAgent}
        onNewGroup={openNewGroup}
        onNewChat={handleNewChat}
        onOpenProject={() => setProjectsOpen(true)}
      />

      <ConfirmDialog
        open={clearChatOpen}
        onCancel={() => setClearChatOpen(false)}
        onConfirm={handleConfirmClearChat}
        tone="danger"
        title="¿Limpiar este chat?"
        confirmLabel="Limpiar chat"
        description={
          <>
            Se eliminarán los{' '}
            <strong className="font-medium text-ink-2">
              {activeConversation?.messages.length ?? 0} mensajes
            </strong>{' '}
            de esta conversación. El agente y sus ajustes se conservan, y la conversación quedará
            vacía. Esta acción no se puede deshacer.
          </>
        }
      />

      <ConfirmDialog
        open={agentToDelete !== null}
        onCancel={() => setAgentToDelete(null)}
        onConfirm={handleConfirmDeleteAgent}
        tone="danger"
        title={
          agentToDelete
            ? agentToDelete.kind === 'group'
              ? `¿Eliminar el grupo ${agentToDelete.name}?`
              : `¿Eliminar a ${agentToDelete.name}?`
            : '¿Eliminar agente?'
        }
        confirmLabel={agentToDelete?.kind === 'group' ? 'Eliminar grupo' : 'Eliminar agente'}
        description={
          <>
            Se eliminará {agentToDelete?.kind === 'group' ? 'el grupo' : 'el agente'} y{' '}
            <strong className="font-medium text-ink-2">
              {conversationsToDelete}{' '}
              {conversationsToDelete === 1 ? 'conversación local' : 'conversaciones locales'}
            </strong>{' '}
            con su historial. Esta acción no se puede deshacer y no afecta a tu cuenta de Supabase.
          </>
        }
      />

      <ConfirmDialog
        open={conversationToDelete !== null}
        onCancel={() => setConversationToDelete(null)}
        onConfirm={handleConfirmDeleteConversation}
        tone="danger"
        title="¿Eliminar esta conversación?"
        confirmLabel="Eliminar conversación"
        description={
          <>
            Se eliminará «{conversationToDelete?.title || 'Nuevo chat'}» y sus{' '}
            <strong className="font-medium text-ink-2">
              {conversationToDelete?.messages.length ?? 0} mensajes
            </strong>{' '}
            de este dispositivo. Esta acción no se puede deshacer.
          </>
        }
      />
    </div>
  );
}
