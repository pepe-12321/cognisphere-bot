import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Agent, ToolCall } from '../../types';

const mocks = vi.hoisted(() => ({
  accounts: [] as Array<Record<string, unknown>>,
  stream: vi.fn(),
  executeTool: vi.fn(),
}));

vi.mock('../../lib/byok', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/byok')>();
  return {
    ...actual,
    loadByokAccounts: vi.fn(async () => mocks.accounts),
    streamByokChat: (...args: unknown[]) => mocks.stream(...args),
  };
});

vi.mock('../../lib/mcp', () => {
  const specs: Record<string, unknown> = {
    list_files: {
      name: 'list_files',
      label: 'Listar archivos',
      kind: 'search',
      description: 'Lista archivos',
      requiresApproval: false,
      parameters: { type: 'object', properties: {}, required: [] },
    },
    read_file: {
      name: 'read_file',
      label: 'Leer archivo',
      kind: 'read_file',
      description: 'Lee un archivo',
      requiresApproval: false,
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    },
    write_file: {
      name: 'write_file',
      label: 'Escribir archivo',
      kind: 'write_file',
      description: 'Escribe un archivo',
      requiresApproval: true,
      parameters: { type: 'object', properties: {}, required: [] },
    },
    run_command: {
      name: 'run_command',
      label: 'Ejecutar comando',
      kind: 'run_command',
      description: 'Ejecuta un comando',
      requiresApproval: true,
      parameters: { type: 'object', properties: {}, required: [] },
    },
  };
  return {
    getMcpTool: (name: string) => specs[name],
    openAiToolDefinitions: () =>
      Object.values(specs).map((spec) => ({
        type: 'function',
        function: {
          name: (spec as { name: string }).name,
          description: (spec as { description: string }).description,
          parameters: (spec as { parameters: unknown }).parameters,
        },
      })),
    executeMcpTool: (...args: unknown[]) => mocks.executeTool(...args),
  };
});

const { ByokRouterProvider, resetRouterFailureCacheForTests } = await import('./byokRouterProvider');
const { resetRouterCursorForTests } = await import('../../lib/byok');

const agent: Agent = {
  id: 'agent_review',
  name: 'Revisor',
  description: '',
  systemPrompt: 'Eres Revisor: encuentras bugs y riesgos de seguridad.',
  color: 'sand',
  avatar: 'azul-blob',
  createdAt: '2026-12-29T00:00:00.000Z',
  updatedAt: '2026-12-29T00:00:00.000Z',
};

