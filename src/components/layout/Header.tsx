import { Eraser, History, Menu, Pencil, Share2 } from 'lucide-react';
import { useWorkspace } from '../../providers/workspace/WorkspaceProvider';
import { copyToClipboard } from '../../lib/utils';
import { BotAvatar } from '../bots/BotAvatar';
import { useToast } from '../ui/Toast';

interface HeaderProps {
  onOpenSidebar: () => void;
  onOpenHistory: () => void;
  onEditAgent: () => void;
  onRequestClearChat: () => void;
}

export function Header({
  onOpenSidebar,
  onOpenHistory,
  onEditAgent,
  onRequestClearChat,
}: HeaderProps) {
  const { currentAgent, activeConversation, agentConversations, project, agents } = useWorkspace();
  const toast = useToast();
  const hasMessages = (activeConversation?.messages.length ?? 0) > 0;
  const isGroup = currentAgent?.kind === 'group';
  const memberCount = currentAgent?.memberIds?.length ?? 0;

  const handleShare = async () => {
    if (!currentAgent || !activeConversation || activeConversation.messages.length === 0) {
      toast.error('No hay mensajes para compartir todavía.');
      return;
    }
    const transcript = [
      isGroup
        ? `Conversación grupal «${currentAgent.name}»`
        : `Conversación con ${currentAgent.name}`,
      project ? `Proyecto: ${project.name} (${project.path})` : null,
      '',
      ...activeConversation.messages.map((message) => {
        const author =
          message.role === 'user'
            ? 'Tú'
            : (agents.find((agent) => agent.id === message.authorAgentId)?.name ??
              currentAgent.name);
        return `${author}:\n${message.content}`;
      }),
    ]
      .filter((part): part is string => part !== null)
      .join('\n\n');
    if (await copyToClipboard(transcript)) {
      toast.success('Conversación copiada al portapapeles.');
    } else {
      toast.error('No se pudo copiar la conversación.');
    }
  };

  return (
    <header className="relative flex h-[60px] shrink-0 items-center justify-between gap-3 border-b border-line bg-canvas px-3 sm:px-5">
      <button
        type="button"
        onClick={onOpenSidebar}
        aria-label="Abrir menú lateral"
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-hover hover:text-ink lg:hidden"
      >
        <Menu className="h-4 w-4" />
      </button>

      <div className="pointer-events-none absolute left-1/2 flex max-w-[58%] -translate-x-1/2 items-center justify-center gap-2">
        {currentAgent ? (
          <>
            <span key={currentAgent.id} className="inline-flex animate-bot-pop">
              <BotAvatar variant={currentAgent.avatar} size={22} />
            </span>
            <h1 className="truncate text-[12.5px] font-medium text-ink-2">
              {currentAgent.name}
              <span className="text-ink-4">
                {isGroup
                  ? ` · Grupo · ${memberCount} ${memberCount === 1 ? 'bot' : 'bots'}`
                  : ' · Local'}
              </span>
            </h1>
            {project ? (
              <span
                className="hidden h-1.5 w-1.5 shrink-0 rounded-full bg-positive sm:inline-block"
                title={`Proyecto local: ${project.path}`}
              />
            ) : null}
          </>
        ) : (
          <h1 className="text-[12.5px] font-medium text-ink-3">Sin agente</h1>
        )}
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1">
        {currentAgent ? (
          <>
            <button
              type="button"
              onClick={() => void handleShare()}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line-strong bg-panel px-3.5 text-[12px] font-medium text-ink transition-colors hover:bg-hover"
              title="Copiar conversación"
            >
              <Share2 className="h-3.5 w-3.5" />
              Compartir
            </button>
            <button
              type="button"
              onClick={onOpenHistory}
              title={`Historial de chats ${isGroup ? 'del grupo' : 'del agente'} (${agentConversations.length})`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-hover hover:text-ink"
              aria-label="Historial de chats"
            >
              <History className="h-4 w-4" strokeWidth={1.9} />
            </button>
            <button
              type="button"
              onClick={onEditAgent}
              aria-label={isGroup ? 'Editar grupo activo' : 'Editar agente activo'}
              title={isGroup ? 'Editar grupo' : 'Editar agente'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-hover hover:text-ink"
            >
              <Pencil className="h-3.5 w-3.5" strokeWidth={1.9} />
            </button>
            <button
              type="button"
              onClick={onRequestClearChat}
              disabled={!hasMessages}
              title="Limpiar la conversación actual"
              aria-label="Limpiar chat"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-danger-soft hover:text-danger disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-ink-3"
            >
              <Eraser className="h-4 w-4" strokeWidth={1.9} />
            </button>
          </>
        ) : null}
      </div>
    </header>
  );
}
