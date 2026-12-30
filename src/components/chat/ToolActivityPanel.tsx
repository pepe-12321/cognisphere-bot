import { useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, Loader2, Wrench } from 'lucide-react';
import type { ToolCall, ToolDecision } from '../../types';
import { cn } from '../../lib/utils';
import { summarizeToolCalls } from '../../lib/toolActivity';
import { ToolCallCard } from './ToolCallCard';

interface ToolActivityPanelProps {
  messageId: string;
  toolCalls: ToolCall[];
  isStreaming: boolean;
  silent?: boolean;
  onResolveTool: (
    messageId: string,
    toolCallId: string,
    decision: ToolDecision,
    editedInput?: string,
  ) => void;
  onAnswerQuestion: (messageId: string, toolCallId: string, answer: string | null) => void;
}

export function ToolActivityPanel({
  messageId,
  toolCalls,
  isStreaming,
  silent = false,
  onResolveTool,
  onAnswerQuestion,
}: ToolActivityPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const pendingCalls = toolCalls.filter((call) => call.status === 'pending');
  const otherCalls = toolCalls.filter((call) => call.status !== 'pending');
  const summary = summarizeToolCalls(otherCalls);

  // Al terminar la respuesta, el detalle vuelve a plegarse. El resumen queda
  // visible para poder abrirlo de nuevo en cualquier momento.
  useEffect(() => {
    if (!isStreaming) setExpanded(false);
  }, [isStreaming]);

  const renderCall = (call: ToolCall, compactDetail = false) => (
    <ToolCallCard
      key={call.id}
      call={call}
      defaultExpanded={compactDetail ? false : undefined}
      onApprove={
        call.status === 'pending'
          ? (editedInput) => onResolveTool(messageId, call.id, 'approved', editedInput)
          : undefined
      }
      onReject={
        call.status === 'pending'
          ? () => onResolveTool(messageId, call.id, 'rejected')
          : undefined
      }
      onAnswerQuestion={
        call.kind === 'question' && call.status === 'pending'
          ? (answer) => onAnswerQuestion(messageId, call.id, answer)
          : undefined
      }
    />
  );

  const showSummary = otherCalls.length > 0 && (!silent || summary.failed > 0);
  const showSilentProgress =
    silent &&
    otherCalls.length > 0 &&
    summary.failed === 0 &&
    isStreaming &&
    pendingCalls.length === 0;

  if (!showSummary && !showSilentProgress && pendingCalls.length === 0) return null;

  return (
    <div className="w-full max-w-[86%] space-y-2 sm:max-w-[78%]" data-tool-panel>
      {showSilentProgress ? (
        <div
          className="inline-flex items-center gap-2 rounded-full border border-line bg-[#242424]/70 px-3 py-1.5 text-[11px] text-ink-4"
          role="status"
          data-tool-silent-progress
        >
          <Loader2 className="h-3 w-3 animate-spin text-accent" />
          Procesando…
        </div>
      ) : null}

      {showSummary ? (
        <div className="overflow-hidden rounded-2xl border border-line bg-[#242424] transition-colors">
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
            data-tool-summary
            className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-[#2a2a2a]"
          >
            <span
              className={cn(
                'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border',
                summary.running > 0
                  ? 'border-[#2f423e] bg-[#1b2a27] text-[#7fd3c1]'
                  : summary.failed > 0
                    ? 'border-[#4d2b25] bg-danger-soft text-danger'
                    : 'border-line bg-panel text-ink-3',
              )}
            >
              {summary.running > 0 ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : summary.failed > 0 ? (
                <AlertTriangle className="h-3.5 w-3.5" />
              ) : (
                <Wrench className="h-3.5 w-3.5" strokeWidth={1.8} />
              )}
            </span>

            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-[12px] font-medium tracking-[-0.005em] text-ink-2">
                  {summary.headline}
                </span>
                {summary.failed > 0 ? (
                  <span className="rounded-full border border-[#4d2b25] bg-danger-soft px-2 py-0.5 font-mono text-[8.5px] uppercase tracking-[0.08em] text-danger">
                    {summary.failed} con error
                  </span>
                ) : null}
                {summary.running > 0 ? (
                  <span className="rounded-full border border-[#2f423e] bg-[#1b2a27] px-2 py-0.5 font-mono text-[8.5px] uppercase tracking-[0.08em] text-[#7fd3c1]">
                    en curso
                  </span>
                ) : null}
              </span>
              {summary.detail ? (
                <span className="mt-0.5 block truncate font-mono text-[10.5px] text-ink-4">
                  {summary.detail}
                </span>
              ) : null}
            </span>

            <span className="hidden shrink-0 font-mono text-[9px] uppercase tracking-[0.08em] text-ink-4 sm:inline">
              {expanded ? 'Ocultar' : 'Detalle'}
            </span>
            <ChevronDown
              className={cn(
                'h-3.5 w-3.5 shrink-0 text-ink-4 transition-transform duration-150',
                expanded && 'rotate-180',
              )}
            />
          </button>

          {expanded ? (
            <div className="space-y-3 border-t border-line px-3 py-3 animate-fade-in">
              {summary.groups.map((group) => (
                <div key={group.id} className="space-y-2" data-tool-group={group.id}>
                  <p className="px-1 font-mono text-[9px] uppercase tracking-[0.1em] text-ink-4">
                    {group.count} {group.count === 1 ? group.singular : group.plural}
                  </p>
                  <div className="space-y-2">
                    {group.calls.map((call) => renderCall(call, true))}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {pendingCalls.length > 0 ? (
        <div className="space-y-2">{pendingCalls.map((call) => renderCall(call))}</div>
      ) : null}
    </div>
  );
}
