import type { Agent } from '../types';
import { invokeTauri, isTauri } from './tauri';

/**
 * BYOK (Bring Your Own Keys) + router automático por tarea.
 *
 * Las claves viven en el keychain del SO (o archivo local cifrado) y las
 * peticiones HTTP salen desde Rust: el webview nunca recibe la API key.
 * El router clasifica cada tarea y elige entre los modelos configurados por
 * el usuario en todos sus proveedores, con reparto y fallback automáticos.
 */

export interface ByokAccountPublic {
  id: string;
  name: string;
  providerId: string;
  baseUrl: string;
  models: string[];
  hasKey: boolean;
  keyHint: string;
  enabled: boolean;
  createdAt: string;
}

export interface ByokAccountInput {
  id?: string;
  name: string;
  providerId: string;
  baseUrl: string;
  apiKey?: string;
  models: string[];
  enabled?: boolean;
}

export interface ByokPreset {
  id: string;
  name: string;
  baseUrl: string;
  models: string[];
  description: string;
  local?: boolean;
  requiresKey: boolean;
}

export const BYOK_PRESETS: readonly ByokPreset[] = [
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    models: [
      'openrouter/auto',
      'z-ai/glm-5.3:free',
      'particle-ai/particle-1:free',
      'recursive/flint-v1.1:free',
      'liquid/lfm-3-1.7b:free',
    ],
    description: 'Un solo punto de acceso para cientos de modelos (gratuitos y de pago).',
    requiresKey: true,
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-5', 'gpt-5-mini', 'gpt-4.1', 'gpt-4.1-mini', 'o3', 'o4-mini'],
    description: 'Modelos GPT y razonadores de OpenAI.',
    requiresKey: true,
  },
  {
    id: 'anthropic',
    name: 'Anthropic (Claude)',
    baseUrl: 'https://api.anthropic.com/v1',
    models: ['claude-sonnet-5-5', 'claude-opus-4-1', 'claude-haiku-4-5', 'claude-3-5-haiku-latest'],
    description: 'Claude vía capa compatible con OpenAI SDK de Anthropic.',
    requiresKey: true,
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    models: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'],
    description: 'Gemini mediante endpoint compatible con OpenAI.',
    requiresKey: true,
  },
  {
    id: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    models: ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
    description: 'Inferencia muy rápida de modelos abiertos.',
    requiresKey: true,
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    baseUrl: 'https://api.mistral.ai/v1',
    models: ['mistral-large-latest', 'codestral-latest', 'mistral-small-latest'],
    description: 'Modelos Mistral y Codestral.',
    requiresKey: true,
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    description: 'DeepSeek Chat y Reasoner.',
    requiresKey: true,
  },
  {
    id: 'xai',
    name: 'xAI (Grok)',
    baseUrl: 'https://api.x.ai/v1',
    models: ['grok-4', 'grok-4-fast', 'grok-code-fast-1'],
    description: 'Modelos Grok de xAI.',
    requiresKey: true,
  },
  {
    id: 'together',
    name: 'Together AI',
    baseUrl: 'https://api.together.xyz/v1',
    models: [
      'meta-llama/Llama-3.3-70B-Instruct-Turbo',
      'deepseek-ai/DeepSeek-R1',
      'Qwen/Qwen2.5-Coder-32B-Instruct',
    ],
    description: 'Modelos abiertos alojados por Together.',
    requiresKey: true,
  },
  {
    id: 'fireworks',
    name: 'Fireworks AI',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    models: [
      'accounts/fireworks/models/deepseek-r1',
      'accounts/fireworks/models/llama-v3p3-70b-instruct',
    ],
    description: 'Inferencia de modelos abiertos en Fireworks.',
    requiresKey: true,
  },
  {
    id: 'cerebras',
    name: 'Cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    models: ['llama-3.3-70b', 'qwen-3-coder-480b'],
    description: 'Inferencia ultrarrápida en Cerebras.',
    requiresKey: true,
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    models: ['deepseek-ai/deepseek-r1', 'meta/llama-3.3-70b-instruct'],
    description: 'Catálogo de modelos NVIDIA NIM.',
    requiresKey: true,
  },
  {
    id: 'ollama',
    name: 'Ollama (local)',
    baseUrl: 'http://localhost:11434/v1',
    models: ['qwen2.5-coder:7b', 'llama3.2:3b'],
    description: 'Modelos locales con Ollama; no requiere clave.',
    local: true,
    requiresKey: false,
  },
  {
    id: 'lmstudio',
    name: 'LM Studio (local)',
    baseUrl: 'http://localhost:1234/v1',
    models: ['local-model'],
    description: 'Servidor local compatible con OpenAI de LM Studio.',
    local: true,
    requiresKey: false,
  },
  {
    id: 'custom',
    name: 'Otro proveedor (compatible OpenAI)',
    baseUrl: '',
    models: [],
    description: 'Cualquier endpoint con /chat/completions: Azure, OpenRouter, proxy propio, etc.',
    requiresKey: false,
  },
];

