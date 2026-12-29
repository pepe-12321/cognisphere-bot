import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Agent, ToolCall } from '../../types';

const mocks = vi.hoisted(() => ({
  accounts: [] as Array<Record<string, unknown>>,
  bundle: { tools: [] as Array<Record<string, unknown>>, errors: [] as unknown[] },
  byokStream: vi.fn(),
  callTool: vi.fn(),
}));

vi.mock('../../lib/byok', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/byok')>();
  return {
    ...actual,
    loadByokAccounts: vi.fn(async () => mocks.accounts),
    streamByokChat: (...args: unknown[]) => mocks.byokStream(...args),
  };
});

vi.mock('../../lib/mcpServers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/mcpServers')>();
  return {
    ...actual,
    listAllMcpTools: vi.fn(async () => mocks.bundle),
    callMcpTool: (...args: unknown[]) => mocks.callTool(...args),
  };
});

const { ByokRouterProvider, resetRouterFailureCacheForTests } = await import('./byokRouterProvider');
const { mcpWireToolName } = await import('../../lib/mcpServers');

const agent: Agent = {
  id: 'agent_mcp',
  name: 'Asistente',
  description: '',
  systemPrompt: 'Ayudas con documentación y código.',
  color: 'sand',
  avatar: 'azul-blob',
  createdAt: '2026-12-29T00:00:00.000Z',
  updatedAt: '2026-12-29T00:00:00.000Z',
};

const account = {
  id: 'acc-1',
  name: 'OpenAI',
  providerId: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  models: ['gpt-4o-mini'],
  hasKey: true,
  keyHint: '••••1234',
  enabled: true,
  createdAt: '0',
};

function remoteTool(overrides: Record<string, unknown> = {}) {
  return {
    serverId: 'mcp_abc123456789',
    serverName: 'GitHub',
    approvalPolicy: 'writes',
    name: 'create_issue',
    title: 'Crear issue',
    description: 'Crea una issue en GitHub',
    inputSchema: {
      type: 'object',
      properties: { title: { type: 'string' } },
      required: ['title'],
    },
    readOnlyHint: false,
    destructiveHint: false,
    ...overrides,
  };
}

function request() {
  const prompt = 'Investiga la documentación de esta librería';
  return {
    userId: 'user-1',
    agent,
    conversationId: 'conv-mcp',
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
    project: null,
    opencodeEnabled: false,
    opencodeSessionId: null,
  };
}

