/**
 * Detección y validación de URLs de retorno de Supabase Auth:
 *  - recuperación de contraseña: `/reset-password` o `cognisphere://auth/reset-password`
 *  - callback OAuth: `/auth/callback` o `cognisphere://auth/callback`
 *
 * Solo se aceptan esas rutas; el resto de URLs se ignoran.
 */

export type AuthCallbackKind = 'recovery' | 'oauth';

export interface ParsedAuthCallbackUrl {
  kind: AuthCallbackKind;
  code: string | null;
  errorMessage: string | null;
  /** true si la URL debe limpiarse con history.replaceState (solo web). */
  cleanUrl: boolean;
}

const RECOVERY_ERROR_MESSAGE =
  'El enlace de recuperación no es válido o ha caducado. Solicita uno nuevo.';

function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

function isRecoveryPath(url: URL): boolean {
  if (url.protocol === 'cognisphere:') {
    return `${url.hostname}${url.pathname}`.includes('reset-password');
  }
  return normalizePath(url.pathname) === '/reset-password';
}

function isOAuthCallbackPath(url: URL): boolean {
  const path = normalizePath(url.pathname);
  if (url.protocol === 'cognisphere:') {
    return url.hostname === 'auth' && path === '/callback';
  }
  return path === '/auth/callback';
}

export function describeOAuthCallbackError(
  error: string | null,
  errorCode: string | null,
  errorDescription: string | null,
): string {
  const haystack = `${error ?? ''} ${errorCode ?? ''} ${errorDescription ?? ''}`.toLowerCase();
  if (
    haystack.includes('access_denied') ||
    haystack.includes('cancelled') ||
    haystack.includes('canceled') ||
    haystack.includes('user denied')
  ) {
    return 'Se canceló el inicio de sesión con el proveedor. Puedes intentarlo de nuevo.';
  }
  if (haystack.includes('provider is not enabled') || haystack.includes('unsupported provider')) {
    return 'Este proveedor de inicio de sesión no está habilitado en Supabase todavía.';
  }
  if (
    haystack.includes('redirect') &&
    (haystack.includes('not allowed') || haystack.includes('invalid'))
  ) {
    return 'La URL de retorno de la app no está permitida en Supabase.';
  }
  return 'No se pudo completar el inicio de sesión con el proveedor. Inténtalo de nuevo.';
}

export function parseAuthCallbackUrl(rawUrl: string): ParsedAuthCallbackUrl | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }

  const kind: AuthCallbackKind | null = isOAuthCallbackPath(url)
    ? 'oauth'
    : isRecoveryPath(url)
      ? 'recovery'
      : null;
  if (!kind) return null;

  const query = url.searchParams;
  const hash = new URLSearchParams(url.hash.startsWith('#') ? url.hash.slice(1) : url.hash);
  const get = (name: string): string | null => query.get(name) ?? hash.get(name);

  const error = get('error');
  const errorCode = get('error_code') ?? get('errorCode');
  const errorDescription = get('error_description') ?? get('errorDescription');
  const hasError = Boolean(error || errorCode || errorDescription);
  const cleanUrl = url.protocol !== 'cognisphere:';

  if (hasError) {
    return {
      kind,
      code: null,
      errorMessage:
        kind === 'recovery'
          ? RECOVERY_ERROR_MESSAGE
          : describeOAuthCallbackError(error, errorCode, errorDescription),
      cleanUrl,
    };
  }

  const code = query.get('code') ?? hash.get('code');
  if (!code) return null;

  return { kind, code, errorMessage: null, cleanUrl };
}
