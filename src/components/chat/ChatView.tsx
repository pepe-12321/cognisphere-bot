import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, HardDrive, MessageSquare, Plus, ShieldCheck, Sparkles, X } from 'lucide-react';
import type { Message, ToolDecision } from '../../types';
import { useWorkspace } from '../../providers/workspace/WorkspaceProvider';
import { Button } from '../ui/Button';
import { ChatEmptyState } from './ChatEmptyState';
import { Composer } from './Composer';
import { MessageList } from './MessageList';

function EmptyAgentsState({ onCreateAgent }: { onCreateAgent: () => void }) {
  return (
    <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-12 text-center">
      <div
        className="pointer-events-none absolute inset-0 bg-dot-grid-soft opacity-50 mask-fade-b"
        aria-hidden="true"
      />
      <div className="relative w-full max-w-[460px] animate-rise-in">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-line-strong bg-panel text-ink-3 shadow-[0_16px_44px_rgba(0,0,0,0.3)]">
          <Bot className="h-7 w-7" strokeWidth={1.6} />
        </div>
        <p className="mt-6 font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
          Espacio local vacío
        </p>
        <h2 className="mt-3 text-balance text-[27px] font-semibold leading-[1.14] tracking-[-0.03em] text-ink sm:text-[31px]">
          Empieza creando tu primer agente
        </h2>
        <p className="mx-auto mt-3 max-w-[400px] text-[13.5px] leading-relaxed text-ink-3 text-pretty">
          Un agente define cómo responde Cognisphere Bot: su nombre, enfoque y personalidad. Se
          guarda solo en este dispositivo y puedes editarlo cuando quieras.
        </p>
        <Button size="lg" className="mt-7" onClick={onCreateAgent}>
          <Plus className="h-4 w-4" />
          Crear mi primer agente
        </Button>

        <ul className="mx-auto mt-7 flex max-w-[390px] flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[11px] text-ink-4">
          <li className="inline-flex items-center gap-1.5">
            <HardDrive className="h-3.5 w-3.5 text-positive" strokeWidth={1.8} />
            Solo almacenamiento local
          </li>
          <li className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-positive" strokeWidth={1.8} />
            Sin enviar datos a la nube
          </li>
          <li className="inline-flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-accent" strokeWidth={1.8} />
            Respuestas mock integradas
          </li>
        </ul>
      </div>
    </div>
  );
}

