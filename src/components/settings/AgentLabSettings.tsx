import { useEffect, useMemo, useState } from 'react';
import { FlaskConical, Play, Plus, Square, Trash2 } from 'lucide-react';
import {
  createAgentLabCase,
  loadLabCases,
  runAgentLabCases,
  saveLabCases,
  type AgentLabCase,
  type AgentLabResult,
} from '../../lib/agentLab';
import { loadByokAccounts, makeRequestId, streamByokChat, type ByokAccountPublic } from '../../lib/byok';
import { MockChatProvider } from '../../providers/chat/mockProvider';
import { useWorkspace } from '../../providers/workspace/WorkspaceProvider';
import { useI18n } from '../../lib/useI18n';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { Input, Textarea } from '../ui/Field';
import { cn } from '../../lib/utils';

interface AgentLabSettingsProps {
  userId: string;
}

const DEFAULT_CASES: AgentLabCase[] = [
  {
    id: 'lab_seed_1',
    name: 'Respuesta en español',
    prompt: 'Explícame en una frase qué es un agente local-first.',
    expected: 'local',
  },
  {
    id: 'lab_seed_2',
    name: 'Plan de tres pasos',
    prompt: 'Dame un plan de 3 pasos para revisar un proyecto.',
    expected: '1',
  },
];

