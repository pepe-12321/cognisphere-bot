import type { Agent, Conversation, UserWorkspace } from '../types';
import { detectPreferredLanguage } from './i18n';
import { generateId } from './utils';

function seedAgent(
  input: Pick<Agent, 'name' | 'description' | 'systemPrompt' | 'color' | 'avatar'>,
  now: string,
): { agent: Agent; conversation: Conversation } {
  const agent: Agent = {
    ...input,
    id: generateId('agent'),
    kind: 'bot',
    autonomy: 'assisted',
    createdAt: now,
    updatedAt: now,
  };
  const conversation: Conversation = {
    id: generateId('conv'),
    agentId: agent.id,
    title: 'Nuevo chat',
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
  return { agent, conversation };
}

/**
 * Espacio de trabajo inicial. Solo se crea la primera vez que un usuario abre
 * la app en este dispositivo. Si el usuario limpia sus datos locales, no se
 * vuelve a sembrar automáticamente.
 */
export function createStarterWorkspace(): UserWorkspace {
  const now = new Date().toISOString();

  const architect = seedAgent(
    {
      name: 'Arquitecto',
      description: 'Diseña sistemas claros y planes de implementación realistas.',
      systemPrompt:
        'Eres Arquitecto, un ingeniero de software senior. Respondes en español, con estructura clara y criterio práctico. Descompones problemas complejos en decisiones pequeñas, explicas trade-offs y propones planes accionables.',
      color: 'sand',
      avatar: 'azul-cloud',
    },
    now,
  );

  const reviewer = seedAgent(
    {
      name: 'Revisor',
      description: 'Encuentra bugs, riesgos y pruebas faltantes antes del merge.',
      systemPrompt:
        'Eres Revisor, un ingeniero de software meticuloso. Respondes en español. Priorizas hallazgos por severidad, citas archivos y líneas cuando es posible, y propones pruebas concretas para cada riesgo.',
      color: 'sage',
      avatar: 'fucsia-triangle',
    },
    now,
  );

  return {
    initialized: true,
    agents: [architect.agent, reviewer.agent],
    conversations: [architect.conversation, reviewer.conversation],
    activeAgentId: architect.agent.id,
    activeConversationByAgent: {
      [architect.agent.id]: architect.conversation.id,
      [reviewer.agent.id]: reviewer.conversation.id,
    },
    project: null,
    projects: [],
    activeProjectPath: null,
    opencodeEnabled: true,
    opencodeShareMcp: true,
    fastMode: true,
    silentTools: false,
    language: detectPreferredLanguage(),
    onboardingCompleted: false,
    connectors: [],
  };
}

export function createEmptyWorkspace(): UserWorkspace {
  return {
    initialized: true,
    agents: [],
    conversations: [],
    activeAgentId: null,
    activeConversationByAgent: {},
    project: null,
    projects: [],
    activeProjectPath: null,
    opencodeEnabled: true,
    opencodeShareMcp: true,
    fastMode: true,
    silentTools: false,
    language: detectPreferredLanguage(),
    onboardingCompleted: false,
    connectors: [],
  };
}
