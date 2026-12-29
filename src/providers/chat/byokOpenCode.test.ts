import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Agent, ToolCall } from '../../types';

const mocks = vi.hoisted(() => ({
  accounts: [] as Array<Record<string, unknown>>,
  opencodeAvailable: true,
  opencodeRun: vi.fn(),
  byokStream: vi.fn(),
}));

vi.mock('../../lib/opencode', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/opencode')>();
  return {
    ...actual,
    getOpenCodeStatus: vi.fn(async () =>
      mocks.opencodeAvailable
        ? { available: true, path: '/usr/bin/opencode', version: '2.3.0' }
        : { available: false, message: 'no instalado' },
    ),
    runOpenCode: (...args: unknown[]) => mocks.opencodeRun(...args),
    makeOpenCodeRequestId: () => 'req_test_open_code',
  };
});

vi.mock('../../lib/byok', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/byok')>();
  return {
    ...actual,
    loadByokAccounts: vi.fn(async () => mocks.accounts),
    streamByokChat: (...args: unknown[]) => mocks.byokStream(...args),
  };
});

vi.mock('../../lib/mcp', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/mcp')>();
  return { ...actual, executeMcpTool: vi.fn(async () => 'ok') };
});

const { ByokRouterProvider, resetRouterFailureCacheForTests } = await import('./byokRouterProvider');

const coderAgent: Agent = {
  id: 'agent_code',
  name: 'Dev',
  description: '',
  systemPrompt: 'Eres un desarrollador de TypeScript.',
  color: 'sand',
  avatar: 'azul-blob',
  createdAt: '2026-12-29T00:00:00.000Z',
  updatedAt: '2026-12-29T00:00:00.000Z',
};

const byokAccount = {
  id: 'acc-a',
  name: 'OpenAI',
  providerId: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  models: ['gpt-4o-mini'],
  hasKey: true,
  keyHint: '••••aaaa',
  enabled: true,
  createdAt: '0',
};

function request(overrides: Record<string, unknown> = {}) {
  const prompt = 'Escribe una función en TypeScript que sume dos números';
  return {
    userId: 'user-1',
    agent: coderAgent,
    conversationId: 'conv-code',
    prompt,
    messages: [
      {
        id: 'u1',
        role: 'user' as const,
        content: prompt,
        createdAt: '2026-12-29T00:00:00.000Z',
        status: 'done' as const,
      },
    ],
    project: { path: '/tmp/proyecto-demo', name: 'Demo' },
    opencodeEnabled: true,
    opencodeSessionId: null,
    ...overrides,
  };
}

