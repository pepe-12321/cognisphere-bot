import type { Agent, AgentDraft, RoutineDraft, Skill, SkillDraft } from '../types';
import type { WorkspaceBundle } from './workspaceBundle';

export interface BundleApplyActions {
  createSkill: (draft: SkillDraft) => string | null;
  createAgent: (draft: AgentDraft) => string | null;
  createRoutine: (draft: RoutineDraft) => string | null;
}

/** Aplica un paquete importado a la biblioteca local evitando duplicados de nombres. */
export function applyWorkspaceBundle(
  bundle: WorkspaceBundle,
  context: { agents: Agent[]; skills: Skill[]; actions: BundleApplyActions },
): { createdBots: number; createdSkills: number; createdRoutines: number } {
  const { agents, skills, actions } = context;
  const knownSkills = new Map(
    skills.map((skill) => [skill.name.toLocaleLowerCase('es'), skill.id]),
  );
  let createdSkills = 0;
  for (const skill of bundle.skills) {
    const key = skill.name.toLocaleLowerCase('es');
    if (knownSkills.has(key)) continue;
    const id = actions.createSkill({
      name: skill.name,
      description: skill.description,
      instructions: skill.instructions,
      toolNames: skill.toolNames,
      enabled: skill.enabled,
    });
    if (id) {
      knownSkills.set(key, id);
      createdSkills += 1;
    }
  }
  const taken = new Set(
    agents
      .filter((agent) => agent.kind !== 'group')
      .map((agent) => agent.name.trim().toLocaleLowerCase('es')),
  );
  const botIdByName = new Map(
    agents
      .filter((agent) => agent.kind !== 'group')
      .map((agent) => [agent.name.trim().toLocaleLowerCase('es'), agent.id] as const),
  );
  let createdBots = 0;
  for (const bot of bundle.bots) {
    let name = bot.name;
    let counter = 1;
    while (taken.has(name.toLocaleLowerCase('es'))) {
      const suffix = counter === 1 ? ' (importado)' : ` (importado ${counter})`;
      name = `${bot.name.slice(0, Math.max(2, 48 - suffix.length))}${suffix}`;
      counter += 1;
    }
    const skillIds = bot.skillNames
      .map((skillName) => knownSkills.get(skillName.toLocaleLowerCase('es')))
      .filter((id): id is string => Boolean(id));
    const created = actions.createAgent({
      name,
      description: bot.description,
      systemPrompt: bot.systemPrompt,
      color: bot.color,
      avatar: bot.avatar,
      skillIds,
      silentTools: bot.silentTools,
      autonomy: bot.autonomy ?? 'assisted',
    });
    if (created) {
      taken.add(name.toLocaleLowerCase('es'));
      botIdByName.set(name.toLocaleLowerCase('es'), created);
      createdBots += 1;
    }
  }
  let createdRoutines = 0;
  for (const routine of bundle.routines ?? []) {
    const agentId = botIdByName.get(routine.agentName.toLocaleLowerCase('es'));
    if (!agentId) continue;
    const created = actions.createRoutine({
      name: routine.name,
      agentId,
      prompt: routine.prompt,
      intervalMinutes: routine.intervalMinutes,
      enabled: routine.enabled,
    });
    if (created) createdRoutines += 1;
  }
  return { createdBots, createdSkills, createdRoutines };
}
