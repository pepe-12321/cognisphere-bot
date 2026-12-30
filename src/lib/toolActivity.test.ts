import { describe, expect, it } from 'vitest';
import type { ToolCall } from '../types';
import { groupToolCalls, summarizeToolCalls } from './toolActivity';

function call(overrides: Partial<ToolCall> & Pick<ToolCall, 'id' | 'kind' | 'title'>): ToolCall {
  return {
    requiresApproval: false,
    status: 'completed',
    createdAt: '2026-12-30T00:00:00.000Z',
    ...overrides,
  };
}

describe('toolActivity · agrupación y resumen', () => {
  it('agrupa lecturas, búsquedas y Git similares', () => {
    const calls = [
      call({ id: '1', kind: 'search', title: 'Listar archivos' }),
      call({ id: '2', kind: 'git', title: 'Estado de Git', target: 'main' }),
      call({ id: '3', kind: 'read_file', title: 'Leer archivo', target: 'README.md' }),
      call({ id: '4', kind: 'read_file', title: 'Leer archivo', target: 'Cargo.toml' }),
      call({ id: '5', kind: 'search', title: 'Buscar texto', target: 'importer' }),
    ];
    const groups = groupToolCalls(calls);
    expect(groups.map((group) => [group.id, group.count])).toEqual([
      ['read_file', 2],
      ['list_files', 1],
      ['search', 1],
      ['git', 1],
    ]);
    expect(groups[0].calls.map((item) => item.target)).toEqual(['README.md', 'Cargo.toml']);

    const summary = summarizeToolCalls(calls);
    expect(summary.headline).toBe('Consulté el repositorio');
    expect(summary.detail).toBe(
      '2 archivos leídos · 1 listado de archivos · 1 búsqueda · 1 consulta de Git',
    );
    expect(summary.total).toBe(5);
  });

  it('usa «Usé N herramientas» para acciones que no son solo de repositorio', () => {
    const calls = [
      call({ id: '1', kind: 'run_command', title: 'Ejecutar comando' }),
      call({ id: '2', kind: 'opencode', title: 'OpenCode' }),
    ];
    const summary = summarizeToolCalls(calls);
    expect(summary.headline).toBe('Usé 2 herramientas');
    expect(summary.detail).toBe('1 comando ejecutado · 1 tarea de OpenCode');
  });

  it('resume ejecución en curso y errores', () => {
    const running = summarizeToolCalls([
      call({ id: '1', kind: 'read_file', title: 'Leer archivo', status: 'running' }),
    ]);
    expect(running.headline).toBe('Ejecutando 1 herramienta…');
    expect(running.running).toBe(1);

    const failed = summarizeToolCalls([
      call({ id: '1', kind: 'read_file', title: 'Leer archivo', status: 'failed' }),
      call({ id: '2', kind: 'read_file', title: 'Leer archivo', status: 'completed' }),
    ]);
    expect(failed.headline).toBe('Consulté el repositorio');
    expect(failed.failed).toBe(1);
    expect(failed.detail).toBe('2 archivos leídos');
  });
});
