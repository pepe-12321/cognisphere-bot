import { describe, expect, it } from 'vitest';
import {
  buildAgentIdentityPrompt,
  buildAgentSkillsPrompt,
  buildAgentSystemPrompt,
  buildAgentToolsPrompt,
} from './agentPrompt';

describe('system prompt automático de los bots', () => {
  it('construye la identidad a partir del nombre y la descripción aunque no haya instrucciones extra', () => {
    const prompt = buildAgentIdentityPrompt({
      name: 'Coder',
      description: 'Escribes código y eres muy amable.',
      systemPrompt: '',
    });
    expect(prompt).toContain('Eres «Coder»');
    expect(prompt).toContain('Escribes código y eres muy amable.');
    expect(prompt).toContain('No hay instrucciones adicionales');
    expect(prompt).toContain('español');
  });

  it('añade las instrucciones del usuario sin perder el nombre ni la descripción', () => {
    const prompt = buildAgentIdentityPrompt({
      name: 'Revisor',
      description: 'Encuentras bugs antes del merge.',
      systemPrompt: 'Prioriza hallazgos por severidad.',
    });
    expect(prompt).toContain('Eres «Revisor»');
    expect(prompt).toContain('Encuentras bugs antes del merge.');
    expect(prompt).toContain('Instrucciones adicionales del usuario');
    expect(prompt).toContain('Prioriza hallazgos por severidad.');
  });

  it('incluye conocimiento de las herramientas locales, OpenCode y aprobaciones cuando hay proyecto', () => {
    const prompt = buildAgentToolsPrompt({
      project: { name: 'Demo', path: '/tmp/demo' },
      opencodeEnabled: true,
    });
    for (const tool of [
      'list_files',
      'read_file',
      'search_text',
      'git_status',
      'write_file',
      'run_command',
      'opencode_task',
    ]) {
      expect(prompt).toContain(tool);
    }
    expect(prompt).toContain('/tmp/demo');
    expect(prompt).toContain('requiere aprobación');
  });

  it('avisa de que no hay herramientas de archivos si no hay proyecto vinculado', () => {
    const prompt = buildAgentToolsPrompt({ project: null });
    expect(prompt).toContain('No hay una carpeta de proyecto vinculada');
    expect(prompt).toContain('No hay servidores MCP externos activos');
  });

  it('enumera servidores MCP externos con el nombre exacto de sus herramientas', () => {
    const prompt = buildAgentToolsPrompt({
      externalServers: [
        {
          serverName: 'Playwright MCP',
          tools: [
            {
              name: 'browser_navigate',
              wireName: 'mcp__playwright__browser_navigate',
              description: 'Abre una URL',
            },
          ],
        },
      ],
    });
    expect(prompt).toContain('Playwright MCP');
    expect(prompt).toContain('mcp__playwright__browser_navigate');
    expect(prompt).toContain('Abre una URL');
  });

  it('explica la mensajería entre bots y el contexto de grupo', () => {
    const prompt = buildAgentToolsPrompt({
      otherAgents: [{ name: 'Backend', description: 'Repara APIs' }],
      group: { name: 'Equipo', memberNames: ['Backend', 'Revisor'] },
    });
    expect(prompt).toContain('message_agent');
    expect(prompt).toContain('Backend (Repara APIs)');
    expect(prompt).toContain('chat grupal');
    expect(prompt).toContain('Equipo');
    expect(prompt).toContain('Backend, Revisor');
  });

  it('combina identidad y herramientas en el system prompt efectivo', () => {
    const prompt = buildAgentSystemPrompt(
      { name: 'Coder', description: 'Programas en TypeScript.', systemPrompt: '' },
      { project: { name: 'Demo', path: '/tmp/demo' } },
    );
    expect(prompt.indexOf('Eres «Coder»')).toBe(0);
    expect(prompt).toContain('Programas en TypeScript.');
    expect(prompt).toContain('Conocimiento de herramientas');
  });

  it('incluye la memoria local del bot y las habilidades activas en el prompt', () => {
    const identity = buildAgentIdentityPrompt({
      name: 'Coder',
      description: 'Programas.',
      systemPrompt: '',
      memories: [
        { id: 'm1', content: 'Prefiere respuestas cortas.', createdAt: '2026-12-29T00:00:00Z' },
      ],
    });
    expect(identity).toContain('Memoria local del bot');
    expect(identity).toContain('Prefiere respuestas cortas.');

    const skills = buildAgentSkillsPrompt([
      {
        id: 's1',
        name: 'Revisión de PR',
        description: 'Cuando pidan revisar un diff',
        instructions: '1. Lee el diff. 2. Marca bloqueantes.',
        enabled: true,
        createdAt: '2026-12-29T00:00:00Z',
        updatedAt: '2026-12-29T00:00:00Z',
      },
      {
        id: 's2',
        name: 'Desactivada',
        description: '',
        instructions: 'No debe aparecer.',
        enabled: false,
        createdAt: '2026-12-29T00:00:00Z',
        updatedAt: '2026-12-29T00:00:00Z',
      },
    ]);
    expect(skills).toContain('Revisión de PR');
    expect(skills).toContain('Marca bloqueantes');
    expect(skills).not.toContain('No debe aparecer');

    const system = buildAgentSystemPrompt(
      { name: 'Coder', description: 'Programas.', systemPrompt: '' },
      { skills: [{ id: 's1', name: 'Revisión de PR', description: '', instructions: 'Pasos.', enabled: true, createdAt: '', updatedAt: '' }] },
    );
    expect(system).toContain('Habilidades disponibles');
    expect(system).toContain('remember');
    expect(system).toContain('forget_memory');
  });

  it('avisa de los servidores MCP externos que fallaron', () => {
    const prompt = buildAgentToolsPrompt({
      externalServerErrors: [
        { serverName: 'GitHub MCP', error: 'No se pudo conectar: token inválido' },
      ],
    });
    expect(prompt).toContain('Servidores MCP externos con error');
    expect(prompt).toContain('GitHub MCP');
    expect(prompt).toContain('token inválido');
  });
});
