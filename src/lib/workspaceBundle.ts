import type { Agent, AgentColor, Skill } from '../types';
import { LIMITS } from './constants';

export interface WorkspaceBundleBot {
  name: string;
  description: string;
  systemPrompt: string;
  color: AgentColor;
  avatar?: string;
  silentTools?: boolean;
  skillNames: string[];
}

export interface WorkspaceBundleSkill {
  name: string;
  description: string;
  instructions: string;
  toolNames: string[];
  enabled: boolean;
}

export interface WorkspaceBundle {
  format: 'cognisphere-workspace-bundle';
  version: 1;
  exportedAt: string;
  bots: WorkspaceBundleBot[];
  skills: WorkspaceBundleSkill[];
}

const COLORS: AgentColor[] = ['amber', 'sage', 'clay', 'slate', 'plum', 'sand'];
const MAX_BUNDLE_BOTS = 80;
const MAX_BUNDLE_SKILLS = 80;
const MAX_TOOL_NAMES = 30;

function cleanString(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function cleanToolNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const name = item.trim().slice(0, 80);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    result.push(name);
    if (result.length >= MAX_TOOL_NAMES) break;
  }
  return result;
}

function cleanSkill(raw: unknown): WorkspaceBundleSkill | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<WorkspaceBundleSkill>;
  const name = cleanString(candidate.name, 60);
  const instructions = cleanString(candidate.instructions, 6000);
  if (name.length < 2 || !instructions) return null;
  return {
    name,
    description: cleanString(candidate.description, 240),
    instructions,
    toolNames: cleanToolNames(candidate.toolNames),
    enabled: candidate.enabled !== false,
  };
}

function cleanBot(raw: unknown): WorkspaceBundleBot | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<WorkspaceBundleBot>;
  const name = cleanString(candidate.name, LIMITS.agentName);
  if (name.length < 2) return null;
  const color = COLORS.includes(candidate.color as AgentColor)
    ? (candidate.color as AgentColor)
    : 'sand';
  const avatar = cleanString(candidate.avatar, 200);
  return {
    name,
    description: cleanString(candidate.description, LIMITS.agentDescription),
    systemPrompt: cleanString(candidate.systemPrompt, LIMITS.agentSystemPrompt),
    color,
    avatar: avatar || undefined,
    silentTools: typeof candidate.silentTools === 'boolean' ? candidate.silentTools : undefined,
    skillNames: Array.isArray(candidate.skillNames)
      ? Array.from(
          new Set(
            candidate.skillNames
              .filter((item): item is string => typeof item === 'string')
              .map((item) => item.trim().slice(0, 60))
              .filter(Boolean),
          ),
        ).slice(0, 24)
      : [],
  };
}

/** Construye un paquete portable con bots y habilidades, sin memoria ni conversaciones. */
export function buildWorkspaceBundle(agents: Agent[], skills: Skill[]): WorkspaceBundle {
  const enabledSkills = skills.filter((skill) => skill.name.trim().length >= 2);
  return {
    format: 'cognisphere-workspace-bundle',
    version: 1,
    exportedAt: new Date().toISOString(),
    bots: agents
      .filter((agent) => agent.kind !== 'group')
      .slice(0, MAX_BUNDLE_BOTS)
      .map((agent) => {
        const granted =
          agent.skillIds === undefined
            ? enabledSkills
            : enabledSkills.filter((skill) => agent.skillIds?.includes(skill.id));
        return {
          name: agent.name,
          description: agent.description,
          systemPrompt: agent.systemPrompt,
          color: agent.color,
          avatar: agent.avatar,
          silentTools: agent.silentTools,
          skillNames: granted.map((skill) => skill.name).slice(0, 24),
        };
      }),
    skills: enabledSkills.slice(0, MAX_BUNDLE_SKILLS).map((skill) => ({
      name: skill.name,
      description: skill.description,
      instructions: skill.instructions,
      toolNames: cleanToolNames(skill.toolNames ?? []),
      enabled: skill.enabled,
    })),
  };
}

/** Valida, sanea y limita un paquete importado de bots y habilidades. */
export function parseWorkspaceBundle(raw: string): WorkspaceBundle {
  if (raw.length > 2 * 1024 * 1024) {
    throw new Error('El paquete es demasiado grande (máximo 2 MB).');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('El paquete no contiene un JSON válido.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('El contenido del paquete no es válido.');
  }
  const candidate = parsed as Partial<WorkspaceBundle>;
  if (candidate.format !== 'cognisphere-workspace-bundle' || candidate.version !== 1) {
    throw new Error('El archivo no es un paquete de biblioteca de Cognisphere compatible.');
  }
  const skills = (Array.isArray(candidate.skills) ? candidate.skills : [])
    .map(cleanSkill)
    .filter((skill): skill is WorkspaceBundleSkill => skill !== null)
    .slice(0, MAX_BUNDLE_SKILLS);
  const seenSkills = new Set<string>();
  const uniqueSkills = skills.filter((skill) => {
    const key = skill.name.toLocaleLowerCase('es');
    if (seenSkills.has(key)) return false;
    seenSkills.add(key);
    return true;
  });
  const bots = (Array.isArray(candidate.bots) ? candidate.bots : [])
    .map(cleanBot)
    .filter((bot): bot is WorkspaceBundleBot => bot !== null)
    .slice(0, MAX_BUNDLE_BOTS);
  if (bots.length === 0 && uniqueSkills.length === 0) {
    throw new Error('El paquete no incluye bots ni habilidades válidas.');
  }
  return {
    format: 'cognisphere-workspace-bundle',
    version: 1,
    exportedAt: cleanString(candidate.exportedAt, 40) || new Date().toISOString(),
    bots,
    skills: uniqueSkills,
  };
}

export function downloadWorkspaceBundle(bundle: WorkspaceBundle): void {
  const blob = new Blob([JSON.stringify(bundle, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `cognisphere-biblioteca-${bundle.exportedAt.slice(0, 10)}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
