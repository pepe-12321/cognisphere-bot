import { describe, expect, it } from 'vitest';
import { previewToolOutput } from './toolOutput';

describe('previewToolOutput', () => {
  it('deja intactas las salidas cortas', () => {
    const preview = previewToolOutput('hola\nmundo');
    expect(preview.truncated).toBe(false);
    expect(preview.text).toBe('hola\nmundo');
    expect(preview.hiddenLines).toBe(0);
  });

  it('resume salidas con muchas líneas conservando inicio y final', () => {
    const lines = Array.from({ length: 40 }, (_, index) => `linea-${index + 1}`);
    const preview = previewToolOutput(lines.join('\n'));
    expect(preview.truncated).toBe(true);
    expect(preview.totalLines).toBe(40);
    expect(preview.hiddenLines).toBeGreaterThan(0);
    expect(preview.text).toContain('linea-1');
    expect(preview.text).toContain('linea-40');
    expect(preview.text).toContain('líneas omitidas');
    expect(preview.text.split('\n').length).toBeLessThan(25);
  });

  it('resume salidas largas en una sola línea', () => {
    const preview = previewToolOutput('x'.repeat(3000));
    expect(preview.truncated).toBe(true);
    expect(preview.text.length).toBeLessThanOrEqual(1600);
    expect(preview.text).toContain('salida truncada');
  });
});