export function AgentLabSettings({ userId }: AgentLabSettingsProps) {
  const toast = useToast();
  const { t } = useI18n();
  const { agents } = useWorkspace();
  const [cases, setCases] = useState<AgentLabCase[]>(() => {
    const stored = loadLabCases();
    return stored.length > 0 ? stored : DEFAULT_CASES;
  });
  const [accounts, setAccounts] = useState<ByokAccountPublic[]>([]);
  const [target, setTarget] = useState<string>('simulated');
  const [agentId, setAgentId] = useState<string>('');
  const [results, setResults] = useState<AgentLabResult[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useState(() => ({ current: null as AbortController | null }))[0];

  const bots = useMemo(() => agents.filter((agent) => agent.kind !== 'group'), [agents]);

  useEffect(() => {
    saveLabCases(cases);
  }, [cases]);

  useEffect(() => {
    let active = true;
    void loadByokAccounts(userId)
      .then((next) => {
        if (active) setAccounts(next.filter((account) => account.enabled));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(() => {
    if (!agentId || !bots.some((bot) => bot.id === agentId)) {
      setAgentId(bots[0]?.id ?? '');
    }
  }, [bots, agentId]);

  const targets = useMemo(() => {
    const list: Array<{ value: string; label: string }> = [
      { value: 'simulated', label: t('lab.simulated') },
    ];
    for (const account of accounts) {
      for (const model of account.models) {
        list.push({ value: `${account.id}::${model}`, label: `${account.name} · ${model}` });
      }
    }
    return list;
  }, [accounts, t]);

  const updateCase = (id: string, patch: Partial<AgentLabCase>) => {
    setCases((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const addCase = () => {
    setCases((current) => [...current, createAgentLabCase(current.length + 1)]);
  };

  const removeCase = (id: string) => {
    setCases((current) => current.filter((item) => item.id !== id));
  };

  const stop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
  };

  const run = async () => {
    if (running) return;
    if (cases.length === 0) {
      setError(t('lab.noCases'));
      return;
    }
    setError(null);
    setResults([]);
    setRunning(true);
    const controller = new AbortController();
    abortRef.current = controller;
    const agent = bots.find((bot) => bot.id === agentId) ?? bots[0];
    const [accountId, model] = target.split('::');
    const systemPrompt =
      agent?.systemPrompt?.trim() || 'Eres un asistente útil. Responde con claridad y concisión.';
    try {
      const runner = async (prompt: string) => {
        const startedAt = Date.now();
        if (target === 'simulated' || !accountId || !model) {
          const provider = new MockChatProvider();
          let output = '';
          const now = new Date().toISOString();
          await provider.sendMessage(
            {
              userId,
              agent: agent ?? {
                id: 'lab_agent',
                name: 'Lab',
                description: '',
                systemPrompt,
                color: 'sand',
                avatar: 'azul-blob',
                kind: 'bot',
                createdAt: now,
                updatedAt: now,
              },
              conversationId: `lab_${Date.now()}`,
              prompt,
              messages: [
                {
                  id: `lab_msg_${Date.now()}`,
                  role: 'user',
                  content: prompt,
                  createdAt: now,
                  status: 'done',
                },
              ],
              agents: bots,
              skills: [],
              fastMode: true,
            },
            {
              onTextDelta: (delta) => {
                output += delta;
              },
              onToolCall: (call) =>
                call.requiresApproval && call.status === 'pending' ? 'approved' : undefined,
            },
            controller.signal,
          );
          return { output, latencyMs: Date.now() - startedAt };
        }
        const outcome = await streamByokChat(
          {
            userId,
            accountId,
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: prompt },
            ],
            requestId: makeRequestId(),
          },
          () => undefined,
          controller.signal,
        );
        if (!outcome.ok) {
          throw new Error(outcome.error || 'El proveedor no respondió correctamente.');
        }
        return { output: outcome.content, latencyMs: Date.now() - startedAt };
      };
      const next = await runAgentLabCases(cases, runner, controller.signal);
      setResults(next);
      const passed = next.filter((item) => item.pass === true).length;
      const checked = next.filter((item) => item.pass !== null).length;
      toast.success(
        `Evaluación completada: ${next.length} casos${checked > 0 ? ` · ${passed}/${checked} cumplen el texto esperado` : ''}.`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No se pudo ejecutar el laboratorio.');
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  };

  return (
    <section className="overflow-hidden rounded-xl border border-line bg-panel" data-agent-lab>
      <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[13.5px] font-semibold tracking-[-0.012em] text-ink">
            <span className="text-ink-4">
              <FlaskConical className="h-4 w-4" strokeWidth={1.8} />
            </span>
            {t('lab.title')}
          </h2>
          <p className="mt-0.5 text-[12px] leading-relaxed text-ink-3">{t('lab.description')}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {running ? (
            <Button size="sm" variant="secondary" onClick={stop}>
              <Square className="h-3 w-3" />
              {t('chat.stop')}
            </Button>
          ) : (
            <Button size="sm" onClick={() => void run()} disabled={cases.length === 0}>
              <Play className="h-3.5 w-3.5" />
              {t('lab.run')}
            </Button>
          )}
        </div>
      </div>
      <div className="space-y-4 px-5 py-5 sm:px-6">
        {error ? (
          <p
            role="alert"
            className="rounded-xl border border-[#4d2b25] bg-danger-soft/60 px-3.5 py-2.5 text-[12px] text-danger-strong"
          >
            {error}
          </p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="lab-target" className="mb-1.5 block text-[12px] font-medium text-ink-2">
              Modelo a evaluar
            </label>
            <select
              id="lab-target"
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              className="h-10 w-full appearance-none rounded-[11px] border border-line-strong bg-[#1c1c1c] px-3 text-[12.5px] text-ink outline-none focus:border-accent/55"
            >
              {targets.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
            {accounts.length === 0 ? (
              <p className="mt-1.5 text-[11px] text-ink-4">{t('lab.noAccounts')}</p>
            ) : null}
          </div>
          <div>
            <label htmlFor="lab-agent" className="mb-1.5 block text-[12px] font-medium text-ink-2">
              Prompt de sistema del bot
            </label>
            <select
              id="lab-agent"
              value={agentId}
              onChange={(event) => setAgentId(event.target.value)}
              className="h-10 w-full appearance-none rounded-[11px] border border-line-strong bg-[#1c1c1c] px-3 text-[12.5px] text-ink outline-none focus:border-accent/55"
            >
              {bots.map((bot) => (
                <option key={bot.id} value={bot.id}>
                  {bot.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-medium text-ink-2">Casos de prueba ({cases.length})</p>
            <Button size="sm" variant="secondary" onClick={addCase} className="h-7 rounded-lg px-2.5 text-[11px]">
              <Plus className="h-3 w-3" />
              {t('lab.addCase')}
            </Button>
          </div>
          {cases.map((item, index) => (
            <div key={item.id} className="rounded-xl border border-line bg-panel/40 p-3">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[9px] text-ink-4">#{index + 1}</span>
                <Input
                  label=""
                  aria-label={t('lab.caseName')}
                  value={item.name}
                  onChange={(event) => updateCase(item.id, { name: event.target.value })}
                  placeholder={t('lab.caseName')}
                  maxLength={80}
                  className="h-9 text-[12px]"
                />
                <button
                  type="button"
                  onClick={() => removeCase(item.id)}
                  aria-label={t('common.delete')}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-4 transition-colors hover:bg-danger-soft hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <Textarea
                label={t('lab.prompt')}
                value={item.prompt}
                onChange={(event) => updateCase(item.id, { prompt: event.target.value })}
                rows={2}
                placeholder="Escribe el prompt de prueba…"
                className="mt-2 min-h-[64px] font-mono text-[11.5px] leading-relaxed"
              />
              <Input
                label={t('lab.expected')}
                value={item.expected ?? ''}
                onChange={(event) => updateCase(item.id, { expected: event.target.value })}
                placeholder="Texto que debe aparecer en la salida"
                maxLength={2000}
                className="mt-2 h-9 text-[12px]"
              />
            </div>
          ))}
        </div>

        {results.length > 0 ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12px] font-medium text-ink-2">Resultados</p>
              <button
                type="button"
                onClick={() => setResults([])}
                className="text-[11px] text-ink-4 underline-offset-2 hover:text-ink-2 hover:underline"
              >
                {t('lab.clear')}
              </button>
            </div>
            {results.map((result) => (
              <div key={result.caseId} className="rounded-xl border border-line bg-panel/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[12px] font-semibold text-ink">{result.caseName}</p>
                  <div className="flex items-center gap-2">
                    <span
                      className="rounded-full border border-line bg-canvas px-2 py-0.5 font-mono text-[9px] text-ink-4"
                    >
                      {result.latencyMs} ms
                    </span>
                    {result.pass !== null ? (
                      <span
                        className={cn(
                          'rounded-full border px-2 py-0.5 font-mono text-[8.5px] uppercase tracking-[0.06em]',
                          result.pass
                            ? 'border-[#2f4034] bg-positive-soft/70 text-positive'
                            : 'border-[#4d2b25] bg-danger-soft/70 text-danger',
                        )}
                      >
                        {result.pass ? t('lab.pass') : t('lab.fail')}
                      </span>
                    ) : null}
                  </div>
                </div>
                {result.error ? (
                  <p className="mt-1.5 text-[11.5px] text-danger" role="alert">
                    {result.error}
                  </p>
                ) : (
                  <pre className="mt-2 max-h-[160px] overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-[#1b1b1b] px-3 py-2 font-mono text-[11px] leading-relaxed text-ink-3">
                    {result.output || '(sin salida)'}
                  </pre>
                )}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

