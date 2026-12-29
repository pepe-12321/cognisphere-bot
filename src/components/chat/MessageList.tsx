import { memo, useCallback, useEffect, useRef } from 'react';
import { AlertTriangle, MessageSquare, Reply, RotateCcw, Square } from 'lucide-react';
import type { Agent, Message, ToolDecision } from '../../types';
import { cn, formatTime } from '../../lib/utils';
import { BotAvatar } from '../bots/BotAvatar';
import { Button } from '../ui/Button';
import { ToolCallCard } from './ToolCallCard';
import { TypingIndicator } from './TypingIndicator';
import { Markdown } from './Markdown';

interface MessageListProps {
  agent: Agent;
  agents: Agent[];
  messages: Message[];
  conversationId: string;
  isThreadView?: boolean;
  onResolveTool: (messageId: string, toolCallId: string, decision: ToolDecision) => void;
  onAnswerQuestion: (messageId: string, toolCallId: string, answer: string | null) => void;
  onRetry: (messageId: string) => void;
  onReply: (messageId: string) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onOpenThread: (messageId: string) => void;
}

const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉'];

interface ReplyPreview {
  author: string;
  excerpt: string;
}

function dateLabel(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return `Hoy · ${formatTime(iso)}`;
  const formatted = date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  return `${formatted} · ${formatTime(iso)}`;
}

function ReplyQuote({
  preview,
  align,
}: {
  preview: ReplyPreview;
  align: 'start' | 'end';
}) {
  return (
    <div
      className={cn(
        'max-w-[86%] rounded-xl border border-line bg-panel/60 px-3 py-1.5 text-[11.5px] leading-relaxed text-ink-4 sm:max-w-[78%]',
        align === 'end' && 'self-end',
      )}
    >
      <span className="mr-1.5 font-medium text-ink-3">↩ {preview.author}</span>
      <span>{preview.excerpt}</span>
    </div>
  );
}

