import { describe, expect, it } from 'vitest';
import type { Agent, Skill } from '../types';
import { buildWorkspaceBundle, parseWorkspaceBundle } from './workspaceBundle';

const now = '2026-01-01T00:00:00.000Z';

describe('workspaceBundle', () => {
  it('exporta bots y habilidades sin conversaciones ni memoria', () => {
    const skills: Skill[] = [
      {
        id: 'skill_1',
        name: 'Revisora',
        description: 'Revisa PRs',
        instructions: 'Revisa con cuidado',
        toolNames: ['read_file'],
        enabled: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'skill_2',
        name: 'Otra',
        description: '',
        instructions: 'No usada',
        enabled: true,
        createdAt: now,
        updatedAt: now,
      },
    ];
    const agents: Agent[] = [
      {
        id: 'agent_1',
        name: 'Arquitecto',
        description: 'Diseña',
        systemPrompt: 'Eres arquitecto',
        color: 'sage',
        avatar: 'azul-blob',
        kind: 'bot',
        skillIds: ['skill_1'],
        silentTools: true,
        memories: [{ id: 'mem_1', content: 'dato privado', createdAt: now }],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'group_1',
        name: 'Equipo',
        description: '',
        systemPrompt: '',
        color: 'sand',
        avatar: 'azul-blob',
        kind: 'group',
        createdAt: now,
        updatedAt: now,
      },
    ];
    const bundle = buildWorkspaceBundle(agents, skills);
    expect(bundle.bots).toHaveLength(1);
    expect(bundle.bots[0].name).toBe('Arquitecto');
    expect(bundle.bots[0].skillNames).toEqual(['Revisora']);
    expect(bundle.bots[0].silentTools).toBe(true);
    expect(bundle.skills).toHaveLength(2);
    expect(JSON.stringify(bundle)).not.toContain('dato privado');
  });

  it('sanea y limita un paquete importado', () => {
    const parsed = parseWorkspaceBundle(
      JSON.stringify({
        format: 'cognisphere-workspace-bundle',
        version: 1,
        bots: [
          { name: '  Bot Uno  ', description: 'x'.repeat(2000), color: 'inventado', skillNames: ['Alfa', 'Alfa', 4] },
          { name: '   ' },
          null,
        ],
        skills: [
          { name: 'Alfa', instructions: 'Haz algo', toolNames: ['tool', 'tool', ''], enabled: false },
          { name: 'Alfa', instructions: 'Duplicada' },
          { name: 'B', instructions: '' },
        ],
      }),
    );
    expect(parsed.bots).toHaveLength(1);
    expect(parsed.bots[0].name).toBe('Bot Uno');
    expect(parsed.bots[0].color).toBe('sand');
    expect(parsed.bots[0].description.length).toBeLessThan(2000);
    expect(parsed.bots[0].skillNames).toEqual(['Alfa']);
    expect(parsed.skills).toHaveLength(1);
    expect(parsed.skills[0].toolNames).toEqual(['tool']);
    expect(parsed.skills[0].enabled).toBe(false);
  });

  it('rechaza formatos inválidos o paquetes vacíos', () => {
    expect(() => parseWorkspaceBundle('no es json')).toThrow(/JSON válido/);
    expect(() => parseWorkspaceBundle(JSON.stringify({ format: 'otro', version: 1 }))).toThrow(
      /no es un paquete/i,
    );
    expect(() =>
      parseWorkspaceBundle(
        JSON.stringify({ format: 'cognisphere-workspace-bundle', version: 1, bots: [], skills: [] }),
      ),
    ).toThrow(/no incluye bots ni habilidades/i);
  });
});
