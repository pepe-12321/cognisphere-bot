import { describe, expect, it } from 'vitest';
import type { Agent, Routine, Skill } from '../types';
import { buildWorkspaceBundle, parseWorkspaceBundle } from './workspaceBundle';
import { TEAM_PACKS } from './teamPacks';

const now = '2026-01-01T00:00:00.000Z';

describe('workspaceBundle', () => {
  it('exporta bots, habilidades y rutinas sin memoria ni conversaciones', () => {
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
    ];
    const agents: Agent[] = [
      {
        id: 'agent_1',
        name: 'Arquitecto',
        description: 'Diseña',
        systemPrompt: 'Eres arquitecto',
        color: 'sage',
        avatar: 'azul-cloud',
        kind: 'bot',
        skillIds: ['skill_1'],
        silentTools: true,
        autonomy: 'autonomous',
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
    const routines: Routine[] = [
      {
        id: 'routine_1',
        name: 'Radar',
        agentId: 'agent_1',
        prompt: 'Revisa el estado',
        intervalMinutes: 60,
        enabled: true,
        createdAt: now,
        updatedAt: now,
      },
    ];
    const bundle = buildWorkspaceBundle(agents, skills, routines);
    expect(bundle.bots).toHaveLength(1);
    expect(bundle.bots[0].autonomy).toBe('autonomous');
    expect(bundle.routines).toHaveLength(1);
    expect(bundle.routines?.[0].agentName).toBe('Arquitecto');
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
          { name: 'Beta', instructions: '' },
        ],
        routines: [
          { name: 'Rutina A', agentName: 'Bot Uno', prompt: 'Haz algo', intervalMinutes: 2 },
          { name: 'X', agentName: 'Bot Uno', prompt: 'No', intervalMinutes: 60 },
        ],
      }),
    );
    expect(parsed.bots).toHaveLength(1);
    expect(parsed.bots[0].color).toBe('sand');
    expect(parsed.skills).toHaveLength(1);
    expect(parsed.routines).toHaveLength(1);
    expect(parsed.routines?.[0].intervalMinutes).toBe(15);
  });

  it('rechaza formatos inválidos o paquetes vacíos', () => {
    expect(() => parseWorkspaceBundle('no es json')).toThrow(/JSON válido/);
    expect(() => parseWorkspaceBundle(JSON.stringify({ format: 'otro', version: 1 }))).toThrow(/no es un paquete/i);
    expect(() =>
      parseWorkspaceBundle(
        JSON.stringify({ format: 'cognisphere-workspace-bundle', version: 1, bots: [], skills: [] }),
      ),
    ).toThrow(/no incluye/i);
  });

  it('los packs de equipo son paquetes válidos con bots', () => {
    expect(TEAM_PACKS.length).toBeGreaterThanOrEqual(4);
    for (const pack of TEAM_PACKS) {
      const parsed = parseWorkspaceBundle(JSON.stringify(pack));
      expect(parsed.bots.length).toBeGreaterThan(0);
    }
  });
});
