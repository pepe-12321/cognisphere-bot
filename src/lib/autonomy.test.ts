import { describe, expect, it } from 'vitest';
import {
  autonomyPrompt,
  maxToolRoundsFor,
  normalizeAutonomy,
  shouldAutoApprove,
} from './autonomy';

describe('autonomy', () => {
  it('normaliza niveles desconocidos a supervisado', () => {
    expect(normalizeAutonomy('autonomous')).toBe('autonomous');
    expect(normalizeAutonomy('assisted')).toBe('assisted');
    expect(normalizeAutonomy('hack')).toBe('supervised');
    expect(normalizeAutonomy(undefined)).toBe('supervised');
  });

  it('supervisado nunca autoaprueba', () => {
    expect(
      shouldAutoApprove({ autonomy: 'supervised', source: 'local', toolName: 'read_file' }),
    ).toBe(false);
    expect(
      shouldAutoApprove({ autonomy: 'supervised', source: 'external', toolName: 'search' }),
    ).toBe(false);
  });

  it('asistido autoaprueba lecturas y memoria pero no escrituras ni comandos', () => {
    expect(
      shouldAutoApprove({ autonomy: 'assisted', source: 'local', toolName: 'read_file' }),
    ).toBe(true);
    expect(
      shouldAutoApprove({ autonomy: 'assisted', source: 'local', toolName: 'write_file' }),
    ).toBe(false);
    expect(
      shouldAutoApprove({ autonomy: 'assisted', source: 'local', toolName: 'run_command' }),
    ).toBe(false);
    expect(shouldAutoApprove({ autonomy: 'assisted', source: 'memory' })).toBe(false);
    expect(shouldAutoApprove({ autonomy: 'assisted', source: 'opencode' })).toBe(false);
    expect(
      shouldAutoApprove({ autonomy: 'assisted', source: 'external', toolName: 'read_file' }),
    ).toBe(false);
  });

  it('autónomo autoaprueba ejecución local, memoria y OpenCode; externos y preguntas no', () => {
    expect(
      shouldAutoApprove({ autonomy: 'autonomous', source: 'local', toolName: 'write_file' }),
    ).toBe(true);
    expect(
      shouldAutoApprove({ autonomy: 'autonomous', source: 'local', toolName: 'run_command' }),
    ).toBe(true);
    expect(shouldAutoApprove({ autonomy: 'autonomous', source: 'opencode' })).toBe(true);
    expect(shouldAutoApprove({ autonomy: 'autonomous', source: 'memory' })).toBe(true);
    expect(shouldAutoApprove({ autonomy: 'autonomous', source: 'external' })).toBe(false);
    expect(shouldAutoApprove({ autonomy: 'autonomous', source: 'question' })).toBe(false);
  });

  it('aumenta rondas de herramientas y añade directiva al prompt', () => {
    expect(maxToolRoundsFor('supervised')).toBe(4);
    expect(maxToolRoundsFor('assisted')).toBe(8);
    expect(maxToolRoundsFor('autonomous')).toBe(12);
    expect(autonomyPrompt('supervised')).toBe('');
    expect(autonomyPrompt('autonomous')).toContain('Autónomo');
    expect(autonomyPrompt('assisted')).toContain('Asistido');
  });
});
