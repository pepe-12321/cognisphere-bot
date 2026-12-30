import { describe, expect, it, vi } from 'vitest';
import { STORAGE_KEY } from '../lib/constants';
import type { Conversation } from '../types';

const memory = new Map<string, string>();
const fakeLocalStorage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => {
    memory.set(key, value);
  },
  removeItem: (key: string) => {
    memory.delete(key);
  },
  clear: () => memory.clear(),
  key: () => null,
  length: 0,
};

vi.stubGlobal('window', { localStorage: fakeLocalStorage });

const { useWorkspaceStore, resetActiveRunsForTests } = await import('./workspaceStore');

function persistedWorkspaces() {
  const raw = memory.get(STORAGE_KEY);
  if (!raw) return null;
  return JSON.parse(raw) as { state: { workspaces: Record<string, unknown> }; version: number };
}

describe('workspaceStore', () => {
  it('siembra Arquitecto y Revisor una sola vez y no vuelve a sembrar tras limpiar', async () => {
    await vi.waitFor(() => expect(useWorkspaceStore.getState().hydrated).toBe(true));
    const userId = 'user_seed';
    useWorkspaceStore.getState().ensureWorkspace(userId);

    const seeded = useWorkspaceStore.getState().workspaces[userId];
    expect(seeded.agents.map((agent) => agent.name)).toEqual(['Arquitecto', 'Revisor']);
    expect(seeded.conversations).toHaveLength(2);
    expect(seeded.activeAgentId).toBe(seeded.agents[0].id);

    const firstAgentId = seeded.agents[0].id;
    useWorkspaceStore.getState().updateAgent(userId, firstAgentId, {
      name: 'Arquitecto jefe',
      description: '',
      systemPrompt: '',
      color: 'amber',
    });
    useWorkspaceStore.getState().ensureWorkspace(userId);
    expect(useWorkspaceStore.getState().workspaces[userId].agents[0].name).toBe('Arquitecto jefe');

    useWorkspaceStore.getState().clearWorkspace(userId);
    const cleared = useWorkspaceStore.getState().workspaces[userId];
    expect(cleared.agents).toHaveLength(0);
    expect(cleared.conversations).toHaveLength(0);
    expect(cleared.initialized).toBe(true);

    useWorkspaceStore.getState().ensureWorkspace(userId);
    expect(useWorkspaceStore.getState().workspaces[userId].agents).toHaveLength(0);
  });

  it('crea, actualiza y elimina agentes manteniendo conversaciones válidas', () => {
    const userId = 'user_crud';
    useWorkspaceStore.getState().ensureWorkspace(userId);
    const store = useWorkspaceStore.getState();

    const newId = store.createAgent(userId, {
      name: 'Seguridad',
      description: 'Audita riesgos',
      systemPrompt: 'Eres un revisor de seguridad.',
      color: 'plum',
    });
    expect(newId).toBeTruthy();

    let workspace = useWorkspaceStore.getState().workspaces[userId];
    expect(workspace.agents).toHaveLength(3);
    expect(workspace.activeAgentId).toBe(newId);
    const newAgentConversation = workspace.conversations.find(
      (conversation) => conversation.agentId === newId,
    );
    expect(newAgentConversation).toBeTruthy();
    expect(workspace.activeConversationByAgent[newId!]).toBe(newAgentConversation!.id);

    useWorkspaceStore.getState().updateAgent(userId, newId!, {
      name: 'Seguridad y privacidad',
      description: 'Audita riesgos y privacidad',
      systemPrompt: 'Eres un revisor de seguridad y privacidad.',
      color: 'clay',
    });
    workspace = useWorkspaceStore.getState().workspaces[userId];
    expect(workspace.agents.find((agent) => agent.id === newId)?.name).toBe(
      'Seguridad y privacidad',
    );

    useWorkspaceStore.getState().deleteAgent(userId, newId!);
    workspace = useWorkspaceStore.getState().workspaces[userId];
    expect(workspace.agents).toHaveLength(2);
    expect(workspace.conversations.some((conversation) => conversation.agentId === newId)).toBe(
      false,
    );
    expect(workspace.activeAgentId).toBe(workspace.agents[0].id);
    const activeConversationId = workspace.activeConversationByAgent[workspace.activeAgentId!];
    expect(
      workspace.conversations.some(
        (conversation) =>
          conversation.id === activeConversationId &&
          conversation.agentId === workspace.activeAgentId,
      ),
    ).toBe(true);
  });

  it('envía un mensaje, hace streaming y persiste la respuesta completada', async () => {
    const userId = 'user_chat';
    useWorkspaceStore.getState().ensureWorkspace(userId);

    useWorkspaceStore.getState().sendMessage(userId, 'Hola, explícame algo breve');

    let workspace = useWorkspaceStore.getState().workspaces[userId];
    const agentId = workspace.activeAgentId!;
    const conversationId = workspace.activeConversationByAgent[agentId]!;
    const getConversation = (): Conversation =>
      useWorkspaceStore
        .getState()
        .workspaces[userId].conversations.find((item) => item.id === conversationId)!;

    expect(getConversation().title).toBe('Hola, explícame algo breve');
    expect(getConversation().messages).toHaveLength(2);
    expect(getConversation().messages[1].status).toBe('streaming');

    await vi.waitFor(
      () => {
        expect(getConversation().messages[1].status).toBe('done');
      },
      { timeout: 8000 },
    );

    const assistant = getConversation().messages[1];
    expect(assistant.role).toBe('assistant');
    expect(assistant.content.length).toBeGreaterThan(40);

    const persisted = persistedWorkspaces();
    const savedConversations = (
      persisted?.state.workspaces[userId] as { conversations: Conversation[] }
    ).conversations;
    expect(savedConversations.find((item) => item.id === conversationId)?.messages[1].status).toBe(
      'done',
    );
    expect(persisted?.version).toBe(1);

    workspace = useWorkspaceStore.getState().workspaces[userId];
    expect(workspace.conversations.length).toBeGreaterThanOrEqual(2);
  }, 10000);

  it('aísla agentes y proyectos por usuario y restaura solo la cuenta indicada', () => {
    const userA = 'user_isolated_a';
    const userB = 'user_isolated_b';
    useWorkspaceStore.getState().ensureWorkspace(userA);
    useWorkspaceStore.getState().ensureWorkspace(userB);
    const store = useWorkspaceStore.getState();
    const newId = store.createAgent(userA, {
      name: 'Bot privado A',
      description: 'Solo de A',
      systemPrompt: 'Privado',
      color: 'plum',
    });
    expect(newId).toBeTruthy();
    store.setProject(userA, { path: '/proyectos/a', name: 'Proyecto A' });

    let workspaceA = useWorkspaceStore.getState().workspaces[userA];
    const workspaceB = useWorkspaceStore.getState().workspaces[userB];
    expect(workspaceA.agents).toHaveLength(3);
    expect(workspaceB.agents).toHaveLength(2);
    expect(workspaceB.agents.some((agent) => agent.name === 'Bot privado A')).toBe(false);
    expect(workspaceB.project).toBeNull();
    expect(workspaceA.project).toEqual({ path: '/proyectos/a', name: 'Proyecto A' });

    const snapshot = structuredClone(workspaceA);
    useWorkspaceStore.getState().deleteAgent(userA, newId!);
    workspaceA = useWorkspaceStore.getState().workspaces[userA];
    expect(workspaceA.agents).toHaveLength(2);

    expect(useWorkspaceStore.getState().restoreWorkspace(userA, snapshot)).toBe(true);
    workspaceA = useWorkspaceStore.getState().workspaces[userA];
    expect(workspaceA.agents).toHaveLength(3);
    expect(workspaceA.project?.path).toBe('/proyectos/a');
    // La otra cuenta local permanece intacta.
    expect(useWorkspaceStore.getState().workspaces[userB].agents).toHaveLength(2);
    expect(useWorkspaceStore.getState().workspaces[userB].project).toBeNull();
  });

  it('crea y edita un grupo, responde con sus bots y limpia miembros al borrar un bot', async () => {
    const userId = 'user_group';
    useWorkspaceStore.getState().ensureWorkspace(userId);
    let workspace = useWorkspaceStore.getState().workspaces[userId];
    const [firstBot, secondBot] = workspace.agents;
    expect(firstBot).toBeTruthy();
    expect(secondBot).toBeTruthy();

    const groupId = useWorkspaceStore.getState().createGroup(userId, {
      name: 'Equipo backend',
      description: 'Revisa el backend',
      memberIds: [firstBot.id, secondBot.id],
    });
    expect(groupId).toBeTruthy();

    workspace = useWorkspaceStore.getState().workspaces[userId];
    const group = workspace.agents.find((agent) => agent.id === groupId)!;
    expect(group.kind).toBe('group');
    expect(group.memberIds).toEqual([firstBot.id, secondBot.id]);
    expect(workspace.activeAgentId).toBe(groupId);
    const groupConversationId = workspace.activeConversationByAgent[groupId!]!;
    expect(groupConversationId).toBeTruthy();

    useWorkspaceStore.getState().updateGroup(userId, groupId!, {
      name: 'Equipo backend v2',
      description: 'Solo revisión',
      avatar: group.avatar,
      memberIds: [firstBot.id],
    });
    workspace = useWorkspaceStore.getState().workspaces[userId];
    expect(workspace.agents.find((agent) => agent.id === groupId)?.name).toBe('Equipo backend v2');
    expect(workspace.agents.find((agent) => agent.id === groupId)?.memberIds).toEqual([
      firstBot.id,
    ]);

    useWorkspaceStore.getState().updateGroup(userId, groupId!, {
      name: 'Equipo backend v2',
      description: 'Solo revisión',
      avatar: group.avatar,
      memberIds: [firstBot.id, secondBot.id],
    });
    useWorkspaceStore.getState().sendMessage(userId, 'Hola equipo, revisad el backend');

    const readConversation = () =>
      useWorkspaceStore
        .getState()
        .workspaces[userId].conversations.find((item) => item.id === groupConversationId)!;

    // Los dos bots arrancan a la vez: ambos placeholders están en streaming.
    const initialAssistants = readConversation().messages.filter(
      (message) => message.role === 'assistant',
    );
    expect(initialAssistants).toHaveLength(2);
    expect(initialAssistants.every((message) => message.status === 'streaming')).toBe(true);

    await vi.waitFor(
      () => {
        const messages = readConversation().messages;
        const assistants = messages.filter((message) => message.role === 'assistant');
        expect(assistants).toHaveLength(2);
        expect(assistants.every((message) => message.status === 'done')).toBe(true);
      },
      { timeout: 8000 },
    );

    const assistants = readConversation().messages.filter((message) => message.role === 'assistant');
    expect(assistants.map((message) => message.authorAgentId)).toEqual([
      firstBot.id,
      secondBot.id,
    ]);
    expect(assistants[1].content.length).toBeGreaterThan(20);

    useWorkspaceStore.getState().deleteAgent(userId, secondBot.id);
    workspace = useWorkspaceStore.getState().workspaces[userId];
    const updatedGroup = workspace.agents.find((agent) => agent.id === groupId)!;
    expect(updatedGroup.memberIds).toEqual([firstBot.id]);
    expect(workspace.agents.some((agent) => agent.id === secondBot.id)).toBe(false);
  }, 12000);

  it('un bot puede pedir a otro que publique en un grupo y el grupo responde', async () => {
    const userId = 'user_group_relay';
    useWorkspaceStore.getState().ensureWorkspace(userId);
    const store = useWorkspaceStore.getState();
    const asistenteId = store.createAgent(userId, {
      name: 'Asistente',
      description: 'Envía mensajes y ayuda al equipo.',
      systemPrompt: '',
      color: 'sand',
    })!;
    const coderId = store.createAgent(userId, {
      name: 'Coder',
      description: 'Programa y coordina tareas.',
      systemPrompt: '',
      color: 'slate',
    })!;
    let workspace = useWorkspaceStore.getState().workspaces[userId];
    const arquitecto = workspace.agents.find((agent) => agent.name === 'Arquitecto')!;
    const groupId = useWorkspaceStore.getState().createGroup(userId, {
      name: 'Equipo de producción',
      description: 'Producción',
      memberIds: [asistenteId, arquitecto.id],
    })!;
    useWorkspaceStore.getState().setActiveAgent(userId, coderId);
    workspace = useWorkspaceStore.getState().workspaces[userId];
    const sourceConversationId = workspace.activeConversationByAgent[coderId]!;

    useWorkspaceStore
      .getState()
      .sendMessage(userId, 'Dile a Asistente que mande un mensaje en el grupo Equipo de producción');

    const readSource = () =>
      useWorkspaceStore
        .getState()
        .workspaces[userId].conversations.find((item) => item.id === sourceConversationId)!;
    const readGroup = () =>
      useWorkspaceStore
        .getState()
        .workspaces[userId].conversations.find((item) => item.agentId === groupId)!;

    await vi.waitFor(
      () => {
        const sourceAssistant = readSource().messages.find(
          (message) => message.role === 'assistant',
        );
        expect(sourceAssistant?.status).toBe('done');
        const groupMessages = readGroup().messages;
        expect(groupMessages.some((message) => message.authorAgentId === asistenteId)).toBe(true);
        expect(
          groupMessages.some(
            (message) =>
              message.authorAgentId === arquitecto.id && message.status === 'done',
          ),
        ).toBe(true);
      },
      { timeout: 12000 },
    );

    const sourceAssistant = readSource().messages.find(
      (message) => message.role === 'assistant',
    )!;
    expect(
      sourceAssistant.toolCalls?.some((call) => call.kind === 'group' && call.status === 'completed'),
    ).toBe(true);
    expect(
      sourceAssistant.toolCalls?.some((call) => call.kind === 'agent' && call.status === 'completed'),
    ).toBe(true);

    const groupMessages = readGroup().messages;
    const published = groupMessages.find((message) => message.authorAgentId === asistenteId)!;
    expect(published.role).toBe('assistant');
    const response = groupMessages.find(
      (message) => message.authorAgentId === arquitecto.id && message.status === 'done',
    )!;
    expect(response.content.length).toBeGreaterThan(20);
  }, 15000);

  it('guarda el modelo de OpenCode por usuario y lo sanea', () => {
    const userId = 'user_opencode_model';
    useWorkspaceStore.getState().ensureWorkspace(userId);
    useWorkspaceStore.getState().setOpenCodeModel(userId, '  openrouter/liquid/lfm-3-1.7b:free  ');
    expect(useWorkspaceStore.getState().workspaces[userId].opencodeModel).toBe(
      'openrouter/liquid/lfm-3-1.7b:free',
    );
    useWorkspaceStore.getState().setOpenCodeModel(userId, 'malo\nmodelo');
    expect(useWorkspaceStore.getState().workspaces[userId].opencodeModel).toBe(
      'openrouter/liquid/lfm-3-1.7b:free',
    );
    useWorkspaceStore.getState().setOpenCodeModel(userId, '   ');
    expect(useWorkspaceStore.getState().workspaces[userId].opencodeModel).toBeUndefined();
    expect(useWorkspaceStore.getState().workspaces[userId].fastMode).toBe(true);
    useWorkspaceStore.getState().setFastMode(userId, false);
    expect(useWorkspaceStore.getState().workspaces[userId].fastMode).toBe(false);
  });

  it('impide nombres duplicados de bots y grupos', () => {
    const userId = 'user_unique_names';
    useWorkspaceStore.getState().ensureWorkspace(userId);
    const store = useWorkspaceStore.getState();
    expect(
      store.createAgent(userId, {
        name: '  revisor ',
        description: 'Duplicado',
        systemPrompt: '',
        color: 'sand',
      }),
    ).toBeNull();
    let workspace = useWorkspaceStore.getState().workspaces[userId];
    const first = workspace.agents[0];
    const second = workspace.agents[1];
    const groupId = useWorkspaceStore.getState().createGroup(userId, {
      name: 'Equipo único',
      description: '',
      memberIds: [first.id],
    })!;
    expect(groupId).toBeTruthy();
    expect(
      useWorkspaceStore.getState().createGroup(userId, {
        name: 'equipo único',
        description: '',
        memberIds: [first.id],
      }),
    ).toBeNull();
    useWorkspaceStore.getState().updateAgent(userId, first.id, {
      name: second.name,
      description: '',
      systemPrompt: '',
      color: 'sand',
    });
    workspace = useWorkspaceStore.getState().workspaces[userId];
    expect(workspace.agents.find((agent) => agent.id === first.id)?.name).toBe(first.name);
    const secondGroupId = useWorkspaceStore.getState().createGroup(userId, {
      name: 'Otro grupo',
      description: '',
      memberIds: [first.id],
    })!;
    useWorkspaceStore.getState().updateGroup(userId, secondGroupId, {
      name: 'Equipo único',
      description: '',
      memberIds: [first.id],
    });
    workspace = useWorkspaceStore.getState().workspaces[userId];
    expect(workspace.agents.find((agent) => agent.id === secondGroupId)?.name).toBe('Otro grupo');
  });

  it('encola y responde un mensaje de bot que llega mientras el grupo está respondiendo', async () => {
    const userId = 'user_group_queue';
    useWorkspaceStore.getState().ensureWorkspace(userId);
    const store = useWorkspaceStore.getState();
    const coderId = store.createAgent(userId, {
      name: 'Coder',
      description: 'Manda mensajes al grupo.',
      systemPrompt: '',
      color: 'slate',
    })!;
    let workspace = useWorkspaceStore.getState().workspaces[userId];
    const [firstBot, secondBot] = workspace.agents;
    const groupId = useWorkspaceStore.getState().createGroup(userId, {
      name: 'Equipo cola',
      description: '',
      memberIds: [firstBot.id, secondBot.id],
    })!;
    workspace = useWorkspaceStore.getState().workspaces[userId];
    const groupConversationId = workspace.activeConversationByAgent[groupId]!;
    const groupRead = () =>
      useWorkspaceStore
        .getState()
        .workspaces[userId].conversations.find((item) => item.id === groupConversationId)!;
    // Arranca el primer turno del grupo.
    useWorkspaceStore.getState().setActiveAgent(userId, groupId);
    useWorkspaceStore.getState().sendMessage(userId, 'Hola equipo, primer turno');
    expect(groupRead().messages.filter((m) => m.role === 'assistant')).toHaveLength(2);
    // Mientras el grupo responde, Coder manda otro mensaje al grupo.
    useWorkspaceStore.getState().setActiveAgent(userId, coderId);
    useWorkspaceStore.getState().sendMessage(userId, 'manda un mensaje en el grupo Equipo cola');
    await vi.waitFor(
      () => {
        const messages = groupRead().messages;
        const fromCoder = messages.find((m) => m.authorAgentId === coderId);
        expect(fromCoder).toBeTruthy();
        const assistants = messages.filter((m) => m.role === 'assistant');
        // 2 respuestas del primer turno + mensaje de Coder + 2 respuestas de la cola.
        expect(assistants.length).toBeGreaterThanOrEqual(5);
        expect(assistants.every((m) => m.status === 'done')).toBe(true);
      },
      { timeout: 15000 },
    );
  }, 18000);

  it('propone recuerdos con remember/forget_memory y solo los aplica tras aprobación humana', async () => {
    const userId = 'user_memory';
    useWorkspaceStore.getState().ensureWorkspace(userId);
    const archivedAgentId = useWorkspaceStore.getState().workspaces[userId].activeAgentId!;
    const conversationId =
      useWorkspaceStore.getState().workspaces[userId].activeConversationByAgent[archivedAgentId]!;
    const readConversation = () =>
      useWorkspaceStore
        .getState()
        .workspaces[userId].conversations.find((item) => item.id === conversationId)!;
    const findPendingAssistant = () =>
      readConversation().messages.find(
        (m) => m.role === 'assistant' && m.toolCalls?.some((call) => call.status === 'pending'),
      );
    const approvePendingMemory = async (expectEmptyBefore = false) => {
      await vi.waitFor(
        () => {
          expect(findPendingAssistant()).toBeTruthy();
        },
        { timeout: 5000 },
      );
      const assistant = findPendingAssistant()!;
      const pending = assistant.toolCalls!.find((call) => call.status === 'pending')!;
      const agentBefore = useWorkspaceStore
        .getState()
        .workspaces[userId].agents.find((item) => item.id === archivedAgentId)!;
      if (expectEmptyBefore) {
        // Aún no se ha guardado nada antes de aprobar.
        expect(agentBefore.memories ?? []).toEqual([]);
      }
      useWorkspaceStore
        .getState()
        .resolveToolApproval(userId, conversationId, assistant.id, pending.id, 'approved');
    };

    useWorkspaceStore.getState().sendMessage(userId, 'Recuerda que prefiero respuestas cortas');
    await approvePendingMemory(true);
    await vi.waitFor(
      () => {
        const assistants = readConversation().messages.filter((m) => m.role === 'assistant');
        expect(assistants).toHaveLength(1);
        expect(assistants[0].status).toBe('done');
      },
      { timeout: 8000 },
    );
    let agent = useWorkspaceStore
      .getState()
      .workspaces[userId].agents.find((item) => item.id === archivedAgentId)!;
    expect(agent.memories?.map((memory) => memory.content)).toContain(
      'prefiero respuestas cortas',
    );
    expect(readConversation().messages[1].toolCalls?.[0]?.kind).toBe('memory');

    useWorkspaceStore.getState().sendMessage(userId, 'Olvida que prefiero respuestas cortas');
    await approvePendingMemory();
    await vi.waitFor(
      () => {
        const assistants = readConversation().messages.filter((m) => m.role === 'assistant');
        expect(assistants).toHaveLength(2);
        expect(assistants[1].status).toBe('done');
      },
      { timeout: 8000 },
    );
    agent = useWorkspaceStore
      .getState()
      .workspaces[userId].agents.find((item) => item.id === archivedAgentId)!;
    expect(agent.memories).toEqual([]);
  }, 14000);

  it('crea, edita, activa/desactiva y elimina habilidades reutilizables', () => {
    const userId = 'user_skills';
    useWorkspaceStore.getState().ensureWorkspace(userId);
    const store = useWorkspaceStore.getState();
    const id = store.createSkill(userId, {
      name: 'Revisión de PR',
      description: 'Cuando pidan revisar un diff',
      instructions: '1. Lee el diff. 2. Marca bloqueantes.',
      toolNames: ['read_file', 'search_text'],
    });
    expect(id).toBeTruthy();
    expect(store.createSkill(userId, {
      name: 'revisión de pr',
      description: '',
      instructions: 'Duplicada',
    })).toBeNull();
    let workspace = useWorkspaceStore.getState().workspaces[userId];
    expect(workspace.skills).toHaveLength(1);
    expect(workspace.skills![0].enabled).toBe(true);
    useWorkspaceStore.getState().updateSkill(userId, id!, {
      name: 'Revisión de PR v2',
      description: 'Actualizada',
      instructions: 'Pasos nuevos.',
    });
    useWorkspaceStore.getState().setSkillEnabled(userId, id!, false);
    workspace = useWorkspaceStore.getState().workspaces[userId];
    expect(workspace.skills![0]).toMatchObject({
      name: 'Revisión de PR v2',
      description: 'Actualizada',
      instructions: 'Pasos nuevos.',
      enabled: false,
      toolNames: ['read_file', 'search_text'],
    });
    useWorkspaceStore.getState().deleteSkill(userId, id!);
    expect(useWorkspaceStore.getState().workspaces[userId].skills).toEqual([]);
  });

  it('ejecuta rutinas locales vencidas sin cambiar el agente activo', async () => {
    const userId = 'user_routines';
    useWorkspaceStore.getState().ensureWorkspace(userId);
    const workspace = useWorkspaceStore.getState().workspaces[userId];
    const activeAgentId = workspace.activeAgentId!;
    const targetBot = workspace.agents.find((agent) => agent.id !== activeAgentId)!;
    const routineId = useWorkspaceStore.getState().createRoutine(userId, {
      name: 'Resumen periódico',
      agentId: targetBot.id,
      prompt: 'Resume el estado del proyecto.',
      intervalMinutes: 15,
    });
    expect(routineId).toBeTruthy();
    useWorkspaceStore.getState().runDueRoutines(userId);
    const targetConversationId =
      useWorkspaceStore.getState().workspaces[userId].activeConversationByAgent[targetBot.id]!;
    const assistantCount = () =>
      useWorkspaceStore
        .getState()
        .workspaces[userId].conversations.find((item) => item.id === targetConversationId)!
        .messages.filter((message) => message.role === 'assistant').length;
    expect(assistantCount()).toBe(0);

    useWorkspaceStore.setState((state) => {
      const current = state.workspaces[userId];
      const old = new Date(Date.now() - 20 * 60_000).toISOString();
      return {
        workspaces: {
          ...state.workspaces,
          [userId]: {
            ...current,
            routines: (current.routines ?? []).map((routine) =>
              routine.id === routineId ? { ...routine, createdAt: old } : routine,
            ),
          },
        },
      };
    });
    useWorkspaceStore.getState().runDueRoutines(userId);
    expect(useWorkspaceStore.getState().workspaces[userId].activeAgentId).toBe(activeAgentId);
    await vi.waitFor(
      () => {
        const conversation = useWorkspaceStore
          .getState()
          .workspaces[userId].conversations.find((item) => item.id === targetConversationId)!;
        const assistants = conversation.messages.filter((message) => message.role === 'assistant');
        expect(assistants.length).toBeGreaterThanOrEqual(1);
        expect(assistants[0].status).toBe('done');
        const userMessage = conversation.messages.find((message) => message.role === 'user');
        expect(userMessage?.content).toContain('Rutina «Resumen periódico»');
      },
      { timeout: 8000 },
    );
    const routine = useWorkspaceStore
      .getState()
      .workspaces[userId].routines?.find((item) => item.id === routineId);
    expect(routine?.lastRunAt).toBeTruthy();
    useWorkspaceStore.getState().deleteRoutine(userId, routineId!);
    expect(useWorkspaceStore.getState().workspaces[userId].routines).toEqual([]);
  }, 12000);

  it('pausa con ask_person hasta recibir la respuesta del usuario', async () => {
    const userId = 'user_ask_person';
    useWorkspaceStore.getState().ensureWorkspace(userId);
    const workspace = useWorkspaceStore.getState().workspaces[userId];
    const agentId = workspace.activeAgentId!;
    const conversationId = workspace.activeConversationByAgent[agentId]!;
    const readConversation = () =>
      useWorkspaceStore
        .getState()
        .workspaces[userId].conversations.find((item) => item.id === conversationId)!;
    useWorkspaceStore.getState().sendMessage(userId, 'pregúntame qué opción prefiero');
    await vi.waitFor(
      () => {
        const assistant = readConversation().messages.find((m) => m.role === 'assistant');
        expect(assistant?.toolCalls?.[0]?.kind).toBe('question');
        expect(assistant?.toolCalls?.[0]?.status).toBe('pending');
      },
      { timeout: 5000 },
    );
    const assistant = readConversation().messages.find((m) => m.role === 'assistant')!;
    const toolCallId = assistant.toolCalls![0].id;
    useWorkspaceStore.getState().answerPersonQuestion(conversationId, toolCallId, 'Opción B');
    await vi.waitFor(
      () => {
        const updated = readConversation().messages.find((m) => m.role === 'assistant')!;
        expect(updated.status).toBe('done');
        expect(updated.toolCalls?.[0]?.status).toBe('completed');
        expect(updated.toolCalls?.[0]?.question?.answer).toBe('Opción B');
        expect(updated.content).toContain('Opción B');
      },
      { timeout: 8000 },
    );
  }, 12000);

  it('responde a mensajes, abre hilos, reacciona y respeta @everyone en grupos', async () => {
    const userId = 'user_replies';
    useWorkspaceStore.getState().ensureWorkspace(userId);
    const workspace = useWorkspaceStore.getState().workspaces[userId];
    const [firstBot, secondBot] = workspace.agents;
    const groupId = useWorkspaceStore.getState().createGroup(userId, {
      name: 'Equipo respuestas',
      description: '',
      memberIds: [firstBot.id, secondBot.id],
    })!;
    let current = useWorkspaceStore.getState().workspaces[userId];
    const groupConversationId = current.activeConversationByAgent[groupId]!;
    const readGroup = () =>
      useWorkspaceStore
        .getState()
        .workspaces[userId].conversations.find((item) => item.id === groupConversationId)!;
    useWorkspaceStore.getState().sendMessage(userId, 'Hola equipo, primer tema');
    await vi.waitFor(
      () => {
        const assistants = readGroup().messages.filter((m) => m.role === 'assistant');
        expect(assistants).toHaveLength(2);
        expect(assistants.every((m) => m.status === 'done')).toBe(true);
      },
      { timeout: 8000 },
    );
    const firstAssistant = readGroup().messages.find(
      (message) => message.role === 'assistant' && message.authorAgentId === firstBot.id,
    )!;
    // Reacción local ida y vuelta.
    useWorkspaceStore.getState().toggleReaction(userId, groupConversationId, firstAssistant.id, '👍');
    expect(
      readGroup().messages.find((message) => message.id === firstAssistant.id)?.reactions?.['👍'],
    ).toEqual(['user']);
    useWorkspaceStore.getState().toggleReaction(userId, groupConversationId, firstAssistant.id, '👍');
    expect(
      readGroup().messages.find((message) => message.id === firstAssistant.id)?.reactions,
    ).toBeUndefined();

    // Responder al mensaje del primer bot dirige la respuesta solo a ese bot.
    useWorkspaceStore
      .getState()
      .sendMessage(userId, 'Sigo con esa idea', { replyToId: firstAssistant.id });
    await vi.waitFor(
      () => {
        const messages = readGroup().messages;
        const replyUser = messages.filter((m) => m.role === 'user').at(-1)!;
        expect(replyUser.replyToId).toBe(firstAssistant.id);
        expect(replyUser.threadRootId).toBe(firstAssistant.id);
        const assistants = messages.filter((m) => m.role === 'assistant');
        expect(assistants).toHaveLength(3);
        expect(assistants[2].authorAgentId).toBe(firstBot.id);
        expect(assistants[2].status).toBe('done');
        expect(assistants[2].threadRootId).toBe(firstAssistant.id);
      },
      { timeout: 8000 },
    );

    // @everyone tiene prioridad sobre una mención individual.
    useWorkspaceStore.getState().startNewChat(userId);
    current = useWorkspaceStore.getState().workspaces[userId];
    const secondConversationId = current.activeConversationByAgent[groupId]!;
    useWorkspaceStore
      .getState()
      .sendMessage(userId, `@${secondBot.name} @everyone revisad esto`);
    const secondConversation = useWorkspaceStore
      .getState()
      .workspaces[userId].conversations.find((item) => item.id === secondConversationId)!;
    const streaming = secondConversation.messages.filter((m) => m.role === 'assistant');
    // El mensaje de grupo arranca con los dos miembros en streaming.
    expect(streaming.length).toBeGreaterThanOrEqual(2);
    expect(streaming.every((m) => m.status === 'streaming')).toBe(true);
    await vi.waitFor(
      () => {
        const assistants = useWorkspaceStore
          .getState()
          .workspaces[userId].conversations.find((item) => item.id === secondConversationId)!
          .messages.filter((m) => m.role === 'assistant');
        expect(assistants.every((m) => m.status === 'done')).toBe(true);
      },
      { timeout: 8000 },
    );
  }, 18000);

  it('duplica, fija y oculta bots copiando habilidades pero no memoria', () => {
    const userId = 'user_roster';
    useWorkspaceStore.getState().ensureWorkspace(userId);
    const store = useWorkspaceStore.getState();
    const skillId = store.createSkill(userId, {
      name: 'Lectura',
      description: 'Leer archivos',
      instructions: 'Usa read_file.',
      toolNames: ['read_file'],
    })!;
    const botId = store.createAgent(userId, {
      name: 'Analista',
      description: 'Analiza',
      systemPrompt: 'Eres analista.',
      color: 'slate',
      skillIds: [skillId],
    })!;
    let workspace = useWorkspaceStore.getState().workspaces[userId];
    expect(workspace.agents.find((a) => a.id === botId)?.skillIds).toEqual([skillId]);
    useWorkspaceStore.setState((state) => {
      const current = state.workspaces[userId];
      return {
        workspaces: {
          ...state.workspaces,
          [userId]: {
            ...current,
            agents: current.agents.map((agent) =>
              agent.id === botId
                ? {
                    ...agent,
                    memories: [{ id: 'm1', content: 'Recuerdo aprendido', createdAt: '2026-12-29T00:00:00Z' }],
                  }
                : agent,
            ),
          },
        },
      };
    });
    const copyId = useWorkspaceStore.getState().duplicateAgent(userId, botId)!;
    expect(copyId).toBeTruthy();
    workspace = useWorkspaceStore.getState().workspaces[userId];
    const copy = workspace.agents.find((agent) => agent.id === copyId)!;
    expect(copy.name).toBe('Analista (copia)');
    expect(copy.skillIds).toEqual([skillId]);
    expect(copy.memories).toEqual([]);
    expect(copy.pinned).toBe(false);
    expect(workspace.activeAgentId).toBe(copyId);
    expect(
      workspace.conversations.some((conversation) => conversation.agentId === copyId),
    ).toBe(true);
    // Duplicar otra vez genera un nombre único.
    const secondCopyId = useWorkspaceStore.getState().duplicateAgent(userId, botId)!;
    expect(
      useWorkspaceStore.getState().workspaces[userId].agents.find((a) => a.id === secondCopyId)
        ?.name,
    ).toBe('Analista (copia 2)');

    useWorkspaceStore.getState().setAgentPinned(userId, botId, true);
    useWorkspaceStore.getState().setAgentHidden(userId, botId, true);
    workspace = useWorkspaceStore.getState().workspaces[userId];
    expect(workspace.agents.find((a) => a.id === botId)).toMatchObject({
      pinned: true,
      hidden: true,
    });
  });

  it('limpiar el chat reinicia también la sesión de OpenCode asociada', () => {
    const userId = 'user_clear_opencode';
    useWorkspaceStore.getState().ensureWorkspace(userId);
    const workspace = useWorkspaceStore.getState().workspaces[userId];
    const conversationId = workspace.activeConversationByAgent[workspace.activeAgentId!]!;
    useWorkspaceStore.setState((state) => {
      const current = state.workspaces[userId];
      return {
        workspaces: {
          ...state.workspaces,
          [userId]: {
            ...current,
            conversations: current.conversations.map((conversation) =>
              conversation.id === conversationId
                ? { ...conversation, opencodeSessionId: 'ses_anterior' }
                : conversation,
            ),
          },
        },
      };
    });
    useWorkspaceStore.getState().clearActiveChat(userId);
    const cleared = useWorkspaceStore
      .getState()
      .workspaces[userId].conversations.find((item) => item.id === conversationId)!;
    expect(cleared.messages).toEqual([]);
    expect(cleared.opencodeSessionId).toBeUndefined();
  });

  it('detener el streaming marca el mensaje como cancelado', async () => {
    const userId = 'user_stop';
    useWorkspaceStore.getState().ensureWorkspace(userId);
    const workspace = useWorkspaceStore.getState().workspaces[userId];
    const conversationId = workspace.activeConversationByAgent[workspace.activeAgentId!]!;

    useWorkspaceStore.getState().sendMessage(userId, 'Escribe un plan de migración');
    useWorkspaceStore.getState().stopStreaming(conversationId);

    const conversation = useWorkspaceStore
      .getState()
      .workspaces[userId].conversations.find((item) => item.id === conversationId)!;
    expect(conversation.messages[1].status).toBe('cancelled');
    resetActiveRunsForTests();
  });

  it('persiste idioma, onboarding, conectores y autonomía de bots', () => {
    const userId = 'user_prefs';
    useWorkspaceStore.getState().ensureWorkspace(userId);
    const workspace = useWorkspaceStore.getState().workspaces[userId];
    expect(workspace.onboardingCompleted).toBe(false);
    expect(workspace.opencodeShareMcp).toBe(true);
    const agentId = workspace.agents[0].id;

    useWorkspaceStore.getState().setLanguage(userId, 'en');
    useWorkspaceStore.getState().setOpenCodeShareMcp(userId, false);
    useWorkspaceStore.getState().setOnboardingCompleted(userId, true);
    useWorkspaceStore.getState().updateAgent(userId, agentId, {
      name: workspace.agents[0].name,
      description: workspace.agents[0].description,
      systemPrompt: workspace.agents[0].systemPrompt,
      color: workspace.agents[0].color,
      autonomy: 'autonomous',
    });
    const connectorId = useWorkspaceStore.getState().saveConnector(userId, {
      kind: 'slack',
      label: 'Alertas',
      webhookUrl: 'https://hooks.slack.com/services/T/B/X',
      notifyApprovals: true,
    });
    expect(connectorId).toBeTruthy();
    expect(
      useWorkspaceStore.getState().saveConnector(userId, {
        kind: 'slack',
        label: 'Malo',
        webhookUrl: 'http://inseguro.example',
      }),
    ).toBeNull();

    const next = useWorkspaceStore.getState().workspaces[userId];
    expect(next.language).toBe('en');
    expect(next.opencodeShareMcp).toBe(false);
    expect(next.onboardingCompleted).toBe(true);
    expect(next.agents.find((agent) => agent.id === agentId)?.autonomy).toBe('autonomous');
    expect(next.connectors?.[0]).toMatchObject({ label: 'Alertas', notifyApprovals: true });
    useWorkspaceStore.getState().deleteConnector(userId, connectorId!);
    expect(useWorkspaceStore.getState().workspaces[userId].connectors).toHaveLength(0);
  });
});