function ReactionChips({
  message,
  onReact,
}: {
  message: Message;
  onReact: (messageId: string, emoji: string) => void;
}) {
  const entries = Object.entries(message.reactions ?? {}).filter(([, users]) => users.length > 0);
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {entries.map(([emoji, users]) => {
        const active = users.includes('user');
        return (
          <button
            key={emoji}
            type="button"
            onClick={() => onReact(message.id, emoji)}
            aria-pressed={active}
            title={active ? 'Quitar tu reacción' : `Reaccionar con ${emoji}`}
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11.5px] leading-none transition-colors',
              active
                ? 'border-accent/50 bg-accent-soft/70 text-ink'
                : 'border-line bg-panel/70 text-ink-3 hover:border-line-strong hover:text-ink',
            )}
          >
            <span>{emoji}</span>
            {users.length > 1 ? <span className="tabular-nums">{users.length}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

function MessageActions({
  message,
  align,
  replyCount,
  isThreadView,
  onReply,
  onReact,
  onOpenThread,
}: {
  message: Message;
  align: 'start' | 'end';
  replyCount: number;
  isThreadView: boolean;
  onReply: (messageId: string) => void;
  onReact: (messageId: string, emoji: string) => void;
  onOpenThread: (messageId: string) => void;
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100',
        align === 'end' && 'justify-end',
      )}
    >
      <button
        type="button"
        onClick={() => onReply(message.id)}
        className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium text-ink-4 transition-colors hover:bg-hover hover:text-ink-2"
        title="Responder a este mensaje"
      >
        <Reply className="h-3 w-3" />
        Responder
      </button>
      {replyCount > 0 && !isThreadView ? (
        <button
          type="button"
          onClick={() => onOpenThread(message.id)}
          className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium text-ink-4 transition-colors hover:bg-hover hover:text-ink-2"
          title="Ver las respuestas de este mensaje"
        >
          <MessageSquare className="h-3 w-3" />
          {replyCount} {replyCount === 1 ? 'respuesta' : 'respuestas'}
        </button>
      ) : null}
      {QUICK_REACTIONS.map((emoji) => {
        const active = message.reactions?.[emoji]?.includes('user') ?? false;
        return (
          <button
            key={emoji}
            type="button"
            onClick={() => onReact(message.id, emoji)}
            aria-label={`Reaccionar con ${emoji}`}
            aria-pressed={active}
            title={`Reaccionar con ${emoji}`}
            className={cn(
              'inline-flex h-6 w-6 items-center justify-center rounded-full text-[12px] leading-none transition-colors hover:bg-hover',
              active && 'bg-accent-soft/70',
            )}
          >
            {emoji}
          </button>
        );
      })}
    </div>
  );
}

interface SharedMessageProps {
  replyPreview: ReplyPreview | null;
  replyCount: number;
  isThreadView: boolean;
  onReply: (messageId: string) => void;
  onReact: (messageId: string, emoji: string) => void;
  onOpenThread: (messageId: string) => void;
}

function AssistantMessageComponent({
  message,
  agent,
  agents,
  index,
  replyPreview,
  replyCount,
  isThreadView,
  onResolveTool,
  onAnswerQuestion,
  onRetry,
  onReply,
  onReact,
  onOpenThread,
}: SharedMessageProps & {
  message: Message;
  agent: Agent;
  agents: Agent[];
  index: number;
  onResolveTool: (messageId: string, toolCallId: string, decision: ToolDecision) => void;
  onAnswerQuestion: (messageId: string, toolCallId: string, answer: string | null) => void;
  onRetry: (messageId: string) => void;
}) {
  const isGroup = agent.kind === 'group';
  const author = message.authorAgentId
    ? (agents.find((item) => item.id === message.authorAgentId) ?? agent)
    : agent;
  const showAuthor = isGroup && Boolean(message.authorAgentId);
  const toolCalls = message.toolCalls ?? [];
  const isStreaming = message.status === 'streaming';
  const hasText = message.content.trim().length > 0;
  const hasActiveTool = toolCalls.some(
    (call) => call.status === 'pending' || call.status === 'running',
  );
  const hasAnyContent = hasText || toolCalls.length > 0;

  return (
    <article
      className="group flex animate-message-in flex-col items-start gap-2"
      style={{ animationDelay: `${Math.min(index, 6) * 35}ms` }}
      aria-label={`Respuesta de ${author.name}`}
    >
      {showAuthor ? (
        <div className="flex items-center gap-2 pl-0.5">
          <BotAvatar variant={author.avatar} size={24} />
          <span className="text-[12px] font-medium text-ink-2">{author.name}</span>
        </div>
      ) : null}

      {replyPreview ? <ReplyQuote preview={replyPreview} align="start" /> : null}

      {toolCalls.length > 0 ? (
        <div className="w-full max-w-[86%] space-y-2 sm:max-w-[78%]">
          {toolCalls.map((call) => (
            <ToolCallCard
              key={call.id}
              call={call}
              onApprove={
                call.status === 'pending'
                  ? () => onResolveTool(message.id, call.id, 'approved')
                  : undefined
              }
              onReject={
                call.status === 'pending'
                  ? () => onResolveTool(message.id, call.id, 'rejected')
                  : undefined
              }
              onAnswerQuestion={
                call.kind === 'question' && call.status === 'pending'
                  ? (answer) => onAnswerQuestion(message.id, call.id, answer)
                  : undefined
              }
            />
          ))}
        </div>
      ) : null}

      {hasText ? (
        <div className="max-w-[88%] rounded-[18px] rounded-tl-[6px] bg-[#2b2b2b] px-4 py-3 text-[14px] leading-[1.65] text-ink sm:max-w-[80%]">
          <Markdown content={message.content} />
        </div>
      ) : null}

      {isStreaming && !hasAnyContent ? <TypingIndicator label="Escribiendo" /> : null}

      {isStreaming && hasText && !hasActiveTool ? <TypingIndicator label="Generando" /> : null}

      {message.status === 'cancelled' ? (
        <p className="flex items-center gap-1.5 px-1 text-[11.5px] text-ink-4">
          <Square className="h-2.5 w-2.5 fill-current" />
          {hasAnyContent
            ? 'Respuesta detenida por el usuario.'
            : 'Respuesta detenida antes de empezar.'}
        </p>
      ) : null}

      {message.status === 'error' ? (
        <div
          role="alert"
          className="w-full max-w-[86%] rounded-2xl border border-[#5a2f2f] bg-danger-soft/60 px-4 py-3 sm:max-w-[78%]"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-medium text-danger-strong">
                No se pudo completar la respuesta
              </p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-ink-3">
                {message.error || 'Ha ocurrido un error inesperado en el proveedor.'}
              </p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onRetry(message.id)}
              className="h-7 rounded-full px-3 text-[11.5px]"
            >
              <RotateCcw className="h-3 w-3" />
              Reintentar
            </Button>
          </div>
        </div>
      ) : null}

      <ReactionChips message={message} onReact={onReact} />
      {message.status !== 'streaming' ? (
        <MessageActions
          message={message}
          align="start"
          replyCount={replyCount}
          isThreadView={isThreadView}
          onReply={onReply}
          onReact={onReact}
          onOpenThread={onOpenThread}
        />
      ) : null}
    </article>
  );
}

const AssistantMessage = memo(AssistantMessageComponent);

function UserMessageComponent({
  message,
  index,
  replyPreview,
  onReply,
  onReact,
}: SharedMessageProps & {
  message: Message;
  index: number;
}) {
  return (
    <article
      className="group flex animate-message-in flex-col items-end gap-2"
      style={{ animationDelay: `${Math.min(index, 6) * 35}ms` }}
      aria-label="Tu mensaje"
    >
      {replyPreview ? <ReplyQuote preview={replyPreview} align="end" /> : null}
      <div className="max-w-[88%] whitespace-pre-wrap break-words rounded-[18px] rounded-br-[6px] bg-[#f2f2f2] px-4 py-2.5 text-[14px] leading-[1.55] tracking-normal text-[#181818] sm:max-w-[76%]">
        {message.content}
      </div>
      <ReactionChips message={message} onReact={onReact} />
      <MessageActions
        message={message}
        align="end"
        replyCount={0}
        isThreadView
        onReply={onReply}
        onReact={onReact}
        onOpenThread={() => undefined}
      />
    </article>
  );
}