describe('ByokRouterProvider · MCP externos', () => {
  beforeEach(() => {
    mocks.accounts = [account];
    mocks.bundle = {
      tools: [remoteTool()],
      errors: [],
    };
    mocks.byokStream.mockReset();
    mocks.callTool.mockReset();
    resetRouterFailureCacheForTests();
  });

  it('expone herramientas MCP externas sin proyecto, pide aprobación y continúa', async () => {
    const wireName = mcpWireToolName('mcp_abc123456789', 'create_issue');
    let round = 0;
    mocks.byokStream.mockImplementation(
      async (
        params: { tools?: Array<{ function: { name: string } }> | null },
        onDelta: (delta: string) => void,
      ) => {
        round += 1;
        expect(params.tools?.some((tool) => tool.function.name === wireName)).toBe(true);
        if (round === 1) {
          return {
            ok: true,
            status: 200,
            content: '',
            model: 'gpt-4o-mini',
            toolCalls: [
              {
                id: 'call_issue',
                type: 'function',
                function: { name: wireName, arguments: '{"title":"Bug MCP"}' },
              },
            ],
          };
        }
        onDelta('Issue creada.');
        return { ok: true, status: 200, content: 'Issue creada.', model: 'gpt-4o-mini', toolCalls: [] };
      },
    );
    mocks.callTool.mockResolvedValue({ isError: false, text: 'https://github.com/org/repo/issues/1' });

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
          return call.status === 'pending' ? 'approved' : undefined;
        },
      },
      new AbortController().signal,
    );

    expect(text).toBe('Issue creada.');
    expect(mocks.callTool).toHaveBeenCalledWith('user-1', 'mcp_abc123456789', 'create_issue', {
      title: 'Bug MCP',
    });
    expect(updates.some((call) => call.title.includes('GitHub') && call.status === 'pending')).toBe(true);
    expect(updates.some((call) => call.status === 'completed' && call.output?.includes('issues/1'))).toBe(true);
  });

  it('auto-ejecuta herramientas de solo lectura según la política writes', async () => {
    mocks.bundle = {
      tools: [
        remoteTool({
          name: 'search_docs',
          title: 'Buscar docs',
          readOnlyHint: true,
          approvalPolicy: 'writes',
        }),
      ],
      errors: [],
    };
    const wireName = mcpWireToolName('mcp_abc123456789', 'search_docs');
    let round = 0;
    mocks.byokStream.mockImplementation(
      async (_params: unknown, onDelta: (delta: string) => void) => {
        round += 1;
        if (round === 1) {
          return {
            ok: true,
            status: 200,
            content: '',
            model: 'gpt-4o-mini',
            toolCalls: [
              {
                id: 'call_docs',
                type: 'function',
                function: { name: wireName, arguments: '{"query":"react hooks"}' },
              },
            ],
          };
        }
        onDelta('Listo.');
        return { ok: true, status: 200, content: 'Listo.', model: 'gpt-4o-mini', toolCalls: [] };
      },
    );
    mocks.callTool.mockResolvedValue({ isError: false, text: 'Resultados de documentación' });
    const provider = new ByokRouterProvider();
    const updates: ToolCall[] = [];
    await provider.sendMessage(
      request(),
      {
        onTextDelta: () => undefined,
        onToolCall: (call) => {
          updates.push(call);
          return undefined;
        },
      },
      new AbortController().signal,
    );
    expect(updates.some((call) => call.status === 'pending')).toBe(false);
    expect(updates.map((call) => call.status)).toEqual(['running', 'completed']);
    expect(mocks.callTool).toHaveBeenCalled();
  });

  it('policy always exige aprobación incluso en lectura y never la omite', async () => {
    for (const [policy, expectPending] of [
      ['always', true],
      ['never', false],
    ] as const) {
      mocks.bundle = {
        tools: [
          remoteTool({
            name: 'read_issue',
            title: 'Leer issue',
            readOnlyHint: true,
            approvalPolicy: policy,
          }),
        ],
        errors: [],
      };
      const wireName = mcpWireToolName('mcp_abc123456789', 'read_issue');
      let round = 0;
      mocks.byokStream.mockReset();
      mocks.byokStream.mockImplementation(
        async (_params: unknown, onDelta: (delta: string) => void) => {
          round += 1;
          if (round === 1) {
            return {
              ok: true,
              status: 200,
              content: '',
              model: 'gpt-4o-mini',
              toolCalls: [
                {
                  id: `call_read_${policy}`,
                  type: 'function',
                  function: { name: wireName, arguments: '{}' },
                },
              ],
            };
          }
          onDelta('ok');
          return { ok: true, status: 200, content: 'ok', model: 'gpt-4o-mini', toolCalls: [] };
        },
      );
      mocks.callTool.mockReset();
      mocks.callTool.mockResolvedValue({ isError: false, text: 'issue' });
      const provider = new ByokRouterProvider();
      const updates: ToolCall[] = [];
      await provider.sendMessage(
        request(),
        {
          onTextDelta: () => undefined,
          onToolCall: (call) => {
            updates.push(call);
            return call.status === 'pending' ? 'approved' : undefined;
          },
        },
        new AbortController().signal,
      );
      expect(updates.some((call) => call.status === 'pending')).toBe(expectPending);
      expect(mocks.callTool).toHaveBeenCalled();
    }
  });

  it('propaga errores de herramientas MCP externas como tool result', async () => {
    const wireName = mcpWireToolName('mcp_abc123456789', 'create_issue');
    let round = 0;
    mocks.byokStream.mockImplementation(
      async (_params: unknown, onDelta: (delta: string) => void) => {
        round += 1;
        if (round === 1) {
          return {
            ok: true,
            status: 200,
            content: '',
            model: 'gpt-4o-mini',
            toolCalls: [
              {
                id: 'call_fail',
                type: 'function',
                function: { name: wireName, arguments: '{}' },
              },
            ],
          };
        }
        onDelta('No se pudo.');
        return { ok: true, status: 200, content: 'No se pudo.', model: 'gpt-4o-mini', toolCalls: [] };
      },
    );
    mocks.callTool.mockResolvedValue({ isError: true, text: '401 Unauthorized' });
    const provider = new ByokRouterProvider();
    const updates: ToolCall[] = [];
    await provider.sendMessage(
      request(),
      {
        onTextDelta: () => undefined,
        onToolCall: (call) => {
          updates.push(call);
          return call.status === 'pending' ? 'approved' : undefined;
        },
      },
      new AbortController().signal,
    );
    expect(updates.some((call) => call.status === 'failed' && call.output?.includes('401'))).toBe(true);
  });
});
