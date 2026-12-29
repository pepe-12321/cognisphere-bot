import { describe, expect, it } from 'vitest';
import type { Agent, ChatHandlers, ToolCall, ToolDecision } from '../../types';
import { isAbortError } from '../../lib/utils';
import { MockChatProvider } from './mockProvider';

const agent: Agent = {
  id: 'agent_test',
  name: 'Arquitecto',
  description: 'Diseña sistemas',
  systemPrompt: 'Eres Arquitecto y respondes en español.',
  color: 'sand',
  avatar: 'azul-blob',
  createdAt: '2026-12-28T00:00:00.000Z',
  updatedAt: '2026-12-28T00:00:00.000Z',
};

function makeRequest(prompt: string) {
  return {
    agent,
    conversationId: 'conv_test',
    prompt,
    messages: [],
  };
}

describe('MockChatProvider', () => {
  it('emite texto por deltas y termina la respuesta', async () => {
    const provider = new MockChatProvider();
    let text = '';
    const handlers: ChatHandlers = {
      onTextDelta: (delta) => {
        text += delta;
      },
    };

    await provider.sendMessage(makeRequest('Hola, cuéntame algo breve'), handlers, new AbortController().signal);

    expect(text.length).toBeGreaterThan(40);
    expect(text).toContain('Arquitecto');
  }, 8000);

  it('lee un archivo simulado y espera aprobación antes de completar un comando', async () => {
    const provider = new MockChatProvider();
    let text = '';
    const calls: ToolCall[] = [];
    const decisions: ToolDecision[] = ['approved'];

    const handlers: ChatHandlers = {
      onTextDelta: (delta) => {
        text += delta;
      },
      onToolCall: (call) => {
        calls.push({ ...call });
        if (call.requiresApproval && call.status === 'pending') {
          return decisions.shift() ?? 'rejected';
        }
        return undefined;
      },
    };

    await provider.sendMessage(
      makeRequest('Revisa el archivo src/lib/localStore.ts y ejecuta los tests'),
      handlers,
      new AbortController().signal,
    );

    const readCall = calls.find((call) => call.kind === 'read_file');
    expect(readCall?.status).toBe('completed');
    expect(readCall?.requiresApproval).toBe(false);

    const pending = calls.find((call) => call.kind === 'run_command' && call.status === 'pending');
    expect(pending?.requiresApproval).toBe(true);
    const completed = calls.find((call) => call.kind === 'run_command' && call.status === 'completed');
    expect(completed?.output).toBeTruthy();
    expect(text).toContain('Comando ejecutado');
  }, 10000);

  it('si el usuario rechaza el comando no lo ejecuta y continúa la respuesta', async () => {
    const provider = new MockChatProvider();
    let text = '';
    const calls: ToolCall[] = [];

    const handlers: ChatHandlers = {
      onTextDelta: (delta) => {
        text += delta;
      },
      onToolCall: (call) => {
        calls.push({ ...call });
        if (call.requiresApproval && call.status === 'pending') return 'rejected';
        return undefined;
      },
    };

    await provider.sendMessage(
      makeRequest('Ejecuta los tests del proyecto'),
      handlers,
      new AbortController().signal,
    );

    expect(calls.some((call) => call.status === 'completed')).toBe(false);
    expect(calls.some((call) => call.kind === 'run_command' && call.status === 'pending')).toBe(true);
    expect(text).toContain('no ejecutaré');
  }, 8000);

  it('en modo simulado delega en otro bot cuando se lo pides con «dile a …»', async () => {
    const backend: Agent = {
      ...agent,
      id: 'agent_backend',
      name: 'Backend',
      description: 'Repara el backend',
      systemPrompt: 'Eres Backend y reparas servicios.',
    };
    const provider = new MockChatProvider();
    const calls: ToolCall[] = [];
    let text = '';
    await provider.sendMessage(
      {
        ...makeRequest('Dile a Backend que repare el backend'),
        agents: [agent, backend],
      },
      {
        onTextDelta: (delta) => {
          text += delta;
        },
        onToolCall: (call) => {
          calls.push({ ...call });
          return undefined;
        },
      },
      new AbortController().signal,
    );
    const agentCall = calls.find((call) => call.kind === 'agent' && call.status === 'completed');
    expect(agentCall?.target).toBe('Backend');
    expect(agentCall?.output).toContain('Backend');
    expect(text).toContain('Backend');
    expect(text).toContain('me ha respondido');
  }, 10000);

  it('se cancela a mitad del streaming con AbortSignal', async () => {
    const provider = new MockChatProvider();
    const controller = new AbortController();
    let text = '';

    const handlers: ChatHandlers = {
      onTextDelta: (delta) => {
        text += delta;
        controller.abort();
      },
    };

    let caught: unknown;
    try {
      await provider.sendMessage(
        makeRequest('Explícame cómo funciona un hook de React'),
        handlers,
        controller.signal,
      );
    } catch (error) {
      caught = error;
    }

    expect(isAbortError(caught)).toBe(true);
    expect(text.length).toBeGreaterThan(0);
  }, 8000);
});
