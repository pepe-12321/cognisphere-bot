import { describe, expect, it } from 'vitest';
import type { Agent, Skill } from '../types';
import { buildAgentTemplate, parseAgentTemplate } from './agentTemplates';

const skill: Skill = {
  id: 'skill_1',
  name: 'Revisión de PR',
  description: 'Revisa diffs',
  instructions: 'Lee y marca bloqueantes.',
  toolNames: ['read_file'],
  enabled: true,
  createdAt: '2026-12-29T00:00:00Z',
  updatedAt: '2026-12-29T00:00:00Z',
};

const agent: Agent = {
  id: 'agent_1',
  name: 'Revisor',
  description: 'Revisa código',
  systemPrompt: 'Sé riguroso.',
  color: 'sage',
  avatar: 'azul-cloud',
  kind: 'bot',
  skillIds: [skill.id],
  createdAt: '2026-12-29T00:00:00Z',
  updatedAt: '2026-12-29T00:00:00Z',
};

describe('agentTemplates', () => {
  it('exporta identidad, prompt y habilidades concedidas sin memoria ni historial', () => {
    const template = buildAgentTemplate(agent, [skill]);
    expect(template).toMatchObject({
      format: 'cognisphere-agent-template',
      version: 1,
      name: 'Revisor',
      description: 'Revisa código',
      systemPrompt: 'Sé riguroso.',
      color: 'sage',
      avatar: 'azul-cloud',
    });
    expect(template.skills).toEqual([
      {
        name: 'Revisión de PR',
        description: 'Revisa diffs',
        instructions: 'Lee y marca bloqueantes.',
        toolNames: ['read_file'],
      },
    ]);
    expect(JSON.stringify(template)).not.toContain('memories');
  });

  it('valida y sanea plantillas importadas', () => {
    const parsed = parseAgentTemplate(
      JSON.stringify({
        format: 'cognisphere-agent-template',
        version: 1,
        name: '  Backend  ',
        description: 'Repara APIs',
        systemPrompt: 'Eres Backend.',
        color: 'invalido',
        skills: [{ name: 'Deploy', description: '', instructions: 'Pasos', toolNames: ['run_command'] }],
      }),
    );
    expect(parsed.name).toBe('Backend');
    expect(parsed.color).toBe('sand');
    expect(parsed.skills[0]).toMatchObject({ name: 'Deploy', toolNames: ['run_command'] });
    expect(() => parseAgentTemplate('no-json')).toThrow(/JSON/);
    expect(() => parseAgentTemplate(JSON.stringify({ format: 'otra', version: 1 }))).toThrow(/compatible/);
    expect(() =>
      parseAgentTemplate(
        JSON.stringify({ format: 'cognisphere-agent-template', version: 1, name: 'x' }),
      ),
    ).toThrow(/nombre/);
  });
});
