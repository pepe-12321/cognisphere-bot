import { describe, expect, it } from 'vitest';
import {
  createAgentLabCase,
  evaluateLabOutput,
  runAgentLabCases,
  sanitizeLabCases,
} from './agentLab';

describe('agentLab', () => {
  it('evalúa el texto esperado sin distinguir mayúsculas', () => {
    expect(evaluateLabOutput('Hola Mundo', 'mundo')).toBe(true);
    expect(evaluateLabOutput('Hola', 'adiós')).toBe(false);
    expect(evaluateLabOutput('Hola', '')).toBeNull();
  });

  it('ejecuta casos y calcula latencia, pass y errores', async () => {
    const cases = [
      { ...createAgentLabCase(1), id: 'a', prompt: 'di hola', expected: 'hola' },
      { ...createAgentLabCase(2), id: 'b', prompt: 'falla' },
      { ...createAgentLabCase(3), id: 'c', prompt: '' },
    ];
    const results = await runAgentLabCases(cases, async (prompt) => {
      if (prompt === 'falla') throw new Error('boom');
      return { output: 'HOLA desde el laboratorio', latencyMs: 42 };
    });
    expect(results).toHaveLength(3);
    expect(results[0]).toMatchObject({ caseId: 'a', pass: true, latencyMs: 42 });
    expect(results[1]).toMatchObject({ caseId: 'b', pass: false, error: 'boom' });
    expect(results[2].error).toContain('vacío');
  });

  it('sanea casos persistidos', () => {
    const cases = sanitizeLabCases([
      { name: '  Uno ', prompt: 'hola', expected: 3 },
      null,
      { name: '', prompt: 'x'.repeat(9000) },
    ]);
    expect(cases).toHaveLength(2);
    expect(cases[0].name).toBe('Uno');
    expect(cases[0].expected).toBe('');
    expect(cases[1].prompt.length).toBeLessThanOrEqual(8000);
  });
});
