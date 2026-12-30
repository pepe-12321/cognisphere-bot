import { invokeTauri, isTauri } from './tauri';

export interface OpenCodeStatus {
  available: boolean;
  path?: string | null;
  version?: string | null;
  message?: string | null;
}

export interface OpenCodeToolEvent {
  id: string;
  tool: string;
  title?: string | null;
  status: string;
  input?: unknown;
  output?: string | null;
}

export interface OpenCodeMcpServerInfo {
  name: string;
  transport: 'local' | 'remote' | string;
  enabled: boolean;
  commandDisplay?: string | null;
  urlHost?: string | null;
  envKeys: string[];
  headerKeys: string[];
  source: string;
  status: 'ready' | 'disabled' | 'missing-command' | 'invalid' | string;
  statusDetail?: string | null;
}

export interface OpenCodeMcpStatus {
  configFiles: string[];
  servers: OpenCodeMcpServerInfo[];
  warnings: string[];
}

export interface OpenCodeImportSummary {
  imported: number;
  skipped: number;
  errors: string[];
  status: OpenCodeMcpStatus;
}

export interface OpenCodeOutcome {
  ok: boolean;
  exitCode?: number | null;
  sessionId?: string | null;
  text: string;
  tools: Array<{
    id: string;
    tool: string;
    title: string;
    status: string;
    output: string;
  }>;
  error?: string | null;
}

export async function getOpenCodeStatus(): Promise<OpenCodeStatus> {
  if (!isTauri()) {
    return {
      available: false,
      path: null,
      version: null,
      message: 'OpenCode solo está disponible en la app de escritorio.',
    };
  }
  try {
    return await invokeTauri<OpenCodeStatus>('opencode_status');
  } catch (error) {
    return {
      available: false,
      path: null,
      version: null,
      message: error instanceof Error ? error.message : 'No se pudo comprobar OpenCode.',
    };
  }
}

export async function getOpenCodeMcpStatus(
  projectRoot?: string | null,
): Promise<OpenCodeMcpStatus> {
  if (!isTauri()) {
    return {
      configFiles: [],
      servers: [],
      warnings: ['El estado MCP de OpenCode solo está disponible en la app de escritorio.'],
    };
  }
  try {
    return await invokeTauri<OpenCodeMcpStatus>('opencode_mcp_status', {
      projectRoot: projectRoot?.trim() || null,
    });
  } catch (error) {
    return {
      configFiles: [],
      servers: [],
      warnings: [
        error instanceof Error ? error.message : 'No se pudo leer la configuración MCP de OpenCode.',
      ],
    };
  }
}

export async function importOpenCodeMcpServers(
  userId: string,
  projectRoot?: string | null,
): Promise<OpenCodeImportSummary> {
  if (!isTauri()) {
    throw new Error('La importación de MCP de OpenCode está disponible en la app de escritorio.');
  }
  return invokeTauri<OpenCodeImportSummary>('opencode_import_mcp_servers', {
    userId,
    projectRoot: projectRoot?.trim() || null,
  });
}

function makeRequestId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `oc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
}

export { makeRequestId as makeOpenCodeRequestId };

interface OpenCodeHandlers {
  onDelta?: (text: string) => void;
  onSession?: (sessionId: string) => void;
  onTool?: (tool: OpenCodeToolEvent) => void;
  onError?: (message: string) => void;
}

export async function runOpenCode(
  params: {
    projectRoot: string;
    prompt: string;
    sessionId?: string | null;
    requestId?: string;
    model?: string | null;
    userId?: string | null;
    shareMcp?: boolean;
  },
  handlers: OpenCodeHandlers = {},
  signal?: AbortSignal,
): Promise<OpenCodeOutcome> {
  if (!isTauri()) {
    throw new Error('OpenCode solo está disponible en la app de escritorio.');
  }
  const requestId = params.requestId ?? makeRequestId();
  const { Channel } = await import('@tauri-apps/api/core');
  const channel = new Channel<{
    type?: string;
    text?: string;
    sessionId?: string;
    id?: string;
    tool?: string;
    title?: string | null;
    status?: string;
    input?: unknown;
    output?: string | null;
    message?: string;
  }>();
  channel.onmessage = (event) => {
    switch (event?.type) {
      case 'delta':
        if (typeof event.text === 'string' && event.text) handlers.onDelta?.(event.text);
        break;
      case 'session':
        if (typeof event.sessionId === 'string' && event.sessionId) {
          handlers.onSession?.(event.sessionId);
        }
        break;
      case 'tool':
        if (typeof event.tool === 'string') {
          handlers.onTool?.({
            id: typeof event.id === 'string' ? event.id : `oc_${Date.now()}`,
            tool: event.tool,
            title: event.title ?? null,
            status: event.status ?? 'completed',
            input: event.input,
            output: event.output ?? null,
          });
        }
        break;
      case 'error':
        if (typeof event.message === 'string' && event.message) handlers.onError?.(event.message);
        break;
      default:
        break;
    }
  };

  let abortListener: (() => void) | null = null;
  if (signal) {
    abortListener = () => {
      void invokeTauri<void>('opencode_cancel', { requestId }).catch(() => undefined);
    };
    if (signal.aborted) abortListener();
    else signal.addEventListener('abort', abortListener, { once: true });
  }
  try {
    return await invokeTauri<OpenCodeOutcome>('opencode_run', {
      projectRoot: params.projectRoot,
      prompt: params.prompt,
      sessionId: params.sessionId?.trim() || null,
      model: params.model?.trim() || null,
      requestId,
      userId: params.userId?.trim() || null,
      shareMcp: params.shareMcp === true,
      channel,
    });
  } finally {
    if (signal && abortListener) signal.removeEventListener('abort', abortListener);
  }
}

export function openCodeToolKind(tool: string): 'read_file' | 'write_file' | 'run_command' | 'search' | 'git' | 'generic' {
  const name = tool.toLowerCase();
  if (name === 'bash' || name === 'shell' || name === 'command') return 'run_command';
  if (name === 'read') return 'read_file';
  if (name === 'write' || name === 'edit' || name === 'patch' || name === 'multiedit') {
    return 'write_file';
  }
  if (name === 'grep' || name === 'glob' || name === 'list') return 'search';
  if (name.includes('git')) return 'git';
  return 'generic';
}

export function openCodeToolTarget(input: unknown): string | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const record = input as Record<string, unknown>;
  for (const key of ['command', 'filePath', 'path', 'pattern', 'query', 'url', 'description']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 300);
  }
  return undefined;
}
