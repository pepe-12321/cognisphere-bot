/**
 * Proveedores OAuth soportados por la app y utilidades de redirección.
 *
 * En escritorio (Tauri) el retorno usa el deep link `cognisphere://auth/callback`.
 * En navegador (desarrollo) usa `${origin}/auth/callback`.
 */

export type OAuthProvider = 'google' | 'github';

export interface OAuthProviderInfo {
  id: OAuthProvider;
  label: string;
}

export const OAUTH_PROVIDERS: readonly OAuthProviderInfo[] = [
  { id: 'google', label: 'Google' },
  { id: 'github', label: 'GitHub' },
];

export const OAUTH_REDIRECT_PATH = '/auth/callback';
export const OAUTH_DEEP_LINK_URL = 'cognisphere://auth/callback';

export function oauthProviderLabel(provider: OAuthProvider): string {
  return OAUTH_PROVIDERS.find((item) => item.id === provider)?.label ?? provider;
}

export function getOAuthRedirectUrl(isDesktop: boolean, origin?: string): string {
  if (isDesktop) return OAUTH_DEEP_LINK_URL;
  const base = origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  return `${base}${OAUTH_REDIRECT_PATH}`;
}

/**
 * URL de retorno del correo de confirmación de registro. Usa
 * VITE_EMAIL_CONFIRM_REDIRECT_URL si se define (útil con dominio propio) o el
 * mismo callback OAuth/deep link de la app.
 */
export function getEmailConfirmationRedirectUrl(
  isDesktop: boolean,
  origin?: string,
  explicit?: string,
): string {
  const custom = explicit?.trim();
  if (custom) return custom;
  return getOAuthRedirectUrl(isDesktop, origin);
}
