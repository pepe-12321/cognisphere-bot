export interface AgentLabCase {
  id: string;
  name: string;
  prompt: string;
  expected?: string;
}

export interface AgentLabResult {
  caseId: string;
  caseName: string;
  pass: boolean | null;
  latencyMs: number;
  output: string;
  error?: string;
}

export interface AgentLabRunner {
  (prompt: string): Promise<{ output: string; latencyMs?: number }>;
}

const STORAGE_KEY = 'cognisphere.agent-lab.v1';

export function createAgentLabCase(index = 1): AgentLabCase {
  return {
    id: `case_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    name: `Caso ${index}`,
    prompt: '',
    expected: '',
  };
}

/** Comprueba si la salida cumple el texto esperado (sin distinguir mayúsculas). */
export function evaluateLabOutput(output: string, expected?: string): boolean | null {
  const needle = (expected ?? '').trim().toLocaleLowerCase('es');
  if (!needle) return null;
  return output.toLocaleLowerCase('es').includes(needle);
}

export async function runAgentLabCases(
  cases: AgentLabCase[],
  runner: AgentLabRunner,
  signal?: AbortSignal,
): Promise<AgentLabResult[]> {
  const results: AgentLabResult[] = [];
  for (const item of cases) {
    if (signal?.aborted) break;
    const prompt = item.prompt.trim();
    if (!prompt) {
      results.push({
        caseId: item.id,
        caseName: item.name,
        pass: null,
        latencyMs: 0,
        output: '',
        error: 'El prompt está vacío.',
      });
      continue;
    }
    const startedAt = Date.now();
    try {
      const result = await runner(prompt);
      const latencyMs = result.latencyMs ?? Date.now() - startedAt;
      const output = result.output.trim();
      results.push({
        caseId: item.id,
        caseName: item.name,
        pass: evaluateLabOutput(output, item.expected),
        latencyMs,
        output,
      });
    } catch (error) {
      results.push({
        caseId: item.id,
        caseName: item.name,
        pass: false,
        latencyMs: Date.now() - startedAt,
        output: '',
        error: error instanceof Error ? error.message : 'El caso falló.',
      });
    }
  }
  return results;
}

export function sanitizeLabCases(input: unknown): AgentLabCase[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      id:
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 100)
          : createAgentLabCase().id,
      name:
        typeof item.name === 'string' && item.name.trim()
          ? item.name.trim().slice(0, 80)
          : 'Caso',
      prompt: typeof item.prompt === 'string' ? item.prompt.slice(0, 8000) : '',
      expected: typeof item.expected === 'string' ? item.expected.slice(0, 2000) : '',
    }))
    .slice(0, 30);
}

export function loadLabCases(): AgentLabCase[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    const cases = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as { cases?: unknown }).cases
      : parsed;
    return sanitizeLabCases(cases);
  } catch {
    return [];
  }
}

export function saveLabCases(cases: AgentLabCase[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ cases: sanitizeLabCases(cases) }),
    );
  } catch {
    /* almacenamiento no disponible */
  }
}