const UserMessage = memo(UserMessageComponent);

export function MessageList({
  agent,
  agents,
  messages,
  conversationId,
  isThreadView = false,
  onResolveTool,
  onAnswerQuestion,
  onRetry,
  onReply,
  onToggleReaction,
  onOpenThread,
}: MessageListProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const lastMessage = messages[messages.length - 1];
  const activitySignature = messages
    .map(
      (message) =>
        `${message.status}:${message.content.length}:${(message.toolCalls ?? [])
          .map((call) => call.status)
          .join('.')}:${Object.values(message.reactions ?? {}).flat().length}`,
    )
    .join('|');
  const handleResolveTool = useCallback(
    (messageId: string, toolCallId: string, decision: ToolDecision) => {
      onResolveTool(messageId, toolCallId, decision);
    },
    [onResolveTool],
  );
  const handleAnswerQuestion = useCallback(
    (messageId: string, toolCallId: string, answer: string | null) => {
      onAnswerQuestion(messageId, toolCallId, answer);
    },
    [onAnswerQuestion],
  );
  const handleRetry = useCallback(
    (messageId: string) => {
      onRetry(messageId);
    },
    [onRetry],
  );
  const handleReply = useCallback(
    (messageId: string) => {
      onReply(messageId);
    },
    [onReply],
  );
  const handleReact = useCallback(
    (messageId: string, emoji: string) => {
      onToggleReaction(messageId, emoji);
    },
    [onToggleReaction],
  );
  const handleOpenThread = useCallback(
    (messageId: string) => {
      onOpenThread(messageId);
    },
    [onOpenThread],
  );

  const byId = new Map(messages.map((message) => [message.id, message]));
  const replyCounts = new Map<string, number>();
  for (const message of messages) {
    if (message.threadRootId) {
      replyCounts.set(message.threadRootId, (replyCounts.get(message.threadRootId) ?? 0) + 1);
    }
  }
  const authorName = (message: Message): string => {
    if (message.role === 'user') return 'Tú';
    return (
      agents.find((item) => item.id === message.authorAgentId)?.name ?? agent.name
    );
  };
  const replyPreviewFor = (message: Message): ReplyPreview | null => {
    if (!message.replyToId) return null;
    const parent = byId.get(message.replyToId);
    if (!parent) return null;
    return {
      author: authorName(parent),
      excerpt: parent.content.replace(/\s+/g, ' ').trim().slice(0, 160),
    };
  };

  // Al cambiar de conversación, saltar al final.
  useEffect(() => {
    nearBottomRef.current = true;
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [conversationId]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    if (lastMessage?.role === 'user') nearBottomRef.current = true;
    if (!nearBottomRef.current) return;
    element.scrollTop = element.scrollHeight;
  }, [messages.length, activitySignature, lastMessage?.role]);

  return (
    <div
      ref={scrollRef}
      onScroll={(event) => {
        const element = event.currentTarget;
        nearBottomRef.current =
          element.scrollHeight - element.scrollTop - element.clientHeight < 140;
      }}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      role="log"
      aria-label={`Conversación con ${agent.name}`}
      aria-live="polite"
    >
      <div className="mx-auto flex w-full max-w-[820px] flex-col gap-5 px-5 pb-8 pt-6 sm:px-8 sm:pt-8">
        {messages.length > 0 ? (
          <p className="mb-1 text-center font-mono text-[10.5px] tabular-nums text-ink-4">
            {dateLabel(messages[0].createdAt)}
          </p>
        ) : null}
        {messages.map((message, index) =>
          message.role === 'user' ? (
            <UserMessage
              key={message.id}
              message={message}
              index={index}
              replyPreview={replyPreviewFor(message)}
              replyCount={0}
              isThreadView={isThreadView}
              onReply={handleReply}
              onReact={handleReact}
              onOpenThread={handleOpenThread}
            />
          ) : (
            <AssistantMessage
              key={message.id}
              message={message}
              agent={agent}
              agents={agents}
              index={index}
              replyPreview={replyPreviewFor(message)}
              replyCount={replyCounts.get(message.id) ?? 0}
              isThreadView={isThreadView}
              onResolveTool={handleResolveTool}
              onAnswerQuestion={handleAnswerQuestion}
              onRetry={handleRetry}
              onReply={handleReply}
              onReact={handleReact}
              onOpenThread={handleOpenThread}
            />
          ),
        )}
      </div>
    </div>
  );
}