export function ChatView({
  onCreateAgent,
  onOpenProject,
}: {
  onCreateAgent: () => void;
  onOpenProject?: () => void;
}) {
  const { currentAgent, agents, activeConversation, silentTools, actions } = useWorkspace();
  const [input, setInput] = useState('');
  const [focusSignal, setFocusSignal] = useState(0);
  const [replyTargetId, setReplyTargetId] = useState<string | null>(null);
  const [threadRootId, setThreadRootId] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const agentId = currentAgent?.id ?? null;
  const conversationId = activeConversation?.id ?? null;
  const resolveToolApproval = actions.resolveToolApproval;
  const answerPersonQuestion = actions.answerPersonQuestion;
  const retryAssistantMessage = actions.retryAssistantMessage;
  const toggleReaction = actions.toggleReaction;

  const handleResolveTool = useCallback(
    (
      assistantMessageId: string,
      toolCallId: string,
      decision: ToolDecision,
      editedInput?: string,
    ) => {
      if (!conversationId) return;
      resolveToolApproval(
        conversationId,
        assistantMessageId,
        toolCallId,
        decision,
        editedInput,
      );
    },
    [conversationId, resolveToolApproval],
  );

  const handleAnswerQuestion = useCallback(
    (assistantMessageId: string, toolCallId: string, answer: string | null) => {
      if (!conversationId) return;
      void assistantMessageId;
      answerPersonQuestion(conversationId, toolCallId, answer);
    },
    [answerPersonQuestion, conversationId],
  );

  const handleRetry = useCallback(
    (assistantMessageId: string) => {
      if (!conversationId) return;
      retryAssistantMessage(conversationId, assistantMessageId);
    },
    [conversationId, retryAssistantMessage],
  );

  const handleReply = useCallback((messageId: string) => {
    setReplyTargetId(messageId);
    setFocusSignal((value) => value + 1);
  }, []);

  const handleToggleReaction = useCallback(
    (messageId: string, emoji: string) => {
      if (!conversationId) return;
      toggleReaction(conversationId, messageId, emoji);
    },
    [conversationId, toggleReaction],
  );

  const handleOpenThread = useCallback((messageId: string) => {
    setThreadRootId(messageId);
    setReplyTargetId(null);
  }, []);

  useEffect(() => {
    setInput('');
    setReplyTargetId(null);
    setThreadRootId(null);
    if (agentId) setFocusSignal((value) => value + 1);
  }, [agentId, conversationId]);

  if (!currentAgent) {
    return <EmptyAgentsState onCreateAgent={onCreateAgent} />;
  }

  const messages = activeConversation?.messages ?? [];
  const isStreaming = messages.some((message) => message.status === 'streaming');
  const rootMessage = threadRootId
    ? messages.find((message) => message.id === threadRootId)
    : undefined;
  const effectiveThreadRootId = rootMessage ? threadRootId : null;
  const visibleMessages = rootMessage
    ? messages.filter(
        (message) => message.id === rootMessage.id || message.threadRootId === rootMessage.id,
      )
    : messages;
  const replyTarget = replyTargetId
    ? messages.find((message) => message.id === replyTargetId)
    : undefined;
  const messageAuthorName = (message: Message): string =>
    message.role === 'user'
      ? 'Tú'
      : (agents.find((agent) => agent.id === message.authorAgentId)?.name ?? currentAgent.name);
  const replyPreview = replyTarget
    ? {
        author: messageAuthorName(replyTarget),
        excerpt: replyTarget.content.replace(/\s+/g, ' ').trim().slice(0, 140),
      }
    : null;

  const handleSuggestion = (prompt: string) => {
    setInput(prompt);
    setFocusSignal((value) => value + 1);
  };

  const handleSend = (text: string) => {
    const replyToId =
      replyTarget?.id ?? (effectiveThreadRootId ? effectiveThreadRootId : null);
    actions.sendMessage(text, replyToId ? { replyToId } : undefined);
    setInput('');
    setReplyTargetId(null);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {effectiveThreadRootId && rootMessage ? (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-panel/50 px-4 py-2 text-[12px] text-ink-3 sm:px-6">
          <span className="flex min-w-0 items-center gap-2">
            <MessageSquare className="h-3.5 w-3.5 shrink-0 text-accent" />
            <span className="truncate">
              Viendo hilo de <strong className="font-medium text-ink-2">{messageAuthorName(rootMessage)}</strong>
              : «{rootMessage.content.replace(/\s+/g, ' ').trim().slice(0, 90)}»
            </span>
          </span>
          <button
            type="button"
            onClick={() => {
              setThreadRootId(null);
              setReplyTargetId(null);
            }}
            className="inline-flex items-center gap-1 rounded-full border border-line-strong bg-panel px-2.5 py-1 text-[11px] font-medium text-ink-3 transition-colors hover:bg-hover hover:text-ink"
          >
            <X className="h-3 w-3" />
            Volver a toda la conversación
          </button>
        </div>
      ) : null}

      {!activeConversation || messages.length === 0 ? (
        <ChatEmptyState agent={currentAgent} agents={agents} onSuggestion={handleSuggestion} />
      ) : (
        <MessageList
          key={`${activeConversation.id}:${effectiveThreadRootId ?? 'all'}`}
          agent={currentAgent}
          agents={agents}
          messages={visibleMessages}
          conversationId={activeConversation.id}
          isThreadView={Boolean(effectiveThreadRootId)}
          silentTools={currentAgent.silentTools ?? silentTools}
          onResolveTool={handleResolveTool}
          onAnswerQuestion={handleAnswerQuestion}
          onRetry={handleRetry}
          onReply={handleReply}
          onToggleReaction={handleToggleReaction}
          onOpenThread={handleOpenThread}
        />
      )}

      <Composer
        value={input}
        onChange={setInput}
        onSend={handleSend}
        replyPreview={replyPreview}
        onCancelReply={() => setReplyTargetId(null)}
        onStop={() => {
          if (activeConversation) {
            actions.stopStreaming(activeConversation.id);
          }
        }}
        isStreaming={isStreaming}
        agentName={currentAgent.name}
        groupMode={currentAgent.kind === 'group'}
        inputRef={textareaRef}
        focusSignal={focusSignal}
        onOpenProject={onOpenProject}
      />
    </div>
  );
}
