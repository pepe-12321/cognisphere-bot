import { describe, expect, it } from 'vitest';
import { createUnifiedDiff } from './diff';

describe('createUnifiedDiff', () => {
  it('muestra un archivo nuevo con líneas añadidas', () => {
    const diff = createUnifiedDiff('src/nuevo.ts', null, 'uno\ndos');
    expect(diff.additions).toBe(2);
    expect(diff.deletions).toBe(0);
    expect(diff.unified).toContain('--- /dev/null');
    expect(diff.unified).toContain('+++ b/src/nuevo.ts');
    expect(diff.unified).toContain('+uno');
    expect(diff.unified).toContain('+dos');
  });

  it('distingue líneas eliminadas y añadidas', () => {
    const diff = createUnifiedDiff('README.md', 'hola\nmundo\nfinal', 'hola\nmundo\nfinal\nnueva');
    expect(diff.additions).toBe(1);
    expect(diff.deletions).toBe(0);
    expect(diff.unified).toContain('@@');
    expect(diff.unified).toContain('+nueva');
  });

  it('devuelve vacío si no hay cambios', () => {
    const diff = createUnifiedDiff('a.txt', 'igual', 'igual');
    expect(diff.unified).toBe('');
    expect(diff.additions + diff.deletions).toBe(0);
  });
});
