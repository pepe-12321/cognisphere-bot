import { useEffect, type KeyboardEvent, type RefObject } from 'react';
import { ArrowUp, Plus, Reply, Square, X } from 'lucide-react';
import { LIMITS } from '../../lib/constants';
import { cn } from '../../lib/utils';

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: (text: string) => void;
  onStop: () => void;
  isStreaming: boolean;
  disabled?: boolean;
  agentName: string;
  groupMode?: boolean;
  replyPreview?: { author: string; excerpt: string } | null;
  onCancelReply?: () => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  focusSignal?: number;
  onOpenProject?: () => void;
}

export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  isStreaming,
  disabled = false,
  agentName,
  groupMode = false,
  replyPreview = null,
  onCancelReply,
  inputRef,
  focusSignal = 0,
  onOpenProject,
}: ComposerProps) {
  // Autoajuste de altura hasta ~200px.
  useEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.style.height = 'auto';
    const nextHeight = Math.min(element.scrollHeight, 200);
    element.style.height = `${Math.max(nextHeight, 24)}px`;
  }, [value, inputRef]);

  useEffect(() => {
    if (focusSignal <= 0 || disabled) return;
    const element = inputRef.current;
    if (!element) return;
    element.focus({ preventScroll: true });
    const length = element.value.length;
    element.setSelectionRange(length, length);
  }, [focusSignal, disabled, inputRef]);

  const canSend = !disabled && !isStreaming && value.trim().length > 0;

  const submit = () => {
    const text = value.trim();
    if (!text || disabled || isStreaming) return;
    onSend(text);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      if (event.nativeEvent.isComposing) return;
      event.preventDefault();
      submit();
    }
  };

  return (
    <div className="shrink-0 bg-canvas px-4 pb-3 pt-2 sm:px-6 sm:pb-4">
      <div className="mx-auto w-full max-w-[820px]">
        {replyPreview ? (
          <div className="mb-2 flex items-center gap-2 rounded-xl border border-line bg-panel/60 px-3 py-1.5 text-[11.5px] text-ink-4">
            <Reply className="h-3.5 w-3.5 shrink-0 text-accent" />
            <span className="min-w-0 flex-1 truncate">
              Respondiendo a <strong className="font-medium text-ink-2">{replyPreview.author}</strong>
              {replyPreview.excerpt ? `: ${replyPreview.excerpt}` : ''}
            </span>
            <button
              type="button"
              onClick={onCancelReply}
              aria-label="Cancelar respuesta"
              title="Cancelar respuesta"
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-ink-4 transition-colors hover:bg-hover hover:text-ink"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : null}
        <div
          className={cn(
            'flex items-end gap-2 rounded-[26px] border bg-panel p-2 shadow-[0_12px_36px_rgba(0,0,0,0.22)] transition-[border-color,box-shadow] duration-150',
            isStreaming
              ? 'border-[#4a4034]'
              : 'border-line-strong focus-within:border-[#575757] focus-within:shadow-[0_14px_40px_rgba(0,0,0,0.3)]',
          )}
        >
          <button
            type="button"
            onClick={onOpenProject}
            aria-label="Proyecto local"
            title="Proyecto local"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line-strong bg-[#1f1f1f] text-ink-3 transition-colors hover:bg-hover hover:text-ink"
          >
            <Plus className="h-4 w-4" />
          </button>

          <textarea
            ref={inputRef}
            value={value}
            onChange={(event) => onChange(event.target.value.slice(0, LIMITS.message))}
            onKeyDown={handleKeyDown}
            disabled={disabled}
            rows={1}
            placeholder={
              disabled
                ? 'Crea o selecciona un agente para escribir…'
                : groupMode
                  ? `Mensaje para ${agentName}… (@Nombre o @everyone para mencionar)`
                  : `Mensaje para ${agentName}…`
            }
            aria-label={`Mensaje para ${agentName}`}
            maxLength={LIMITS.message}
            className="block max-h-[200px] min-h-[24px] w-full flex-1 resize-none overflow-y-auto bg-transparent px-2 py-2 text-[14px] leading-[1.55] tracking-normal text-ink outline-none placeholder:text-ink-4 disabled:cursor-not-allowed disabled:opacity-50"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Detener respuesta"
              title="Detener respuesta"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line-strong bg-raised text-ink-2 transition-colors hover:bg-hover hover:text-ink"
            >
              <Square className="h-3 w-3 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={!canSend}
              aria-label="Enviar mensaje"
              title="Enviar mensaje"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-[#151515] transition-[background-color,opacity,transform] duration-150 hover:bg-white active:scale-95 disabled:cursor-not-allowed disabled:bg-[#303030] disabled:text-ink-4 disabled:opacity-80"
            >
              <ArrowUp className="h-4 w-4" strokeWidth={2.2} />
            </button>
          )}
        </div>

        <p className="mt-2 text-center text-[10px] leading-relaxed text-ink-4">
          Cognisphere Bot puede equivocarse. Respuestas con tus proveedores BYOK (modo simulado si
          no hay claves); tus chats se guardan solo en este dispositivo.
        </p>
      </div>
    </div>
  );
}