const accountA = {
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

const accountB = {
  id: 'acc-b',
  name: 'Anthropic',
  providerId: 'anthropic',
  baseUrl: 'https://api.anthropic.com/v1',
  models: ['claude-sonnet-5-5'],
  hasKey: true,
  keyHint: '••••bbbb',
  enabled: true,
  createdAt: '0',
};

function request(prompt = 'Revisa este archivo') {
  return {
    userId: 'user-1',
    agent,
    conversationId: 'conv-1',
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
  };
}

describe('ByokRouterProvider · router automático BYOK', () => {
  beforeEach(() => {
    mocks.accounts = [accountA, accountB];
    mocks.stream.mockReset();
    mocks.executeTool.mockReset();
    resetRouterCursorForTests();
    resetRouterFailureCacheForTests();
  });

  it('elige el modelo adecuado para revisión y hace fallback si falla', async () => {
    const calls: Array<Record<string, unknown>> = [];
    mocks.stream.mockImplementation(async (params: { accountId: string; model: string }, onDelta: (delta: string) => void) => {
      calls.push(params);
      if (params.accountId === 'acc-b') {
        return {
          ok: false,
          status: 429,
          error: 'rate limited',
          content: '',
          toolCalls: [],
          model: params.model,
        };
      }
      onDelta('Revisión lista');
      return {
        ok: true,
        status: 200,
        content: 'Revisión lista',
        toolCalls: [],
        model: params.model,
      };
    });

    const provider = new ByokRouterProvider();
    let text = '';
    await provider.sendMessage(
      request(),
      { onTextDelta: (delta) => (text += delta) },
      new AbortController().signal,
    );
    expect(text).toBe('Revisión lista');
    // Para revisión, sonnet puntúa por encima de gpt-4o-mini.
    expect(calls[0].accountId).toBe('acc-b');
    expect(calls[0].model).toBe('claude-sonnet-5-5');
    // Al fallar con 429, prueba el siguiente candidato (otro proveedor).
    expect(calls[1].accountId).toBe('acc-a');
    expect(calls[1].model).toBe('gpt-4o-mini');
  });

  it('sin proveedores BYOK usa el modo simulado offline', async () => {
    mocks.accounts = [];
    const provider = new ByokRouterProvider();
    let text = '';
    await provider.sendMessage(
      request('Hola, cuéntame algo breve'),
      { onTextDelta: (delta) => (text += delta) },
      new AbortController().signal,
    );
    expect(mocks.stream).not.toHaveBeenCalled();
    expect(text.length).toBeGreaterThan(20);
  });

  it('pide aprobación para herramientas MCP y continúa con la respuesta', async () => {
    mocks.accounts = [accountA];
    mocks.executeTool.mockResolvedValue('src/App.tsx\nsrc/main.tsx');
    let round = 0;
    mocks.stream.mockImplementation(async (params: { messages: unknown[] }, onDelta: (delta: string) => void) => {
      round += 1;
      if (round === 1) {
        return {
          ok: true,
          status: 200,
          content: '',
          model: 'gpt-4o-mini',
          toolCalls: [
            {
              id: 'call_1',
              type: 'function',
              function: { name: 'list_files', arguments: '{}' },
            },
          ],
        };
      }
      expect(JSON.stringify(params.messages)).toContain('src/App.tsx');
      onDelta('Hay dos archivos.');
      return {
        ok: true,
        status: 200,
        content: 'Hay dos archivos.',
        toolCalls: [],
        model: 'gpt-4o-mini',
      };
    });

    const provider = new ByokRouterProvider();
    const updates: ToolCall[] = [];
    let text = '';
    await provider.sendMessage(
      {
        ...request('Lista archivos'),
        project: { path: '/tmp/proyecto-demo', name: 'Demo' },
      },
      {
        onTextDelta: (delta) => {
          text += delta;
        },
        onToolCall: (call) => {
          updates.push(call);
          return undefined;
        },
      },
      new AbortController().signal,
    );
    expect(text).toBe('Hay dos archivos.');
    expect(mocks.executeTool).toHaveBeenCalledWith('list_files', {}, '/tmp/proyecto-demo');
    expect(updates.map((call) => call.status)).toEqual(['running', 'completed']);
  });

  it('rechaza run_command sin ejecutarlo', async () => {
    mocks.accounts = [accountA];
    let round = 0;
    mocks.stream.mockImplementation(async (_params: unknown, onDelta: (delta: string) => void) => {
      round += 1;
      if (round === 1) {
        return {
          ok: true,
          status: 200,
          content: '',
          model: 'gpt-4o-mini',
          toolCalls: [
            {
              id: 'call_cmd',
              type: 'function',
              function: { name: 'run_command', arguments: JSON.stringify({ command: 'rm -rf /' }) },
            },
          ],
        };
      }
      onDelta('No se ejecutó.');
      return { ok: true, status: 200, content: 'No se ejecutó.', toolCalls: [], model: 'gpt-4o-mini' };
    });
    const provider = new ByokRouterProvider();
    const updates: ToolCall[] = [];
    let text = '';
    await provider.sendMessage(
      {
        ...request('Ejecuta rm'),
        project: { path: '/tmp/proyecto-demo', name: 'Demo' },
      },
      {
        onTextDelta: (delta) => {
          text += delta;
        },
        onToolCall: (call) => {
          updates.push(call);
          return call.status === 'pending' ? 'rejected' : undefined;
        },
      },
      new AbortController().signal,
    );
    expect(text).toBe('No se ejecutó.');
    expect(mocks.executeTool).not.toHaveBeenCalled();
    expect(updates.some((call) => call.status === 'rejected')).toBe(true);
  });

  it('permite pedir a un bot que delega una tarea en otro bot con message_agent', async () => {
    mocks.accounts = [accountA];
    const backend: Agent = {
      id: 'agent_backend',
      name: 'Backend',
      description: 'Repara el backend',
      systemPrompt: 'Eres Backend: reparas APIs y servicios.',
      color: 'sage',
      avatar: 'azul-cloud',
      createdAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
    };
    let round = 0;
    mocks.stream.mockImplementation(
      async (
        params: { messages: Array<Record<string, unknown>>; tools?: unknown[] | null },
        onDelta: (delta: string) => void,
      ) => {
        round += 1;
        if (round === 1) {
          // El bot principal recibe la herramienta para avisar a otros bots.
          expect(
            (params.tools ?? []).some(
              (tool) =>
                (tool as { function?: { name?: string } }).function?.name === 'message_agent',
            ),
          ).toBe(true);
          return {
            ok: true,
            status: 200,
            content: '',
            model: 'gpt-4o-mini',
            toolCalls: [
              {
                id: 'call_agent',
                type: 'function',
                function: {
                  name: 'message_agent',
                  arguments: JSON.stringify({
                    agent: 'Backend',
                    message: 'Repara el endpoint de pagos',
                  }),
                },
              },
            ],
          };
        }
        if (round === 2) {
          // La subllamada usa el prompt del bot destino y su propio mensaje.
          expect(JSON.stringify(params.messages)).toContain('Eres Backend');
          expect(JSON.stringify(params.messages)).toContain('Repara el endpoint de pagos');
          onDelta('Endpoint reparado y tests en verde.');
          return {
            ok: true,
            status: 200,
            content: 'Endpoint reparado y tests en verde.',
            model: 'gpt-4o-mini',
            toolCalls: [],
          };
        }
        expect(JSON.stringify(params.messages)).toContain('Endpoint reparado y tests en verde.');
        onDelta('Listo: Backend ya reparó el endpoint.');
        return {
          ok: true,
          status: 200,
          content: 'Listo: Backend ya reparó el endpoint.',
          model: 'gpt-4o-mini',
          toolCalls: [],
        };
      },
    );

    const provider = new ByokRouterProvider();
    const updates: ToolCall[] = [];
    let text = '';
    await provider.sendMessage(
      {
        ...request('Dile a Backend que repare el backend'),
        agents: [agent, backend],
      },
      {
        onTextDelta: (delta) => {
          text += delta;
        },
        onToolCall: (call) => {
          updates.push(call);
          return undefined;
        },
      },
      new AbortController().signal,
    );

    expect(text).toBe('Listo: Backend ya reparó el endpoint.');
    const agentCalls = updates.filter((call) => call.kind === 'agent');
    expect(agentCalls.map((call) => call.status)).toEqual(['running', 'completed']);
    expect(agentCalls[0].target).toBe('Backend');
    expect(agentCalls[1].output).toContain('Endpoint reparado');
  });

  it('envía el contexto de grupo a cada bot con los nombres de los demás', async () => {
    mocks.accounts = [accountA];
    const backend: Agent = {
      id: 'agent_backend',
      name: 'Backend',
      description: '',
      systemPrompt: 'Eres Backend.',
      color: 'sage',
      avatar: 'azul-cloud',
      createdAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
    };
    let captured: unknown[] = [];
    mocks.stream.mockImplementation(
      async (params: { messages: unknown[] }, onDelta: (delta: string) => void) => {
        captured = params.messages;
        onDelta('Visto.');
        return { ok: true, status: 200, content: 'Visto.', model: 'gpt-4o-mini', toolCalls: [] };
      },
    );
    const provider = new ByokRouterProvider();
    await provider.sendMessage(
      {
        ...request('Revisad el backend'),
        agents: [agent, backend],
        group: { name: 'Equipo', memberIds: [agent.id, backend.id] },
        messages: [
          {
            id: 'u1',
            role: 'user',
            content: 'Revisad el backend',
            createdAt: '2026-12-29T00:00:00.000Z',
            status: 'done',
          },
          {
            id: 'a1',
            role: 'assistant',
            content: 'Yo reviso la API.',
            createdAt: '2026-12-29T00:00:00.000Z',
            status: 'done',
            authorAgentId: backend.id,
          },
        ],
      },
      { onTextDelta: () => undefined },
      new AbortController().signal,
    );
    const serialized = JSON.stringify(captured);
    expect(serialized).toContain('chat grupal');
    expect(serialized).toContain('Equipo');
    expect(serialized).toContain('[Backend]: Yo reviso la API.');
  });

  it('si un modelo de pago da 403 por límite de clave, sigue con los modelos gratuitos de la misma cuenta', async () => {
    mocks.accounts = [
      {
        ...accountA,
        id: 'acc-openrouter',
        name: 'OpenRouter',
        providerId: 'openrouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        models: ['openrouter/auto', 'recursive/flint-v1.1:free'],
      },
    ];
    const calls: string[] = [];
    mocks.stream.mockImplementation(
      async (params: { model: string }, onDelta: (delta: string) => void) => {
        calls.push(params.model);
        if (params.model === 'openrouter/auto') {
          return {
            ok: false,
            status: 403,
            error: 'Key limit exceeded (total limit). $0.00 of $0.00 used.',
            content: '',
            toolCalls: [],
            model: params.model,
          };
        }
        onDelta('Respuesta gratuita');
        return {
          ok: true,
          status: 200,
          content: 'Respuesta gratuita',
          toolCalls: [],
          model: params.model,
        };
      },
    );

    const provider = new ByokRouterProvider();
    let text = '';
    await provider.sendMessage(
      request('Hola, cuéntame algo breve'),
      { onTextDelta: (delta) => (text += delta) },
      new AbortController().signal,
    );

    expect(calls).toEqual(['openrouter/auto', 'recursive/flint-v1.1:free']);
    expect(text).toBe('Respuesta gratuita');
  });

  it('explica el límite de gasto de la clave en lugar de decir que la clave fue rechazada', async () => {
    mocks.accounts = [{ ...accountA, models: ['openrouter/auto'] }];
    mocks.stream.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Key limit exceeded (total limit). $0.00 of $0.00 used.',
      content: '',
      toolCalls: [],
      model: 'openrouter/auto',
    });
    const provider = new ByokRouterProvider();
    await expect(
      provider.sendMessage(
        request('Hola, cuéntame algo breve'),
        { onTextDelta: () => undefined },
        new AbortController().signal,
      ),
    ).rejects.toThrow(/límite de gasto o cuota/i);
  });

  it('construye el system prompt automático con nombre, descripción y herramientas si el bot no tiene prompt propio', async () => {
    mocks.accounts = [accountA];
    let captured: Array<Record<string, unknown>> = [];
    mocks.stream.mockImplementation(
      async (params: { messages: Array<Record<string, unknown>> }, onDelta: (delta: string) => void) => {
        captured = params.messages;
        onDelta('Listo.');
        return { ok: true, status: 200, content: 'Listo.', model: 'gpt-4o-mini', toolCalls: [] };
      },
    );
    const provider = new ByokRouterProvider();
    await provider.sendMessage(
      {
        ...request('Hola'),
        agent: {
          ...agent,
          description: 'Revisas APIs y escribes pruebas.',
          systemPrompt: '',
        },
        project: { path: '/tmp/proyecto-demo', name: 'Demo' },
      },
      { onTextDelta: () => undefined },
      new AbortController().signal,
    );
    const system = String(captured.find((message) => message.role === 'system')?.content ?? '');
    expect(system).toContain('Eres «Revisor»');
    expect(system).toContain('Revisas APIs y escribes pruebas.');
    expect(system).toContain('Conocimiento de herramientas');
    expect(system).toContain('read_file');
    expect(system).toContain('write_file');
    expect(system).toContain('opencode_task');
    expect(system).toContain('/tmp/proyecto-demo');
  });

  it('permite a un bot publicar un mensaje en un grupo local con message_group', async () => {
    mocks.accounts = [accountA];
    const group: Agent = {
      id: 'group_prod',
      name: 'Equipo de producción',
      description: 'Bots de producción',
      systemPrompt: '',
      color: 'sand',
      avatar: 'azul-cloud',
      kind: 'group',
      memberIds: [agent.id],
      createdAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
    };
    let round = 0;
    const deliveries: Array<Record<string, unknown>> = [];
    mocks.stream.mockImplementation(
      async (
        params: { messages: Array<Record<string, unknown>>; tools?: unknown[] | null },
        onDelta: (delta: string) => void,
      ) => {
        round += 1;
        if (round === 1) {
          expect(
            (params.tools ?? []).some(
              (tool) =>
                (tool as { function?: { name?: string } }).function?.name === 'message_group',
            ),
          ).toBe(true);
          const system = String(params.messages.find((m) => m.role === 'system')?.content ?? '');
          expect(system).toContain('message_group');
          expect(system).toContain('Equipo de producción');
          return {
            ok: true,
            status: 200,
            content: '',
            model: 'gpt-4o-mini',
            toolCalls: [
              {
                id: 'call_group',
                type: 'function',
                function: {
                  name: 'message_group',
                  arguments: JSON.stringify({
                    group: 'Equipo de producción',
                    message: 'Hola equipo, revisad el despliegue',
                  }),
                },
              },
            ],
          };
        }
        expect(JSON.stringify(params.messages)).toContain('Mensaje publicado en el grupo');
        onDelta('Mensaje enviado al grupo.');
        return {
          ok: true,
          status: 200,
          content: 'Mensaje enviado al grupo.',
          model: 'gpt-4o-mini',
          toolCalls: [],
        };
      },
    );

    const provider = new ByokRouterProvider();
    const updates: ToolCall[] = [];
    let text = '';
    await provider.sendMessage(
      {
        ...request('Envía un mensaje al grupo Equipo de producción'),
        agents: [agent, group],
      },
      {
        onTextDelta: (delta) => {
          text += delta;
        },
        onToolCall: (call) => {
          updates.push(call);
          return undefined;
        },
        onGroupMessage: (delivery) => {
          deliveries.push(delivery as unknown as Record<string, unknown>);
          return {
            delivered: true,
            detail: 'Mensaje publicado en el grupo «Equipo de producción». 1 bot está respondiendo allí.',
            conversationId: 'conv_group',
          };
        },
      },
      new AbortController().signal,
    );

    expect(text).toBe('Mensaje enviado al grupo.');
    expect(deliveries).toEqual([
      expect.objectContaining({
        groupId: 'group_prod',
        groupName: 'Equipo de producción',
        senderAgentId: agent.id,
        senderName: 'Revisor',
        message: 'Hola equipo, revisad el despliegue',
      }),
    ]);
    const groupCalls = updates.filter((call) => call.kind === 'group');
    expect(groupCalls.map((call) => call.status)).toEqual(['running', 'completed']);
    expect(groupCalls[0].title).toBe('Mensaje al grupo Equipo de producción');
  });

  it('no vuelve a intentar en la siguiente petición un modelo que acaba de fallar', async () => {
    mocks.accounts = [
      {
        ...accountA,
        id: 'acc-cache',
        providerId: 'openrouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        models: ['openrouter/auto', 'recursive/flint-v1.1:free'],
      },
    ];
    const calls: string[] = [];
    mocks.stream.mockImplementation(
      async (params: { model: string }, onDelta: (delta: string) => void) => {
        calls.push(params.model);
        if (params.model === 'openrouter/auto') {
          return {
            ok: false,
            status: 403,
            error: 'Key limit exceeded (total limit). $0.00 of $0.00 used.',
            content: '',
            toolCalls: [],
            model: params.model,
          };
        }
        onDelta('Respuesta rápida');
        return {
          ok: true,
          status: 200,
          content: 'Respuesta rápida',
          toolCalls: [],
          model: params.model,
        };
      },
    );
    const provider = new ByokRouterProvider();
    await provider.sendMessage(
      request('Hola, cuéntame algo breve'),
      { onTextDelta: () => undefined },
      new AbortController().signal,
    );
    await provider.sendMessage(
      request('Hola de nuevo'),
      { onTextDelta: () => undefined },
      new AbortController().signal,
    );
    // Primera petición: auto (403) → gratuito. Segunda: va directa al gratuito.
    expect(calls).toEqual([
      'openrouter/auto',
      'recursive/flint-v1.1:free',
      'recursive/flint-v1.1:free',
    ]);
  });

  it('un subagente (Asistente) recibe message_group y puede publicar en el grupo', async () => {
    mocks.accounts = [accountA];
    const asistente: Agent = {
      id: 'agent_asistente',
      name: 'Asistente',
      description: 'Envía mensajes y ayuda al equipo.',
      systemPrompt: '',
      color: 'sand',
      avatar: 'azul-cloud',
      createdAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
    };
    const group: Agent = {
      id: 'group_prod',
      name: 'Equipo de producción',
      description: 'Grupo de producción',
      systemPrompt: '',
      color: 'sand',
      avatar: 'azul-cloud',
      kind: 'group',
      memberIds: [asistente.id],
      createdAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
    };
    const deliveries: Array<Record<string, unknown>> = [];
    let round = 0;
    mocks.stream.mockImplementation(
      async (
        params: { messages: Array<Record<string, unknown>>; tools?: unknown[] | null },
        onDelta: (delta: string) => void,
      ) => {
        round += 1;
        const toolNames = (params.tools ?? []).map(
          (tool) => (tool as { function?: { name?: string } }).function?.name,
        );
        const serialized = JSON.stringify(params.messages);
        if (round === 1) {
          expect(toolNames).toContain('message_agent');
          return {
            ok: true,
            status: 200,
            content: '',
            model: 'gpt-4o-mini',
            toolCalls: [
              {
                id: 'call_agent',
                type: 'function',
                function: {
                  name: 'message_agent',
                  arguments: JSON.stringify({
                    agent: 'Asistente',
                    message: 'Manda un mensaje al grupo Equipo de producción',
                  }),
                },
              },
            ],
          };
        }
        if (round === 2) {
          // Subllamada a Asistente: debe conocer message_group y el grupo.
          expect(toolNames).toContain('message_group');
          expect(serialized).toContain('Equipo de producción');
          expect(serialized).toContain('message_group');
          return {
            ok: true,
            status: 200,
            content: '',
            model: 'gpt-4o-mini',
            toolCalls: [
              {
                id: 'call_group',
                type: 'function',
                function: {
                  name: 'message_group',
                  arguments: JSON.stringify({
                    group: 'Equipo de producción',
                    message: 'Hola equipo, el despliegue está listo',
                  }),
                },
              },
            ],
          };
        }
        if (round === 3) {
          expect(serialized).toContain('Mensaje publicado en el grupo');
          onDelta('Mensaje publicado en el grupo.');
          return {
            ok: true,
            status: 200,
            content: 'Mensaje publicado en el grupo.',
            model: 'gpt-4o-mini',
            toolCalls: [],
          };
        }
        expect(serialized).toContain('Mensaje publicado en el grupo.');
        onDelta('Listo, Asistente publicó el mensaje.');
        return {
          ok: true,
          status: 200,
          content: 'Listo, Asistente publicó el mensaje.',
          model: 'gpt-4o-mini',
          toolCalls: [],
        };
      },
    );

    const provider = new ByokRouterProvider();
    let text = '';
    await provider.sendMessage(
      {
        ...request('Dile a Asistente que mande un mensaje en el grupo Equipo de producción'),
        agents: [agent, asistente, group],
      },
      {
        onTextDelta: (delta) => {
          text += delta;
        },
        onGroupMessage: (delivery) => {
          deliveries.push(delivery as unknown as Record<string, unknown>);
          return {
            delivered: true,
            detail: 'Mensaje publicado en el grupo «Equipo de producción». 1 bot está respondiendo allí.',
          };
        },
      },
      new AbortController().signal,
    );

    expect(round).toBe(4);
    expect(text).toBe('Listo, Asistente publicó el mensaje.');
    expect(deliveries).toEqual([
      expect.objectContaining({
        groupId: 'group_prod',
        senderAgentId: 'agent_asistente',
        senderName: 'Asistente',
        message: 'Hola equipo, el despliegue está listo',
      }),
    ]);
  });

  it('guarda y olvida recuerdos con remember / forget_memory', async () => {
    mocks.accounts = [accountA];
    const remembered: string[] = [];
    const forgotten: string[] = [];
    let round = 0;
    mocks.stream.mockImplementation(
      async (
        params: { tools?: unknown[] | null; messages: Array<Record<string, unknown>> },
        onDelta: (delta: string) => void,
      ) => {
        round += 1;
        const toolNames = (params.tools ?? []).map(
          (tool) => (tool as { function?: { name?: string } }).function?.name,
        );
        expect(toolNames).toEqual(expect.arrayContaining(['remember', 'forget_memory']));
        if (round === 1) {
          return {
            ok: true,
            status: 200,
            content: '',
            model: 'gpt-4o-mini',
            toolCalls: [
              {
                id: 'call_remember',
                type: 'function',
                function: {
                  name: 'remember',
                  arguments: JSON.stringify({ content: 'Prefiere respuestas cortas' }),
                },
              },
            ],
          };
        }
        if (round === 2) {
          expect(JSON.stringify(params.messages)).toContain('Guardado en mi memoria');
          return {
            ok: true,
            status: 200,
            content: '',
            model: 'gpt-4o-mini',
            toolCalls: [
              {
                id: 'call_forget',
                type: 'function',
                function: {
                  name: 'forget_memory',
                  arguments: JSON.stringify({ query: 'respuestas cortas' }),
                },
              },
            ],
          };
        }
        expect(JSON.stringify(params.messages)).toContain('Olvidé');
        onDelta('Memoria actualizada.');
        return {
          ok: true,
          status: 200,
          content: 'Memoria actualizada.',
          model: 'gpt-4o-mini',
          toolCalls: [],
        };
      },
    );

    const provider = new ByokRouterProvider();
    const updates: ToolCall[] = [];
    let text = '';
    await provider.sendMessage(
      request('Recuerda que prefiero respuestas cortas'),
      {
        onTextDelta: (delta) => {
          text += delta;
        },
        onToolCall: (call) => {
          updates.push(call);
          return call.kind === 'memory' && call.status === 'pending' ? 'approved' : undefined;
        },
        onRemember: (content) => {
          remembered.push(content);
          return { ok: true, detail: 'Guardado en mi memoria: «Prefiere respuestas cortas».' };
        },
        onForgetMemory: (query) => {
          forgotten.push(query);
          return { ok: true, detail: 'Olvidé 1 recuerdo que coincidía con «respuestas cortas».' };
        },
      },
      new AbortController().signal,
    );

    expect(remembered).toEqual(['Prefiere respuestas cortas']);
    expect(forgotten).toEqual(['respuestas cortas']);
    expect(text).toBe('Memoria actualizada.');
    expect(updates.filter((call) => call.kind === 'memory').map((call) => call.status)).toEqual([
      'pending',
      'running',
      'completed',
      'pending',
      'running',
      'completed',
    ]);
  });

  it('en modo rápido usa timeout de 12 s para el primer token y prioriza el modelo más veloz', async () => {
    mocks.accounts = [
      {
        ...accountA,
        id: 'acc-fast',
        providerId: 'custom',
        baseUrl: 'http://localhost:9999/v1',
        models: ['modelo-lento', 'modelo-rapido'],
      },
    ];
    const calls: Array<{ model: string; timeout: number | null | undefined }> = [];
    mocks.stream.mockImplementation(
      async (
        params: { model: string; firstTokenTimeoutSecs?: number | null },
        onDelta: (delta: string) => void,
      ) => {
        calls.push({ model: params.model, timeout: params.firstTokenTimeoutSecs });
        if (params.model === 'modelo-lento') {
          await new Promise((resolve) => setTimeout(resolve, 2100));
          onDelta('lento');
          return {
            ok: true,
            status: 200,
            content: 'lento',
            toolCalls: [],
            model: params.model,
          };
        }
        onDelta('rápido');
        return {
          ok: true,
          status: 200,
          content: 'rápido',
          toolCalls: [],
          model: params.model,
        };
      },
    );
    const provider = new ByokRouterProvider();
    await provider.sendMessage(
      { ...request('Hola'), fastMode: true },
      { onTextDelta: () => undefined },
      new AbortController().signal,
    );
    expect(calls[0]).toEqual({ model: 'modelo-lento', timeout: 12 });

    // Reiniciamos el cursor para comprobar que el orden lo decide la velocidad medida.
    resetRouterCursorForTests();
    calls.length = 0;
    const startedAt = Date.now();
    await provider.sendMessage(
      { ...request('Hola otra vez'), fastMode: true },
      { onTextDelta: () => undefined },
      new AbortController().signal,
    );
    expect(calls[0]).toEqual({ model: 'modelo-rapido', timeout: 12 });
    expect(Date.now() - startedAt).toBeLessThan(800);
  });

  it('aplica permisos de habilidades por bot y carga herramientas bajo demanda con search_tools', async () => {
    mocks.accounts = [accountA];
    const skillWrite = {
      id: 'skill_write',
      name: 'Redacción de archivos',
      description: 'Cuando pidan crear o escribir documentos',
      instructions: 'Usa write_file para guardar el resultado.',
      toolNames: ['write_file'],
      enabled: true,
      createdAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
    };
    const skillRun = {
      id: 'skill_run',
      name: 'Ejecución de comandos',
      description: 'Cuando pidan ejecutar procesos',
      instructions: 'Usa run_command.',
      toolNames: ['run_command'],
      enabled: true,
      createdAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
    };
    let round = 0;
    let firstSystem = '';
    const seenTools: string[][] = [];
    mocks.stream.mockImplementation(
      async (
        params: {
          messages: Array<Record<string, unknown>>;
          tools?: Array<{ function: { name: string } }> | null;
        },
        onDelta: (delta: string) => void,
      ) => {
        round += 1;
        const toolNames = (params.tools ?? []).map((tool) => tool.function.name);
        seenTools.push(toolNames);
        if (round === 1) {
          firstSystem = String(params.messages.find((m) => m.role === 'system')?.content ?? '');
          expect(toolNames).toEqual(expect.arrayContaining(['list_files', 'search_tools']));
          expect(toolNames).not.toContain('write_file');
          expect(toolNames).not.toContain('run_command');
          expect(firstSystem).toContain('Redacción de archivos');
          expect(firstSystem).not.toContain('Ejecución de comandos');
          return {
            ok: true,
            status: 200,
            content: '',
            model: 'gpt-4o-mini',
            toolCalls: [
              {
                id: 'call_search',
                type: 'function',
                function: {
                  name: 'search_tools',
                  arguments: JSON.stringify({ query: 'escribir archivo' }),
                },
              },
            ],
          };
        }
        expect(toolNames).toContain('write_file');
        expect(toolNames).not.toContain('run_command');
        expect(JSON.stringify(params.messages)).toContain('write_file');
        onDelta('Listo.');
        return {
          ok: true,
          status: 200,
          content: 'Listo.',
          model: 'gpt-4o-mini',
          toolCalls: [],
        };
      },
    );
    const provider = new ByokRouterProvider();
    await provider.sendMessage(
      {
        ...request('Hola'),
        agent: { ...agent, skillIds: [skillWrite.id] },
        skills: [skillWrite, skillRun],
        project: { path: '/tmp/proyecto-demo', name: 'Demo' },
      },
      { onTextDelta: () => undefined },
      new AbortController().signal,
    );
    expect(round).toBe(2);
    expect(seenTools[0]).not.toContain('write_file');
    expect(seenTools[1]).toContain('write_file');
    expect(firstSystem).toContain('search_tools');
  });

  it('ejecuta ask_person y devuelve la respuesta del usuario al modelo', async () => {
    mocks.accounts = [accountA];
    const asked: Array<Record<string, unknown>> = [];
    let round = 0;
    mocks.stream.mockImplementation(
      async (
        params: { messages: Array<Record<string, unknown>> },
        onDelta: (delta: string) => void,
      ) => {
        round += 1;
        if (round === 1) {
          return {
            ok: true,
            status: 200,
            content: '',
            model: 'gpt-4o-mini',
            toolCalls: [
              {
                id: 'call_ask',
                type: 'function',
                function: {
                  name: 'ask_person',
                  arguments: JSON.stringify({
                    question: '¿Qué opción prefieres?',
                    options: ['Opción A', 'Opción B'],
                    reason: 'Necesito tu decisión',
                  }),
                },
              },
            ],
          };
        }
        expect(JSON.stringify(params.messages)).toContain('Respuesta del usuario: Opción B');
        onDelta('Perfecto, uso la Opción B.');
        return {
          ok: true,
          status: 200,
          content: 'Perfecto, uso la Opción B.',
          model: 'gpt-4o-mini',
          toolCalls: [],
        };
      },
    );
    const provider = new ByokRouterProvider();
    const updates: ToolCall[] = [];
    let text = '';
    await provider.sendMessage(
      request('Pregúntame qué opción prefiero antes de continuar'),
      {
        onTextDelta: (delta) => {
          text += delta;
        },
        onToolCall: (call) => {
          updates.push(call);
          return undefined;
        },
        onAskPerson: (question) => {
          asked.push(question as unknown as Record<string, unknown>);
          return 'Opción B';
        },
      },
      new AbortController().signal,
    );
    expect(asked).toEqual([
      expect.objectContaining({
        toolCallId: 'call_ask',
        question: '¿Qué opción prefieres?',
        options: ['Opción A', 'Opción B'],
      }),
    ]);
    expect(text).toBe('Perfecto, uso la Opción B.');
    const questionCalls = updates.filter((call) => call.kind === 'question');
    expect(questionCalls.map((call) => call.status)).toEqual(['pending', 'completed']);
    expect(questionCalls[1].question?.answer).toBe('Opción B');
  });

  it('envía handoffs tipados con tarea, límites y formato esperado', async () => {
    mocks.accounts = [accountA];
    const backend: Agent = {
      id: 'agent_backend',
      name: 'Backend',
      description: 'Repara APIs',
      systemPrompt: 'Eres Backend.',
      color: 'sage',
      avatar: 'azul-cloud',
      createdAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
    };
    let round = 0;
    mocks.stream.mockImplementation(
      async (
        params: { messages: Array<Record<string, unknown>> },
        onDelta: (delta: string) => void,
      ) => {
        round += 1;
        if (round === 1) {
          return {
            ok: true,
            status: 200,
            content: '',
            model: 'gpt-4o-mini',
            toolCalls: [
              {
                id: 'call_handoff',
                type: 'function',
                function: {
                  name: 'message_agent',
                  arguments: JSON.stringify({
                    agent: 'Backend',
                    task: 'Repara el endpoint de pagos',
                    bounds: 'Solo archivos de src/api; no toques la base de datos',
                    expected_format: 'Lista de cambios y resultado de tests',
                  }),
                },
              },
            ],
          };
        }
        if (round === 2) {
          const serialized = JSON.stringify(params.messages);
          expect(serialized).toContain('[Handoff tipado de Revisor]');
          expect(serialized).toContain('Tarea: Repara el endpoint de pagos');
          expect(serialized).toContain('Límites: Solo archivos de src/api');
          expect(serialized).toContain('Formato esperado: Lista de cambios y resultado de tests');
          onDelta('Endpoint reparado.');
          return {
            ok: true,
            status: 200,
            content: 'Endpoint reparado.',
            model: 'gpt-4o-mini',
            toolCalls: [],
          };
        }
        onDelta('Listo.');
        return { ok: true, status: 200, content: 'Listo.', model: 'gpt-4o-mini', toolCalls: [] };
      },
    );
    const provider = new ByokRouterProvider();
    await provider.sendMessage(
      { ...request('Pide a Backend que repare el endpoint'), agents: [agent, backend] },
      { onTextDelta: () => undefined },
      new AbortController().signal,
    );
    expect(round).toBe(3);
  });

  it('muestra error amigable si todas las claves fallan', async () => {
    mocks.accounts = [accountA];
    mocks.stream.mockResolvedValue({
      ok: false,
      status: 401,
      error: 'invalid api key',
      content: '',
      toolCalls: [],
      model: 'gpt-4o-mini',
    });
    const provider = new ByokRouterProvider();
    await expect(
      provider.sendMessage(request(), { onTextDelta: () => undefined }, new AbortController().signal),
    ).rejects.toThrow(/rechazó su clave/i);
  });
});
