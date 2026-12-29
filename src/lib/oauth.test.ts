import { describe, expect, it } from 'vitest';
import {
  getEmailConfirmationRedirectUrl,
  getOAuthRedirectUrl,
  OAUTH_DEEP_LINK_URL,
  OAUTH_PROVIDERS,
  oauthProviderLabel,
} from './oauth';

describe('OAuth helpers', () => {
  it('expone los proveedores OAuth activos (Google y GitHub)', () => {
    expect(OAUTH_PROVIDERS.map((provider) => provider.id)).toEqual(['google', 'github']);
    expect(oauthProviderLabel('github')).toBe('GitHub');
  });

  it('usa el deep link en escritorio y /auth/callback en navegador', () => {
    expect(getOAuthRedirectUrl(true)).toBe(OAUTH_DEEP_LINK_URL);
    expect(getOAuthRedirectUrl(false, 'http://localhost:1420')).toBe(
      'http://localhost:1420/auth/callback',
    );
  });

  it('usa el callback/deep link para confirmar el correo y admite override explícito', () => {
    expect(getEmailConfirmationRedirectUrl(true)).toBe(OAUTH_DEEP_LINK_URL);
    expect(getEmailConfirmationRedirectUrl(false, 'https://app.ejemplo.test')).toBe(
      'https://app.ejemplo.test/auth/callback',
    );
    expect(
      getEmailConfirmationRedirectUrl(true, undefined, 'https://cognisphere.example/confirm'),
    ).toBe('https://cognisphere.example/confirm');
  });
});
