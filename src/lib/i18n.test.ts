import { describe, expect, it } from 'vitest';
import { DICTIONARIES, normalizeLanguage, translate } from './i18n';

describe('i18n', () => {
  it('mantiene las mismas claves en español e inglés', () => {
    const esKeys = Object.keys(DICTIONARIES.es).sort();
    const enKeys = Object.keys(DICTIONARIES.en).sort();
    expect(enKeys).toEqual(esKeys);
  });

  it('traduce claves y variables', () => {
    expect(translate('es', 'chat.placeholder')).toBe('Mensaje para');
    expect(translate('en', 'chat.placeholder')).toBe('Message');
    expect(translate('es', 'mcp.added', { name: 'X' })).toContain('X');
    expect(translate('en', 'missing.key')).toBe('missing.key');
  });

  it('normaliza idiomas desconocidos a español', () => {
    expect(normalizeLanguage('en')).toBe('en');
    expect(normalizeLanguage('fr')).toBe('es');
    expect(normalizeLanguage(undefined)).toBe('es');
  });
});