describe('ByokRouterProvider · delegación a OpenCode', () => {
  beforeEach(() => {
    mocks.accounts = [byokAccount];
    mocks.opencodeAvailable = true;
    mocks.opencodeRun.mockReset();
    mocks.byokStream.mockReset();
    resetRouterFailureCacheForTests();
  });

  it('delega tareas de código a OpenCode con aprobación, streaming y sesión', async () => {
    let capturedPrompt = '';
    mocks.opencodeRun.mockImplementation(
      async (
        params: { projectRoot: string; prompt: string; sessionId?: string | null },
        handlers: {
          onDelta?: (text: string) => void;
          onSession?: (id: string) => void;
          onTool?: (tool: Record<string, unknown>) => void;
        },
      ) => {
        capturedPrompt = params.prompt;
        handlers.onSession?.('ses_oc_1');
        handlers.onDelta?.('Función creada');
        handlers.onTool?.({
          id: 'call_1',
          tool: 'bash',
          title: 'Ejecutar tests',
          status: 'completed',
          input: { command: 'npm test' },
          output: 'ok',
        });
        return {
          ok: true,
          exitCode: 0,
          sessionId: 'ses_oc_1',
          text: 'Función creada',
          tools: [{ id: 'call_1', tool: 'bash', title: 'Ejecutar tests', status: 'completed', output: 'ok' }],
          error: null,
        };
      },
    );
    const provider = new ByokRouterProvider();
    const toolUpdates: ToolCall[] = [];
    const sessions: string[] = [];
    let text = '';
    await provider.sendMessage(
      request(),
      {
        onTextDelta: (delta) => {
          text += delta;
        },
        onToolCall: (call) => {
          toolUpdates.push(call);
          return call.kind === 'opencode' && call.status === 'pending' ? 'approved' : undefined;
        },
        onOpenCodeSession: (sessionId) => sessions.push(sessionId),
      },
      new AbortController().signal,
    );

    expect(text).toBe('Función creada');
    expect(mocks.opencodeRun).toHaveBeenCalledTimes(1);
    const params = mocks.opencodeRun.mock.calls[0][0];
    expect(params.projectRoot).toBe('/tmp/proyecto-demo');
    expect(params.sessionId).toBeNull();
    expect(capturedPrompt).toContain('Eres un desarrollador de TypeScript.');
    expect(capturedPrompt).toContain('sume dos números');
    expect(sessions).toEqual(['ses_oc_1']);
    expect(mocks.byokStream).not.toHaveBeenCalled();
    expect(toolUpdates.some((call) => call.kind === 'opencode' && call.status === 'pending')).toBe(true);
    expect(toolUpdates.some((call) => call.kind === 'opencode' && call.status === 'running')).toBe(true);
    expect(toolUpdates.some((call) => call.kind === 'opencode' && call.status === 'completed')).toBe(true);
    expect(toolUpdates.some((call) => call.id === 'oc_call_1' && call.kind === 'run_command' && call.status === 'completed')).toBe(true);
  });

  it('reutiliza el id de sesión OpenCode de la conversación', async () => {
    mocks.opencodeRun.mockResolvedValue({
      ok: true,
      exitCode: 0,
      sessionId: 'ses_prev',
      text: 'Continuado',
      tools: [],
      error: null,
    });
    const provider = new ByokRouterProvider();
    let text = '';
    await provider.sendMessage(
      request({ opencodeSessionId: 'ses_prev' }),
      {
        onTextDelta: (delta) => {
          text += delta;
        },
        onToolCall: () => 'approved',
      },
      new AbortController().signal,
    );
    expect(mocks.opencodeRun.mock.calls[0][0].sessionId).toBe('ses_prev');
    expect(text).toBe('Continuado');
  });

  it('no ejecuta OpenCode si el usuario rechaza', async () => {
    const provider = new ByokRouterProvider();
    let text = '';
    await provider.sendMessage(
      request(),
      {
        onTextDelta: (delta) => {
          text += delta;
        },
        onToolCall: () => 'rejected',
      },
      new AbortController().signal,
    );
    expect(mocks.opencodeRun).not.toHaveBeenCalled();
    expect(mocks.byokStream).not.toHaveBeenCalled();
    expect(text).toContain('no ejecuté OpenCode');
  });

  it('si OpenCode falla hace fallback al router BYOK', async () => {
    mocks.opencodeRun.mockResolvedValue({
      ok: false,
      exitCode: 1,
      sessionId: null,
      text: '',
      tools: [],
      error: 'ECONNREFUSED',
    });
    let byokDelta: ((delta: string) => void) | undefined;
    mocks.byokStream.mockImplementation(
      async (_params: unknown, onDelta: (delta: string) => void) => {
        byokDelta = onDelta;
        onDelta('Respuesta BYOK');
        return {
          ok: true,
          status: 200,
          content: 'Respuesta BYOK',
          toolCalls: [],
          model: 'gpt-4o-mini',
        };
      },
    );
    const provider = new ByokRouterProvider();
    const updates: ToolCall[] = [];
    let text = '';
    await provider.sendMessage(
      request(),
      {
        onTextDelta: (delta) => {
          text += delta;
        },
        onToolCall: (call) => {
          updates.push(call);
          return call.kind === 'opencode' && call.status === 'pending' ? 'approved' : undefined;
        },
      },
      new AbortController().signal,
    );
    expect(byokDelta).toBeDefined();
    expect(text).toBe('Respuesta BYOK');
    expect(updates.some((call) => call.kind === 'opencode' && call.status === 'failed')).toBe(true);
    expect(mocks.byokStream).toHaveBeenCalledTimes(1);
  });

  it('no entrega a OpenCode un «dile a BotX…»: primero el bot usa message_agent', async () => {
    const backend: Agent = {
      ...coderAgent,
      id: 'agent_backend',
      name: 'Backend',
      description: 'Repara el backend',
      systemPrompt: 'Eres Backend.',
    };
    let capturedTools: unknown[] | null | undefined;
    mocks.byokStream.mockImplementation(
      async (params: { tools?: unknown[] | null }, onDelta: (delta: string) => void) => {
        capturedTools = params.tools;
        onDelta('Aviso enviado');
        return {
          ok: true,
          status: 200,
          content: 'Aviso enviado',
          toolCalls: [],
          model: 'gpt-4o-mini',
        };
      },
    );
    const provider = new ByokRouterProvider();
    let text = '';
    await provider.sendMessage(
      request({
        prompt: 'Dile a Backend que repare el backend',
        agents: [coderAgent, backend],
        messages: [
          {
            id: 'u1',
            role: 'user',
            content: 'Dile a Backend que repare el backend',
            createdAt: '2026-12-29T00:00:00.000Z',
            status: 'done',
          },
        ],
      }),
      {
        onTextDelta: (delta) => {
          text += delta;
        },
      },
      new AbortController().signal,
    );
    expect(mocks.opencodeRun).not.toHaveBeenCalled();
    expect(mocks.byokStream).toHaveBeenCalledTimes(1);
    expect(
      (capturedTools ?? []).some(
        (tool) => (tool as { function?: { name?: string } }).function?.name === 'message_agent',
      ),
    ).toBe(true);
    expect(text).toBe('Aviso enviado');
  });

  it('pasa el modelo de OpenCode configurado en Ajustes a opencode run', async () => {
    mocks.opencodeRun.mockResolvedValue({
      ok: true,
      exitCode: 0,
      sessionId: 'ses_model',
      text: 'Hecho',
      tools: [],
      error: null,
    });
    const provider = new ByokRouterProvider();
    await provider.sendMessage(
      request({ opencodeModel: 'openrouter/liquid/lfm-3-1.7b:free' }),
      { onTextDelta: () => undefined, onToolCall: () => 'approved' },
      new AbortController().signal,
    );
    expect(mocks.opencodeRun).toHaveBeenCalledTimes(1);
    expect(mocks.opencodeRun.mock.calls[0][0].model).toBe('openrouter/liquid/lfm-3-1.7b:free');
  });

  it('no usa OpenCode si está desactivado o no hay proyecto', async () => {
    mocks.byokStream.mockImplementation(async (_params: unknown, onDelta: (delta: string) => void) => {
      onDelta('BYOK');
      return {
        ok: true,
        status: 200,
        content: 'BYOK',
        toolCalls: [],
        model: 'gpt-4o-mini',
      };
    });
    const provider = new ByokRouterProvider();
    await provider.sendMessage(
      request({ opencodeEnabled: false }),
      { onTextDelta: () => undefined },
      new AbortController().signal,
    );
    expect(mocks.opencodeRun).not.toHaveBeenCalled();
    expect(mocks.byokStream).toHaveBeenCalled();

    mocks.byokStream.mockClear();
    await provider.sendMessage(
      request({ project: null, opencodeEnabled: undefined }),
      { onTextDelta: () => undefined },
      new AbortController().signal,
    );
    expect(mocks.opencodeRun).not.toHaveBeenCalled();
  });
});