export function getByokPreset(id: string | undefined): ByokPreset {
  return BYOK_PRESETS.find((preset) => preset.id === id) ?? BYOK_PRESETS[BYOK_PRESETS.length - 1];
}

/**
 * Detecta el proveedor a partir de prefijos de API key ampliamente conocidos.
 * Devuelve `null` cuando la clave es ambigua o de un proveedor no reconocido;
 * en ese caso el usuario puede elegir el proveedor manualmente.
 */
export function detectByokProvider(apiKey: string): string | null {
  const key = apiKey.trim();
  if (!key) return null;
  if (/^sk-or-(?:v1-)?/i.test(key)) return 'openrouter';
  if (/^sk-ant-/i.test(key)) return 'anthropic';
  if (/^sk-(?:proj|svcacct)-/i.test(key)) return 'openai';
  if (/^AIza[0-9A-Za-z_-]{20,}/.test(key)) return 'gemini';
  if (/^gsk_[0-9A-Za-z_-]{20,}/.test(key)) return 'groq';
  if (/^xai-[0-9A-Za-z_-]{10,}/.test(key)) return 'xai';
  return null;
}

// ── Persistencia (Tauri keychain; localStorage solo en navegador dev) ────────

const browserStoragePrefix = 'cognisphere.byok.accounts.';

function browserRead(userId: string): ByokAccountPublic[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${browserStoragePrefix}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ByokAccountPublic =>
        Boolean(item && typeof item === 'object' && typeof (item as ByokAccountPublic).id === 'string'),
    );
  } catch {
    return [];
  }
}

