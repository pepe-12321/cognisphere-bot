import { describe, expect, it } from 'vitest';
import {
  getInitials,
  isAbortError,
  isValidEmail,
  makeConversationTitle,
  sleep,
  truncate,
} from './utils';

describe('utils', () => {
  it('getInitials toma las iniciales de la primera y última palabra', () => {
    expect(getInitials('Ada Lovelace')).toBe('AL');
    expect(getInitials('  Arquitecto  ')).toBe('AR');
    expect(getInitials('Ana María López')).toBe('AL');
    expect(getInitials('   ')).toBe('CB');
  });

  it('truncate normaliza espacios y recorta con elipsis', () => {
    expect(truncate('  hola   mundo  ', 20)).toBe('hola mundo');
    expect(truncate('abcdefghij', 6)).toBe('abcde…');
    expect(truncate('uno dos tres', 8)).toBe('uno dos…');
  });

  it('makeConversationTitle limpia marcas de Markdown y usa un título por defecto', () => {
    expect(makeConversationTitle('### Revisa `src/App.tsx` y **avísame**')).toBe(
      'Revisa src/App.tsx y avísame',
    );
    expect(makeConversationTitle('   ')).toBe('Nuevo chat');
  });

  it('isValidEmail acepta correos razonables y rechaza formatos incompletos', () => {
    expect(isValidEmail('ada@cognisphere.app')).toBe(true);
    expect(isValidEmail(' ada@cognisphere.app ')).toBe(true);
    expect(isValidEmail('ada@')).toBe(false);
    expect(isValidEmail('ada@cognisphere')).toBe(false);
    expect(isValidEmail('sin-arroba.app')).toBe(false);
  });

  it('sleep se resuelve tras el tiempo indicado', async () => {
    const startedAt = Date.now();
    await sleep(15);
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(10);
  });

  it('sleep rechaza con AbortError cuando la señal ya está abortada', async () => {
    const controller = new AbortController();
    controller.abort();
    let caught: unknown;
    try {
      await sleep(50, controller.signal);
    } catch (error) {
      caught = error;
    }
    expect(isAbortError(caught)).toBe(true);
  });
});
