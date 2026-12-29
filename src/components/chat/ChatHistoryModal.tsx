import { useEffect, useState } from 'react';
import { Check, MessageSquare, Plus, Search, Trash2 } from 'lucide-react';
import type { Conversation } from '../../types';
import { cn, formatRelativeTime, truncate } from '../../lib/utils';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface ChatHistoryModalProps {
  open: boolean;
  conversations: Conversation[];
  activeConversationId?: string;
  agentName: string;
  onClose: () => void;
  onSelect: (agentId: string, conversationId: string) => void;
  onCreateNew: () => void;
  onRequestDelete: (conversation: Conversation) => void;
}

function previewOf(conversation: Conversation): string {
  const lastWithText = [...conversation.messages]
    .reverse()
    .find((message) => message.content.trim().length > 0);
  if (lastWithText) return truncate(lastWithText.content, 82);
  const hasToolOnly = conversation.messages.some((message) => (message.toolCalls?.length ?? 0) > 0);
  return hasToolOnly ? 'Acciones de herramienta sin texto' : 'Sin mensajes todavía';
}

export function ChatHistoryModal({
  open,
  conversations,
  activeConversationId,
  agentName,
  onClose,
  onSelect,
  onCreateNew,
  onRequestDelete,
}: ChatHistoryModalProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const needle = query.trim().toLocaleLowerCase('es');
  const visibleConversations = needle
    ? conversations.filter((conversation) => {
        const haystack = [
          conversation.title,
          previewOf(conversation),
          ...conversation.messages.map((message) => message.content),
        ]
          .join('\n')
          .toLocaleLowerCase('es');
        return haystack.includes(needle);
      })
    : conversations;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Historial de chats"
      description={`Conversaciones locales guardadas con ${agentName}. Solo existen en este dispositivo.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cerrar
          </Button>
          <Button
            onClick={() => {
              onCreateNew();
              onClose();
            }}
          >
            <Plus className="h-4 w-4" />
            Nuevo chat
          </Button>
        </>
      }
    >
      <div className="relative mb-3">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-4"
          aria-hidden="true"
        />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar por título o mensaje…"
          aria-label="Buscar en el historial"
          className="h-9 w-full rounded-lg border border-line-strong bg-canvas pl-8 pr-3 text-[12.5px] text-ink outline-none placeholder:text-ink-4 focus:border-accent/55"
        />
      </div>
      {visibleConversations.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong px-3.5 py-6 text-center text-[12px] text-ink-4">
          {conversations.length === 0
            ? 'Todavía no hay conversaciones para este agente.'
            : `Sin resultados para «${query.trim()}».`}
        </p>
      ) : null}
      <ul className="space-y-1.5">
        {visibleConversations.map((conversation) => {
          const active = conversation.id === activeConversationId;
          const streaming = conversation.messages.some((message) => message.status === 'streaming');
          return (
            <li key={conversation.id} className="group relative">
              <button
                type="button"
                onClick={() => {
                  onSelect(conversation.agentId, conversation.id);
                  onClose();
                }}
                className={cn(
                  'flex w-full items-start gap-3 rounded-xl border py-3 pl-3 pr-[52px] text-left transition-colors',
                  active
                    ? 'border-line-strong bg-raised'
                    : 'border-transparent hover:border-line hover:bg-panel',
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border',
                    active
                      ? 'border-[#4a3524] bg-accent-soft text-accent'
                      : 'border-line bg-panel text-ink-4',
                  )}
                >
                  {active ? <Check className="h-3.5 w-3.5" /> : <MessageSquare className="h-3.5 w-3.5" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-[13px] font-medium text-ink-2">
                      {conversation.title || 'Nuevo chat'}
                    </span>
                    {streaming ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[9.5px] uppercase tracking-[0.1em] text-accent">
                        <span className="h-1 w-1 animate-pulse rounded-full bg-accent" />
                        En curso
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block truncate text-[12px] text-ink-4">
                    {previewOf(conversation)}
                  </span>
                  <span className="mt-1.5 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.1em] tabular-nums text-ink-4">
                    <span>{formatRelativeTime(conversation.updatedAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {conversation.messages.length}{' '}
                      {conversation.messages.length === 1 ? 'mensaje' : 'mensajes'}
                    </span>
                  </span>
                </span>
              </button>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onRequestDelete(conversation);
                }}
                aria-label={`Eliminar chat ${conversation.title || 'Nuevo chat'}`}
                title="Eliminar chat"
                className="absolute right-3 top-3 inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-4 opacity-100 transition-colors hover:bg-danger-soft hover:text-danger sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 flex items-center justify-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-4">
        <span className="h-1 w-1 rounded-full bg-positive" aria-hidden="true" />
        Historial persistido en tu disco local
      </p>
    </Modal>
  );
}
