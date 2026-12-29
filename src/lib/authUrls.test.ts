import { describe, expect, it } from 'vitest';
import { parseAuthCallbackUrl } from './authUrls';

describe('parseAuthCallbackUrl', () => {
  it('detecta el código de recuperación en navegador y marca limpiar URL', () => {
    const parsed = parseAuthCallbackUrl('https://app.local/reset-password?code=abc123');
    expect(parsed).toEqual({
      kind: 'recovery',
      code: 'abc123',
      errorMessage: null,
      cleanUrl: true,
    });
  });

  it('detecta el código de recuperación en el deep link de escritorio', () => {
    const parsed = parseAuthCallbackUrl('cognisphere://auth/reset-password?code=xyz789');
    expect(parsed).toEqual({
      kind: 'recovery',
      code: 'xyz789',
      errorMessage: null,
      cleanUrl: false,
    });
  });

  it('traduce errores de recuperación a un mensaje en español', () => {
    const parsed = parseAuthCallbackUrl(
      'https://app.local/reset-password?error=access_denied&error_code=otp_expired',
    );
    expect(parsed?.kind).toBe('recovery');
    expect(parsed?.code).toBeNull();
    expect(parsed?.errorMessage).toContain('enlace de recuperación');
    expect(parsed?.cleanUrl).toBe(true);
  });

  it('detecta el callback OAuth web', () => {
    const parsed = parseAuthCallbackUrl('https://app.local/auth/callback?code=oauth-code');
    expect(parsed).toEqual({
      kind: 'oauth',
      code: 'oauth-code',
      errorMessage: null,
      cleanUrl: true,
    });
  });

  it('detecta el callback OAuth en el deep link de escritorio', () => {
    const parsed = parseAuthCallbackUrl('cognisphere://auth/callback?code=desktop-code');
    expect(parsed).toEqual({
      kind: 'oauth',
      code: 'desktop-code',
      errorMessage: null,
      cleanUrl: false,
    });
  });

  it('traduce la cancelación del proveedor OAuth', () => {
    const parsed = parseAuthCallbackUrl(
      'cognisphere://auth/callback?error=access_denied&error_description=User+denied+access',
    );
    expect(parsed?.kind).toBe('oauth');
    expect(parsed?.errorMessage).toContain('canceló');
  });

  it('traduce el error de proveedor no habilitado', () => {
    const parsed = parseAuthCallbackUrl(
      'https://app.local/auth/callback?error=server_error&error_description=Unsupported+provider%3A+provider+is+not+enabled',
    );
    expect(parsed?.errorMessage).toContain('no está habilitado');
  });

  it('lee errores OAuth enviados en el hash', () => {
    const parsed = parseAuthCallbackUrl(
      'https://app.local/auth/callback#error=access_denied&error_description=User+cancelled',
    );
    expect(parsed?.kind).toBe('oauth');
    expect(parsed?.errorMessage).toContain('canceló');
  });

  it('ignora rutas ajenas, URLs inválidas y callbacks sin código ni error', () => {
    expect(parseAuthCallbackUrl('https://app.local/')).toBeNull();
    expect(parseAuthCallbackUrl('https://app.local/reset-password-other?code=1')).toBeNull();
    expect(parseAuthCallbackUrl('cognisphere://auth/other?code=1')).toBeNull();
    expect(parseAuthCallbackUrl('cognisphere://other/callback?code=1')).toBeNull();
    expect(parseAuthCallbackUrl('no-es-una-url')).toBeNull();
    expect(parseAuthCallbackUrl('https://app.local/auth/callback')).toBeNull();
  });
});