function browserWrite(userId: string, accounts: ByokAccountPublic[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${browserStoragePrefix}${userId}`, JSON.stringify(accounts));
  } catch {
    /* almacenamiento no disponible */
  }
}

export async function loadByokAccounts(userId: string): Promise<ByokAccountPublic[]> {
  if (!userId) return [];
  if (!isTauri()) return browserRead(userId);
  return invokeTauri<ByokAccountPublic[]>('load_byok_accounts', { userId });
}

export async function saveByokAccount(
  userId: string,
  input: ByokAccountInput,
): Promise<ByokAccountPublic> {
  if (!isTauri()) {
    // Modo navegador solo para probar la UI; las llamadas reales requieren Tauri.
    const accounts = browserRead(userId);
    const existing = input.id ? accounts.find((account) => account.id === input.id) : undefined;
    const id = existing?.id ?? `byok_dev_${Date.now().toString(36)}`;
    const key = input.apiKey?.trim() || '';
    const record: ByokAccountPublic = {
      id,
      name: input.name.trim(),
      providerId: input.providerId,
      baseUrl: input.baseUrl.trim().replace(/\/+$/, ''),
      models: input.models.map((model) => model.trim()).filter(Boolean),
      hasKey: key.length > 0 || Boolean(existing?.hasKey),
      keyHint: key.length >= 4 ? `••••${key.slice(-4)}` : existing?.keyHint ?? '',
      enabled: input.enabled ?? existing?.enabled ?? true,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    if (!record.name || !record.baseUrl || record.models.length === 0) {
      throw new Error('Completa nombre, URL base y al menos un modelo.');
    }
    const next = existing
      ? accounts.map((account) => (account.id === id ? record : account))
      : [...accounts, record];
    browserWrite(userId, next);
    return record;
  }
  return invokeTauri<ByokAccountPublic>('save_byok_account', {
    userId,
    account: input,
  });
}

export async function deleteByokAccount(userId: string, accountId: string): Promise<void> {
  if (!isTauri()) {
    browserWrite(
      userId,
      browserRead(userId).filter((account) => account.id !== accountId),
    );
    return;
  }
  await invokeTauri<void>('delete_byok_account', { userId, accountId });
}

export function formatModelsText(models: string[]): string {
  return models.join('\n');
}

export function parseModelsText(text: string): string[] {
  const seen = new Set<string>();
  const models: string[] = [];
  for (const raw of text.split(/[\n,]+/)) {
    const value = raw.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    models.push(value);
  }
  return models;
}

// ── Router automático por tarea ─────────────────────────────────────────────

export type TaskKind = 'code' | 'review' | 'plan' | 'general';

export const TASK_LABELS: Record<TaskKind, string> = {
  code: 'Código',
  review: 'Revisión',
  plan: 'Planificación',
  general: 'General',
};

export function detectTask(
  agent: Pick<Agent, 'name' | 'systemPrompt'> & { description?: string },
  prompt: string,
): TaskKind {
  const role = `${agent.name} ${agent.description ?? ''} ${agent.systemPrompt}`.toLowerCase();
  const text = `${role} ${prompt.toLowerCase()}`;
  if (/revisor|review|audit|auditor|bug|riesgo|vulnerab|seguridad|prueba|test/.test(role)) {
    return 'review';
  }
  if (/arquitect|architect|diseñ|sistema|plan|roadmap|migra|estructura/.test(role)) {
    return 'plan';
  }
  if (/revis|review|audit|bug|vulnerab|seguridad|error|test|prueba/.test(prompt.toLowerCase())) {
    return 'review';
  }
  if (/plan|roadmap|migra|fases?|diseñ|arquitect|estructura|refactor/.test(text)) {
    return 'plan';
  }
  if (
    /c[oó]digo|code|function|componente|typescript|react|rust|sql|api|implementa|script|fix|debug|error|clase|m[oó]dulo/.test(
      text,
    )
  ) {
    return 'code';
  }
  return 'general';
}

const TASK_KEYWORDS: Record<TaskKind, string[]> = {
  code: [
    'code',
    'coder',
    'codestral',
    'devstral',
    'codex',
    'qwen',
    'sonnet',
    'opus',
    'gpt-5',
    'gpt-4.1',
    'o3',
    'o4',
    'claude',
    'deepseek',
    'glm',
    'gemini-2.5-pro',
    'auto',
  ],
  review: [
    'opus',
    'sonnet',
    'o3',
    'o4',
    'r1',
    'reason',
    'gpt-5',
    'gpt-4.1',
    'claude',
    'deepseek',
    'glm',
    'gemini-2.5-pro',
    'auto',
  ],
  plan: [
    'opus',
    'sonnet',
    'o3',
    'o4',
    'r1',
    'reason',
    'gpt-5',
    'gpt-4.1',
    'claude',
    'deepseek',
    'glm',
    'gemini-2.5-pro',
    'auto',
  ],
  general: ['mini', 'haiku', 'flash', 'turbo', 'instant', 'free', 'small', 'light', 'auto'],
};

export function scoreModelForTask(modelId: string, task: TaskKind): number {
  const id = modelId.toLowerCase();
  let score = 1;
  if (id === 'openrouter/auto' || id.endsWith('/auto') || id === 'auto') {
    score += 7;
  }
  for (const keyword of TASK_KEYWORDS[task]) {
    if (id.includes(keyword)) score += 2;
  }
  if (id.includes(':free')) score += task === 'general' ? 2 : 1;
  if (task !== 'general' && /(mini|haiku|flash|instant|small|light|nano)/.test(id)) {
    score -= 1;
  }
  if (task === 'general' && /(opus|o3|r1|reasoner|gpt-5(?!-mini))/.test(id)) {
    score -= 1;
  }
  return Math.max(0, score);
}

export interface ByokCandidate {
  account: ByokAccountPublic;
  model: string;
  score: number;
}

export function rankByokCandidates(
  accounts: ByokAccountPublic[],
  task: TaskKind,
  cursor = 0,
): ByokCandidate[] {
  const groups = new Map<number, ByokCandidate[]>();
  for (const account of accounts) {
    if (!account.enabled) continue;
    for (const model of account.models) {
      const id = model.trim();
      if (!id) continue;
      const score = scoreModelForTask(id, task);
      const list = groups.get(score) ?? [];
      list.push({ account, model: id, score });
      groups.set(score, list);
    }
  }
  const scores = Array.from(groups.keys()).sort((a, b) => b - a);
  const ranked: ByokCandidate[] = [];
  for (const score of scores) {
    const tier = groups.get(score) ?? [];
    const offset = ((cursor % tier.length) + tier.length) % tier.length;
    for (let index = 0; index < tier.length; index += 1) {
      ranked.push(tier[(index + offset) % tier.length]);
    }
  }
  return ranked;
}

let routerCursor = 0;

export function nextRouterCursor(): number {
  const value = routerCursor;
  routerCursor += 1;
  return value;
}

export function resetRouterCursorForTests(): void {
  routerCursor = 0;
}

// ── Streaming HTTP desde Rust (las claves nunca llegan al webview) ───────────

export interface ByokWireMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: unknown[];
  tool_call_id?: string;
}

export interface ByokChatOutcome {
  ok: boolean;
  status?: number | null;
  error?: string | null;
  content: string;
  toolCalls: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  model: string;
}

export function makeRequestId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
}

export async function streamByokChat(
  params: {
    userId: string;
    accountId: string;
    model: string;
    messages: ByokWireMessage[];
    tools?: unknown[] | null;
    firstTokenTimeoutSecs?: number | null;
    requestId: string;
  },
  onDelta: (delta: string) => void,
  signal?: AbortSignal,
): Promise<ByokChatOutcome> {
  if (!isTauri()) {
    throw new Error(
      'Los proveedores BYOK se ejecutan desde la app de escritorio (Tauri) para proteger tus claves.',
    );
  }
  const { Channel } = await import('@tauri-apps/api/core');
  const channel = new Channel<{ type?: string; text?: string }>();
  channel.onmessage = (message) => {
    if (message?.type === 'delta' && typeof message.text === 'string') {
      onDelta(message.text);
    }
  };
  let abortListener: (() => void) | null = null;
  if (signal) {
    abortListener = () => {
      void invokeTauri<void>('byok_cancel', { requestId: params.requestId }).catch(
        () => undefined,
      );
    };
    if (signal.aborted) abortListener();
    else signal.addEventListener('abort', abortListener, { once: true });
  }
  try {
    return await invokeTauri<ByokChatOutcome>('byok_chat', {
      userId: params.userId,
      accountId: params.accountId,
      model: params.model,
      messages: params.messages,
      tools: params.tools ?? null,
      firstTokenTimeoutSecs: params.firstTokenTimeoutSecs ?? null,
      requestId: params.requestId,
      channel,
    });
  } finally {
    if (signal && abortListener) signal.removeEventListener('abort', abortListener);
  }
}
