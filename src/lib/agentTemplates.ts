import type { Agent, AgentColor, AgentTemplate, AgentTemplateSkill, Skill } from '../types';
import { LIMITS } from './constants';

const COLORS: AgentColor[] = ['amber', 'sage', 'clay', 'slate', 'plum', 'sand'];

export function skillsGrantedToAgent(agent: Agent, skills: Skill[]): Skill[] {
  if (agent.skillIds === undefined) return skills;
  const granted = new Set(agent.skillIds);
  return skills.filter((skill) => granted.has(skill.id));
}

export function buildAgentTemplate(agent: Agent, skills: Skill[]): AgentTemplate {
  const granted = skillsGrantedToAgent(agent, skills).map<AgentTemplateSkill>((skill) => ({
    name: skill.name,
    description: skill.description,
    instructions: skill.instructions,
    toolNames: [...(skill.toolNames ?? [])],
  }));
  return {
    format: 'cognisphere-agent-template',
    version: 1,
    name: agent.name,
    description: agent.description,
    systemPrompt: agent.systemPrompt,
    color: agent.color,
    avatar: agent.avatar,
    skills: granted,
  };
}

export function parseAgentTemplate(raw: string): AgentTemplate {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('La plantilla no contiene un JSON válido.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('El contenido de la plantilla no es válido.');
  }
  const candidate = parsed as Partial<AgentTemplate>;
  if (candidate.format !== 'cognisphere-agent-template' || candidate.version !== 1) {
    throw new Error('El archivo no es una plantilla de bot de Cognisphere compatible.');
  }
  const name = typeof candidate.name === 'string' ? candidate.name.trim().slice(0, LIMITS.agentName) : '';
  if (name.length < 2) throw new Error('La plantilla debe incluir un nombre de bot válido.');
  const description =
    typeof candidate.description === 'string'
      ? candidate.description.trim().slice(0, LIMITS.agentDescription)
      : '';
  const systemPrompt =
    typeof candidate.systemPrompt === 'string'
      ? candidate.systemPrompt.trim().slice(0, LIMITS.agentSystemPrompt)
      : '';
  const color = COLORS.includes(candidate.color as AgentColor)
    ? (candidate.color as AgentColor)
    : 'sand';
  const avatar =
    typeof candidate.avatar === 'string' && candidate.avatar.trim()
      ? candidate.avatar.trim().slice(0, 200)
      : undefined;
  const rawSkills: unknown[] = Array.isArray(candidate.skills) ? candidate.skills : [];
  const skills: AgentTemplateSkill[] = rawSkills
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((skill) => ({
          name: typeof skill.name === 'string' ? skill.name.trim().slice(0, 60) : '',
          description: typeof skill.description === 'string' ? skill.description.trim().slice(0, 240) : '',
          instructions: typeof skill.instructions === 'string' ? skill.instructions.trim().slice(0, 6000) : '',
          toolNames: Array.isArray(skill.toolNames)
            ? skill.toolNames.filter((tool): tool is string => typeof tool === 'string').slice(0, 30)
            : [],
        }))
    .filter((skill) => skill.name.length >= 2 && skill.instructions.length > 0)
    .slice(0, 12);
  return {
    format: 'cognisphere-agent-template',
    version: 1,
    name,
    description,
    systemPrompt,
    color,
    avatar,
    skills,
  };
}

export function downloadAgentTemplate(template: AgentTemplate): void {
  const blob = new Blob([JSON.stringify(template, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const slug =
    template.name
      .toLocaleLowerCase('es')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'bot';
  anchor.href = url;
  anchor.download = `cognisphere-bot-${slug}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
