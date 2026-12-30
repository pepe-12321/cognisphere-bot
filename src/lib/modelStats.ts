export interface ModelStat {
  accountId: string;
  providerId: string;
  accountName: string;
  model: string;
  requests: number;
  successes: number;
  failures: number;
  totalMs: number;
  lastMs: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  updatedAt: string;
}

export interface ModelStatOutcome {
  accountId: string;
  providerId: string;
  accountName: string;
  model: string;
  ok: boolean;
  latencyMs: number;
  inputChars?: number;
  outputChars?: number;
}

const STORAGE_KEY = 'cognisphere.model-stats.v1';
const MAX_MODELS = 80;

let memoryFallback: Record<string, ModelStat> = {};
let listeners: Array<() => void> = [];

const PRICING_PER_MILLION: Array<[RegExp, [number, number]]> = [
  [/claude-(opus|sonnet)/i, [3, 15]],
  [/claude.*haiku/i, [0.8, 4]],
  [/gpt-5(?!-mini|-nano)/i, [1.25, 10]],
  [/gpt-5-(mini|nano)/i, [0.25, 2]],
  [/gpt-4\.1(?!-mini|-nano)/i, [2, 8]],
  [/gpt-4\.1-(mini|nano)/i, [0.4, 1.6]],
  [/gemini-2\.5-pro/i, [1.25, 10]],
  [/gemini-2\.(5|0)-flash/i, [0.15, 0.6]],
  [/deepseek-(chat|reasoner)/i, [0.28, 0.42]],
  [/mistral-large/i, [2, 6]],
  [/llama|qwen|glm|free|local|ollama|lmstudio/i, [0, 0]],
];

export function estimateTokens(chars: number): number {
  if (!Number.isFinite(chars) || chars <= 0) return 0;
  return Math.max(1, Math.round(chars / 4));
}

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const match = PRICING_PER_MILLION.find(([pattern]) => pattern.test(model));
  if (!match) return 0;
  const [inputPrice, outputPrice] = match[1];
  const cost =
    (inputTokens / 1_000_000) * inputPrice + (outputTokens / 1_000_000) * outputPrice;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

function keyFor(accountId: string, model: string): string {
  return `${accountId}::${model}`;
}

function readAll(): Record<string, ModelStat> {
  if (typeof window === 'undefined') return { ...memoryFallback };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...memoryFallback };
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, ModelStat> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const item = value as Partial<ModelStat>;
      if (typeof item.accountId !== 'string' || typeof item.model !== 'string') continue;
      result[key] = {
        accountId: item.accountId,
        providerId: typeof item.providerId === 'string' ? item.providerId : 'custom',
        accountName: typeof item.accountName === 'string' ? item.accountName : 'Proveedor',
        model: item.model,
        requests: Number(item.requests) || 0,
        successes: Number(item.successes) || 0,
        failures: Number(item.failures) || 0,
        totalMs: Number(item.totalMs) || 0,
        lastMs: Number(item.lastMs) || 0,
        inputTokens: Number(item.inputTokens) || 0,
        outputTokens: Number(item.outputTokens) || 0,
        estimatedCostUsd: Number(item.estimatedCostUsd) || 0,
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
      };
    }
    return result;
  } catch {
    return { ...memoryFallback };
  }
}

function writeAll(stats: Record<string, ModelStat>): void {
  memoryFallback = stats;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
    } catch {
      /* almacenamiento no disponible */
    }
  }
  for (const listener of listeners) listener();
}

export function recordModelOutcome(outcome: ModelStatOutcome): ModelStat {
  const stats = readAll();
  const key = keyFor(outcome.accountId, outcome.model);
  const previous: ModelStat =
    stats[key] ??
    {
      accountId: outcome.accountId,
      providerId: outcome.providerId,
      accountName: outcome.accountName,
      model: outcome.model,
      requests: 0,
      successes: 0,
      failures: 0,
      totalMs: 0,
      lastMs: 0,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      updatedAt: new Date().toISOString(),
    };
  const inputTokens = estimateTokens(outcome.inputChars ?? 0);
  const outputTokens = estimateTokens(outcome.outputChars ?? 0);
  const next: ModelStat = {
    ...previous,
    providerId: outcome.providerId,
    accountName: outcome.accountName,
    requests: previous.requests + 1,
    successes: previous.successes + (outcome.ok ? 1 : 0),
    failures: previous.failures + (outcome.ok ? 0 : 1),
    totalMs: previous.totalMs + Math.max(0, Math.round(outcome.latencyMs)),
    lastMs: Math.max(0, Math.round(outcome.latencyMs)),
    inputTokens: previous.inputTokens + (outcome.ok ? inputTokens : 0),
    outputTokens: previous.outputTokens + (outcome.ok ? outputTokens : 0),
    estimatedCostUsd:
      previous.estimatedCostUsd +
      (outcome.ok ? estimateCostUsd(outcome.model, inputTokens, outputTokens) : 0),
    updatedAt: new Date().toISOString(),
  };
  stats[key] = next;
  const entries = Object.entries(stats).sort((a, b) =>
    b[1].updatedAt.localeCompare(a[1].updatedAt),
  );
  writeAll(Object.fromEntries(entries.slice(0, MAX_MODELS)));
  return next;
}

export function getModelStats(): ModelStat[] {
  return Object.values(readAll()).sort((a, b) => b.requests - a.requests);
}

export function averageLatencyMs(stat: ModelStat): number {
  return stat.requests > 0 ? Math.round(stat.totalMs / stat.requests) : 0;
}

export function successRate(stat: ModelStat): number {
  return stat.requests > 0 ? Math.round((stat.successes / stat.requests) * 100) : 0;
}

export function clearModelStats(): void {
  writeAll({});
}

export function subscribeModelStats(listener: () => void): () => void {
  listeners.push(listener);
  return () => {
    listeners = listeners.filter((item) => item !== listener);
  };
}

/** Solo para pruebas. */
export function resetModelStatsForTests(): void {
  memoryFallback = {};
  listeners = [];
}
