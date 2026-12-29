import { describe, expect, it, vi } from 'vitest';
import { STORAGE_KEY } from '../lib/constants';

const persisted = {
  state: {
    workspaces: {
      user_hydrate: {
        initialized: true,
        agents: [
          {
            id: 'agent_1',
            name: 'Arquitecto',
            description: '',
            systemPrompt: 'Prompt',
            color: 'sand',
            createdAt: '2026-12-28T00:00:00.000Z',
            updatedAt: '2026-12-28T00:00:00.000Z',
          },
        ],
        conversations: [
          {
            id: 'conv_1',
            agentId: 'agent_1',
            title: 'Chat interrumpido',
            createdAt: '2026-12-28T00:00:00.000Z',
            updatedAt: '2026-12-28T00:00:00.000Z',
            messages: [
              {
                id: 'msg_user',
                role: 'user',
                content: 'Revisa el archivo',
                createdAt: '2026-12-28T00:00:00.000Z',
                status: 'done',
              },
              {
                id: 'msg_assistant',
                role: 'assistant',
                content: 'Voy a revisar',
                createdAt: '2026-12-28T00:00:00.000Z',
                status: 'streaming',
                toolCalls: [
                  {
                    id: 'tool_read',
                    kind: 'read_file',
                    title: 'Leer archivo',
                    requiresApproval: false,
                    status: 'completed',
                    createdAt: '2026-12-28T00:00:00.000Z',
                  },
                  {
                    id: 'tool_pending',
                    kind: 'run_command',
                    title: 'Ejecutar comando',
                    requiresApproval: true,
                    status: 'pending',
                    createdAt: '2026-12-28T00:00:00.000Z',
                  },
                  {
                    id: 'tool_running',
                    kind: 'run_command',
                    title: 'Ejecutar comando',
                    requiresApproval: true,
                    status: 'running',
                    createdAt: '2026-12-28T00:00:00.000Z',
                  },
                ],
              },
            ],
          },
          {
            id: 'conv_huerfana',
            agentId: 'agent_inexistente',
            title: 'Huérfana',
            createdAt: '2026-12-28T00:00:00.000Z',
            updatedAt: '2026-12-28T00:00:00.000Z',
            messages: [],
          },
        ],
        activeAgentId: 'agent_inexistente',
        activeConversationByAgent: {
          agent_1: 'conv_inexistente',
          agent_inexistente: 'conv_huerfana',
        },
      },
    },
  },
  version: 1,
};

const memory = new Map<string, string>([[STORAGE_KEY, JSON.stringify(persisted)]]);
vi.stubGlobal('window', {
  localStorage: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  },
});

const { useWorkspaceStore } = await import('./workspaceStore');

describe('workspaceStore · rehidratación defensiva', () => {
  it('marca hydrated aunque el estado persistido contenga datos parciales', async () => {
    await vi.waitFor(() => expect(useWorkspaceStore.getState().hydrated).toBe(true));
    expect(useWorkspaceStore.getState().hydrated).toBe(true);
  });

  it('descarta conversaciones huérfanas y repara el agente activo', () => {
    const workspace = useWorkspaceStore.getState().workspaces.user_hydrate;
    expect(workspace).toBeTruthy();
    expect(workspace.conversations.map((conversation) => conversation.id)).toEqual(['conv_1']);
    expect(workspace.activeAgentId).toBe('agent_1');
    expect(workspace.activeConversationByAgent).toEqual({});
  });

  it('normaliza streaming y herramientas abiertas tras cerrar la app', () => {
    const workspace = useWorkspaceStore.getState().workspaces.user_hydrate;
    const assistant = workspace.conversations[0].messages[1];
    expect(assistant.status).toBe('cancelled');
    const byId = Object.fromEntries((assistant.toolCalls ?? []).map((call) => [call.id, call.status]));
    expect(byId).toEqual({
      tool_read: 'completed',
      tool_pending: 'expired',
      tool_running: 'failed',
    });
  });
});
