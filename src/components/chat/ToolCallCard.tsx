import { useEffect, useState } from 'react';
import {
  Bot,
  Smartphone,
  Brain,
  Check,
  ChevronDown,
  CircleSlash,
  Code2,
  Copy,
  FilePenLine,
  FileText,
  GitBranch,
  MessageCircleQuestion,
  Search,
  Terminal,
  UsersRound,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { ToolCall, ToolCallStatus, ToolKind } from '../../types';
import { cn, copyToClipboard } from '../../lib/utils';
import { previewToolOutput } from '../../lib/toolOutput';
import { DiffViewer } from './DiffViewer';
import { RemoteApprovalShare } from './RemoteApprovalShare';
import { Button } from '../ui/Button';

const KIND_ICONS: Record<ToolKind, LucideIcon> = {
  read_file: FileText,
  run_command: Terminal,
  write_file: FilePenLine,
  search: Search,
  git: GitBranch,
  opencode: Code2,
  agent: Bot,
  group: UsersRound,
  memory: Brain,
  question: MessageCircleQuestion,
  generic: Wrench,
};

const STATUS_META: Record<
  ToolCallStatus,
  { label: string; text: string; dot: string; tile: string; border: string }
> = {
  pending: {
    label: 'Permiso',
    text: 'text-ink-2',
    dot: 'bg-ink-3',
    tile: 'border-line-strong bg-[#303030] text-ink-2',
    border: 'border-line-strong',
  },
  running: {
    label: 'Ejecutando…',
    text: 'text-[#7fd3c1]',
    dot: 'bg-[#6fc8b6] animate-pulse',
    tile: 'border-[#2f423e] bg-[#1b2a27] text-[#7fd3c1]',
    border: 'border-line',
  },
  completed: {
    label: 'Completado',
    text: 'text-positive',
    dot: 'bg-positive',
    tile: 'border-[#2e4034] bg-positive-soft text-positive',
    border: 'border-line',
  },
  rejected: {
    label: 'Rechazado',
    text: 'text-ink-3',
    dot: 'bg-ink-4',
    tile: 'border-line bg-panel text-ink-3',
    border: 'border-line',
  },
  failed: {
    label: 'Error',
    text: 'text-danger',
    dot: 'bg-danger',
    tile: 'border-[#4d2b25] bg-danger-soft text-danger',
    border: 'border-line',
  },
  expired: {
    label: 'Expirado',
    text: 'text-ink-4',
    dot: 'bg-ink-4',
    tile: 'border-line bg-panel text-ink-4',
    border: 'border-line',
  },
};

interface ToolCallCardProps {
  call: ToolCall;
  defaultExpanded?: boolean;
  onApprove?: (editedInput?: string) => void;
  onReject?: () => void;
  onAnswerQuestion?: (answer: string | null) => void;
}

export function ToolCallCard({
  call,
  defaultExpanded,
  onApprove,
  onReject,
  onAnswerQuestion,
}: ToolCallCardProps) {
  const [expanded, setExpanded] = useState(
    defaultExpanded ?? (call.status === 'pending' || call.kind === 'agent'),
  );
  const [questionAnswer, setQuestionAnswer] = useState('');
  const [remoteOpen, setRemoteOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState(false);
  const [editedPlan, setEditedPlan] = useState(call.input ?? '');
  const [showFullOutput, setShowFullOutput] = useState(false);
  const [outputCopied, setOutputCopied] = useState(false);
  const outputPreview = call.output ? previewToolOutput(call.output) : null;

  useEffect(() => {
    if (call.status === 'pending') setExpanded(true);
  }, [call.status]);

  useEffect(() => {
    setEditedPlan(call.input ?? '');
    setEditingPlan(false);
  }, [call.id, call.input]);

  const handleCopyOutput = async () => {
    if (!call.output) return;
    if (await copyToClipboard(call.output)) {
      setOutputCopied(true);
      window.setTimeout(() => setOutputCopied(false), 1800);
    }
  };
  const meta = STATUS_META[call.status];
  const Icon = KIND_ICONS[call.kind] ?? Wrench;
  const waitingApproval = call.status === 'pending' && call.requiresApproval;
  const isAgent = call.kind === 'agent';
  const isGroup = call.kind === 'group';
  const isMemory = call.kind === 'memory';
  const isQuestion = call.kind === 'question';
  const plainText = isAgent || isGroup || isMemory || isQuestion;
  const pendingQuestion =
    isQuestion && call.question && call.status === 'pending' && onAnswerQuestion
      ? call.question
      : null;
  const statusLabel =
    isQuestion && call.status === 'pending' ? 'Esperando respuesta' : meta.label;
  const hasDetails = Boolean(
    call.description || call.input || call.output || waitingApproval || pendingQuestion,
  );
  const simulated = Boolean(call.simulated);
  const outputLabel = simulated
    ? 'Salida simulada'
    : isAgent
      ? 'Respuesta del bot'
      : isGroup || isMemory || isQuestion
        ? 'Resultado'
        : 'Salida';
  const footer = simulated
    ? isAgent
      ? 'Delegación simulada · con un modelo real se ejecuta entre tus bots'
      : isGroup
        ? 'Envío simulado al grupo · con un modelo real se publica en el chat grupal'
        : 'Acción simulada · conecta un proveedor BYOK para ejecutarla de verdad'
    : isAgent
      ? 'Delegación local entre bots'
      : isGroup
        ? 'Mensaje publicado en el chat grupal local'
        : isMemory
          ? 'Memoria local persistente del bot'
          : isQuestion
            ? 'Pregunta estructurada al usuario'
            : null;

  return (
    <div
      className={cn(
        'overflow-hidden rounded-2xl border bg-[#262626] transition-colors',
        meta.border,
      )}
      data-tool-call={call.kind}
      data-tool-status={call.status}
    >
      <button
        type="button"
        onClick={() => hasDetails && setExpanded((value) => !value)}
        aria-expanded={hasDetails ? expanded : undefined}
        className={cn(
          'flex w-full items-center gap-3 px-4 py-3 text-left transition-colors',
          hasDetails && 'hover:bg-[#2b2b2b]',
          !hasDetails && 'cursor-default',
        )}
      >
        <span
          className={cn(
            'flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border',
            meta.tile,
          )}
        >
          <Icon className="h-[15px] w-[15px]" strokeWidth={1.8} />
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-[13px] font-medium tracking-[-0.005em] text-ink">
              {call.title}
            </span>
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border border-line bg-[#1e1e1e] px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.1em]',
                meta.text,
              )}
            >
              <span className={cn('h-1 w-1 rounded-full', meta.dot)} aria-hidden="true" />
              {statusLabel}
            </span>
          </span>
          {call.target ? (
            <span className="mt-0.5 block truncate font-mono text-[11px] text-ink-4">
              {call.target}
            </span>
          ) : null}
        </span>

        {hasDetails ? (
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 shrink-0 text-ink-4 transition-transform duration-150',
              expanded && 'rotate-180',
            )}
          />
        ) : null}
      </button>

      {expanded && hasDetails ? (
        <div className="border-t border-line px-4 pb-4 pt-3">
          {!isQuestion && call.description ? (
            <p className="text-[12px] leading-relaxed text-ink-3">{call.description}</p>
          ) : null}

          {call.plan && call.plan.length > 0 ? (
            <div className="mt-2.5 rounded-xl border border-line bg-[#1b1b1b] p-3" data-tool-plan>
              <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-4">
                Plan de ejecución
              </p>
              <ol className="mt-2 space-y-1.5">
                {call.plan.map((step, index) => (
                  <li key={`${index}-${step.slice(0, 24)}`} className="flex items-start gap-2.5 text-[12.5px] leading-relaxed text-ink-2">
                    <span className="mt-px flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-line-strong bg-panel font-mono text-[9.5px] text-accent">
                      {index + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
              {editingPlan && waitingApproval ? (
                <div className="mt-3">
                  <label htmlFor={`plan-edit-${call.id}`} className="text-[11px] font-medium text-ink-3">
                    Edita las instrucciones antes de aprobar
                  </label>
                  <textarea
                    id={`plan-edit-${call.id}`}
                    value={editedPlan}
                    onChange={(event) => setEditedPlan(event.target.value)}
                    rows={6}
                    className="mt-1.5 w-full resize-y rounded-lg border border-line-strong bg-[#161616] px-3 py-2 font-mono text-[11.5px] leading-relaxed text-ink outline-none focus:border-accent/55"
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          {!isQuestion && call.input ? (
            <pre
              className={cn(
                'mt-2.5 overflow-x-auto rounded-xl border border-line bg-[#1b1b1b] px-3 py-2.5 text-ink-2',
                plainText
                  ? 'whitespace-pre-wrap font-sans text-[12px] leading-relaxed'
                  : 'font-mono text-[11.5px] leading-relaxed',
              )}
            >
              <code>
                {call.kind === 'run_command' ? (
                  <span className="select-none text-accent">$ </span>
                ) : null}
                {plainText ? call.input : call.input.replace(/^\$\s*/, '')}
              </code>
            </pre>
          ) : null}

          {call.diff ? <DiffViewer diff={call.diff} path={call.target} /> : null}

          {call.images && call.images.length > 0 ? (
            <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
              {call.images.map((image, index) => (
                <a
                  key={`${image.mimeType}-${index}`}
                  href={image.dataUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="group overflow-hidden rounded-xl border border-line bg-[#171717]"
                  title="Abrir captura completa"
                >
                  <img
                    src={image.dataUrl}
                    alt={image.alt || `Captura devuelta por ${call.title}`}
                    loading="lazy"
                    className="h-auto max-h-[220px] w-full object-contain transition-transform duration-200 group-hover:scale-[1.01]"
                  />
                </a>
              ))}
            </div>
          ) : null}

          {call.output && (!isQuestion || !call.question) ? (
            <div className="mt-2.5 overflow-hidden rounded-xl border border-line bg-[#1b1b1b]">
              <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5">
                <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-4">
                  {outputLabel}
                </span>
                <div className="flex items-center gap-2">
                  {simulated && !plainText && call.status === 'completed' ? (
                    <span className="inline-flex items-center gap-1 font-mono text-[9.5px] uppercase tracking-[0.1em] tabular-nums text-positive">
                      <Check className="h-3 w-3" /> exit 0
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void handleCopyOutput()}
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] text-ink-4 transition-colors hover:bg-hover hover:text-ink-2"
                    aria-label="Copiar salida"
                    title="Copiar salida"
                  >
                    {outputCopied ? <Check className="h-3 w-3 text-positive" /> : <Copy className="h-3 w-3" />}
                    {outputCopied ? 'Copiado' : 'Copiar'}
                  </button>
                </div>
              </div>
              <pre
                className={cn(
                  'max-h-[260px] overflow-auto px-3 py-2.5 text-ink-3',
                  plainText
                    ? 'whitespace-pre-wrap font-sans text-[12px] leading-relaxed'
                    : 'font-mono text-[11.5px] leading-[1.65]',
                )}
              >
                <code>{showFullOutput ? call.output : (outputPreview?.text ?? call.output)}</code>
              </pre>
              {outputPreview?.truncated ? (
                <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-1.5">
                  <span className="font-mono text-[9px] uppercase tracking-[0.08em] text-ink-4">
                    {showFullOutput
                      ? `${outputPreview.totalLines} líneas · salida completa`
                      : `Vista compacta · ${outputPreview.totalLines} líneas`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowFullOutput((value) => !value)}
                    className="rounded-md px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] text-accent transition-colors hover:text-accent-strong"
                  >
                    {showFullOutput ? 'Ver resumen' : 'Ver salida completa'}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {call.question ? (
            <div className="mt-1 rounded-xl border border-line-strong bg-canvas/70 p-3">
              {call.question.reason ? (
                <p className="text-[11px] leading-relaxed text-ink-4">{call.question.reason}</p>
              ) : null}
              <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-ink-2">
                {call.question.text}
              </p>
              {pendingQuestion ? (
                <>
                  {call.question.options.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {call.question.options.map((option) => (
                        <button
                          key={option}
                          type="button"
                          onClick={() => onAnswerQuestion?.(option)}
                          className="rounded-full border border-line-strong bg-panel px-3 py-1.5 text-left text-[12px] font-medium text-ink-2 transition-colors hover:bg-hover hover:text-ink"
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <form
                    className="mt-3 flex items-center gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const answer = questionAnswer.trim();
                      if (!answer) return;
                      onAnswerQuestion?.(answer);
                      setQuestionAnswer('');
                    }}
                  >
                    <input
                      value={questionAnswer}
                      onChange={(event) => setQuestionAnswer(event.target.value)}
                      placeholder="Escribe tu respuesta…"
                      aria-label="Respuesta a la pregunta del bot"
                      className="h-9 min-w-0 flex-1 rounded-lg border border-line-strong bg-[#1c1c1c] px-3 text-[12.5px] text-ink outline-none placeholder:text-ink-4 focus:border-accent/55"
                    />
                    <Button type="submit" size="sm" disabled={!questionAnswer.trim()}>
                      Responder
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => onAnswerQuestion?.(null)}
                      className="h-8 px-2.5 text-[11.5px]"
                    >
                      Omitir
                    </Button>
                  </form>
                </>
              ) : call.status === 'completed' && call.question.answer ? (
                <p className="mt-2.5 rounded-lg border border-[#2f4034] bg-positive-soft/40 px-3 py-2 text-[12.5px] text-ink-2">
                  <span className="font-medium text-positive">Respuesta:</span>{' '}
                  {call.question.answer}
                </p>
              ) : call.status === 'rejected' || call.status === 'expired' ? (
                <p className="mt-2 text-[11.5px] text-ink-4">
                  {call.output || 'El usuario no respondió la pregunta.'}
                </p>
              ) : null}
            </div>
          ) : null}

          {waitingApproval ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
              <p className="text-[11.5px] leading-relaxed text-ink-4">
                El agente necesita tu permiso antes de continuar.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {call.plan && call.plan.length > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setEditingPlan((value) => !value)}
                    className="h-8 rounded-full border-line-strong bg-transparent px-3.5 text-[12px] text-ink hover:bg-hover"
                  >
                    <FilePenLine className="h-3.5 w-3.5" />
                    {editingPlan ? 'Ver plan' : 'Editar'}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setRemoteOpen((value) => !value)}
                  className="h-8 rounded-full border-line-strong bg-transparent px-3.5 text-[12px] text-ink hover:bg-hover"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  Remoto E2EE
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => onReject?.()}
                  disabled={!onReject}
                  className="h-8 rounded-full border-line-strong bg-transparent px-3.5 text-[12px] text-ink hover:bg-hover"
                >
                  <X className="h-3.5 w-3.5" />
                  {call.plan && call.plan.length > 0 ? 'Cancelar' : 'Rechazar'}
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    if (!onApprove) return;
                    const trimmed = editedPlan.trim();
                    const changed = trimmed.length > 0 && trimmed !== (call.input ?? '').trim();
                    onApprove(changed ? trimmed : undefined);
                  }}
                  disabled={!onApprove || (editingPlan && editedPlan.trim().length === 0)}
                  className="h-8 rounded-full px-4 text-[12px]"
                >
                  <Check className="h-3.5 w-3.5" />
                  {call.plan && call.plan.length > 0 ? 'Aprobar plan' : 'Aprobar'}
                </Button>
              </div>
            </div>
          ) : null}

          {waitingApproval && remoteOpen ? (
            <RemoteApprovalShare
              call={call}
              onApprove={() => onApprove?.(undefined)}
              onReject={() => onReject?.()}
            />
          ) : null}

          {call.status === 'rejected' || call.status === 'expired' ? (
            <p className="mt-2.5 flex items-center gap-1.5 text-[11px] text-ink-4">
              <CircleSlash className="h-3 w-3" />
              {call.status === 'rejected'
                ? 'No se ejecutó ninguna acción.'
                : 'La acción caducó porque la generación se detuvo.'}
            </p>
          ) : null}

          {footer ? (
            <p className="mt-2.5 text-right font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-4/80">
              {footer}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
